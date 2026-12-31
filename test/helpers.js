// Dummy values, set before the app reads them
process.env.JWT_SECRET = 'test-secret'
process.env.GOOGLE_CLIENT_ID = 'test-google-client'
process.env.TMDB_API_KEY = 'test-tmdb-key'
process.env.MDB_FRONTEND_URL = 'https://front.example.com'

require('./network-guard')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const app = require('../app')

const BASE_PATH = '/movie-db-app/api'

// A new address each time, so that a test does not use up the rate limit of the others
let visitors = 0
const newVisitor = () => `203.0.113.${++visitors}`

// Starts the real app on a free port, on top of a temporary MongoDB
const startApi = async () => {
	const mongo = await MongoMemoryServer.create()
	await mongoose.connect(mongo.getUri())
	await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
	const server = await new Promise((resolve) => {
		const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
	})
	const baseUrl = `http://127.0.0.1:${server.address().port}${BASE_PATH}`

	// ip plays the visitor's address, as forwarded by the reverse proxy.
	// rawBody is sent as is, to play a client that sends broken JSON.
	const request = (method, path, { body, rawBody, cookie, ip, headers } = {}) => fetch(baseUrl + path, {
		method,
		headers: {
			'Content-Type': 'application/json',
			...(cookie && { Cookie: cookie }),
			...(ip && { 'X-Forwarded-For': ip }),
			...headers
		},
		body: rawBody ?? (body && JSON.stringify(body))
	})

	// Creates an account through the API and returns its session cookie
	const registerAs = async (role) => {
		const email = `${role}@example.com`
		const body = { email, password: 'a-long-password', first_name: 'Ada', last_name: 'L' }
		const res = await request('POST', '/auth/register', { body, ip: newVisitor() })
		if (res.status !== 201) throw new Error(`Registration failed: ${res.status}`)
		await mongoose.model('Users').updateOne({ email }, { $set: { role } })
		return cookieFrom(res)
	}

	const stop = async () => {
		await new Promise((resolve) => server.close(resolve))
		await mongoose.disconnect()
		await mongo.stop()
	}

	return { request, registerAs, stop }
}

const cookieFrom = (res) => res.headers.get('set-cookie').split(';')[0]

module.exports = { startApi, cookieFrom, newVisitor }
