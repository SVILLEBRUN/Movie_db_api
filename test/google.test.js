const { test, mock, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { OAuth2Client } = require('google-auth-library')
const { startApi, cookieFrom, newVisitor } = require('./helpers')
const Users = require('../models/users')

const PROFILE = {
	iss: 'https://accounts.google.com',
	aud: 'test-google-client',
	sub: '110000000000000000001',
	email: 'ada@example.com',
	email_verified: true,
	name: 'Ada Lovelace',
	given_name: 'Ada',
	family_name: 'Lovelace',
	picture: 'https://lh3.googleusercontent.com/a/ada'
}

let api
let google
before(async () => {
	api = await startApi()
	// Google is the only part played here: it knows the tokens listed in google
	mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken, audience }) => {
		const payload = google[idToken]
		if (!payload) throw new Error('Invalid token signature')
		if (audience !== payload.aud) throw new Error('Wrong recipient, payload audience != requiredAudience')
		return { getPayload: () => payload }
	})
})
after(() => api.stop())
beforeEach(() => {
	google = { 'good-token': PROFILE }
	return Users.deleteMany()
})

const send = (path, token = 'good-token', ip = newVisitor()) => api.request('POST', path, { body: { token }, ip })
const register = (token, ip) => send('/auth/google-register', token, ip)
const login = (token) => send('/auth/google-login', token)
const assertNoSession = (res) => assert.equal(res.headers.get('set-cookie'), null)

test('google-register creates the account and logs it in', async () => {
	const res = await register()
	assert.equal(res.status, 201)
	const { user } = await res.json()
	assert.equal(user.email, 'ada@example.com')
	assert.equal(user.first_name, 'Ada')
	assert.equal(user.last_name, 'Lovelace')

	const [stored, ...others] = await Users.find()
	assert.equal(others.length, 0)
	assert.equal(stored.email, 'ada@example.com')
	assert.equal(stored.authMethod, 'google')
	assert.equal(stored.role, 'user')

	const session = await api.request('GET', '/auth/check-auth', { cookie: cookieFrom(res) })
	assert.equal(session.status, 200)
	assert.equal((await session.json()).user.email, 'ada@example.com')
})

test('google-login accepts a known account and records its date', async () => {
	await register()
	await Users.updateOne({}, { $set: { lastLogin: new Date('2020-01-01') } })
	const start = Date.now()
	const res = await login()
	assert.equal(res.status, 200)
	assert.equal((await res.json()).user.email, 'ada@example.com')
	const session = await api.request('GET', '/auth/check-auth', { cookie: cookieFrom(res) })
	assert.equal(session.status, 200)
	assert.ok((await Users.findOne()).lastLogin.getTime() >= start)
})

test('google-login refuses an unknown account and does not create it', async () => {
	const res = await login()
	assert.equal(res.status, 401)
	assertNoSession(res)
	assert.equal(await Users.countDocuments(), 0)
})

test('google-register refuses an account that already exists', async () => {
	await register()
	const res = await register()
	assert.equal(res.status, 409)
	assertNoSession(res)
	assert.equal(await Users.countDocuments(), 1)
})

test('Google does not open an account created with a password', async () => {
	const body = { email: PROFILE.email, password: 'a-long-password', first_name: 'Ada', last_name: 'L' }
	await api.request('POST', '/auth/register', { body, ip: newVisitor() })
	for (const [send, status] of [[register, 409], [login, 401]]) {
		const res = await send()
		assert.equal(res.status, status)
		assertNoSession(res)
	}
	assert.equal((await Users.findOne()).authMethod, 'local')
})

test('a password does not open an account created with Google', async () => {
	await register()
	const res = await api.request('POST', '/auth/login', { body: { email: PROFILE.email, password: '' }, ip: newVisitor() })
	assert.ok(res.status >= 400, `status ${res.status}`)
	assertNoSession(res)
})

for (const [name, token] of [
	['refused by Google', 'forged-token'],
	['issued for another app', 'other-app-token'],
	['missing', null]
]) {
	test(`a token ${name} neither creates nor opens an account`, async () => {
		google['other-app-token'] = { ...PROFILE, aud: 'another-app' }
		const registered = await register(token)
		assert.ok(registered.status >= 400, `status ${registered.status}`)
		assertNoSession(registered)
		assert.equal(await Users.countDocuments(), 0)

		await register()
		const loggedIn = await login(token)
		assert.ok(loggedIn.status >= 400, `status ${loggedIn.status}`)
		assertNoSession(loggedIn)
	})
}

for (const field of ['email', 'given_name', 'family_name']) {
	test(`a Google profile without ${field} neither creates nor opens an account`, async () => {
		google['incomplete-token'] = { ...PROFILE, [field]: undefined }
		const registered = await register('incomplete-token')
		assert.ok(registered.status >= 400, `status ${registered.status}`)
		assertNoSession(registered)
		assert.equal(await Users.countDocuments(), 0)

		await register()
		const loggedIn = await login('incomplete-token')
		assert.ok(loggedIn.status >= 400, `status ${loggedIn.status}`)
		assertNoSession(loggedIn)
	})
}

test('google-register is blocked after 10 attempts from the same address', async () => {
	const statuses = []
	for (let i = 0; i < 11; i++) {
		google[`token-${i}`] = { ...PROFILE, email: `user${i}@example.com` }
		statuses.push((await register(`token-${i}`, '198.51.100.1')).status)
	}
	assert.deepEqual(statuses, [...Array(10).fill(201), 429])
	assert.equal(await Users.countDocuments(), 10)
})
