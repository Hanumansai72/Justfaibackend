const Client = require("./login.model");

// Ensure static helpers exist
if (!Client.findByUserId) {
  Client.findByUserId = function (userId) {
    if (!userId) return null;
    return this.findById(userId);
  };
}

if (!Client.findByEmail) {
  Client.findByEmail = function (email) {
    if (!email) return null;
    return this.findOne({ email: email.trim().toLowerCase() });
  };
}

module.exports = Client;
