const AWS = require('aws-sdk');
AWS.config.update({ region: 'us-east-2' });
const utils = require('./utils');

exports.handler = async (event) => {
	if (event.path === '/login') {
		return await require('./authentication').login(event);
	} else if (event.path === '/logout') {
		return await require('./authentication').logout(event);
	} else if (event.path === '/getSession') {
		return await require('./authentication').getSession(event);
	} else if (event.path === '/resetPasswordRequest') {
		return await require('./authentication').resetPasswordRequest(event);
	} else if (event.path === '/validateSecret') {
		return await require('./authentication').validateSecret(event);
	} else if (event.path === '/resetPassword') {
		return await require('./authentication').resetPassword(event);
	} else if (event.path === '/validateUser') {
		return await require('./users').validateUser(event);
	} else if (event.path === '/completeRegistration') {
		return await require('./users').completeRegistration(event);
	}

	// let expired;
	// try {
	// 	expired = await require('./authentication').verifyToken(event);
	// } catch (err) {
	// 	if (err === 'Unauthorized') {
	// 		return utils.configureResponse(403, { error: 'Unauthorized' });
	// 	} else {
	// 		return utils.configureResponse(500, { error: err });
	// 	}
	// }

	// if (expired) {
	// 	return utils.configureResponse(403, { error: 'Login expired.' });
	// }

	console.log('path: ', event.path);
	console.log('queryStringParameters: ', event.queryStringParameters);
	console.log('body: ', event.body);

	if (event.path === '/vehicle/generatePin') {
		return await require('./vehicle').generatePin(event);
	} else if (event.path === '/pim/generatePin') {
		return await require('./pim').generatePin(event);
	} else if (event.path === '/vehicle/generateFleetPin') {
		return await require('./vehicle').generateFleetPin(event);
	} else if (event.path === '/pim/generateFleetPin') {
		return await require('./pim').generateFleetPin(event);
	} else if (event.path === '/resetFleetPIN') {
		return await require('./fleets').resetFleetPIN(event);
	} else if (event.path === '/vehicle/unpairDevice') {
		return await require('./vehicle').unpairDevice(event);
	} else if (event.path === '/pim/unpairDevice') {
		return await require('./pim').unpairDevice(event);
	} else if (event.path === '/getVehicle') {
		return await require('./vehicle').getVehicle(event);
	} else if (event.path === '/getVehicles') {
		return await require('./vehicle').getVehicles(event);
	} else if (event.path === '/getDrivers') {
		return await require('./driver').getDrivers(event);
	} else if (event.path === '/uploadImage') {
		return await require('./driver').uploadImage(event);
	} else if (event.path === '/getFleetDriverTotals') {
		return await require('./driver').getFleetDriverTotals(event);
	} else if (event.path === '/getVehicleInfo') {
		return await require('./vehicle').getVehicleInfo(event);
	} else if (event.path === '/createVehicle') {
		return await require('./vehicle').createVehicle(event);
	} else if (event.path === '/deleteVehicle') {
		return await require('./vehicle').deleteVehicle(event);
	} else if (event.path === '/exportVehicleSettings') {
		return await require('./vehicle').exportVehicleSettings(event);
	} else if (event.path === '/exportAllFleetData') {
		return await require('./vehicle').exportAllFleetData(event);
	} else if (event.path === '/exportSurrenders') {
		return await require('./vehicle').exportSurrenders(event);
	} else if (event.path === '/getMeterRates') {
		return await require('./rate').getMeterRates(event);
	} else if (event.path === '/createMeterRate') {
		return await require('./rate').createMeterRate(event);
	} else if (event.path === '/createFeesAndSpecials') {
		return await require('./rate').createFeesAndSpecials(event);
	} else if (event.path === '/updateFeesAndSpecials') {
		return await require('./rate').updateFeesAndSpecials(event);
	} else if (event.path === '/deleteFeesAndSpecials') {
		return await require('./rate').deleteFeesAndSpecials(event);
	} else if (event.path === '/updateMeterRate') {
		return await require('./rate').updateMeterRate(event);
	} else if (event.path === '/deleteMeterRate') {
		return await require('./rate').deleteMeterRate(event);
	} else if (event.path === '/updateToll') {
		return await require('./rate').updateToll(event);
	} else if (event.path === '/updateUPExtendedTripTimeInc') {
		return await require('./rate').updateUPExtendedTripTimeInc(event);
	} else if (event.path === '/getFleetSettings') {
		return await require('./fleets').getFleetSettings(event);
	} else if (event.path === '/updateFleetSettings') {
		return await require('./fleets').updateFleetSettings(event);
	} else if (event.path === '/updateFleetSettingsPIM') {
		return await require('./fleets').updateFleetSettingsPIM(event);
	} else if (event.path === '/getFleetVehicleTotals') {
		return await require('./fleets').getFleetVehicleTotals(event);
	} else if (event.path === '/getFleetGroups') {
		return await require('./fleets').getFleetGroups(event);
	} else if (event.path === '/createFleetGroup') {
		return await require('./fleets').createFleetGroup(event);
	} else if (event.path === '/deleteFleetGroup') {
		return await require('./fleets').deleteFleetGroup(event);
	} else if (event.path === '/getFleetGroup') {
		return await require('./fleets').getFleetGroup(event);
	} else if (event.path === '/getAvailableVehicles') {
		return await require('./fleets').getAvailableVehicles(event);
	} else if (event.path === '/getFleetInfo') {
		return await require('./receipt').getFleetInfo(event);
	} else if (event.path === '/updateFleetInfo') {
		return await require('./receipt').updateFleetInfo(event);
	} else if (event.path === '/getSignedUrl') {
		return await require('./receipt').getSignedUrl(event);
	} else if (event.path === '/removeAdvertisement') {
		return await require('./receipt').removeAdvertisement(event);
	} else if (event.path === '/updateUserProfile') {
		return await require('./users').updateUserProfile(event);
	} else if (event.path === '/getUserProfile') {
		return await require('./users').getUserProfile(event);
	} else if (event.path === '/getUsers') {
		return await require('./users').getUsers(event);
	} else if (event.path === '/createUser') {
		return await require('./users').createUser(event);
	} else if (event.path === '/editUser') {
		return await require('./users').editUser(event);
	} else if (event.path === '/deleteUser') {
		return await require('./users').deleteUser(event);
	} else if (event.path === '/reinviteUser') {
		return await require('./users').reinviteUser(event);
	} else if (event.path === '/getRYReceipt') {
		return await require('./rideyellow-receipt').getRYReceipt(event);
	} else if (event.path === '/updateRYReceipt') {
		return await require('./rideyellow-receipt').updateRYReceipt(event);
	} else if (event.path === '/removeRYAdvertisement') {
		return await require('./rideyellow-receipt').removeRYAdvertisement(
			event
		);
	} else if (event.path === '/pim/getAdvertisement') {
		return await require('./advertisement').getAdvertisement(event);
	} else if (event.path === '/pim/getSignedUrl') {
		return await require('./advertisement').getSignedUrl(event);
	} else if (event.path === '/pim/updateFleetInfo') {
		return await require('./advertisement').updateFleetInfo(event);
	} else if (event.path === '/pim/removeAdvertisement') {
		return await require('./advertisement').removeAdvertisement(event);
	} else {
		return utils.configureResponse(404, { error: 'Path not found.' });
	}
};
