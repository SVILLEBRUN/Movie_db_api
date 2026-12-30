const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { startApi, cookieFrom } = require('./helpers')
const Users = require('../models/users')

const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }
const HOUR = 60 * 60

let api
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Users.deleteMany())

const cookieIssued = (secondsAgo) => {
	const iat = Math.floor(Date.now() / 1000) - secondsAgo
	return 'movie_db_nuxt_token=' + jwt.sign({ _id: '65f000000000000000000000', iat }, process.env.JWT_SECRET)
}

test('the session token expires after one hour', async () => {
	const res = await api.request('POST', '/auth/register', { body: USER })
	const { iat, exp } = jwt.decode(cookieFrom(res).split('=')[1])
	assert.equal(exp - iat, HOUR)
})

// Tokens issued before the expiry date was added have no exp field
test('check-auth refuses a token without expiry issued more than an hour ago', async () => {
	const res = await api.request('GET', '/auth/check-auth', { cookie: cookieIssued(HOUR + 60) })
	assert.equal(res.status, 401)
})

test('a protected route refuses a token without expiry issued more than an hour ago', async () => {
	const res = await api.request('POST', '/movies', { body: {}, cookie: cookieIssued(HOUR + 60) })
	assert.equal(res.status, 401)
})

test('check-auth accepts a recent token', async () => {
	const res = await api.request('GET', '/auth/check-auth', { cookie: cookieIssued(60) })
	assert.equal(res.status, 200)
})
