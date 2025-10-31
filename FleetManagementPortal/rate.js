const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');
const Connection = require('tedious').Connection;
const Request = require('tedious').Request;
const config = require('./config');
const docClient = new AWS.DynamoDB.DocumentClient();

exports.getMeterRates = async (event) => {
	const parameters = event.queryStringParameters;

	try {
		const rates = await queryRates(parameters);
		const feesAndSpecials = await getFeesAndSpecials(parameters.rateId);
		const getTollAndUPExtendedTripTimeIncResponse =
			await getTollAndUPExtendedTripTimeInc(parameters.rateId);
		const toll = getTollAndUPExtendedTripTimeIncResponse.toll;
		const upExtendedTripTimeInc =
			getTollAndUPExtendedTripTimeIncResponse.upExtendedTripTimeInc;
		return utils.configureResponse(200, {
			rates,
			feesAndSpecials,
			toll,
			upExtendedTripTimeInc,
		});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const queryRates = async (parameters) => {
	const rateId = parameters.rateId;
	let params;

	if (parameters.rateNbr != null) {
		const rateNbr = parameters.rateNbr;
		params = {
			TableName: 'OBDMeter_Rate',
			KeyConditionExpression: '#ri = :ri and #rn = :rn',
			ExpressionAttributeNames: {
				'#ri': 'rateId',
				'#rn': 'rateNbr',
			},
			ExpressionAttributeValues: {
				':ri': rateId,
				':rn': rateNbr,
			},
		};
	} else {
		params = {
			TableName: 'OBDMeter_Rate',
			KeyConditionExpression: '#ri = :ri',
			ExpressionAttributeNames: {
				'#ri': 'rateId',
			},
			ExpressionAttributeValues: {
				':ri': rateId,
			},
		};
	}

	try {
		const rates = await performQuery(params, []);
		return rates;
	} catch (err) {
		throw err;
	}
};

const getFeesAndSpecials = async (siteFleet) => {
	const params = {
		TableName: 'MeterFees_Specials',
		KeyConditionExpression: '#sf = :sf',
		ExpressionAttributeNames: {
			'#sf': 'siteFleet',
		},
		ExpressionAttributeValues: {
			':sf': siteFleet,
		},
	};

	try {
		const feesAndSpecials = await performQuery(params, []);
		return feesAndSpecials;
	} catch (err) {
		throw err;
	}
};

const getTollAndUPExtendedTripTimeInc = async (siteFleet) => {
	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId: 'fleet_' + siteFleet,
		},
	};

	try {
		const toll = {
			maxToll: null,
			tollIncrement: null,
		};
		let upExtendedTripTimeInc = null;
		const data = await docClient.get(params).promise();
		if (data.Item) {
			const fleet = data.Item;
			if (fleet.maxToll != null && fleet.tollIncrement != null) {
				toll.maxToll = fleet.maxToll;
				toll.tollIncrement = fleet.tollIncrement;
			}

			if (fleet.upExtendedTripTimeInc != null) {
				upExtendedTripTimeInc = fleet.upExtendedTripTimeInc;
			}
		}

		return {
			toll,
			upExtendedTripTimeInc,
		};
	} catch (err) {
		throw err;
	}
};

