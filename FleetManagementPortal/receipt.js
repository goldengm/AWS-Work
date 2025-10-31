const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');

const docClient = new AWS.DynamoDB.DocumentClient();

exports.getFleetInfo = async (event) => {
    const parameters = event.queryStringParameters;
    const vehicleId = parameters.vehicleId;

    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            let fleet = data.Item;
            if (fleet.logo && fleet.logo !== ' ') {
                fleet.logo =
                    'https://account-logos.s3.us-east-2.amazonaws.com/' +
                    fleet.logo;
            }
            if (fleet.adImage && fleet.adImage !== ' ') {
                fleet.adImage =
                    'https://account-logos.s3.us-east-2.amazonaws.com/' +
                    fleet.adImage;
            }
            return utils.configureResponse(200, { fleet });
        } else {
            return utils.configureResponse(404, { error: 'Not Found.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.updateFleetInfo = async (event) => {
    const body = JSON.parse(event.body);

    const vehicleId = body.vehicleId;

    let UpdateExpression = '';
    let ExpressionAttributeValues = {};
    let ExpressionAttributeNames = {};

    const keys = [
        'copyright',
        'name',
        'help',
        'extraInfo',
        'advertisement',
        'adImage',
        'twitter',
        'instagram',
        'facebook',
        'website',
        'logo',
        'street',
        'city',
        'state',
        'zip',
    ];

    for (let i = 0; i < keys.length; i++) {
        let key = keys[i];
        if (body[key] != null) {
            if (UpdateExpression === '') {
                UpdateExpression = `SET #p${i} = :p${i}`;
            } else {
                UpdateExpression += `, #p${i} = :p${i}`;
            }
            ExpressionAttributeNames[`#p${i}`] = key;
            ExpressionAttributeValues[`:p${i}`] = body[key];
        }
    }

    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId,
        },
        UpdateExpression,
        ExpressionAttributeValues,
        ExpressionAttributeNames,
        ReturnValues: 'ALL_NEW',
    };

    try {
        await docClient.update(params).promise();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.getSignedUrl = async (event) => {
    const parameters = event.queryStringParameters;
    const key = parameters.key;

    const params = {
        Bucket: 'account-logos',
        Key: key,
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

exports.removeAdvertisement = async (event) => {
    const body = JSON.parse(event.body);
    const fleetId = body.fleetId;

    try {
        await deleteImage(fleetId);
        await removeAdFromFleetInfo(fleetId);
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

const deleteImage = async (fleetId) => {
    const Key = 'advertisements/' + fleetId + '.png';

    const params = {
        Bucket: 'account-logos',
        Key,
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
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: 'fleet_' + fleetId,
        },
        UpdateExpression: 'REMOVE adImage, advertisement',
    };

    try {
        await docClient.update(params).promise();
        return;
    } catch (err) {
        throw err;
    }
};
