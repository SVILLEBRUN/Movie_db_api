const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi, newVisitor } = require('./helpers')
const Users = require('../models/users')

const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }

let api
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Users.deleteMany())

const register = (options) => api.request('POST', '/auth/register', { ip: newVisitor(), ...options })

for (const origin of ['https://front.example.com', 'http://localhost:3003']) {
	test(`the front end at ${origin} may read the answers with the session cookie`, async () => {
		const res = await api.request('GET', '/movies', { headers: { Origin: origin } })
		assert.equal(res.status, 200)
		assert.equal(res.headers.get('access-control-allow-origin'), origin)
		assert.equal(res.headers.get('access-control-allow-credentials'), 'true')
	})
}

// Without this header, the browser keeps the answer from the page
for (const origin of ['https://evil.example.org', 'https://front.example.com.evil.example.org', 'null']) {
	test(`a page at ${origin} may not read the answers`, async () => {
		const res = await api.request('GET', '/movies', { headers: { Origin: origin } })
		assert.equal(res.headers.get('access-control-allow-origin'), null)
	})

	test(`a page at ${origin} may not send JSON`, async () => {
		const res = await api.request('OPTIONS', '/movies', {
			headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
		})
		assert.equal(res.headers.get('access-control-allow-origin'), null)
	})
}

test('broken JSON is refused, and the API keeps answering', async () => {
	const res = await register({ rawBody: '{"first_name": "Ada"' })
	assert.equal(res.status, 400)
	assert.equal(await Users.countDocuments(), 0)
	assert.equal((await register({ body: USER })).status, 201)
})

test('a body of one megabyte is refused', async () => {
	const res = await register({ body: { ...USER, first_name: 'a'.repeat(1024 * 1024) } })
	assert.equal(res.status, 413)
	assert.equal(await Users.countDocuments(), 0)
})

test('an unknown address answers 404', async () => {
	assert.equal((await api.request('GET', '/unknown')).status, 404)
})
