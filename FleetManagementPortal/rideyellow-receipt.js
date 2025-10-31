const AWS = require('aws-sdk');
AWS.config.update({region: 'us-east-2'});
const utils = require('./utils');

const docClient = new AWS.DynamoDB.DocumentClient();

exports.getRYReceipt = async (event) => {
    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: 'rideyellow'
        }
    }

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            let receipt = data.Item;
            if (receipt.logo && receipt.logo !== ' ') {
                receipt.logo = 'https://account-logos.s3.us-east-2.amazonaws.com/' + receipt.logo
            }
            if (receipt.adImage && receipt.adImage !== ' ') {
                receipt.adImage = 'https://account-logos.s3.us-east-2.amazonaws.com/' + receipt.adImage;
            }
            return utils.configureResponse(200, {receipt});
        } else {
            return utils.configureResponse(404, {error: 'Not Found.'});
        }
    } catch (err) {
        return utils.configureResponse(500, {error: err});
    }
}

exports.updateRYReceipt = async (event) => {
    const body = JSON.parse(event.body);

    const vehicleId = 'rideyellow';

    let UpdateExpression = '';
    let ExpressionAttributeValues = {};
    let ExpressionAttributeNames = {};

    const keys = [
        'copyright',
        'help',
        'extraInfo',
        'advertisement',
        'adImage',
        'twitter',
        'facebook',
        'instagram',
        'website',
        'logo',
    ]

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
            vehicleId
        },
        UpdateExpression,
        ExpressionAttributeValues,
        ExpressionAttributeNames,
        ReturnValues: 'ALL_NEW'
    }

    try {
        await docClient.update(params).promise();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, {error: err});
    }  
}

exports.removeRYAdvertisement = async (event) => {
    try {
        await deleteImage();
        await removeAdFromReceiptInfo();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, {error: err});
    }
}

const deleteImage = async () => {
    const Key = 'advertisements/RideYellow.png';

    const params = {
        Bucket: 'account-logos',
        Key
    }

    const s3 = new AWS.S3({
        signatureVersion: 'v4',
        region: 'us-east-2'
    });

    try {
        await s3.deleteObject(params).promise();
        return;
    } catch (err) {
        throw err;
    }
}

const removeAdFromReceiptInfo = async () => {
    const params = {
        TableName: 'Vehicle_Settings',
        Key: {
            vehicleId: 'rideyellow'
        },
        UpdateExpression: 'REMOVE adImage, advertisement'
    }

    try {
        await docClient.update(params).promise();
        return;
    } catch (err) {
        throw err;
    }
}