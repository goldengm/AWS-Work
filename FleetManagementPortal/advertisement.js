const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');

const docClient = new AWS.DynamoDB.DocumentClient();


exports.getAdvertisement = async (event) => {
    const parameters = event.queryStringParameters;
    const vehicleId = parameters.vehicleId;
    const params = {
        TableName: 'PIM_Settings',
        Key: {
            vehicleId
        }
    }

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            let advertisement = null;
            let adContentType = null;
            let adDuration = null;
            let fleet = data.Item;
            if (fleet.advertisement && fleet.advertisement !== ' ') {
                advertisement = fleet.advertisement;
                adContentType = fleet.adContentType;
                adDuration = fleet.adDuration != null ? fleet.adDuration : null;
            }
            return utils.configureResponse(200, { advertisement, adContentType, adDuration });
        } else {
            return utils.configureResponse(404, { error: 'Not Found.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
}

exports.getSignedUrl = async (event) => {
    const parameters = event.queryStringParameters;
    const key = parameters.key;

    const params = {
        Bucket: 'account-logos',
        Key: 'pim-advertisements/' + key,
        ACL: 'public-read',
    };

    try {
        const url = await generateUrl(params);
        return utils.configureResponse(200, { url });
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

const generateUrl = (params) => {
    return new Promise((resolve, reject) => {
        const s3 = new AWS.S3({
            signatureVersion: 'v4',
            region: 'us-east-2',
        });

        s3.getSignedUrl('putObject', params, (err, url) => {
            if (err) {
                reject(err);
            } else {
                resolve(url);
            }
        });
    });
};

exports.updateFleetInfo = async (event) => {
    const body = JSON.parse(event.body);
    const vehicleId = body.vehicleId;
    const ad = 'https://account-logos.s3.us-east-2.amazonaws.com/' + body.ad;
    const adContentType = body.adContentType;

    const params = {
        TableName: 'PIM_Settings',
        Key: {
            vehicleId,
        },
        UpdateExpression: 'SET advertisement = :ad, adContentType = :ct',
        ExpressionAttributeValues: {
            ':ad': ad,
            ':ct': adContentType
        },
        ReturnValues: 'ALL_NEW',
    };

    if (body.adDuration != null) {
        params.UpdateExpression += ', adDuration = :dur';
        params.ExpressionAttributeValues[':dur'] = body.adDuration;

    } else {
        params.UpdateExpression += ' REMOVE adDuration';
    }

    try {
        await docClient.update(params).promise();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.removeAdvertisement = async (event) => {
    const body = JSON.parse(event.body);
    const fleetId = body.fleetId;
    const ad = body.ad;

    try {
        await deleteAdvertisement(ad);
        await removeAdFromFleetInfo(fleetId);
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

const deleteAdvertisement = async (ad) => {
    const params = {
        Bucket: 'account-logos',
        Key: ad,
    };

    const s3 = new AWS.S3({
        signatureVersion: 'v4',
        region: 'us-east-2',
    });

    try {
        await s3.deleteObject(params).promise();
        return;
    } catch (err) {
        throw err;
    }
};

const removeAdFromFleetInfo = async (fleetId) => {
    const params = {
        TableName: 'PIM_Settings',
        Key: {
            vehicleId: fleetId,
        },
        UpdateExpression: 'REMOVE advertisement, adContentType, adDuration'
    };

    try {
        await docClient.update(params).promise();
        return;
    } catch (err) {
        throw err;
    }
};