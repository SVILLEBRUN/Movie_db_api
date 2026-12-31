const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { startApi, cookieFrom, newVisitor } = require('./helpers')
const Users = require('../models/users')

const USER = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }

let api
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(() => Users.deleteMany())

const register = (extra) => api.request('POST', '/auth/register', { body: { ...USER, ...extra }, ip: newVisitor() })
const login = (extra) => api.request('POST', '/auth/login', { body: { email: USER.email, password: USER.password, ...extra }, ip: newVisitor() })
const checkAuth = (cookie) => api.request('GET', '/auth/check-auth', { cookie })

// { value, path, httponly, secure, samesite, 'max-age', expires } of the session cookie
const sessionCookie = (res) => {
	const [pair, ...attributes] = res.headers.get('set-cookie').split('; ')
	assert.match(pair, /^movie_db_nuxt_token=/)
	return Object.fromEntries([
		['value', pair.slice(pair.indexOf('=') + 1)],
		...attributes.map((attribute) => {
			const [name, value = true] = attribute.split('=')
			return [name.toLowerCase(), value]
		})
	])
}

const withNodeEnv = async (value, run) => {
	const previous = process.env.NODE_ENV
	process.env.NODE_ENV = value
	try {
		return await run()
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
}

test('a new account is logged in at once', async () => {
	const res = await register()
	assert.equal(res.status, 201)
	const session = await checkAuth(cookieFrom(res))
	assert.equal(session.status, 200)
	const { user } = await session.json()
	assert.equal(user.email, 'user@example.com')
	assert.equal(user.first_name, 'Ada')
	assert.equal(user.authMethod, 'local')
})

for (const email of ['user@example.com', ' USER@Example.com ']) {
	test(`registering "${email}" twice is refused and leaves the first account alone`, async () => {
		await register()
		const res = await register({ email, password: 'another-password', first_name: 'Eve' })
		assert.equal(res.status, 409)
		assert.equal(res.headers.get('set-cookie'), null)
		assert.equal(await Users.countDocuments(), 1)
		assert.equal((await Users.findOne()).first_name, 'Ada')
		assert.equal((await login()).status, 200)
		assert.equal((await login({ password: 'another-password' })).status, 401)
	})
}

for (const field of ['first_name', 'last_name']) {
	test(`an account without ${field} is refused`, async () => {
		const res = await register({ [field]: undefined })
		assert.ok(res.status >= 400, `status ${res.status}`)
		assert.equal(res.headers.get('set-cookie'), null)
		assert.equal(await Users.countDocuments(), 0)
	})
}

test('the password is not stored as is', async () => {
	await register()
	const stored = JSON.stringify(await Users.findOne().lean())
	assert.match(stored, /user@example\.com/)
	assert.doesNotMatch(stored, /a-long-password/)
})

test('no answer holds the password or its hash, not even inside the session token', async () => {
	const registered = await register()
	const { password: hash } = await Users.findOne().lean()
	const loggedIn = await login()
	const session = await checkAuth(cookieFrom(loggedIn))
	const texts = [
		await registered.text(),
		await loggedIn.text(),
		await session.text(),
		JSON.stringify(jwt.decode(sessionCookie(registered).value)),
		JSON.stringify(jwt.decode(sessionCookie(loggedIn).value))
	]
	for (const text of texts) {
		assert.match(text, /user@example\.com/)
		assert.ok(!text.includes(hash), text)
		assert.ok(!text.includes('a-long-password'), text)
	}
})

test('login accepts the email whatever its case', async () => {
	await register()
	assert.equal((await login({ email: 'User@EXAMPLE.com' })).status, 200)
})

for (const [name, credentials] of [
	['a wrong password', { password: 'wrong' }],
	['an unknown email', { email: 'nobody@example.com' }]
]) {
	test(`login refuses ${name}`, async () => {
		await register()
		const res = await login(credentials)
		assert.equal(res.status, 401)
		assert.equal(res.headers.get('set-cookie'), null)
	})
}

test('login records its date', async () => {
	await register()
	await Users.updateOne({}, { $set: { lastLogin: new Date('2020-01-01') } })
	const start = Date.now()
	await login()
	assert.ok((await Users.findOne()).lastLogin.getTime() >= start)
})

for (const [name, send] of [['registration', register], ['login', login]]) {
	test(`the session cookie of a ${name} is out of reach of scripts and of other sites`, async () => {
		if (send === login) await register()
		const cookie = sessionCookie(await withNodeEnv('production', send))
		assert.equal(cookie.httponly, true)
		assert.equal(cookie.secure, true)
		assert.equal(cookie.samesite, 'Strict')
		assert.equal(cookie['max-age'], '3600')
	})
}

// Development runs over plain HTTP, where a browser drops a Secure cookie
test('the session cookie also works without HTTPS outside production', async () => {
	const cookie = sessionCookie(await withNodeEnv('development', register))
	assert.equal(cookie.secure, undefined)
	assert.equal(cookie.httponly, true)
})

test('logout deletes the session cookie from the browser', async () => {
	const login = sessionCookie(await register())
	const res = await api.request('POST', '/auth/logout')
	assert.equal(res.status, 200)
	const cookie = sessionCookie(res)
	assert.equal(cookie.value, '')
	assert.ok(new Date(cookie.expires) < new Date(), cookie.expires)
	// On another path, the browser would keep the first cookie
	assert.equal(cookie.path, login.path)
})

test('check-auth refuses a visitor without a session', async () => {
	assert.equal((await checkAuth()).status, 401)
})

const payload = { _id: '65f000000000000000000000', email: USER.email }
for (const [name, token] of [
	['signed with another key', jwt.sign(payload, 'another-secret')],
	['without a signature', jwt.sign(payload, null, { algorithm: 'none' })],
	['past its expiry date', jwt.sign(payload, 'test-secret', { expiresIn: -60 })],
	['that is not one', 'abc']
]) {
	test(`a session token ${name} is refused`, async () => {
		const cookie = `movie_db_nuxt_token=${token}`
		assert.equal((await checkAuth(cookie)).status, 401)
		assert.equal((await api.request('POST', '/movies', { body: {}, cookie })).status, 401)
	})
}
