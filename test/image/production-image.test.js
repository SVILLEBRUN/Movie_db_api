const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')

// Starts the production image next to a temporary MongoDB. `pnpm test:image` builds the image first.
const IMAGE = 'movie-db-api:test'
const API = `movie-db-api-test-${process.pid}`
const MONGO = `${API}-mongo`

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

let baseUrl
const request = (method, path, body) => fetch(baseUrl + path, {
	method,
	headers: { 'Content-Type': 'application/json' },
	body
})

before(async () => {
	docker('network', 'create', API)
	docker('run', '--rm', '--detach', '--name', MONGO, '--network', API, '--tmpfs', '/data/db', 'mongo:8')
	// Without --rm, so that the logs remain if the server stops at once
	docker('run', '--detach', '--name', API, '--network', API, '--publish', '127.0.0.1::3000',
		'--env', `DATABASE_URL=mongodb://${MONGO}:27017/movies_test`,
		'--env', 'JWT_SECRET=test-secret',
		IMAGE)
	baseUrl = `http://${docker('port', API, '3000')}/movie-db-app/api`

	const deadline = Date.now() + 60_000
	while (!await request('GET', '/movies').then((res) => res.ok, () => false)) {
		const running = docker('inspect', '--format', '{{.State.Running}}', API) === 'true'
		if (!running || Date.now() > deadline) {
			const { stdout, stderr } = spawnSync('docker', ['logs', API], { encoding: 'utf8' })
			throw new Error(`The image does not answer:\n${stdout}${stderr}`)
		}
		await new Promise((resolve) => setTimeout(resolve, 500))
	}
})

after(() => {
	for (const args of [['rm', '--force', '--volumes', API, MONGO], ['network', 'rm', API]]) {
		try {
			docker(...args)
		} catch (err) {
			console.error(err.message)
		}
	}
})

test('the movie list answers from an empty database', async () => {
	const res = await request('GET', '/movies')
	assert.equal(res.status, 200)
	assert.deepEqual(await res.json(), [])
})

test('an account can be created, and its session cookie requires HTTPS', async () => {
	const user = { email: 'user@example.com', password: 'a-long-password', first_name: 'Ada', last_name: 'L' }
	const res = await request('POST', '/auth/register', JSON.stringify(user))
	assert.equal(res.status, 201)
	assert.match(res.headers.get('set-cookie'), /; Secure/)
})

test('a visitor cannot add a movie', async () => {
	const movie = { id: 530915, original_title: '1917', folder_name: '1917 (2019)' }
	assert.equal((await request('POST', '/movies', JSON.stringify(movie))).status, 401)
	assert.deepEqual(await (await request('GET', '/movies')).json(), [])
})

test('an error does not show the files of the server', async () => {
	const res = await request('POST', '/auth/login', '{')
	assert.equal(res.status, 400)
	assert.doesNotMatch(await res.text(), /node_modules/)
})

test('the server does not run as root', () => {
	assert.notEqual(docker('exec', API, 'id', '-u'), '0')
})

// The image is public, and the tests describe the known failures
test('the image holds neither the tests nor the tools of the developer', () => {
	const files = docker('exec', API, 'ls', '-A', '/app').split('\n')
	assert.ok(files.includes('server.js'))
	const unwanted = ['test', 'CLAUDE.md', 'Dockerfile', '.dockerignore', '.git', '.github', '.env']
	assert.deepEqual(files.filter((file) => unwanted.includes(file) || file.startsWith('CLAUDE-SECURITY')), [])

	const packages = docker('exec', API, 'ls', '/app/node_modules').split('\n')
	assert.ok(packages.includes('express'))
	assert.deepEqual(packages.filter((name) => /^(mongodb-memory-server|nodemon)/.test(name)), [])
})
