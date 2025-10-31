exports.ccsiConfig = {
	userName: process.env.userName,
	password: process.env.password,
	server: process.env.ccsiServer,
	options: {
		database: process.env.ccsiDatabase,
		encrypt: false,
	},
};

exports.bnlConfig = {
	userName: process.env.userName,
	password: process.env.password,
	server: process.env.bnlServer,
	options: {
		database: process.env.bnlDatabase,
		encrypt: false,
	},
};

exports.testFleets = [
	{ zoneId: 'ccsi', fleetId: 'A' },
	{ zoneId: 'ccsi', fleetId: 'B' },
	{ zoneId: 'bnl', fleetId: 'X' },
];