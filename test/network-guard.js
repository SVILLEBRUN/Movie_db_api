const net = require('node:net')
const { afterEach, after } = require('node:test')
const assert = require('node:assert/strict')

// Tests only talk to this machine: any other connection is cut, and fails the test that opened it,
// even when the app catches the error. Every client (fetch, https, the MongoDB driver) goes through
// Socket.connect.
const ALLOWED_HOSTS = [
	'localhost', '127.0.0.1', '::1',
	'fastdl.mongodb.org' // mongodb-memory-server downloads MongoDB from there the first time
]

let blocked = []
const takeBlockedHosts = () => {
	const hosts = blocked
	blocked = []
	return hosts
}

// The accepted forms are connect(options), connect(port, host) and connect(path).
// Node itself calls connect([options, callback]).
const hostOf = (args) => {
	const [target, host] = Array.isArray(args[0]) ? args[0] : args
	if (typeof target === 'object') return target.path ? 'localhost' : target.host ?? 'localhost'
	if (typeof target === 'string' && Number.isNaN(Number(target))) return 'localhost'
	return typeof host === 'string' ? host : 'localhost'
}

const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
	const host = hostOf(args)
	if (ALLOWED_HOSTS.includes(host)) return connect.apply(this, args)
	blocked.push(host)
	process.nextTick(() => this.destroy(new Error(`Connection to ${host} blocked by test/network-guard.js`)))
	return this
}

const failOnBlockedHosts = () => assert.deepEqual(takeBlockedHosts(), [], 'the test tried to reach the outside')
afterEach(failOnBlockedHosts)
after(failOnBlockedHosts)

module.exports = { takeBlockedHosts }
