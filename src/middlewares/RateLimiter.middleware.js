const ratelimiter = require("express-rate-limit");

module.exports = ratelimiter({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === "production" ? 500 : 5000,
    message: {
        message: "Maximum request limit reached. Please try again later."
    }
});