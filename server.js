require('dotenv').config()
const mongoose = require('mongoose')
const app = require('./app')

// Database connection
mongoose.connect(process.env.DATABASE_URL)
const db = mongoose.connection
db.on('error', (error) => console.error(error))
db.once('open', () => console.log('Connected to Database'))

app.listen(3000, '0.0.0.0', () => console.log('Server Started on port 3000'))
