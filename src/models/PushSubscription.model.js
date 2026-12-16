const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: {type: mongoose.Schema.Types.ObjectId, required: true, index: true},
  role: {type: String, enum: ['CLIENT', 'FREELANCER'], required: true},
  endpointHash: {type: String, required: true, unique: true},
  endpoint: {type: String, required: true, select: false},
  keys: {p256dh: String, auth: String},
  origin: {type: String, required: true},
}, {timestamps: true});
schema.index({userId: 1, role: 1});
module.exports = mongoose.models.PushSubscription || mongoose.model('PushSubscription', schema);
