exports.config = {
	userName: process.env.username,
	password: process.env.password,
	server: process.env.ccsiServer,
	options: {
		database: process.env.ccsiDatabase,
		encrypt: false,
	}
};