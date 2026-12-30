const jwt = require('jsonwebtoken');
const Users = require('../models/users');

const authMiddleware = (req, res, next) => {
    const token = req.cookies.movie_db_nuxt_token;
    if(!token) return res.status(401).json({ message: 'Unauthorized' });

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ message: 'Unauthorized' });
    }
}

// To use after authMiddleware. The role is read from the database, not from the token,
// so that removing it takes effect immediately.
const requireAdmin = async (req, res, next) => {
    const user = await Users.findById(req.user._id);
    if(user?.role !== 'admin') return res.status(403).json({ message: 'Forbidden' });
    next();
}

module.exports = {
    authMiddleware,
    requireAdmin
}
