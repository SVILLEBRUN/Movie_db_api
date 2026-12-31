const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi } = require('./helpers')
const Movies = require('../models/movies')
const Users = require('../models/users')

const LOAD = '/config/load_movies_data_in_database'
const FIX = '/config/fix_data_in_db'
const POSTERS = 'https://www.themoviedb.org/t/p/w300_and_h450_bestv2'

const ENGLISH = { id: 530915, original_title: '1917', folder_name: '1917 (2019)', original_language: 'en', poster_url: 'old-1917' }
const ENGLISH_2 = { id: 429351, original_title: '12 Strong', folder_name: '12 Strong (2018)', original_language: 'en', poster_url: 'old-12-strong' }
const FRENCH = { id: 194, original_title: 'Amélie', folder_name: 'Amélie (2001)', original_language: 'fr', poster_url: 'old-amelie' }

let api
let admin
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(async () => {
	await Promise.all([Movies.deleteMany(), Users.deleteMany()])
	admin = await api.registerAs('admin')
})

const run = (path, cookie = admin) => api.request('GET', path, { cookie })
const posterOf = async ({ id }) => (await Movies.findOne({ id })).poster_url

// Plays TMDB: movies gives the answer for each identifier, and the other requests stay real
const playTmdb = (t, movies) => {
	const realFetch = fetch
	t.mock.method(globalThis, 'fetch', async (input, options) => {
		const url = new URL(input)
		if (url.host !== 'api.themoviedb.org') return realFetch(input, options)
		if (url.searchParams.get('api_key') !== 'test-tmdb-key') {
			return Response.json({ success: false, status_code: 7, status_message: 'Invalid API key' }, { status: 401 })
		}
		const answer = movies[url.pathname.match(/^\/3\/movie\/(\d+)$/)?.[1]]
		if (answer instanceof Error) throw answer
		return answer
			? Response.json(answer)
			: Response.json({ success: false, status_code: 34, status_message: 'Not found' }, { status: 404 })
	})
}

// The route may answer before its last write
const waitForPoster = async (movie, expected) => {
	const deadline = Date.now() + 2000
	while (await posterOf(movie) !== expected && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10))
	assert.equal(await posterOf(movie), expected)
}

test('the first load stores each movie of the file once', async () => {
	assert.equal((await run(LOAD)).status, 200)
	// The file has 804 entries, 13 of which repeat a movie
	assert.equal(await Movies.countDocuments(), 791)
	const movie = await Movies.findOne({ id: 429351 })
	assert.equal(movie.original_title, '12 Strong')
	assert.equal(movie.folder_name, '12 Strong (2018)')
	assert.equal(movie.release_date, '2018-01-18')
	assert.ok(movie.actors.length > 0)
	assert.ok(movie.genres.length > 0)
	assert.ok(movie.keywords.length > 0)
})

test('a second load adds nothing, restores the movies of the file and keeps the others', async () => {
	await run(LOAD)
	await Movies.updateOne({ id: 429351 }, { $set: { original_title: 'Changed' } })
	await Movies.create({ ...ENGLISH, id: 999999999 })
	assert.equal((await run(LOAD)).status, 200)
	assert.equal(await Movies.countDocuments(), 792)
	assert.equal((await Movies.findOne({ id: 429351 })).original_title, '12 Strong')
	assert.equal((await Movies.findOne({ id: 999999999 })).original_title, '1917')
})

test('the posters of the English movies come from TMDB, and a second run changes nothing', async (t) => {
	await Movies.create([ENGLISH, ENGLISH_2, FRENCH])
	playTmdb(t, {
		530915: { id: 530915, poster_path: '/new-1917.jpg' },
		429351: { id: 429351, poster_path: '/new-12-strong.jpg' },
		194: { id: 194, poster_path: '/new-amelie.jpg' }
	})
	for (let i = 0; i < 2; i++) {
		assert.equal((await run(FIX)).status, 200)
		await waitForPoster(ENGLISH, `${POSTERS}/new-1917.jpg`)
		await waitForPoster(ENGLISH_2, `${POSTERS}/new-12-strong.jpg`)
		assert.equal(await posterOf(FRENCH), 'old-amelie')
		assert.equal(await Movies.countDocuments(), 3)
	}
})

test('without an English movie, there is nothing to ask TMDB', async (t) => {
	await Movies.create(FRENCH)
	playTmdb(t, { 194: new Error('TMDB should not be asked') })
	assert.equal((await run(FIX)).status, 200)
	assert.equal(await posterOf(FRENCH), 'old-amelie')
})

for (const [name, answer] of [
	['does not know a movie', undefined],
	['cannot be reached', new TypeError('fetch failed')]
]) {
	test(`when TMDB ${name}, the route fails and no movie is changed`, async (t) => {
		await Movies.create([ENGLISH, ENGLISH_2])
		playTmdb(t, { 530915: { id: 530915, poster_path: '/new-1917.jpg' }, 429351: answer })
		assert.equal((await run(FIX)).status, 500)
		assert.equal(await posterOf(ENGLISH), 'old-1917')
		assert.equal(await posterOf(ENGLISH_2), 'old-12-strong')
	})
}

test('a movie without a poster on TMDB does not get a broken address', {
	todo: 'the missing poster_path is added to the address as the word "null"'
}, async (t) => {
	await Movies.create([ENGLISH, ENGLISH_2])
	playTmdb(t, { 530915: { id: 530915, poster_path: null }, 429351: { id: 429351, poster_path: '/new-12-strong.jpg' } })
	assert.equal((await run(FIX)).status, 200)
	await waitForPoster(ENGLISH_2, `${POSTERS}/new-12-strong.jpg`)
	assert.doesNotMatch(String(await posterOf(ENGLISH)), /null$/)
})

test('the route answers once the new posters are stored', {
	todo: 'the route does not wait for the write, so an error of the database is lost'
}, async (t) => {
	await Movies.create(ENGLISH)
	playTmdb(t, { 530915: { id: 530915, poster_path: '/new-1917.jpg' } })
	// While the database is locked, it can be read but the write has to wait
	const database = Movies.db.getClient().db('admin')
	await database.command({ fsync: 1, lock: true })
	let locked = true
	const unlock = new Promise((resolve) => setTimeout(resolve, 300)).then(() => {
		locked = false
		return database.command({ fsyncUnlock: 1 })
	})
	try {
		assert.equal((await run(FIX)).status, 200)
		assert.equal(locked, false, 'answered before the write')
	} finally {
		await unlock
		await waitForPoster(ENGLISH, `${POSTERS}/new-1917.jpg`)
	}
})

test('someone who is not an admin does not change the movies already stored', async (t) => {
	await Movies.create([ENGLISH, { ...ENGLISH_2, original_title: 'Changed' }])
	playTmdb(t, { 530915: { id: 530915, poster_path: '/new-1917.jpg' }, 429351: { id: 429351, poster_path: '/new-12-strong.jpg' } })
	const user = await api.registerAs('user')
	for (const path of [LOAD, FIX]) {
		assert.equal((await run(path, '')).status, 401)
		assert.equal((await run(path, user)).status, 403)
	}
	assert.equal(await Movies.countDocuments(), 2)
	assert.equal(await posterOf(ENGLISH), 'old-1917')
	assert.equal((await Movies.findOne({ id: 429351 })).original_title, 'Changed')
})
