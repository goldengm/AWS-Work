// require these libraries
const AWS = require('aws-sdk');   // AWS services
// var XMLHttpRequest = require("xmlhttprequest").XMLHttpRequest;
const utils = require('./utils');
const s3 = new AWS.S3();
const { parse } = require('lambda-multipart-parser');


function Error(appMsg, userMsg) {
    this.error = true;
    this.data = {
        statusCode: 404
    };
    this.messages = [{
        appMessage: appMsg,
        userMessage: userMsg
    }];
};

// constants
const MESSAGE_SYSTEM_ERROR = 'SYSTEM_ERROR';
const MESSAGE_DRIVER_INFO = 'DRIVER_INFO';

const STATUS_CONTINUE = 1;
const STATUS_RETURN = 0;

exports.getDrivers = async (event) => {
	const queryStringParams = event.queryStringParameters;
	let fleetId = queryStringParams.fleetId;

    try {
        // get driver info from database
        let drivers = await getDriverInfoDynamodb(fleetId);
        
        const driverInfo = drivers
                    .map(driver => ({
                        name: driver.dr_first_name + ' ' + driver.dr_last_name,
                        imageUrl: 'imageUrl',
                        driverId: driver.dr_id,
                        active: driver.dr_active,
                        email: driver.dr_email_address,
                        fleetId: driver.dr_fl_id,
                    }));
        
        return utils.configureResponse(200, { driverInfo });
    }
    catch (e) {
        return utils.configureResponse(500, { error: e });
    }    
};

const getDriverInfoDynamodb = (fleetId) => {
   const params = {
        TableName: 'Driver',
        FilterExpression: '#flId = :flId',
        ExpressionAttributeNames: {
            '#flId': 'dr_fl_id'
        },
        ExpressionAttributeValues: {
            ':flId': fleetId
        }
    };
    
    console.log("schmid", params);
    
    const docClient = new AWS.DynamoDB.DocumentClient();
    
    return new Promise((resolve, reject) => {
        docClient.scan(params, (err, data) => {
            if (err) {
                console.error('Error scanning DynamoDB:', err);
                reject(err);
            } else {
                console.log('Scan result:', data);
                resolve(data.Items);
            }
        });
    });
};

exports.getFleetDriverTotals = async (event) => {
    const body = JSON.parse(event.body);
    const fleets = body.fleets;
    //const fleets = ['C', 'G', 'E'];

    try {
        const driverTotals = await this.getDriverTotals(fleets);
        return utils.configureResponse(200, { driverTotals });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getDriverTotals = async (fleetIds) => {
    let FilterExpression = '';
    let ExpressionAttributeValues = {};
    let ExpressionAttributeNames = {'#flId': 'dr_fl_id'};
    console.log("fleetId", fleetIds);

    for (let i = 0; i < fleetIds.length; i++) {
        let fleetIdValue = `:flId${i}`;
        if (i === 0) {
            FilterExpression = `#flId = ${fleetIdValue}`;
        } else {
            FilterExpression += ` or #flId = ${fleetIdValue}`;
        }
        ExpressionAttributeValues[fleetIdValue] = fleetIds[i].fleetId;
        //ExpressionAttributeValues[fleetIdValue] = fleetIds[i];
    }

    const params = {
        TableName: 'Driver',
        FilterExpression,
        ExpressionAttributeNames,
        ExpressionAttributeValues
    };

    const docClient = new AWS.DynamoDB.DocumentClient();

    return new Promise((resolve, reject) => {
        docClient.scan(params, (err, data) => {
            if (err) {
                console.error('Error scanning DynamoDB:', err);
                reject(err);
            } else {
                // Counting the number of drivers for each fleetId
                let counts = fleetIds.reduce((acc, fleetIdObj) => {
                    acc[fleetIdObj.fleetId] = 0;
                    return acc;
                }, {});

                data.Items.forEach(item => {
                    if (counts.hasOwnProperty(item.dr_fl_id)) {
                        counts[item.dr_fl_id]++;
                    }
                });

                resolve(counts);   
            }
        });
    });
};



// const getDriver = (fleetId) => {
//     return new Promise(resolve => {
//         // set up parameters to get driver record
//         let params = {
//             TableName: process.env.DRIVER_TABLE,
//             Key: {
//                 dr_fl_id: fleetId
//             }
//         };

//         // query for driver
//         let docClient = new AWS.DynamoDB.DocumentClient(); 
//         docClient.get(params, (err, data) => {
//             if (err) {
//                 resolve({ status: STATUS_RETURN, resolution: new Error(MESSAGE_SYSTEM_ERROR, JSON.stringify(err)) }); 
//             } else {
//                 resolve({ status: STATUS_CONTINUE, resolution: data.Item });
//             }
//         });
//     });
// };

// const imageExists = (imageUrl) => {
//     return new Promise(resolve => {
//         let options = {
//             method: 'HEAD',
//             host: url.parse(imageUrl).host,
//             port: 80,
//             path: url.parse(imageUrl).pathname
//         };
//         let req = http.request(options, (r) => {
//             resolve(r.statusCode == 200);
//         });
//         req.end();
//     });
// };

// const getNameFromPieces = (namePieces) => {
//     let fname = namePieces[0];
//     let lname;
//     if (namePieces.length > 2) {
//         lname = namePieces.slice(1, namePieces.length - 1).join(' ');
//     } else if (namePieces.length == 2) {
//         lname = namePieces[1];
//     } else {
//         lname = '';
//     }

//     return { firstName: fname, lastName: lname};
// };

exports.uploadImage = async (event) => {
    try {
        const result = await parse(event);

        const image = result.files[0];
        const imageData = image.content; 
        const imageType = image.contentType;
        const imageKey = `uploads/${image.filename}`;

        const params = {
            Bucket: 'account-logos',
            Key: imageKey,
            Body: imageData,
            ContentType: imageType,
            ACL: 'public-read' 
        };

        await s3.putObject(params).promise();

        return {
            statusCode: 200,
            body: JSON.stringify({
                message: 'Image uploaded successfully',
                imageUrl: `https://${params.Bucket}.s3.amazonaws.com/${imageKey}`
            }),
        };
    } catch (err) {
        console.error(err);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'Failed to upload image' }),
        };
    }
};
