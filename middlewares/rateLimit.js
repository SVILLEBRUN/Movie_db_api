const { rateLimit } = require('express-rate-limit');

const MINUTE = 60 * 1000;

const createLimiter = (options) => rateLimit({
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts, please try again later' },
    ...options
});

// Only failed logins count
const loginLimiter = createLimiter({ windowMs: 15 * MINUTE, skipSuccessfulRequests: true });

const registerLimiter = createLimiter({ windowMs: 60 * MINUTE });

module.exports = {
    loginLimiter,
    registerLimiter
}
