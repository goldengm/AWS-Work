const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');
const Connection = require('tedious').Connection;
const Request = require('tedious').Request;
const config = require('./config');

const docClient = new AWS.DynamoDB.DocumentClient();
const dynamodb = new AWS.DynamoDB();
 
exports.generatePin = async (event) => {
	let body = JSON.parse(event.body);
	let vehicleId = body.vehicleId;
	let pin = (Math.random() * 10000000).toString().substr(0, 6);
	while (pin.includes('.')) {
		pin = (Math.random() * 10000000).toString().substr(0, 6);
	}
	const pinExpires = new Date().getTime() + 86400000;

	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId: vehicleId,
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
		TableName: 'Vehicle_Settings',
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
		'appVersion',
		'firmwareVersion',
		'deviceId',
		'fleetGroup',
		'protocolHttpKey',
		'lastObdBtAddr',
		'lastObdBtName',
		'loggingOnTimeStamp',
		'meterBtAddr',
		'meterBtName',
		'obdBtAddr',
		'obdBtName',
		'phoneNbr',
		'pin',
		'protocol',
		'recvPort',
		'rfid',
		'sendPort',
		'serverIP',
		'vehBtAddr',
		'vehicleType',
		'vehicleId',
		'vin',
		'webServerIP',
	];
	const numberKeys = [
		'airportControl',
		'autoPrint',
		'autoPrintPremium',
		'autoStart',
		'blockTyping',
		'bluetoothProx',
		'callEntryForm',
		'clarenPim',
		'firmwareUpdates',
		'fleetNbr',
		'hideStartTrip',
		'lisnr',
		'locReport',
		'log',
		'maxToll',
		'meter',
		'meterLocked',
		'meterPing',
		'meterPrinter',
		'meterZap',
		'mustSignIn',
		'noAuthLimit',
		'ntsPim',
		'obd',
		'odometer',
		'pinExpires',
		'receiptNbr',
		'resendWait',
		'tollIncrement',
		'upExtendedTripTimeInc',
		'uploadLogs',
		'useBluetoothPIM',
		'vehicleNbr',
		'verifone',
		'verifoneBTConn',
		'virtualMeter',
		'zapDistAcc',
		'zapFareAcc',
		'zapFarePerMile',
		'zapFareStart',
	];

	const booleanKeys = ['surrenderedVehicle', 'flaggedVehicle'];
	vehicles.forEach((vehicle) => {
		if (fleetPIN === 0) {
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

		booleanKeys.forEach((key) => {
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

exports.getVehicles = async (event) => {
	const queryStringParams = event.queryStringParameters;
	const category = queryStringParams.category;

	const zoneId = queryStringParams.zoneId;
	const fleetId = queryStringParams.fleetId;

	const siteFleet = `${zoneId}_${fleetId}_`;

	const params = {
		TableName: 'Vehicle_Settings',
		FilterExpression: 'begins_with(vehicleId, :s)',
		ExpressionAttributeValues: {
			':s': siteFleet,
		},
	};

	// all
	// active
	// surrenders
	// flagged
	if (category === 'active') {
		params.FilterExpression +=
			' and surrenderedVehicle <> :true and flaggedVehicle <> :true';
		params.ExpressionAttributeValues[':true'] = true;
	} else if (category === 'surrenders') {
		params.FilterExpression += ' and surrenderedVehicle = :true';
		params.ExpressionAttributeValues[':true'] = true;
	} else if (category === 'flagged') {
		params.FilterExpression += ' and flaggedVehicle = :true';
		params.ExpressionAttributeValues[':true'] = true;
	}

	try {
		const vehicles = await performScan(params, []);
		vehicles.forEach((vehicle) => {
			vehicle.meterStatus = ' ';
			vehicle.readerStatus = ' ';
			vehicle.driverId = 0;
			vehicle.readerStatusTimeStamp = ' ';
			vehicle.signinStatusTimeStamp = ' ';
		});
		if (vehicles.length > 0) {
			const status = await getVehicleStatusRecursive(0, vehicles, []);
			const pimSettings = await getPIMSettingsRecursive(0, vehicles, []);
			vehicles.forEach((v) => {
				status.forEach((s) => {
					if (v.vehicleId === s.vehicleId) {
						for (const key in s) {
							v[key] = s[key];
						}
					}
				});
				pimSettings.forEach((p) => {
					if (v.vehicleId === p.vehicleId) {
						for (const key in p) {
							v[key] = p[key];
						}
					}
				});
			});
		}

		return utils.configureResponse(200, { vehicles });
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const getPIMSettingsRecursive = async (i, vehicles, items) => {
	try {
		const max = vehicles.length;
		const Keys = [];
		let j;
		if (i < max) {
			for (j = i; j < i + 99 && j < max; j++) {
				Keys.push({ vehicleId: { S: vehicles[j].vehicleId } });
			}

			const params = {
				RequestItems: {
					PIM_Settings: {
						Keys,
						ProjectionExpression:
							'vehicleId, phoneNbr, appVersion, #log, deviceId, useBluetooth',
						ExpressionAttributeNames: {
							'#log': 'log',
						},
					},
				},
			};

			const result = await batchGet(params, [], 'PIM_Settings');
			items = items.concat(result);
			return await getPIMSettingsRecursive(j, vehicles, items);
		} else {
			const formattedItems = [];
			items.forEach((item) => {
				const formattedItem = {
					vehicleId: item.vehicleId.S,
					pimPhoneNbr: item.phoneNbr != null ? item.phoneNbr.S : ' ',
					pimAppVersion:
						item.appVersion != null ? item.appVersion.S : ' ',
					pimLog: item.log != null ? item.log.BOOL : false,
					pimDevice: item.deviceId != null ? item.deviceId.S : ' ',
					useBluetooth:
						item.useBluetooth != null
							? item.useBluetooth.BOOL
							: false,
				};
				formattedItems.push(formattedItem);
			});
			return formattedItems;
		}
	} catch (err) {
		throw err;
	}
};

const getVehicleStatusRecursive = async (i, vehicles, items) => {
	try {
		const max = vehicles.length;
		const Keys = [];
		let j;
		if (i < max) {
			for (j = i; j < i + 99 && j < max; j++) {
				Keys.push({ vehicleId: { S: vehicles[j].vehicleId } });
			}

			const params = {
				RequestItems: {
					Vehicle_Status: {
						Keys,
						ProjectionExpression:
							'vehicleId, meterStatus, readerStatus, driverId, signinStatusTimeStamp, readerStatusTimeStamp, lastPimPayment, meterPaidDist, meterTotalDist, meterTotalTrips, resetMeterStatsTimeStamp, meterErrorMsg',
					},
				},
			};

			const result = await batchGet(params, [], 'Vehicle_Status');
			items = items.concat(result);
			return await getVehicleStatusRecursive(j, vehicles, items);
		} else {
			const formattedItems = [];
			items.forEach((item) => {
				let lastPimPayment = null;
				if (item.lastPimPayment != null) {
					const paymentMap = item.lastPimPayment.M;
					lastPimPayment = {
						amount: parseFloat(paymentMap.amount.N),
						entryMethod: paymentMap.entryMethod.S,
						timeStamp: paymentMap.timeStamp.S,
					};
				}
				const formattedItem = {
					vehicleId: item.vehicleId.S,
					meterStatus:
						item.meterStatus != null ? item.meterStatus.S : ' ',
					readerStatus:
						item.readerStatus != null ? item.readerStatus.S : ' ',
					driverId:
						item.driverId != null ? parseInt(item.driverId.N) : 0,
					signinStatusTimeStamp:
						item.signinStatusTimeStamp != null
							? item.signinStatusTimeStamp.S
							: ' ',
					readerStatusTimeStamp:
						item.readerStatusTimeStamp != null
							? item.readerStatusTimeStamp.S
							: ' ',
					lastPimPayment,
					meterPaidDist:
						item.meterPaidDist != null
							? parseFloat(item.meterPaidDist.N)
							: 0,
					meterTotalDist:
						item.meterTotalDist != null
							? parseFloat(item.meterTotalDist.N)
							: 0,
					meterTotalTrips:
						item.meterTotalTrips != null
							? parseFloat(item.meterTotalTrips.N)
							: 0,
					resetMeterStatsTimeStamp:
						item.resetMeterStatsTimeStamp != null
							? item.resetMeterStatsTimeStamp.S
							: ' ',
					meterErrorMsg:
						item.meterErrorMsg != null ? item.meterErrorMsg.S : ' ',
				};
				formattedItems.push(formattedItem);
			});
			return formattedItems;
		}
	} catch (err) {
		throw err;
	}
};

const batchGet = (params, items, table) => {
	return new Promise((resolve, reject) => {
		const dynamodb = new AWS.DynamoDB();
		dynamodb.batchGetItem(params, (err, data) => {
			if (err) {
				reject(err);
			} else {
				items = items.concat(data.Responses[table]);
				if (Object.keys(data.UnprocessedKeys).length !== 0) {
					resolve(batchGet(data.UnprocessedKeys, items, table));
				} else {
					resolve(items);
				}
			}
		});
	});
};

exports.getVehicle = async (event) => {
	const queryStringParams = event.queryStringParameters;
	const vehicleId = queryStringParams.vehicleId;

	try {
		const vehicle = await getVehicleSettings(vehicleId);
		const pim = await getPIMSettings(vehicleId);

		for (const key in pim) {
			vehicle[key] = pim[key];
		}

		const vehicleStatus = await getVehicleStatus(vehicleId);

		for (const key in vehicleStatus) {
			vehicle[key] = vehicleStatus[key];
		}

		return utils.configureResponse(200, { vehicle });
	} catch (err) {
		if (err === 'Not found.') {
			return utils.configureResponse(404, { error: err });
		}
		return utils.configureResponse(500, { error: err });
	}
};

const getVehicleSettings = async (vehicleId) => {
	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId,
		},
	};

	try {
		const data = await docClient.get(params).promise();
		if (data.Item) {
			const vehicle = data.Item;
			if (vehicle.pin != null && vehicle.pinExpires != null) {
				if (new Date().getTime() <= vehicle.pinExpires) {
					delete vehicle.pinExpires;
				} else {
					delete vehicle.pin;
					delete vehicle.pinExpires;
				}
			}
			return vehicle;
		} else {
			throw 'Not found.';
		}
	} catch (err) {
		throw err;
	}
};

const getPIMSettings = async (vehicleId) => {
	const params = {
		TableName: 'PIM_Settings',
		Key: {
			vehicleId,
		},
	};

	try {
		const data = await docClient.get(params).promise();
		const pim = {
			pimPIN: ' ',
			pimDevice: ' ',
			pimLog: false,
			useBluetooth: false,
			pimAppVersion: ' ',
			pimPhoneNbr: ' ',
		};

		if (data.Item) {
			if (data.Item.log != null) {
				pim.pimLog = data.Item.log;
			}
			if (data.Item.loggingOnTimeStamp != null) {
				pim['pimLoggingOnTimeStamp'] = data.Item.loggingOnTimeStamp;
			}
			if (
				data.Item.pinExpires == null ||
				new Date().getTime() <= data.Item.pinExpires
			) {
				pim.pimPIN = data.Item.pin;
			}
			if (data.Item.deviceId && data.Item.deviceId !== ' ') {
				pim.pimDevice = data.Item.deviceId;
			}
			if (data.Item.useBluetooth != null) {
				pim.useBluetooth = data.Item.useBluetooth;
			}
			if (data.Item.appVersion != null) {
				pim.pimAppVersion = data.Item.appVersion;
			}
			if (data.Item.phoneNbr != null) {
				pim.pimPhoneNbr = data.Item.phoneNbr;
			}
		}

		return pim;
	} catch (err) {
		throw err;
	}
};

const getVehicleStatus = async (vehicleId) => {
	const params = {
		TableName: 'Vehicle_Status',
		Key: {
			vehicleId,
		},
	};

	const status = {
		readerStatus: ' ',
		meterStatus: ' ',
		driverId: 0,
		signinStatusTimeStamp: ' ',
		readerStatusTimeStamp: ' ',
		lastPimPayment: null,
		meterPaidDist: 0,
		meterTotalDist: 0,
		meterTotalTrips: 0,
		resetMeterStats: 0,
		resetMeterStatsTimeStamp: ' ',
		meterErrorMsg: ' ',
	};

	try {
		const data = await docClient.get(params).promise();
		if (data.Item) {
			for (const key in status) {
				if (data.Item[key] != null) {
					status[key] = data.Item[key];
				}
			}
		}

		return status;
	} catch (err) {
		throw err;
	}
};

exports.unpairDevice = async (event) => {
	let body = JSON.parse(event.body);
	let vehicleId = body.vehicleId;
	const fleetPIN = body.fleetPIN;

	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId,
		},
		UpdateExpression:
			'SET deviceId = :es, vin = :es, phoneNbr = :es, appVersion = :es, vehBtAddr = :es, firmwareVersion = :es',
		ExpressionAttributeValues: {
			':es': ' ',
		},
	};

	if (fleetPIN) {
		const splitVehicleId = vehicleId.split('_');
		const pin =
			splitVehicleId[0].charAt(0).toLowerCase() +
			splitVehicleId[1].toLowerCase() +
			splitVehicleId[2];
		(params.UpdateExpression += ', pin = :p'),
			(params.ExpressionAttributeValues[':p'] = pin);
	}

	try {
		await docClient.update(params).promise();
		await removeDeviceInfo(vehicleId);
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const removeDeviceInfo = async (vehicleId) => {
	const params = {
		TableName: 'Vehicle_Status',
		Key: {
			vehicleId,
		},
		UpdateExpression: 'REMOVE meterStatus',
	};

	try {
		return await docClient.update(params).promise();
	} catch (err) {
		throw err;
	}
};

exports.getVehicleInfo = async (event) => {
	const queryStringParams = event.queryStringParameters;
	const vehicleNbr = parseInt(queryStringParams.vehicleNbr, 10);
	const zoneId = queryStringParams.zoneId;
	let fleetId = queryStringParams.fleetId;
	const nativeFleetId = queryStringParams.fleetId;
	let info = {
		type: ' ',
		rfid: ' ',
	};

	if (zoneId === 'ccsi') {
		if (
			fleetId === 'E' ||
			fleetId === 'L' ||
			fleetId === 'Y' ||
			fleetId === 'S' ||
			fleetId === 'U'
		) {
			fleetId = 'ASC';
		}
	}

	try {
		const type = await getVehicleType(zoneId, fleetId, vehicleNbr);
		info.type = type;
		const rfid = await checkNativeFleetAndGetRFID(
			zoneId,
			fleetId,
			nativeFleetId,
			vehicleNbr
		);
		info.rfid = rfid;
		return utils.configureResponse(200, info);
	} catch (err) {
		return utils.configureResponse(err.status, { error: err.error, info });
	}
};

const getVehicleType = async (zoneId, fleetId, vehicleNbr) => {
	try {
		const attributes = await getAttributes(zoneId, fleetId, vehicleNbr);
		if (attributes.length === 0) {
			return ' ';
		} else {
			const types = await getTypes(zoneId, fleetId, attributes);
			// canonical vehicle type enumeration
			//  canonical type    description
			//  --------------    --------------
			//               1    STANDARD TAXI
			//               2	  ROOMY TAXI
			//               3	  MINIVAN TAXI
			//               4	  ACCESSIBLE VAN
			let type = 'Standard Taxi';
			if (types.includes(4)) {
				type = 'Accessible Van';
			} else if (types.includes(3)) {
				type = 'Minivan Taxi';
			} else if (types.includes(2)) {
				type = 'Roomy Taxi';
			}
			return type;
		}
	} catch (err) {
		throw { status: 500, error: err };
	}
};

const getAttributes = async (zoneId, fleet, vehicleNbr) => {
	// Vehicle table 'fleetId' is a combination of zoneId and fleet
	const fleetId = zoneId + '_' + fleet;
	let params = {
		TableName: 'Vehicle',
		Key: {
			fleetId,
			vehicleNbr,
		},
	};

	try {
		const data = await docClient.get(params).promise();
		if (data.Item) {
			const vehicle = data.Item;
			const attributes = [];
			for (let i = 0; i < vehicle.attributes.length; i++) {
				if (vehicle.attributes.substr(i, 1) === 'Y') {
					attributes.push(i + 1);
				}
			}
			return attributes;
		} else {
			return [];
		}
	} catch (err) {
		return { status: 500, error: err };
	}
};

const getTypes = async (zoneId, fleetId, attributes) => {
	const params = {
		TableName: 'VehicleTypeMap',
		KeyConditionExpression: 'fleetId = :f',
		ExpressionAttributeValues: {
			':f': zoneId + '_' + fleetId,
		},
	};

	try {
		const items = await performQuery(params, []);
		const types = [];
		items.forEach((item) => {
			const fleetType = item.fleetType.values;
			for (let j = 0; j < fleetType.length; j++) {
				if (attributes.includes(fleetType[j])) {
					types.push(item.canonicalType);
					break;
				}
			}
		});
		return items;
	} catch (err) {
		throw { status: 500, error: err };
	}
};

const checkNativeFleetAndGetRFID = (
	zoneId,
	fleetId,
	nativeFleetId,
	vehicleNbr
) => {
	let sql = `
        SELECT vhd_nbr, vhd_mdc_rf_id
        FROM XDispVehicle 
        WHERE vhd_nbr = ${vehicleNbr} AND vhd_fl_id = '${fleetId}'
    `;

	if (zoneId === 'ccsi' && fleetId === 'ASC') {
		sql = `
            SELECT vhd_nbr, vhd_mdc_rf_id
            FROM XDispVehicle 
            WHERE vhd_nbr = ${vehicleNbr} AND vhd_fl_id = '${fleetId}' AND vhd_native_fl_id = '${nativeFleetId}'
        `;
	}

	let db;
	if (zoneId === 'ccsi') {
		db = config.ccsiConfig;
	} else {
		db = config.bnlConfig;
	}

	let rfid = ' ';
	let found = false;
	return new Promise((resolve, reject) => {
		const conn = new Connection(db);
		conn.on('connect', (err) => {
			if (err) {
				reject({ status: 502, error: err });
			} else {
				const request = new Request(sql, (err, rowCount, rows) => {
					if (err) {
						conn.close();
						reject({ status: 502, error: err });
					} else {
						conn.close();
						if (found) {
							resolve(rfid);
						} else {
							reject({ status: 404, error: 'Not Found' });
						}
					}
				});

				request.on('row', (columns) => {
					columns.forEach((column) => {
						if (column.metadata.colName === 'vhd_nbr') {
							found = true;
						} else if (
							column.metadata.colName === 'vhd_mdc_rf_id'
						) {
							rfid = column.value;
							if (rfid === '') {
								rfid = ' ';
							}
						}
					});
				});
				conn.execSql(request);
			}
		});
	});
};

exports.createVehicle = async (event) => {
	let body = JSON.parse(event.body);
	const vehicle = body.vehicle;
	const fleetPIN = body.fleetPIN;

	let params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId: vehicle.vehicleId,
		},
	};

	try {
		const data = await docClient.get(params).promise();
		if (data.Item) {
			return utils.configureResponse(422, { error: 'Already exists.' });
		}

		const pimLog = vehicle.pimLog;
		const useBluetooth = vehicle.useBluetooth;

		delete vehicle.pimLog;
		delete vehicle.useBluetooth;

		const pimPIN = vehicle.pimPIN;
		delete vehicle.pimPIN;
		const pinExpires = fleetPIN ? null : new Date().getTime() + 86400000;
		if (pinExpires != null) {
			vehicle.pinExpires = pinExpires;
		}

		params = {
			TableName: 'Vehicle_Settings',
			Item: vehicle,
		};

		await docClient.put(params).promise();

		// update Vehicle_Status table to set the meterRate1Set and meterRate2Set to 0
		// this is so the driver tablet knows to pull down the latest info for the meter

		await createVehicleStatus(vehicle.vehicleId);

		const pimSettings = {
			vehicleId: vehicle.vehicleId,
			pimPIN,
			pinExpires,
			pimLog,
			useBluetooth,
		};
		return await require('./pim').createPIMSettings(pimSettings);
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

const createVehicleStatus = async (vehicleId) => {
	const params = {
		TableName: 'Vehicle_Status',
		Key: {
			vehicleId,
		},
		UpdateExpression: 'SET meterRate1Set = :zero, meterRate2Set = :zero',
		ExpressionAttributeValues: {
			':zero': 0,
		},
	};

	try {
		return await docClient.update(params).promise();
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.deleteVehicle = async (event) => {
	const body = JSON.parse(event.body);
	const vehicleId = body.vehicleId;
	const params = {
		TableName: 'Vehicle_Settings',
		Key: {
			vehicleId,
		},
	};

	try {
		await docClient.delete(params).promise();
		return await require('./pim').deletePIMSettings(event);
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
				RequestItems: { Vehicle_Settings: requestItems },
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
			reject(err);
		} else {
			let params = data;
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

					resolve();
				}
			});
		}
	});
};

exports.exportVehicleSettings = async (event) => {
	const body = JSON.parse(event.body);

	const zoneId = body.zoneId;
	const fleetId = body.fleetId;
	const category = body.category;

	const siteFleet = zoneId + '_' + fleetId + '_';
	const params = {
		TableName: 'Vehicle_Settings',
		FilterExpression: 'begins_with(vehicleId, :s)',
		ExpressionAttributeValues: {
			':s': siteFleet,
		},
	};

	// all
	// active
	// surrenders
	// flagged
	if (category === 'active') {
		params.FilterExpression +=
			' and surrenderedVehicle <> :true and flaggedVehicle <> :true';
		params.ExpressionAttributeValues[':true'] = true;
	} else if (category === 'surrenders') {
		params.FilterExpression += ' and surrenderedVehicle = :true';
		params.ExpressionAttributeValues[':true'] = true;
	} else if (category === 'flagged') {
		params.FilterExpression += ' and flaggedVehicle = :true';
		params.ExpressionAttributeValues[':true'] = true;
	}

	try {
		let vehicles = await performScan(params, []);
		vehicles.forEach((vehicle) => {
			vehicle.meterStatus = ' ';
			vehicle.readerStatus = ' ';
			vehicle.driverId = 0;
			vehicle.readerStatusTimeStamp = ' ';
			vehicle.signinStatusTimeStamp = ' ';
			vehicle.lastPimPayment = null;
			vehicle.meterPaidDist = 0;
			vehicle.meterTotalDist = 0;
			vehicle.meterTotalTrips = 0;
			vehicle.resetMeterStats = 0;
			vehicle.resetMeterStatsTimeStamp = ' ';
			vehicle.meterErrorMsg = ' ';
		});
		if (vehicles.length > 0) {
			const status = await getVehicleStatusRecursive(0, vehicles, []);
			const pimSettings = await getPIMSettingsRecursive(0, vehicles, []);
			vehicles.forEach((v) => {
				status.forEach((s) => {
					if (v.vehicleId === s.vehicleId) {
						for (const key in s) {
							v[key] = s[key];
						}
					}
				});
				pimSettings.forEach((p) => {
					if (v.vehicleId === p.vehicleId) {
						for (const key in p) {
							v[key] = p[key];
						}
					}
				});
			});
		}
		return utils.configureResponse(200, { vehicles });
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.exportAllFleetData = async (event) => {
	const body = JSON.parse(event.body);

	let zoneId = body.zoneId;
	let fleets = body.fleets;

	let FilterExpression = '';
	let ExpressionAttributeValues = {};

	for (let i = 0; i < fleets.length; i++) {
		const fleet = fleets[i];
		const siteFleet = zoneId + '_' + fleet + '_';
		if (i === 0) {
			FilterExpression += `begins_with(vehicleId, :p${i})`;
		} else {
			FilterExpression += ` or begins_with(vehicleId, :p${i})`;
		}

		ExpressionAttributeValues[`:p${i}`] = siteFleet;
	}

	let params = {
		TableName: 'Vehicle_Settings',
		FilterExpression,
		ExpressionAttributeValues,
	};

	try {
		let activeVehicles = [];
		let surrenders = [];
		let flaggedVehicles = [];

		let vehicles = await performScan(params, []);
		vehicles.forEach((vehicle) => {
			vehicle.meterStatus = ' ';
			vehicle.readerStatus = ' ';
			vehicle.driverId = 0;
			vehicle.readerStatusTimeStamp = ' ';
			vehicle.signinStatusTimeStamp = ' ';
			vehicle.lastPimPayment = null;
			vehicle.meterPaidDist = 0;
			vehicle.meterTotalDist = 0;
			vehicle.meterTotalTrips = 0;
			vehicle.resetMeterStats = 0;
			vehicle.resetMeterStatsTimeStamp = ' ';
			vehicle.meterErrorMsg = ' ';
		});
		if (vehicles.length > 0) {
			const status = await getVehicleStatusRecursive(0, vehicles, []);
			const pimSettings = await getPIMSettingsRecursive(0, vehicles, []);
			vehicles.forEach((v) => {
				status.forEach((s) => {
					if (v.vehicleId === s.vehicleId) {
						for (const key in s) {
							v[key] = s[key];
						}
					}
				});
				pimSettings.forEach((p) => {
					if (v.vehicleId === p.vehicleId) {
						for (const key in p) {
							v[key] = p[key];
						}
					}
				});

				if (
					v.surrenderedVehicle != null &&
					v.surrenderedVehicle === true
				) {
					surrenders.push(v);
				} else if (
					v.flaggedVehicle != null &&
					v.flaggedVehicle === true
				) {
					flaggedVehicles.push(v);
				} else {
					activeVehicles.push(v);
				}
			});
		}

		return utils.configureResponse(200, {
			activeVehicles,
			surrenders,
			flaggedVehicles,
		});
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
