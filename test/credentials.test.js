const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi } = require('./helpers')
const Users = require('../models/users')

const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }

let api
let visitor = 0
const post = (path, body) => api.request('POST', path, { body, ip: `198.51.100.${++visitor}` })

before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Users.deleteMany())

for (const email of [{ $ne: null }, { $regex: '^user' }, ['user@example.com'], undefined]) {
	test(`login refuses ${JSON.stringify(email)} as an email`, async () => {
		await post('/auth/register', USER)
		const res = await post('/auth/login', { email, password: USER.password })
		assert.equal(res.status, 400)
		assert.equal(res.headers.get('set-cookie'), null)
	})
}

test('login refuses a password that is not a string', async () => {
	await post('/auth/register', USER)
	const res = await post('/auth/login', { email: USER.email, password: { $ne: null } })
	assert.equal(res.status, 400)
})

test('login refuses a request without a body', async () => {
	assert.equal((await post('/auth/login')).status, 400)
})

for (const field of ['email', 'password']) {
	test(`registration refuses an object as ${field}`, async () => {
		const res = await post('/auth/register', { ...USER, [field]: { $ne: null } })
		assert.equal(res.status, 400)
		assert.equal(await Users.countDocuments(), 0)
	})
}

test('login still accepts the right email and password', async () => {
	await post('/auth/register', USER)
	const res = await post('/auth/login', { email: USER.email, password: USER.password })
	assert.equal(res.status, 200)
})
