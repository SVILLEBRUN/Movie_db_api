const express = require('express');
const router = express.Router();
const userController = require('../controllers/users');
const { loginLimiter, registerLimiter } = require('../middlewares/rateLimit');
const { requireCredentials } = require('../middlewares/credentials');


router.post('/register', registerLimiter, requireCredentials, userController.createUser)
router.post('/google-register', registerLimiter, userController.googleRegister)

router.post('/login', loginLimiter, requireCredentials, userController.login)
router.post('/google-login', loginLimiter, userController.googleLogin)

router.get('/check-auth', userController.checkAuth)

router.post('/logout', userController.logout)

module.exports = router