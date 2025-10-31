const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });

const utils = require('./utils');
const uuid = require('uuid/v1');
const nodemailer = require('nodemailer');
const docClient = new AWS.DynamoDB.DocumentClient();
const dynamodb = new AWS.DynamoDB();

const fleets_js = require('./fleets');

exports.login = async (event) => {
    const applicationNbr = 4;
    const body = JSON.parse(event.body);
    const userId = body.userId.toLowerCase();

    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (data.Item) {
            const user = data.Item;
            const encryptedPW = require('crypto')
                .createHash('sha1')
                .update(body.password)
                .digest('hex')
                .toUpperCase();

            if (user.password && user.password === encryptedPW) {
                const id = await generateIdentity(applicationNbr, userId);
                user.identity = id;

                const sessionId = await createSession(userId);
                user.sessionId = sessionId;

                let fleets = [];
                if (user.zoneId === '*') {
                    const ccsiFleets = await getFleetInfo(
                        user.ccsiFleets.values,
                        'ccsi'
                    );
                    const bnlFleets = await getFleetInfo(
                        user.bnlFleets.values,
                        'bnl'
                    );
                    fleets = ccsiFleets;
                    fleets = fleets.concat(bnlFleets);
                } else {
                    fleets = await getFleetInfo(
                        user.fleets.values,
                        user.zoneId
                    );
                }
                user.fleets = fleets;

                delete user.password;
                delete user.applicationNbr;
                delete user.sessionExpires;

                return utils.configureResponse(200, { user });
            } else {
                // return error : password does not match
                return utils.configureResponse(403, {
                    error: 'Username or password is incorrect.',
                });
            }
        } else {
            return utils.configureResponse(404, { error: 'Not found.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.logout = async (event) => {
    const applicationNbr = 4;
    const body = JSON.parse(event.body);
    const identityId = body.identityId;
    const userId = body.userId;

    try {
        const cognitoIdentity = new AWS.CognitoIdentity();
        await cognitoIdentity
            .deleteIdentities({ IdentityIdsToDelete: [identityId] })
            .promise();

        const params = {
            TableName: 'authTokens',
            Key: {
                applicationNbr,
                identityId,
            },
        };

        await docClient.delete(params).promise();
        await deleteSession(userId);

        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.verifyToken = async (event) => {
    let items = [];

    if (event.headers == null || event.headers.token == null) {
        throw 'Unauthorized';
    } else {
        const headers = event.headers;
        const token = headers.token;
        const params = {
            TableName: 'authTokens',
            ExpressionAttributeValues: {
                ':t': token,
            },
            IndexName: 'identityToken-index',
            FilterExpression: 'identityToken = :t',
        };
        try {
            items = await performScan(params, []);
        } catch (err) {
            throw err;
        }
        if (items.length < 1) {
            throw 'Unauthorized';
        } else {
            const now = new Date().getTime();
            if (items[0].expires < now) {
                return true;
            } else {
                return false;
            }
        }
    }
};

exports.getSession = async (event) => {
    const queryStringParams = event.queryStringParameters;
    const applicationNbr = 4;
    let params = {
        TableName: 'userPermissions',
        ExpressionAttributeValues: {
            ':s': queryStringParams.sessionId,
            ':a': applicationNbr,
        },
        FilterExpression: 'sessionId = :s and applicationNbr = :a',
    };

    let user;

    try {
        const items = await performScan(params, []);
        if (items.length === 1) {
            user = items[0];
            const sessionExpires = user.sessionExpires;
            const now = new Date().getTime();
            if (sessionExpires < now || sessionExpires == null) {
                return utils.configureResponse(403, {
                    error: 'Session Expired.',
                });
            } else {
                params = {
                    TableName: 'authTokens',
                    ExpressionAttributeValues: {
                        ':t': queryStringParams.identityToken,
                    },
                    FilterExpression: 'identityToken = :t',
                };

                const identities = await performScan(params, []);
                if (identities.length === 1) {
                    const id = identities[0];
                    const identity = {
                        IdentityId: id.identityId,
                        Token: id.identityToken,
                    };

                    user.identity = identity;
                    delete user.password;
                    delete user.applicationNbr;
                    delete user.sessionExpires;

                    let fleets;
                    if (user.zoneId === '*') {
                        const ccsiFleets = await getFleetInfo(
                            user.ccsiFleets.values,
                            'ccsi'
                        );
                        const bnlFleets = await getFleetInfo(
                            user.bnlFleets.values,
                            'bnl'
                        );
                        fleets = ccsiFleets;
                        fleets = fleets.concat(bnlFleets);
                    } else {
                        fleets = await getFleetInfo(
                            user.fleets.values,
                            user.zoneId
                        );
                    }

                    user.fleets = fleets;
                    return utils.configureResponse(200, { user });
                } else {
                    return utils.configureResponse(403, {
                        error: 'Session Expired.',
                    });
                }
            }
        } else {
            return utils.configureResponse(403, { error: 'Session Expired.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.validateSecret = async (event) => {
    const body = JSON.parse(event.body);
    const secret = body.secret;
    const params = {
        TableName: 'userPermissions',
        FilterExpression: 'secret = :s',
        ProjectionExpression: 'secretExpires, userId',
        ExpressionAttributeValues: {
            ':s': secret,
        },
    };

    try {
        const items = await performScan(params, []);
        if (items.length === 1) {
            const item = items[0];
            if (new Date().getTime() <= item.secretExpires) {
                return utils.configureResponse(200, { userId: item.userId });
            } else {
                return utils.configureResponse(403, {
                    error: 'Secret expired.',
                });
            }
        } else {
            return utils.configureResponse(404, { error: 'Not found.' });
        }
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.resetPassword = async (event) => {
    const applicationNbr = 4;
    const body = JSON.parse(event.body);

    const userId = body.userId;
    const password = body.password;
    const hashedPassword = require('crypto')
        .createHash('sha1')
        .update(password)
        .digest('hex')
        .toUpperCase();

    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
        UpdateExpression: 'SET password = :p REMOVE secret, secretExpires',
        ExpressionAttributeValues: {
            ':p': hashedPassword,
        },
    };

    try {
        await docClient.update(params).promise();
        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

exports.resetPasswordRequest = async (event) => {
    const body = JSON.parse(event.body);
    const userId = body.userId.trim();
    const applicationNbr = 4;

    const secret = uuid();
    const secretExpires = new Date().getTime() + 86400000;

    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
    };

    try {
        const data = await docClient.get(params).promise();
        if (data.Item == null) {
            return utils.configureResponse(404, { error: 'Not found.' });
        }

        await updateSecret(userId, applicationNbr, secret, secretExpires);

        const mailOptions = formatMailOptions(userId, secret);
        await sendEmail(mailOptions);

        return utils.configureResponse(200, {});
    } catch (err) {
        return utils.configureResponse(500, { error: err });
    }
};

const updateSecret = async (userId, applicationNbr, secret, secretExpires) => {
    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
        UpdateExpression: 'SET secret = :s, secretExpires = :se',
        ExpressionAttributeValues: {
            ':s': secret,
            ':se': secretExpires,
        },
    };

    try {
        await docClient.update(params).promise();
        return;
    } catch (err) {
        throw err;
    }
};

const formatMailOptions = (userId, secret) => {
    return {
        from: 'support@nts.taxi',
        subject: 'Reset Fleet Management Portal Password',
        text:
            'We recieved a request to change your password.\n\n' +
            'To set a new password, click the link below. (Link good for 24 hours after this email was sent).\n\n' +
            `https://fleet.nts.taxi/reset-password/?secret=${secret}\n\n` +
            `Didn't request this change? If you did not make this request, or do not want to change your password, you can ignore this email.`,
        html: `
        <p>We recieved a request to change your password. </p>
        
        <p>To set a new password, click the link below. (Link good for 24 hours after this email was sent).</p>
        
        <p><a href="https://fleet.nts.taxi/reset-password/?secret=${secret}">https://fleet.nts.taxi/reset-password/?secret=${secret}</a></p>
        
        <p><b>Didn't request this change?</b> If you did not make this request, or do not want to change your password, you can ignore this email.</p>`,
        to: userId,
    };
};

const sendEmail = async (mailOptions) => {
    const smtpConfig = {
        host: 'email-smtp.us-east-1.amazonaws.com',
        port: 587,
        secure: false,
        auth: {
           user: 'AKIARTNPUXZ6T4Q26XGM',
pass: 'BBpaHp0B2MmeVF+aGe7GPUau+NCF+Qpc5Y8E/WnQrWdA',
        },
    };

    try {
        const transporter = nodemailer.createTransport(smtpConfig);
        await transporter.sendMail(mailOptions);
        return;
    } catch (err) {
        throw err;
    }
};

const generateIdentity = async (applicationNbr, userId) => {
    const cognitoIdentity = new AWS.CognitoIdentity();
    const cognitoParams = {
        IdentityPoolId: 'us-east-2:9398d89a-7446-449f-be0d-de7ce2ed2bc9',
        Logins: {
            fleet_management_portal: applicationNbr + ':' + userId,
        },
        TokenDuration: 84600,
    };

    try {
        const data = await cognitoIdentity
            .getOpenIdTokenForDeveloperIdentity(cognitoParams)
            .promise();
        const identity = data;
        identity.Token = identity.Token.split('.')[2];
        const params = {
            TableName: 'authTokens',
            Item: {
                identityId: identity.IdentityId,
                applicationNbr,
                identityToken: identity.Token,
                expires: new Date().getTime() + 86400000,
            },
        };

        await docClient.put(params).promise();
        return identity;
    } catch (err) {
        throw err;
    }
};

const createSession = async (userId) => {
    const applicationNbr = 4;
    const sessionId = uuid();
    const sessionExpires = new Date().getTime() + 86400000;

    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
        UpdateExpression: 'SET sessionId = :s, sessionExpires = :e',
        ExpressionAttributeValues: {
            ':s': sessionId,
            ':e': sessionExpires,
        },
    };

    try {
        await docClient.update(params).promise();
        return sessionId;
    } catch (err) {
        throw err;
    }
};

const deleteSession = async (userId) => {
    const applicationNbr = 4;
    const params = {
        TableName: 'userPermissions',
        Key: {
            userId,
            applicationNbr,
        },
        UpdateExpression: 'REMOVE sessionId, sessionExpires',
    };

    try {
        await docClient.update(params).promise();
        return;
    } catch (err) {
        throw err;
    }
};

const getFleetInfo = async (fleets, zoneId) => {
    const Keys = [];
    fleets.forEach((fleet) => {
        Keys.push({
            vehicleId: { S: 'fleet_' + zoneId + '_' + fleet },
        });
    });

    const params = {
        RequestItems: {
            Vehicle_Settings: {
                Keys,
                ProjectionExpression: 'vehicleId, #name',
                ExpressionAttributeNames: {
                    '#name': 'name',
                },
            },
        },
    };

    try {
        const items = await batchGet(params, []);
        const fleets = [];
        items.forEach((item) => {
            fleets.push({
                name: item.name.S,
                zoneId: item.vehicleId.S.split('_')[1],
                fleetId: item.vehicleId.S.split('_')[2],
            });
        });

        const vehicleTotals = await fleets_js.getVehicleTotals(fleets, zoneId);
        fleets.forEach((fleet) => {
            const fleetId = fleet.fleetId;
            fleet.totalVehicles = vehicleTotals[fleetId];
        });
        return fleets;
    } catch (err) {
        throw err;
    }
};

const batchGet = async (params, items) => {
    try {
        const data = await dynamodb.batchGetItem(params).promise();
        items = items.concat(data.Responses.Vehicle_Settings);
        if (Object.keys(data.UnprocessedKeys).length !== 0) {
            return await batchGet(data.UnprocessedKeys, items);
        } else {
            return items;
        }
    } catch (err) {
        throw err;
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
