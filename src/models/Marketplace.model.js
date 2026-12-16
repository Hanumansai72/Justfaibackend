const { Schema, model } = require('mongoose');

const session = new Schema({
  _id: String,
  accountId: { type: Schema.Types.ObjectId, required: true },
  role: { type: String, enum: ['CLIENT', 'FREELANCER', 'ADMIN'], required: true },
  tokenVersion: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
});
session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const details = new Schema({
  name: String, description: String, category: String, method: String, endpoint: String,
  integrations: String, schema: String, resources: String, pricing: String, price: String,
  annualPrice: String, limits: String, trial: Boolean, tested: Boolean, logo: String,
  screenshots: String, demo: String, env: String, apiConfig: String,
}, { _id: false });

const listing = new Schema({
  _id: String,
  creatorId: { type: Schema.Types.ObjectId, required: true },
  studio: { type: String, required: true },
  details: { type: details, required: true },
  published: { type: details, default: undefined },
  status: { type: String, enum: ['Draft', 'Pending review', 'Published', 'Rejected', 'Suspended'], required: true },
  note: String,
  reviewedBy: Schema.Types.ObjectId,
  revision: { type: Number, required: true },
}, { timestamps: true });
listing.index({ creatorId: 1, _id: 1 });
listing.index({ 'published.name': 1, status: 1 });

const subscription = new Schema({
  // The customer/listing key uses MongoDB's built-in unique _id index.
  _id: String,
  customerId: { type: Schema.Types.ObjectId, required: true },
  agentId: { type: String, required: true },
  agentName: { type: String, required: true },
  tier: { type: String, enum: ['Starter', 'Pro'], required: true },
  yearly: { type: Boolean, required: true },
  startedAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  trialEnds: Date,
  trialUsed: Boolean,
  status: { type: String, enum: ['Active', 'Canceled'], required: true },
  runLimit: { type: Number, required: true },
  active: Boolean,
  workspace: String,
  settings: String,
  permission: String,
  integrations: [String],
}, { timestamps: true });
subscription.index({ customerId: 1, _id: 1 });
subscription.index({ agentId: 1, endsAt: 1, _id: 1 });

module.exports = {
  MarketplaceSession: model('MarketplaceSession', session),
  MarketplaceListing: model('MarketplaceListing', listing),
  MarketplaceSubscription: model('MarketplaceSubscription', subscription),
};
