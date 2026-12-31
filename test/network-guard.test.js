const { test } = require('node:test')
const assert = require('node:assert/strict')
const https = require('node:https')
const net = require('node:net')
const { once } = require('node:events')
const { takeBlockedHosts } = require('./network-guard')

// A new version of Node could open its connections another way: the guard would then let everything
// through without a word. The .invalid domain never exists.
const CLIENTS = {
	fetch: () => fetch('https://fetch.invalid/'),
	https: () => once(https.get('https://https.invalid/'), 'response'),
	socket: () => once(net.connect(443, 'socket.invalid'), 'connect')
}

for (const [name, connect] of Object.entries(CLIENTS)) {
	test(`a connection to the outside is cut and reported (${name})`, async () => {
		await assert.rejects(connect)
		assert.deepEqual(takeBlockedHosts(), [`${name}.invalid`])
	})
}
