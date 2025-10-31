const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');
const docClient = new AWS.DynamoDB.DocumentClient();
const dynamodb = new AWS.DynamoDB();

exports.getFleetSettings = async (event) => {
    const queryStringParams = event.queryStringParameters;
    const vehicleId = queryStringParams.fleetId;

    try {
        const settings = await getFleetSettingsVehicle(vehicleId);
        const pim = await getFleetSettingsPIM(vehicleId);
        settings.pimLog = pim.log;
        settings.useBluetooth = pim.useBluetooth;
        return utils.configureResponse(200, { settings });
    } catch (err) {
        if (err === 'Not Found') {
            return utils.configureResponse(404, { error: err });
        }
        return utils.configureResponse(500, { error: err });
    }
};

const getFleetSettingsVehicle = async (vehicleId) => {
    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            const settings = data.Item;
            return settings;
        } else {
            throw 'Not Found';
        }
    } catch (err) {
        throw err;
    }
};

const getFleetSettingsPIM = async (vehicleId) => {
    const params = {
        TableName: 'PIM_Settings',
        Key: {
            vehicleId,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        const pim = {
            log: false,
            useBluetooth: false,
        };
        if (data.Item) {
            const settings = data.Item;
            if (settings.log != null) {
                pim.log = settings.log;
            }

            if (settings.useBluetooth != null) {
                pim.useBluetooth = settings.useBluetooth;
            }
        }
        return pim;
    } catch (err) {
        throw err;
    }
};

exports.getFleetVehicleTotals = async (event) => {
    const body = JSON.parse(event.body);
    const fleets = body.fleets;
    const zoneId = body.zoneId;

    try {
        const vehicleTotals = await this.getVehicleTotals(fleets, zoneId);
        return utils.configureResponse(200, { vehicleTotals });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getVehicleTotals = async (fleets, zoneId) => {
    let FilterExpression = '';
    let ExpressionAttributeValues = {};
    const vehicleTotals = {};

    for (let i = 0; i < fleets.length; i++) {
        let fleetId = fleets[i].fleetId;
        vehicleTotals[fleetId] = 0;
        let siteFleet = zoneId + '_' + fleetId + '_';
        if (FilterExpression === '') {
            FilterExpression = `(begins_with(vehicleId, :${fleetId})`;
        } else {
            FilterExpression += ` or begins_with(vehicleId, :${fleetId})`;
        }
        ExpressionAttributeValues[`:${fleetId}`] = siteFleet;
    }

    FilterExpression +=
        ') and surrenderedVehicle <> :true and flaggedVehicle <> :true';
    ExpressionAttributeValues[':true'] = true;

    const params = {
        TableName: 'Vehicle_Settings',
        FilterExpression,
        ExpressionAttributeValues,
    };

    try {
        const vehicles = await performScan(params, []);
        for (let fleet in vehicleTotals) {
            vehicles.forEach((vehicle) => {
                let vehicleFleet = vehicle.vehicleId.split('_')[1];
                if (vehicleFleet === fleet) {
                    vehicleTotals[fleet] += 1;
                }
            });
        }

        for (let fleet in vehicleTotals) {
            vehicleTotals[fleet] = vehicleTotals[fleet].toString();
        }

        return vehicleTotals;
    } catch (err) {
        throw err;
    }
};

exports.updateFleetSettings = async (event) => {
    const body = JSON.parse(event.body);
    const fleet = body;
    let params = formatUpdateSettings(fleet);

    try {
        const data = await docClient.update(params).promise();
        const fleet = data.Attributes;
        return utils.configureResponse(200, { fleet });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.updateFleetSettingsPIM = async (event) => {
    const body = JSON.parse(event.body);

    let UpdateExpression = '';
    const ExpressionAttributeValues = {};
    const ExpressionAttributeNames = {};

    const keys = ['log', 'useBluetooth'];

    for (let i = 0; i < keys.length; i++) {
        let key = keys[i];
        if (body[key] != null) {
            if (UpdateExpression === '') {
                UpdateExpression = `SET #p${i} = :p${i}`;
            } else {
                UpdateExpression += `, #p${i} = :p${i}`;
            }
            ExpressionAttributeValues[`:p${i}`] = body[key];
            ExpressionAttributeNames[`#p${i}`] = key;
        }
    }

    const params = {
        TableName: 'PIM_Settings',
        Key: {
            vehicleId: body.vehicleId,
        },
        UpdateExpression,
        ExpressionAttributeValues,
        ExpressionAttributeNames,
        ReturnValues: 'ALL_NEW',
    };

    try {
        const data = await docClient.update(params).promise();
        const fleet = data.Attributes;
        return utils.configureResponse(200, { fleet });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.resetFleetPIN = async (event) => {
    const body = JSON.parse(event.body);
    const zoneId = body.zoneId;
    const fleetId = body.fleetId;
    const fleetPIN = body.fleetPIN;

    const vehicleId = 'fleet_' + zoneId + '_' + fleetId;
    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId,
        },
        UpdateExpression: 'SET fleetPIN = :f',
        ExpressionAttributeValues: {
            ':f': fleetPIN,
        },
    };

    try {
        await docClient.update(params).promise();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.createFleetGroup = async (event) => {
    const body = JSON.parse(event.body);
    const group = body.group;
    const fleet = body.fleet;

    let params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: fleet,
        },
    };

    try {
        let data = await docClient.get(params).promise();
        if (data.Item) {
            let fleetGroups;
            if (data.Item.fleetGroups != null) {
                fleetGroups = data.Item.fleetGroups;
                let exists = false;

                for (let i = 0; i < fleetGroups.length; i++) {
                    if (fleetGroups[i] === group) {
                        exists = true;
                        break;
                    }
                }

                if (exists) {
                    // return error : Fleet Group already exists
                    return utils.configureResponse(422, {
                        error: 'Already exists.',
                    });
                }
            }

            //if the fleet group does not exist, create it

            params = {
                TableName: 'Vehicle_Settings',
                Key: {
                    vehicleId: fleet,
                },
                UpdateExpression:
                    'set #fleetGroups = list_append(if_not_exists(#fleetGroups, :empty_list), :group)',
                ExpressionAttributeNames: {
                    '#fleetGroups': 'fleetGroups',
                },
                ExpressionAttributeValues: {
                    ':group': [group],
                    ':empty_list': [],
                },
            };

            await docClient.update(params).promise();
        } else {
            // if fleetGroups attribute does not exist,
            // create fleetGroups list with the new fleet group in the list
            params = {
                TableName: 'Vehicle_Settings',
                Item: {
                    vehicleId: fleet,
                    fleetGroups: [group],
                },
            };

            await docClient.put(params).promise();
        }
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getFleetGroups = async (event) => {
    const queryStringParams = event.queryStringParameters;
    const fleet = queryStringParams.fleet;

    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: fleet,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        let fleetGroups = [];
        if (data.Item) {
            const fleet = data.Item;

            if (fleet.fleetGroups != null) {
                fleetGroups = fleet.fleetGroups;
            }
        }
        return utils.configureResponse(200, { fleetGroups });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getFleetGroup = async (event) => {
    const fleet = event.queryStringParameters.fleet;
    const group = event.queryStringParameters.group;

    let params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: fleet,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            if (data.Item.fleetGroups.includes(group)) {
                const splitFleet = fleet.split('_');
                const siteFleet = splitFleet[1] + '_' + splitFleet[2] + '_';
                params = {
                    TableName: 'Vehicle_Settings',
                    FilterExpression:
                        'begins_with(vehicleId, :s) and fleetGroup = :g',
                    ExpressionAttributeValues: {
                        ':s': siteFleet,
                        ':g': group,
                    },
                };

                const vehicles = await performScan(params, []);
                return utils.configureResponse(200, { vehicles });
            } else {
                return utils.configureResponse(404, { error: 'Not Found' });
            }
        } else {
            return utils.configureResponse(404, { error: 'Not Found' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getAvailableVehicles = async (event) => {
    const fleet = event.queryStringParameters.fleet.split('_');
    const siteFleet = fleet[0] + '_' + fleet[1] + '_';

    let FilterExpression = 'begins_with(vehicleId, :s)';
    let ExpressionAttributeValues = {
        ':s': siteFleet,
    };
    if (event.queryStringParameters.group != null) {
        const group = event.queryStringParameters.group;
        FilterExpression += ' and fleetGroup <> :g';
        ExpressionAttributeValues[':g'] = group;
    }
    const params = {
        TableName: 'Vehicle_Settings',
        FilterExpression,
        ExpressionAttributeValues,
    };

    try {
        const vehicles = await performScan(params, []);
        return utils.configureResponse(200, { vehicles });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.deleteFleetGroup = async (event) => {
    const body = JSON.parse(event.body);
    const fleet = body.fleet;
    const group = body.group;
    const rates = body.rates;

    let params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: fleet,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (
            data.Item &&
            data.Item.fleetGroups &&
            data.Item.fleetGroups.includes(group)
        ) {
            const index = data.Item.fleetGroups.indexOf(group);
            params = {
                TableName: 'Vehicle_Settings',
                Key: {
                    vehicleId: fleet,
                },
                UpdateExpression: `REMOVE fleetGroups[${index}]`,
            };

            await docClient.update(params).promise();
            if (rates.length > 0) {
                await deleteRates(rates);
            }
            return utils.configureResponse(200, {});
        } else {
            // return error : AWS error
            return utils.configureResponse(404, { error: 'Not Found.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

const deleteRates = async (rates) => {
    const formattedRates = [];
    rates.forEach((rate) => {
        formattedRates.push({
            DeleteRequest: {
                Key: {
                    rateId: { S: rate.rateId },
                    rateNbr: { N: rate.rateNbr.toString() },
                },
            },
        });
    });
    return await batchDeleteRecursive(0, formattedRates);
};

const batchDeleteRecursive = (i, items) => {
    return new Promise((resolve, reject) => {
        let requestItems = [];
        const max = items.length;

        let j;
        if (i < max) {
            for (j = i; j < i + 25 && j < max; j++) {
                requestItems.push(items[j]);
            }

            let params = {
                RequestItems: { OBDMeter_Rate: requestItems },
            };

            dynamodb.batchWriteItem(params, (err, data) => {
                if (err) {
                    reject(err);
                } else {
                    params = {};
                    params.RequestItems = data.UnprocessedItems;
                    if (Object.keys(params.RequestItems).length !== 0) {
                        dynamodb.batchWriteItem(params, processItemsCallback);
                    } else {
                        resolve(batchDeleteRecursive(j, items));
                    }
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

const performScan = async (params, items) => {
    try {
        let data = await docClient.scan(params).promise();
        for (let i = 0; i < data.Items.length; i++) {
            let item = data.Items[i];
            items.push(item);
        }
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

const formatUpdateSettings = (parameters) => {
    let UpdateExpression = '';
    let ExpressionAttributeValues = {};
    let ExpressionAttributeNames = {};

    const keys = [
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
        'receiptNbr',
        'resendWait',
        'rfid',
        'useBluetoothPIM',
        'verifone',
        'verifoneBTConn',
        'virtualMeter',
        'zapDistAcc',
        'zapFareAcc',
        'zapFarePerMile',
        'zapFareStart',
        // string keys
        'protocol',
        'recvPort',
        'sendPort',
        'serverIP',
        'webServerIP'
    ];

    const stringKeys = [
        'protocol',
        'recvPort',
        'sendPort',
        'serverIP',
        'webServerIP',
    ];

    for (let i = 0; i < keys.length; i++) {
        let key = keys[i];
        if (parameters[key] != null) {
            if (UpdateExpression === '') {
                UpdateExpression = `SET #p${i} = :p${i}`;
            } else {
                UpdateExpression += `, #p${i} = :p${i}`;
            }
            ExpressionAttributeNames[`#p${i}`] = key;
            if (stringKeys.includes(key)) {
                ExpressionAttributeValues[`:p${i}`] = parameters[
                    key
                ].toString();
            } else {
                ExpressionAttributeValues[`:p${i}`] = parameters[key];
            }
        }
    }

    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: parameters.vehicleId,
        },
        UpdateExpression,
        ExpressionAttributeValues,
        ExpressionAttributeNames,
        ReturnValues: 'ALL_NEW',
    };

    return params;
};
