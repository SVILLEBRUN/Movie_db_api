const { MongoMemoryServer } = require('mongodb-memory-server-core')

// Runs once, before the test files. They start together: without this, they would all download
// MongoDB at the same time on a new machine, and fail on the lock of the download.
const globalSetup = async () => {
	const mongo = await MongoMemoryServer.create()
	await mongo.stop()
}

module.exports = { globalSetup }
