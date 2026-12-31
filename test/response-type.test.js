const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { startApi } = require('./helpers')

let api
before(async () => { api = await startApi() })
after(() => api.stop())

test('a movie id holding HTML is not answered as a web page', async () => {
	const id = '<script>alert(1)</script>'
	const res = await api.request('GET', `/movies/${encodeURIComponent(id)}`)
	assert.equal(res.status, 200)
	assert.match(res.headers.get('content-type'), /^application\/json/)
	assert.equal(await res.json(), id)
})

test('the browser may not run or load anything from an answer', async () => {
	const res = await api.request('GET', '/movies')
	assert.equal(res.status, 200)
	assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'")
})

test('the browser may not guess the type of an answer, nor learn what runs the server', async () => {
	const res = await api.request('GET', '/movies')
	assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
	assert.equal(res.headers.get('x-powered-by'), null)
})
