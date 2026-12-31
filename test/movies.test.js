const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { startApi } = require('./helpers')
const Movies = require('../models/movies')
const Users = require('../models/users')

const MOVIE = {
	id: 530915,
	original_title: '1917',
	folder_name: '1917 (2019)',
	original_language: 'en',
	overview: 'Two soldiers must deliver a message.',
	belongs_to_collection: { id: 7, name: 'War films' },
	release_date: '2019-12-25',
	genres: [{ id: 10752, name: 'War' }],
	vote_average: 8,
	poster_url: 'https://www.themoviedb.org/t/p/w300_and_h450_bestv2/1917.jpg',
	actors: [{ id: 146750, name: 'George MacKay' }],
	keywords: [{ id: 2504, name: 'world war i' }]
}

let api
let admin
before(async () => { api = await startApi() })
after(() => api.stop())
beforeEach(async () => {
	await Promise.all([Movies.deleteMany(), Users.deleteMany()])
	admin = await api.registerAs('admin')
})

const create = (body) => api.request('POST', '/movies', { body, cookie: admin })
const list = async () => {
	const res = await api.request('GET', '/movies')
	assert.equal(res.status, 200)
	return res.json()
}

test('a created movie appears in the list with all its details', async () => {
	const res = await create(MOVIE)
	assert.equal(res.status, 201)
	assert.partialDeepStrictEqual(await res.json(), MOVIE)
	const movies = await list()
	assert.equal(movies.length, 1)
	assert.partialDeepStrictEqual(movies[0], MOVIE)
})

test('the identifier, the title and the folder are enough to create a movie', async () => {
	const { id, original_title, folder_name } = MOVIE
	assert.equal((await create({ id, original_title, folder_name })).status, 201)
	assert.equal((await list()).length, 1)
})

for (const [name, change] of [
	['without an identifier', { id: undefined }],
	['with an identifier that is not a number', { id: 'abc' }],
	['without a title', { original_title: undefined }],
	['without a folder', { folder_name: undefined }]
]) {
	test(`a movie ${name} is refused`, async () => {
		assert.equal((await create({ ...MOVIE, ...change })).status, 400)
		assert.equal(await Movies.countDocuments(), 0)
	})
}

test('a movie that already exists is refused and keeps its details', async () => {
	await create(MOVIE)
	const res = await create({ ...MOVIE, original_title: 'Another title' })
	assert.ok(res.status >= 400 && res.status < 500, `status ${res.status}`)
	const movies = await list()
	assert.equal(movies.length, 1)
	assert.equal(movies[0].original_title, '1917')
})

test('the list is empty when there is no movie', async () => {
	assert.deepEqual(await list(), [])
})

for (const [stored, listed] of [[20, 20], [21, 20]]) {
	test(`the list holds ${listed} movies out of ${stored}`, async () => {
		await Movies.insertMany(Array.from({ length: stored }, (_, i) => ({ ...MOVIE, id: i + 1 })))
		const ids = (await list()).map((movie) => movie.id)
		assert.equal(new Set(ids).size, listed)
	})
}
