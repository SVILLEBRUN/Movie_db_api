const express = require('express')
const cookieParser = require('cookie-parser')
const cors = require('cors');

const app = express()
// The API runs behind nginx and cloudflared, both on a private network: req.ip is then
// the address added by Cloudflare, not one that the visitor put in X-Forwarded-For.
app.set('trust proxy', 'loopback, linklocal, uniquelocal')
app.disable('x-powered-by')
// The API only answers JSON: the browser must not guess another type, nor run or load anything from an answer
app.use((req, res, next) => {
	res.set('X-Content-Type-Options', 'nosniff')
	res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
	next()
})
app.use(express.json())
app.use(cookieParser())

// Enable CORS
const corsOptions = {
	origin: ['http://localhost:3003', process.env.MDB_FRONTEND_URL], // Remplacez par l'URL de votre application front-end
	methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
	credentials: true, // Si vous gérez des cookies
};
app.use(cors(corsOptions));

// Routes
const moviesRouter = require('./routes/movies')
const configRouter = require('./routes/config')
const authRouter = require('./routes/auth')
app.use('/movie-db-app/api/movies', moviesRouter)
app.use('/movie-db-app/api/config', configRouter)
app.use('/movie-db-app/api/auth', authRouter)

module.exports = app
