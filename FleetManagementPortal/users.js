const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });

const utils = require('./utils');
const uuid = require('uuid/v1');
const nodemailer = require('nodemailer');

const docClient = new AWS.DynamoDB.DocumentClient();

exports.getUsers = async (event) => {
	const body = JSON.parse(event.body);
	const fleets = body.fleets;
	const zoneId = body.zoneId;
	const userId = body.userId;
	const applicationNbr = 4;
	const params = {
		TableName: 'userPermissions',
		FilterExpression:
			'applicationNbr = :a and zoneId = :z and userId <> :u',
		ExpressionAttributeValues: {
			':a': applicationNbr,
			':z': zoneId,
			':u': userId,
		},
	};

	for (let i = 0; i < fleets.length; i++) {
		if (i === 0) {
			params.FilterExpression += ' and (contains(fleets, :f0)';
			params.ExpressionAttributeValues[':f0'] = fleets[i];
		} else {
			let value = ':f' + i;
			params.FilterExpression += ` or contains(fleets, ${value})`;
			params.ExpressionAttributeValues[value] = fleets[i];
		}
	}

	params.FilterExpression += ')';

	try {
		const users = await performScan(params, []);
		const currentTime = new Date().getTime();
		users.forEach((user) => {
			delete user.password;
			delete user.sessionExpires;
			delete user.sessionId;
			if (user.pending) {
				if (currentTime > user.secretExpires) {
					user.expired = 1;
				} else {
					const diff = Math.abs(user.secretExpires - currentTime);
					const date = new Date(diff);
					let hours = date.getUTCHours();
					let minutes = date.getUTCMinutes();
					hours = hours < 10 ? '0' + hours : hours;
					minutes = minutes < 10 ? '0' + minutes : minutes;
					user.pendingTime = hours + ':' + minutes;
				}
			}
		});
		return utils.configureResponse(200, { users });
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.createUser = async (event) => {
	const applicationNbr = 4;
	const body = JSON.parse(event.body);
	const user = body.user;
	const secret = uuid();
	const secretExpires = new Date().getTime() + 86400000;

	user.applicationNbr = applicationNbr;
	user.pending = 1;
	user.secret = secret;
	user.secretExpires = secretExpires;

	try {
		user.fleets = docClient.createSet(user.fleets);

		// create user and send email

		const params = {
			TableName: 'userPermissions',
			Item: user,
		};

		await docClient.put(params).promise();
		const mailOptions = formatMailOptions(user.userId, secret);
		await sendEmail(mailOptions);

		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.validateUser = async (event) => {
	const queryStringParams = event.queryStringParameters;
	const secret = queryStringParams.secret;

	const params = {
		TableName: 'userPermissions',
		ProjectionExpression: 'userId, secretExpires',
		ExpressionAttributeValues: {
			':s': secret,
		},
		IndexName: 'secret-index',
		FilterExpression: 'secret = :s',
	};

	try {
		const items = await performScan(params, []);
		if (items.length === 1) {
			const user = items[0];
			if (new Date().getTime() <= user.secretExpires) {
				return utils.configureResponse(200, { user });
			} else {
				return utils.configureResponse(403, {
					error: 'Secret Expired',
				});
			}
		} else {
			// return error : not found
			return utils.configureResponse(404, { error: 'Not Found.' });
		}
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.reinviteUser = async (event) => {
	const body = JSON.parse(event.body);
	const userId = body.userId;
	const applicationNbr = 4;

	const secret = uuid();
	const secretExpires = new Date().getTime() + 86400000;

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

		const mailOptions = formatMailOptions(userId, secret);
		await sendEmail(mailOptions);

		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.completeRegistration = async (event) => {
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
		UpdateExpression:
			'SET password = :p REMOVE secret, secretExpires, pending',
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

exports.editUser = async (event) => {
	const applicationNbr = 4;
	const body = JSON.parse(event.body);
	const user = body.user;

	let UpdateExpression = '';
	const ExpressionAttributeValues = {};
	const ExpressionAttributeNames = {};

	user.fleets = docClient.createSet(user.fleets);
	const keys = [
		'firstName',
		'fleets',
		'lastName',
		'allowEditReceipt',
		'allowEditVehicles',
		'allowAddVehicle',
		'allowFlagVehicles',
		'allowEditFleetGroup',
		'allowEditMeterRates',
		'allowEditFeesAndSpecials',
		'allowEditFeesAndSpecialsVehicleList',
		'allowAddUsers',
		'allowEditRYReceipt',
		'allowResetMeterStats',
		'allowEditPIMAdvertisement',
	];

	for (let i = 0; i < keys.length; i++) {
		let key = keys[i];
		if (user[key] != null) {
			if (UpdateExpression === '') {
				UpdateExpression = `SET #p${i} = :p${i}`;
			} else {
				UpdateExpression += `, #p${i} = :p${i}`;
			}
			ExpressionAttributeValues[`:p${i}`] = user[key];
			ExpressionAttributeNames[`#p${i}`] = key;
		}
	}

	const params = {
		TableName: 'userPermissions',
		Key: {
			userId: user.userId,
			applicationNbr,
		},
		UpdateExpression,
		ExpressionAttributeValues,
		ExpressionAttributeNames,
	};

	try {
		await docClient.update(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.deleteUser = async (event) => {
	const applicationNbr = 4;
	const body = JSON.parse(event.body);
	const userId = body.userId;

	const params = {
		TableName: 'userPermissions',
		Key: {
			applicationNbr,
			userId,
		},
	};

	try {
		await docClient.delete(params).promise();
		return utils.configureResponse(200, {});
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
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
		// send email
		await transporter.sendMail(mailOptions);
		return;
	} catch (err) {
		throw err;
	}
};

const formatMailOptions = (userId, secret) => {
	return {
		from: 'support@nts.taxi',
		subject: 'Fleet Management Portal User Activation',
		text:
			'A User Account has been created for you at the Fleet Management Portal.\n\n' +
			'To activate this account, click the link below. (Link good for 24 hours after this email was sent).\n\n' +
			`https://fleet.nts.taxi/complete-registration/?secret=${secret}`,
		html: `
        <p>A User Account has been created for you at the Fleet Management Portal.</p>
        
        <p>To activate this account, click the link below. (Link good for 24 hours after this email was sent).</p>
        
        <p><a href="https://fleet.nts.taxi/complete-registration/?secret=${secret}">https://fleet.nts.taxi/complete-registration/?secret=${secret}</a></p>`,
		to: userId,
	};
};

exports.getUserProfile = async (event) => {
	const applicationNbr = 4;
	const queryStringParams = event.queryStringParameters;
	const userId = queryStringParams.userId;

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
			delete user.password;
			delete user.applicationNbr;
			delete user.sessionExpires;

			return utils.configureResponse(200, { user });
		} else {
			return utils.configureResponse(404, { error: 'Not found.' });
		}
	} catch (err) {
		return utils.configureResponse(500, { error: err });
	}
};

exports.updateUserProfile = async (event) => {
	const body = JSON.parse(event.body);
	const userId = body.userId;

	try {
		if (body.currentPassword != null && body.password != null) {
			const currentPassword = body.currentPassword;
			const hashedPassword = await getCurrentPassword(userId);
			const hashedCurrentPassword = require('crypto')
				.createHash('sha1')
				.update(currentPassword)
				.digest('hex')
				.toUpperCase();
			if (hashedPassword !== hashedCurrentPassword) {
				return utils.configureResponse(422, {
					error: 'Passwords do not match.',
				});
			}
		}
		await updateUserData(body);
		return utils.configureResponse(200, {});
	} catch (err) {
		if (err === 'Not found.') {
			return utils.configureResponse(404, { error: err });
		}
		return utils.configureResponse(500, { error: err });
	}
};

const getCurrentPassword = async (userId) => {
	const applicationNbr = 4;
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
			const currentPassword = data.Item.password;
			return currentPassword;
		} else {
			throw 'Not found.';
		}
	} catch (err) {
		throw err;
	}
};

const updateUserData = async (body) => {
	const applicationNbr = 4;
	const userId = body.userId;

	let UpdateExpression = '';
	let ExpressionAttributeValues = {};

	if (body.firstName != null) {
		UpdateExpression = 'SET firstName = :f';
		ExpressionAttributeValues[':f'] = body.firstName;
	}

	if (body.lastName != null) {
		if (UpdateExpression === '') {
			UpdateExpression = 'SET lastName = :l';
		} else {
			UpdateExpression += ', lastName = :l';
		}
		ExpressionAttributeValues[':l'] = body.lastName;
	}

	if (body.password != null && body.currentPassword != null) {
		const hash = require('crypto')
			.createHash('sha1')
			.update(body.password)
			.digest('hex')
			.toUpperCase();
		if (UpdateExpression === '') {
			UpdateExpression = 'SET password = :p';
		} else {
			UpdateExpression += ', password = :p';
		}
		ExpressionAttributeValues[':p'] = hash;
	}

	try {
		const params = {
			TableName: 'userPermissions',
			Key: {
				userId,
				applicationNbr,
			},
			UpdateExpression,
			ExpressionAttributeValues,
		};

		await docClient.update(params).promise();
		return;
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
