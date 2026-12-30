const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi } = require('./helpers')
const Users = require('../models/users')

const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }

let api
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Users.deleteMany())

const login = (ip, password = 'wrong') => api.request('POST', '/auth/login', { body: { email: USER.email, password }, ip })
const register = (ip, email) => api.request('POST', '/auth/register', { body: { ...USER, email }, ip })
const repeat = async (times, send) => {
	const statuses = []
	for (let i = 0; i < times; i++) statuses.push((await send(i)).status)
	return statuses
}

test('login is blocked after 10 failures from the same address', async () => {
	assert.deepEqual(await repeat(11, () => login('203.0.113.1')), [...Array(10).fill(401), 429])
})

test('a blocked address does not block the other visitors', async () => {
	await repeat(11, () => login('203.0.113.2'))
	assert.equal((await login('203.0.113.3')).status, 401)
})

test('adding a fake forwarded address does not escape the login limit', async () => {
	const statuses = await repeat(11, (i) => login(`192.0.2.${i + 1}, 203.0.113.4`))
	assert.equal(statuses.at(-1), 429)
})

test('successful logins do not count towards the limit', async () => {
	await register('203.0.113.5', USER.email)
	const statuses = await repeat(12, () => login('203.0.113.5', USER.password))
	assert.deepEqual(statuses, Array(12).fill(200))
})

test('Google login shares the limit of the password login', async () => {
	await repeat(10, () => login('203.0.113.6'))
	const res = await api.request('POST', '/auth/google-login', { body: { token: 'x' }, ip: '203.0.113.6' })
	assert.equal(res.status, 429)
})

test('registration is blocked after 10 accounts in an hour from the same address', async () => {
	const statuses = await repeat(11, (i) => register('203.0.113.7', `user${i}@example.com`))
	assert.deepEqual(statuses, [...Array(10).fill(201), 429])
	assert.equal(await Users.countDocuments(), 10)
})
