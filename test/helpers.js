process.env.JWT_SECRET = 'test-secret'

const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const app = require('../app')

const BASE_PATH = '/movie-db-app/api'

// Starts the real app on a free port, on top of a temporary MongoDB
const startApi = async () => {
	const mongo = await MongoMemoryServer.create()
	await mongoose.connect(mongo.getUri())
	await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
	const server = await new Promise((resolve) => {
		const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
	})
	const baseUrl = `http://127.0.0.1:${server.address().port}${BASE_PATH}`

	// ip plays the visitor's address, as forwarded by the reverse proxy
	const request = (method, path, { body, cookie, ip } = {}) => fetch(baseUrl + path, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(cookie && { Cookie: cookie }),
			...(ip && { 'X-Forwarded-For': ip })
		},
		body: body && JSON.stringify(body)
	})

	const stop = async () => {
		await new Promise((resolve) => server.close(resolve))
		await mongoose.disconnect()
		await mongo.stop()
	}

	return { request, stop }
}

const cookieFrom = (res) => res.headers.get('set-cookie').split(';')[0]

module.exports = { startApi, cookieFrom }
