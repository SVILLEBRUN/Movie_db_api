// An object would be read by MongoDB as a query operator, like { "$ne": null }
const requireCredentials = (req, res, next) => {
    const { email, password } = req.body ?? {};
    if(typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ message: 'Email and password are required' });
    }
    next();
}

module.exports = {
    requireCredentials
}
