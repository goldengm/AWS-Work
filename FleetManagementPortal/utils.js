const AWS = require('aws-sdk');
AWS.config.update({region: 'us-east-2'});

exports.configureResponse = (statusCode, body) => {
    return {
        "statusCode": statusCode,
        "body": JSON.stringify(body),
        "isBase64Encoded": false,
        headers: {
            "Access-Control-Allow-Origin" : "*", // Required for CORS support to work
            "Access-Control-Allow-Credentials" : true // Required for cookies, authorization headers with HTTPS
          },
        
    };
};

exports.performScan = (params, items) => {
    return new Promise((resolve, reject) => {
        const docClient = new AWS.DynamoDB.DocumentClient();
        docClient.scan(params, (err, data) => {
            if (err) {
                reject(err);
            } else {
                data.Items.forEach(item => {
                    items.push(item);
                });
                if (data.LastEvaluatedKey) {
                    params.ExclusiveStartKey = data.LastEvaluatedKey;
                    resolve(this.performScan(params, items));
                } else {
                    resolve(items);
                }
                
            }
        })
    })
}

exports.performQuery = (params, items) => {
    return new Promise((resolve, reject) => {
        const docClient = new AWS.DynamoDB.DocumentClient();
        docClient.query(params, (err, data) => {
            if (err) {
                reject(err);
            } else {
                data.Items.forEach(item => {
                    items.push(item);
                });
                if (data.LastEvaluatedKey) {
                    params.ExclusiveStartKey = data.LastEvaluatedKey;
                    resolve(this.performQuery(params, items));
                } else {
                    resolve(items);
                }
                
            }
        })
    })
}