exports.createMeterRate = async (event) => {
	const body = JSON.parse(event.body);
	const rate = body.rate;
	let params = {
		TableName: 'OBDMeter_Rate',
		Key: {
			rateId: rate.rateId,
			rateNbr: rate.rateNbr,
		},
	};

	try {
		const data = await docClient.get(params).promise();
		if (data.Item) {
			return utils.configureResponse(422, { error: 'Already exists.' });
		} else {
			params = {
				TableName: 'OBDMeter_Rate',
				Item: rate,
			};

			await docClient.put(params).promise();
			return utils.configureResponse(200, {});
		}
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.updateMeterRate = async (event) => {
	const body = JSON.parse(event.body);
	const rate = body.rate;

	let UpdateExpression = '';
	const ExpressionAttributeValues = {};
	const ExpressionAttributeNames = {};

	const keys = [
		'distDropFare',
		'timeDropFare',
		'dropDist',
		'dropTime',
		'distRate',
		'timeRate',
		'increment',
		'maxFare',
		'minFare',
		'maxToll',
		'tollIncrement',
	];

	for (let i = 0; i < keys.length; i++) {
		let key = keys[i];
		if (rate[key] != null) {
			if (UpdateExpression === '') {
				UpdateExpression = `SET #p${i} = :p${i}`;
			} else {
				UpdateExpression += `, #p${i} = :p${i}`;
			}
			ExpressionAttributeValues[`:p${i}`] = rate[key];
			ExpressionAttributeNames[`#p${i}`] = key;
		}
	}

	const params = {
		TableName: 'OBDMeter_Rate',
		Key: {
			rateId: rate.rateId,
			rateNbr: rate.rateNbr,
		},
		UpdateExpression,
		ExpressionAttributeNames,
		ExpressionAttributeValues,
	};

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.createFeesAndSpecials = async (event) => {
	const body = JSON.parse(event.body);
	const fee = body.fee;

	try {
		const feesAndSpecials = await getFeesAndSpecials(fee.siteFleet);
		const recIds = [];
		feesAndSpecials.forEach((f) => {
			recIds.push(f.recId);
		});

		if (recIds.length > 0) {
			const max = Math.max(...recIds);
			fee.recId = max + 1;
		} else {
			fee.recId = 0;
		}

		const params = {
			TableName: 'MeterFees_Specials',
			Item: fee,
		};

		await docClient.put(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.updateFeesAndSpecials = async (event) => {
	const body = JSON.parse(event.body);
	const fee = body.fee;

	const params = {
		TableName: 'MeterFees_Specials',
		Key: {
			siteFleet: fee.siteFleet,
			recId: fee.recId,
		},
		UpdateExpression:
			'SET #name = :name, feeAmt = :feeAmt, flatRate = :flatRate, isAirport = :isAirport, minRate = :minRate, isVehicleSpecific = :isVehicleSpecific, vehicles = :vehicles',
		ExpressionAttributeValues: {
			':name': fee.name,
			':feeAmt': fee.feeAmt,
			':flatRate': fee.flatRate,
			':isAirport': fee.isAirport,
			':minRate': fee.minRate,
			':isVehicleSpecific': fee.isVehicleSpecific,
			':vehicles': fee.vehicles,
		},
		ExpressionAttributeNames: {
			'#name': 'name',
		},
	};

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.deleteMeterRate = async (event) => {
	const body = JSON.parse(event.body);
	const params = {
		TableName: 'OBDMeter_Rate',
		Key: {
			rateId: body.rateId,
			rateNbr: body.rateNbr,
		},
	};

	try {
		await docClient.delete(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.deleteFeesAndSpecials = async (event) => {
	const body = JSON.parse(event.body);
	const fee = body.fee;
	const params = {
		TableName: 'MeterFees_Specials',
		Key: {
			siteFleet: fee.siteFleet,
			recId: fee.recId,
		},
	};

	try {
		await docClient.delete(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.updateToll = async (event) => {
	const body = JSON.parse(event.body);
	const siteFleet = body.siteFleet;
	const toll = body.toll;
	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId: 'fleet_' + siteFleet,
		},
		UpdateExpression:
			'SET maxToll = :maxToll, tollIncrement = :tollIncrement',
		ExpressionAttributeValues: {
			':maxToll': toll.maxToll,
			':tollIncrement': toll.tollIncrement,
		},
	};

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.updateUPExtendedTripTimeInc = async (event) => {
	const body = JSON.parse(event.body);
	const siteFleet = body.siteFleet;
	const upExtendedTripTimeInc = body.upExtendedTripTimeInc;
	try {
		await updateDynamoForUPExtendedTripTimeInc(
			siteFleet,
			upExtendedTripTimeInc
		);
		await updateSQLForUPExtendedTripTimeInc(
			siteFleet,
			upExtendedTripTimeInc
		);
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const updateDynamoForUPExtendedTripTimeInc = async (
	siteFleet,
	upExtendedTripTimeInc
) => {
	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId: 'fleet_' + siteFleet,
		},
		UpdateExpression: 'SET upExtendedTripTimeInc = :upExtendedTripTimeInc',
		ExpressionAttributeValues: {
			':upExtendedTripTimeInc': upExtendedTripTimeInc,
		},
	};
	try {
		return await docClient.update(params).promise();
	} catch (err) {
		throw err;
	}
};

const updateSQLForUPExtendedTripTimeInc = (
	siteFleet,
	upExtendedTripTimeInc
) => {
	const splitSiteFleet = siteFleet.split('_');
	const zoneId = splitSiteFleet[0];
	let fleetId = splitSiteFleet[1];

	// make sure this is not a test fleet because
	// the test fleet may not exist in XDispFleetSettings
	const testFleets = config.testFleets;
	let isTestFleet = false;
	for (let i = 0; i < testFleets.length; i++) {
		const fleet = testFleets[i];
		if (zoneId === fleet.zoneId && fleetId === fleet.fleetId) {
			isTestFleet = true;
			break;
		}
	}

	if (isTestFleet) {
		return new Promise((resolve, reject) => {
			resolve();
		});
	}

	let db;

	if (zoneId === 'ccsi') {
		db = config.ccsiConfig;
		if (
			fleetId === 'E' ||
			fleetId === 'L' ||
			fleetId === 'Y' ||
			fleetId === 'S' ||
			fleetId === 'U'
		) {
			fleetId = 'ASC';
		}
	} else {
		db = config.bnlConfig;
	}

	const sql = `
    UPDATE XDispFleetSettings 
    SET fld_guar_rate_ext_trip_time_fee = ${upExtendedTripTimeInc}
    WHERE fld_id = '${fleetId}'
    `;

	return new Promise((resolve, reject) => {
		const conn = new Connection(db);
		conn.on('connect', (err) => {
			if (err) {
				reject(err);
			} else {
				const request = new Request(sql, (err, rowCount, rows) => {
					if (err) {
						conn.close();
						reject(err);
					} else {
						conn.close();
						resolve();
					}
				});
				conn.execSql(request);
			}
		});
	});
};

const performQuery = async (params, items) => {
	try {
		let data = await docClient.query(params).promise();
		for (let i = 0; i < data.Items.length; i++) {
			let item = data.Items[i];
			items.push(item);
		}
		if (data.LastEvaluatedKey) {
			params.ExclusiveStartKey = data.LastEvaluatedKey;
			return await performQuery(params, items);
		} else {
			return items;
		}
	} catch (err) {
		throw err;
	}
};
