const AWS = require('aws-sdk');
AWS.config.update({region: 'us-east-2'});
const http = require('https');
const utils = require('./utils');

let gCallback;


exports.handler = (event, context, callback) => {
    gCallback = callback;
    let tripNbr;
    let zoneId;
    let domain;
    if (event.tripNbr == null || event.tripNbr === "") {
        // return error : missing tripNbr
        gCallback(null, new utils.ErrorResponse('', '1001', utils.MESSAGE_MISSING_TRIP_NBR, 'Missing trip number.'));
        return;
    } else {
        tripNbr = event.tripNbr;
    }

    if (event.zoneId == null || event.zoneId === "") {
         // return error : missing zoneId
         gCallback(null, new utils.ErrorResponse('', '1002', utils.MESSAGE_MISSING_ZONE_ID, 'Missing zone ID.'));
         return;
    } else {
        zoneId = event.zoneId;
    }

    if (zoneId === 'ccsi') {
        domain = utils.ccsiDomain;
    } else if (zoneId === 'bnl') {
        domain = utils.bnlDomain;
    } else {
        // return error : invalid zone
        gCallback(null, new utils.ErrorResponse('', '1003', utils.MESSAGE_INVALID_ZONE, 'Invalid zone.')) ;
        return;
    }

    const url = domain + '/Phone_websvcs/iPhone/GetTripStatus?confirmationNumber=' + tripNbr;

    http.get(url, res => {
        let body = '';
        res.on('data', d => {
            body += d;
        });
        res.on('end', () => {
            const parsedBody = JSON.parse(body);
            console.log("==>", parsedBody);
            if (parsedBody.ResponseStatus === 200 && parsedBody.ResponseData.Status !== "Trip not found") {
                const responseData = parsedBody.ResponseData;
                if (responseData.CabNumber === 0) {
                    // return success : trip not assigned
                    gCallback(null, new utils.SuccessResponse({}, utils.MESSAGE_TRIP_NOT_ASSIGNED, parsedBody.ResponseData.DbStatus));
                    return;
                } else if (responseData.CabNumber > 0) {
                    const docClient = new AWS.DynamoDB.DocumentClient();
                    const params = {
                        TableName: 'Trips',
                        Key: {
                            "zoneId": zoneId,
                            "tripNbr": tripNbr
                        },
                        UpdateExpression: "set #v = :v, #s = :s, #d = :d",
                        ExpressionAttributeNames: {
                            '#v': 'vehNbr',
                            '#s': 'status',
                            '#d': 'dbStatus'
                        },
                        ExpressionAttributeValues: {
                            ":v": responseData.CabNumber,
                            ":s": responseData.Status,
                            ":d": responseData.DbStatus
                        },
                        ReturnValues: "UPDATED_NEW"
                    };
                    docClient.update(params, (err, data) => {
                        if (err) {
                            gCallback(null, new utils.ErrorResponse(JSON.stringify(err), '1004', utils.MESSAGE_SYSTEM_ERROR, utils.systemErrorMessage('1004')));
                            return;
                        } else {
                            const response = {
                                cabNbr: responseData.CabNumber,
                                fltId: responseData.FleetID,
                                cabLat: (responseData.CabLatitude / 1000000),
                                cabLng: (responseData.CabLongitude / 1000000),
                                cabMph: responseData.CabSpeed,
                                cabDirection: responseData.CabDirection,
                                cabType: responseData.CabType,
                                eta: responseData.ETA,
                                driverName: responseData.DriverName,
                                driverPicUrl: responseData.DriverPicURL,
                                plateNbr: responseData.PlateNbr,
                                isComplete: responseData.IsComplete
        
                            };
                            // return success: trip assigned
                            gCallback(null, new utils.SuccessResponse(response, utils.MESSAGE_TRIP_ASSIGNED, responseData.DbStatus));
                            return;
                        }
                    });
                    
                }
            } else {
                // return error : trip not found
                gCallback(null, new utils.ErrorResponse('', '1005', utils.MESSAGE_SYSTEM_ERROR, parsedBody.ResponseData.Status));
                return;
            }
        });
    });


};