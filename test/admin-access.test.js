const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi, cookieFrom } = require('./helpers')
const Movies = require('../models/movies')
const Users = require('../models/users')

const MOVIE = { id: 530915, original_title: '1917', folder_name: '1917 (2019)' }
const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }

let api
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Promise.all([Movies.deleteMany(), Users.deleteMany()]))

let visitor = 0
const registerUser = async (extra = {}) => {
	const res = await api.request('POST', '/auth/register', { body: { ...USER, ...extra }, ip: `198.51.100.${++visitor}` })
	assert.equal(res.status, 201)
	return cookieFrom(res)
}
const registerAdmin = async () => {
	const cookie = await registerUser()
	await Users.updateOne({ email: USER.email }, { $set: { role: 'admin' } }, { strict: false })
	return cookie
}

const PROTECTED = [
	['POST', '/movies', MOVIE],
	['GET', '/config/load_movies_data_in_database'],
	['GET', '/config/fix_data_in_db']
]

for (const [method, path, body] of PROTECTED) {
	test(`${method} ${path} refuses a visitor who is not logged in`, async () => {
		const res = await api.request(method, path, { body })
		assert.equal(res.status, 401)
		assert.equal(await Movies.countDocuments(), 0)
	})

	test(`${method} ${path} refuses a logged-in user who is not an admin`, async () => {
		const res = await api.request(method, path, { body, cookie: await registerUser() })
		assert.equal(res.status, 403)
		assert.equal(await Movies.countDocuments(), 0)
	})

	test(`${method} ${path} accepts an admin`, async () => {
		const res = await api.request(method, path, { body, cookie: await registerAdmin() })
		assert.ok(res.ok, `status ${res.status}`)
	})
}

test('registering with role "admin" does not make the user an admin', async () => {
	const cookie = await registerUser({ role: 'admin' })
	const res = await api.request('POST', '/movies', { body: MOVIE, cookie })
	assert.equal(res.status, 403)
})

test('an admin who was demoted is refused even with an older session', async () => {
	const cookie = await registerAdmin()
	await Users.updateOne({ email: USER.email }, { $set: { role: 'user' } }, { strict: false })
	const res = await api.request('POST', '/movies', { body: MOVIE, cookie })
	assert.equal(res.status, 403)
})

test('the session of a deleted user is refused', async () => {
	const cookie = await registerAdmin()
	await Users.deleteMany()
	const res = await api.request('POST', '/movies', { body: MOVIE, cookie })
	assert.equal(res.status, 403)
})

test('the movie list stays public', async () => {
	await Movies.create(MOVIE)
	const res = await api.request('GET', '/movies')
	assert.equal(res.status, 200)
	assert.equal((await res.json())[0].original_title, '1917')
})
