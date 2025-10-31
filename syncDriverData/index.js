const config = require('./config');
const Connection = require('tedious').Connection;
const Request = require('tedious').Request;
const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const docClient = new AWS.DynamoDB.DocumentClient();

exports.handler = async (event) => {
    const fleets = ['ASC', 'C', 'G', 'O'];
    // For testing.
    // const fleets = ['O'];
    for (let i = 0; i < fleets.length; i++) {
        const data = await getVehiclesFromSQLDB(fleets[i]);
        console.log(`updating ${data.length} in fleet ${fleets[i]}...`);
        await updateVehicles(data);
    }

    const response = {
        statusCode: 200,
        body: JSON.stringify("done"),
    };
    return response;
}

const getVehiclesFromSQLDB = async (fleetId) => {
    return new Promise((resolve, reject) => {
        const conn = new Connection(config.config);
        conn.on('connect', (err) => {
            if (err) {
                console.log(err);
                reject(err);
            } else {
                const vehicles = [];
                // Query for vehicle data for the passed in fleet and that have signed in within a month.
                const sql = `
                    SELECT vhd_fl_id, vhd_nbr, vhd_vh_attr, vhd_native_fl_id, vh_make, vh_model
                    FROM XDispVehicle LEFT JOIN VEHICLE on vhd_fl_id = vh_fl_id and vhd_nbr = vh_nbr
                    WHERE vhd_fl_id = '${fleetId}' AND vhd_sin_dt_tm > DATEADD(MONTH, -1, GETDATE())
                    ORDER BY vhd_nbr`;
                const request = new Request(sql, (err, rowCount, rows) => {
                    if (err) {
                        console.log(err);
                        conn.close();
                        reject(err);
                    } else {
                        conn.close();
                        resolve(vehicles);
                    }
                });
                request.on('row', (columns) => {
                    const veh = {};
                    columns.forEach(column => {
                        switch (column.metadata.colName) {
                            case 'vhd_fl_id':
                                // Add site to fleet ID.
                                veh.fleetId = "ccsi_" + column.value;
                                break;
                            case 'vhd_nbr':
                                veh.vehicleNbr = column.value;
                                break;
                            case 'vhd_vh_attr':
                                veh.attributes = column.value;
                                break;
                            case 'vhd_native_fl_id':
                                veh.nativeFleetId = column.value;
                                break;
                            case 'vh_make':
                                veh.vehicleMake = column.value;
                                break;
                            case 'vh_model':
                                veh.vehicleModel = column.value;
                                break;
                            default:
                                break;
                        }
                    });
                    vehicles.push(veh);
                });
                conn.execSql(request);
            }
        });
    });
};

const testGetVehicles = async (fleetId) => {
    const params = {
        TableName: 'Vehicle',
        KeyConditionExpression: 'fleetId = :id',
        ExpressionAttributeValues: {
            ':id': `ccsi_${fleetId}`
        }
    };

    return await performQuery(params, []);
};

const performQuery = async (params, items) => {
    try {
        let data = await docClient.query(params).promise();
        items = items.concat(data.Items);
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

const updateVehicles = async (vehicles) => {
    // Create update entries for batch write.
    const updates = vehicles.map(veh => ({
        PutRequest: {
            Item: convertToDbObj(veh)
        }
    }));
    await batchWriteRecords('Vehicle', updates, 500);
};

function convertToDbObj(obj) {
    return Object.fromEntries(
        Object.entries(obj).map(([key, value]) => {
            return [key, getValueObj(value)];
        })
    );
}

function getValueObj(value) {
    if (value == null) {
        return { NULL: true };
    }
    switch (typeof value) {
        case 'number':
            return { N: `${value}` };
        
        case 'boolean':
            return { BOOL: value };
    
        case 'string':
            return { S: value };

        case 'object':
            // Going to assume it's a JSON object and not an array.
            return { M: convertToDbObj(value) };
    }
    return {};
}

const batchWriteRecords = async (tableName, updates, expBackoff) => {
    try {
        const dynamoDb = new AWS.DynamoDB();
        let index = 0;
        let unprocessedItems = [];

        // Can only batch update 25 records at a time.
        while (index < updates.length) {
            const batch = updates.slice(index, index + 25);
            const params = {
                RequestItems: {
                    [tableName]: batch
                }
            }
            // console.log(JSON.stringify(params));
            const resp = await dynamoDb.batchWriteItem(params).promise();
            if (resp.UnprocessedItems && Object.keys(resp.UnprocessedItems).length > 0) {
                console.log("-- adding unprocessed items...");
                unprocessedItems = unprocessedItems.concat(resp.UnprocessedItems[tableName]);
            }
            index += 25;
        }

        // If we have any unprocessed items, wait for a bit then try to batch them again.
        // If the expenential backoff parameter is greater than 8 seconds, then skip.
        if (unprocessedItems.length > 0 && expBackoff < 8000) {
            await sleep(expBackoff);
            expBackoff *= 2;
            await batchWriteRecords(tableName, unprocessedItems, expBackoff);
        }
    } catch (error) {
        console.log(error);
    }
};

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// This is an example of the parameters for a DynamoDB batch write:
// {
//     "RequestItems":{
//         "Vehicle":[{
//             "PutRequest":{
//                 "Item":{
//                     "fleetId":{"S":"ccsi_O"},
//                     "vehicleNbr":{"N":"516"},
//                     "attributes":{"S":"NNNYNNNNNNNNNNNN"},
//                     "nativeFleetId":{"S":""},
//                     "vehicleMake":{"S":"TOYOTA"},
//                     "vehicleModel":{"S":"PRIUS"}
//                 }
//             }
//         },
//         {
//             "PutRequest":{
//                 "Item":{
//                     "fleetId":{"S":"ccsi_O"},
//                     "vehicleNbr":{"N":"522"},
//                     "attributes":{"S":"NNNYNNNNNNNNNNNN"},
//                     "nativeFleetId":{"S":""},
//                     "vehicleMake":{"S":"TOYOTA"},
//                     "vehicleModel":{"S":"CAMRY"}
//                 }
//             }
//         },
//         {
//             "PutRequest":{
//                 "Item":{
//                     "fleetId":{"S":"ccsi_O"},
//                     "vehicleNbr":{"N":"524"},
//                     "attributes":{"S":"NNNYNNNNNNNNNNNN"},
//                     "nativeFleetId":{"S":""},
//                     "vehicleMake":{"S":"TOYOTA"},
//                     "vehicleModel":{"S":"PRIUS"}
//                 }
//             }
//         },
//         ...