// these will need to replaced with the real domains once testing is complete
//exports.ccsiDomain = 'http://test-wrsrvr.taxidispatchcenter.com';
exports.ccsiDomain = 'https://test.taxireservations.co';
// exports.ccsiDomain = 'http://wsrvr.taxidispatchcenter.com';
exports.bnlDomain = 'http://test-wrsrvr.taxidispatchcenter.com';

exports.MESSAGE_SYSTEM_ERROR = 'SYSTEM_ERROR';
exports.MESSAGE_TRIP_NOT_ASSIGNED = 'TRIP_NOT_ASSIGNED';
exports.MESSAGE_TRIP_ASSIGNED = 'TRIP_ASSIGNED';
exports.MESSAGE_MISSING_TRIP_NBR = 'MISSING_TRIP_NBR';
exports.MESSAGE_MISSING_ZONE_ID = 'MISSING_ZONE_ID';
exports.MESSAGE_INVALID_ZONE = 'INVALID_ZONE';


// message functions
exports.systemErrorMessage = (code) => {
    return `There was an internal system error. Please contact Support and mention Error Code ${code}.`
}; 

// prototype for a success response
exports.SuccessResponse = function(data, appMsg, userMsg) {
    this.error = false;
    this.data = data;
    this.messages = [
        { 
            appMessage: appMsg,
            userMessage: userMsg
        }
    ];
};

// prototype for the error response body
exports.ErrorResponse = function(err, errCode, appMsg, userMsg) {
    this.error = true;
    this.data = {
        errorCode: errCode
    };
    if (err && err.trim().length > 0) {
        this.data['error'] = err;
    }
    this.messages = [
        { 
            appMessage: appMsg,
            userMessage: userMsg
        }
    ];
}; 