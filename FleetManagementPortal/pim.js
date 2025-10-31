const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');
const docClient = new AWS.DynamoDB.DocumentClient();

exports.generatePin = async (event) => {
	const body = JSON.parse(event.body);
	const vehicleId = body.vehicleId;
	const pin = (Math.random() * 10000000).toString().substr(0, 6);
	if (pin.includes('.')) {
		this.generatePin(event);
		return;
	}
	const pinExpires = new Date().getTime() + 86400000;

	const params = {
		TableName: 'PIM_Settings',
		Key: {
			vehicleId,
		},
		UpdateExpression: 'set pin = :p, pinExpires = :e',
		ExpressionAttributeValues: {
			':p': pin,
			':e': pinExpires,
		},
	};

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, { pin });
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.generateFleetPin = async (event) => {
	const body = JSON.parse(event.body);

	const zoneId = body.zoneId;
	const fleetId = body.fleetId;
	const fleetPIN = body.fleetPIN;

	const siteFleet = zoneId + '_' + fleetId + '_';
	const params = {
		TableName: 'PIM_Settings',
		FilterExpression:
			'begins_with(vehicleId, :s) and (deviceId = :d or attribute_not_exists(deviceId))',
		ExpressionAttributeValues: {
			':s': siteFleet,
			':d': ' ',
		},
	};

	try {
		const vehicles = await performScan(params, []);
		await batchUpdatePin(vehicles, fleetPIN);
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const batchUpdatePin = async (vehicles, fleetPIN) => {
	let formattedVehicles = [];
	const stringKeys = [
		'deviceId',
		'vehicleId',
		'pin',
		'appVersion',
		'btAddress',
		'phoneNbr',
		'pimStartedTimeStamp',
		'overheatedTimeStamp',
		'loggingOnTimeStamp',
	];
	const numberKeys = ['pinExpires'];
	const boolKeys = [
		'log',
		'reAuthSquare',
		'paired',
		'useBluetooth',
		'adChanged',
		'adRemoved',
	];

	vehicles.forEach((vehicle) => {
		if (!fleetPIN) {
			vehicle.pin = (Math.random() * 10000000).toString().substr(0, 6);
			while (vehicle.pin.includes('.')) {
				vehicle.pin = (Math.random() * 10000000)
					.toString()
					.substr(0, 6);
			}
			vehicle.pinExpires = new Date().getTime() + 86400000;
		} else {
			delete vehicle.pinExpires;
			const splitVehicleId = vehicle.vehicleId.split('_');
			vehicle.pin =
				splitVehicleId[0].charAt(0).toLowerCase() +
				splitVehicleId[1].toLowerCase() +
				splitVehicleId[2];
		}

		stringKeys.forEach((key) => {
			if (vehicle[key] != null) {
				vehicle[key] = { S: vehicle[key] };
			}
		});

		numberKeys.forEach((key) => {
			if (vehicle[key] != null) {
				vehicle[key] = { N: vehicle[key].toString() };
			}
		});

		boolKeys.forEach((key) => {
			if (vehicle[key] != null) {
				vehicle[key] = { BOOL: vehicle[key] };
			}
		});

		const formattedVehicle = {
			PutRequest: {
				Item: vehicle,
			},
		};

		formattedVehicles.push(formattedVehicle);
	});

	return await batchWriteRecursive(0, formattedVehicles);
};

exports.createPIMSettings = async (event) => {
	const vehicleId = event.vehicleId;
	const pin = event.pimPIN;
	const useBluetooth = event.useBluetooth;
	const log = event.pimLog;

	const params = {
		TableName: 'PIM_Settings',
		Item: {
			vehicleId,
			pin,
			reAuthSquare: false,
			useBluetooth,
			log,
			paired: false,
		},
	};

	if (event.pinExpires != null) {
		params.Item.pinExpires = event.pinExpires;
	}

	try {
		await docClient.put(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const batchWriteRecursive = (i, items) => {
	let requestItems = [];
	const max = items.length;

	let j;

	return new Promise((resolve, reject) => {
		if (i < max) {
			for (j = i; j < i + 25 && j < max; j++) {
				requestItems.push(items[j]);
			}

			let params = {
				RequestItems: { PIM_Settings: requestItems },
			};

			const dynamodb = new AWS.DynamoDB();
			dynamodb.batchWriteItem(params, (err, data) => {
				if (err) {
					reject(err);
				} else {
					params = {};
					params.RequestItems = data.UnprocessedItems;
					if (Object.keys(params.RequestItems).length !== 0) {
						resolve(
							dynamodb.batchWriteItem(
								params,
								processItemsCallback
							)
						);
					}

					resolve(batchWriteRecursive(j, items));
				}
			});
		} else {
			resolve();
		}
	});
};

const processItemsCallback = (err, data) => {
	return new Promise((resolve, reject) => {
		if (err) {
			reject(null, utils.configureResponse(500, { error: err }));
		} else {
			const dynamodb = new AWS.DynamoDB();
			let params = data;
			dynamodb.batchWriteItem(params, (err, data) => {
				if (err) {
					reject(null, utils.configureResponse(500, { error: err }));
					return;
				} else {
					params = {};
					params.RequestItems = data.UnprocessedItems;
					if (Object.keys(params.RequestItems).length !== 0) {
						dynamodb.batchWriteItem(params, processItemsCallback);
					} else {
						resolve();
					}
				}
			});
		}
	});
};

exports.deletePIMSettings = async (event) => {
	const body = JSON.parse(event.body);
	const vehicleId = body.vehicleId;
	const params = {
		TableName: 'PIM_Settings',
		Key: {
			vehicleId,
		},
	};

	try {
		await docClient.delete(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.unpairDevice = async (event) => {
	const body = JSON.parse(event.body);
	const vehicleId = body.vehicleId;
	const fleetPIN = body.fleetPIN;

	const params = {
		TableName: 'PIM_Settings',
		Key: {
			vehicleId,
		},
		UpdateExpression:
			'SET deviceId = :d, paired = :paired, phoneNbr = :phoneNbr, appVersion = :appVersion',
		ExpressionAttributeValues: {
			':d': ' ',
			':paired': false,
			':phoneNbr': ' ',
			':appVersion': ' ',
		},
	};

	if (fleetPIN) {
		const splitVehicleId = vehicleId.split('_');
		let pin =
			splitVehicleId[0].charAt(0).toLowerCase() +
			splitVehicleId[1].toLowerCase() +
			splitVehicleId[2];
		(params.UpdateExpression += ', pin = :p'),
			(params.ExpressionAttributeValues[':p'] = pin);
	}

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const performScan = async (params, items) => {
	try {
		const data = await docClient.scan(params).promise();
		data.Items.forEach((item) => {
			items.push(item);
		});
		if (data.LastEvaluatedKey) {
			params.ExclusiveStartKey = data.LastEvaluatedKey;
			return await performScan(params, items);
		} else {
			return items;
		}
	} catch (err) {
		throw err;
	}
};
