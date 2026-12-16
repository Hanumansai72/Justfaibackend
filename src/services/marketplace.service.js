const { MarketplaceListing: Listing, MarketplaceSubscription: Subscription } = require('../models/Marketplace.model');
const { fail } = require('./marketplaceAuth.service');

const categories = ['AI Automation', 'Marketing', 'Sales', 'Customer Support', 'Software Development', 'Data Analytics', 'Business Intelligence', 'Content Creation', 'Productivity', 'Research', 'Finance'];
const methods = ['Docker image', 'GitHub repository', 'External API endpoint', 'Hosted agent service'];
const pricing = ['Free', 'Subscription', 'Usage based'];
const permissions = ['Read only', 'Read and draft', 'Run with user approval'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const publicScope = { published: { $exists: true }, status: { $ne: 'Suspended' } };
const day = 86_400_000;

function text(value, max, field, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, `Enter a valid ${field}.`);
  return value.trim();
}
function choice(value, options, field) {
  if (!options.includes(value)) fail(400, `Select a valid ${field}.`);
  return value;
}
function safeUrl(value, field) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) return url.href;
  } catch { /* Report invalid public URL below. */ }
  fail(400, `Enter an HTTPS ${field} without credentials, a query, or a fragment.`);
}
function price(value, field) {
  const amount = text(value, 9, field);
  if (amount && !/^\d{1,6}(\.\d{1,2})?$/.test(amount)) fail(400, `Enter a valid ${field}.`);
  return amount;
}
function validateDetails(input = {}, submit) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Enter listing details.');
  const result = {
    name: text(input.name, 60, 'agent name', submit),
    description: text(input.description, 400, 'description', submit),
    category: choice(input.category, categories, 'category'),
    method: choice(input.method, methods, 'deployment method'),
    endpoint: text(input.endpoint, 300, 'deployment reference', submit),
    integrations: text(input.integrations, 400, 'integration list'),
    schema: text(input.schema, 8000, 'input/output schema', submit),
    resources: text(input.resources, 500, 'execution requirements'),
    pricing: choice(input.pricing, pricing, 'pricing model'),
    price: price(input.price, 'price'),
    annualPrice: price(input.annualPrice, 'annual price'),
    limits: text(input.limits, 6, 'run limit'),
    trial: input.trial === true,
    logo: text(input.logo || undefined, 150, 'logo filename'),
    screenshots: text(input.screenshots || undefined, 800, 'screenshot names'),
    demo: text(input.demo, 300, 'demo URL'),
    env: text(input.env, 500, 'environment variable names'),
    apiConfig: text(input.apiConfig, 500, 'API configuration'),
    tested: submit,
  };
  if (result.demo) result.demo = safeUrl(result.demo, 'demo URL');
  if (result.endpoint) {
    if (result.method === 'Docker image') {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9/_:.-]*$/.test(result.endpoint)) fail(400, 'Enter a Docker image reference without credentials.');
    } else {
      result.endpoint = safeUrl(result.endpoint, 'deployment URL');
    }
  }
  if (result.env && !/^[A-Z_][A-Z0-9_]*(?:[\s,]+[A-Z_][A-Z0-9_]*)*$/.test(result.env)) fail(400, 'Enter environment variable names only.');
  if (submit) {
    let schema;
    try { schema = JSON.parse(result.schema); } catch { /* checked below */ }
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) fail(400, 'Enter a JSON object for the input/output schema.');
    if (!Number.isInteger(Number(result.limits)) || Number(result.limits) < 1 || Number(result.limits) > 100000) fail(400, 'Set a run limit between 1 and 100,000.');
    if (result.pricing !== 'Free' && !Number(result.price)) fail(400, 'Enter a positive price for paid listings.');
  }
  return result;
}
function listingDto(row) {
  return { ...row.details, id: row._id, note: row.note, status: row.status, revision: row.revision };
}
function agentDto(row) {
  const value = row.published;
  return {
    id: row._id, name: value.name, description: value.description, category: value.category, studio: row.studio,
    price: value.pricing === 'Subscription' ? Number(value.price) : 0,
    annualPrice: value.pricing === 'Subscription' && value.annualPrice ? Number(value.annualPrice) : undefined,
    usagePrice: value.pricing === 'Usage based' ? Number(value.price) : undefined,
    runLimit: Number(value.limits), trial: value.trial, rating: 0, reviews: 0, installs: 0,
    color: 'cyan', mode: value.category === 'Research' || value.category === 'Data Analytics' ? 'report' : value.category === 'Customer Support' ? 'chat' : 'workflow',
    integrations: integrationsFor(value), features: ['Customer-specific workspace', 'Preview execution history'],
  };
}
function integrationsFor(value) {
  return [...new Set((value.integrations || '').split(',').map(item => item.trim()).filter(Boolean))];
}
function subscriptionDto(row, listingAvailable) {
  const { _id, agentId, agentName, tier, yearly, startedAt, endsAt, trialEnds, status, active, workspace, settings, permission, integrations, runLimit } = row;
  return { id: _id, agentId, agentName, tier, yearly, startedAt: +startedAt, endsAt: +endsAt, trialEnds: trialEnds ? +trialEnds : undefined,
    status, active, workspace, settings, permission, integrations, runLimit, listingAvailable };
}
async function page(model, filter, cursor) {
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^[a-f0-9:-]{36,61}$/.test(cursor))) fail(400, 'Invalid page cursor.');
  const records = await model.find({ ...filter, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(51).lean();
  const rows = records.slice(0, 50);
  return { rows, nextCursor: records.length > 50 ? rows[49]._id : null };
}
async function catalog(cursor) {
  const { rows, nextCursor } = await page(Listing, publicScope, cursor);
  return { items: rows.map(agentDto), nextCursor };
}
async function listings(account, cursor) {
  const { rows, nextCursor } = await page(Listing, account.role === 'ADMIN' ? { status: { $ne: 'Draft' } } : { creatorId: account._id }, cursor);
  return { items: rows.map(listingDto), nextCursor };
}
async function saveListing(account, id, body) {
  if (!uuid.test(id)) fail(400, 'Invalid listing ID.');
  const { details, submit, revision } = body || {};
  if (typeof submit !== 'boolean' || !Number.isSafeInteger(revision) || revision < 0) fail(400, 'Invalid listing revision or action.');
  const input = validateDetails(details, submit);
  const status = submit ? 'Pending review' : 'Draft';
  const owner = { _id: id, creatorId: account._id };
  if (revision === 0) {
    try {
      const created = await Listing.create({ ...owner, studio: account.name, details: input, status, revision: 1 });
      return listingDto(created.toObject());
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  } else {
    const updated = await Listing.findOneAndUpdate(
      { ...owner, revision, status: { $nin: ['Pending review', 'Suspended'] } },
      { $set: { details: input, status }, $unset: { note: '' }, $inc: { revision: 1 } },
      { new: true },
    ).lean();
    if (updated) return listingDto(updated);
  }
  if (!(await Listing.exists(owner))) fail(404, 'Listing unavailable.');
  fail(409, 'This listing has changed. Reload it before saving again.');
}
async function reviewListing(account, id, body) {
  if (!uuid.test(id)) fail(404, 'Listing unavailable.');
  const { action, revision } = body || {};
  const actions = {
    approve: { from: 'Pending review', to: 'Published' }, reject: { from: 'Pending review', to: 'Rejected' },
    suspend: { from: 'Published', to: 'Suspended' }, restore: { from: 'Suspended', to: 'Published' },
  };
  if (!Object.hasOwn(actions, action) || !Number.isSafeInteger(revision)) fail(400, 'Invalid review action.');
  const note = text(body.note, 1000, 'review note', action === 'reject' || action === 'suspend');
  const { from, to } = actions[action];
  const scope = { _id: id, revision, status: from };
  const current = await Listing.findOne(scope).lean();
  if (!current) fail(409, 'This listing has changed. Reload it before reviewing again.');
  const set = { status: to, note, reviewedBy: account._id, ...(action === 'approve' ? { published: current.details } : {}) };
  const row = await Listing.findOneAndUpdate(scope, { $set: set, $inc: { revision: 1 } }, { new: true }).lean();
  if (!row) fail(409, 'This listing has changed. Reload it before reviewing again.');
  return listingDto(row);
}
async function subscriptions(account, cursor) {
  const filter = account.role === 'ADMIN' ? {} : { customerId: account._id };
  if (account.role === 'FREELANCER') {
    const ownIds = await Listing.distinct('_id', { creatorId: account._id });
    Object.assign(filter, { customerId: { $exists: true }, agentId: { $in: ownIds } });
  }
  const { rows, nextCursor } = await page(Subscription, filter, cursor);
  const available = new Set(await Listing.distinct('_id', { ...publicScope, _id: { $in: rows.map(row => row.agentId) } }));
  return { items: rows.map(row => {
    const item = subscriptionDto(row, available.has(row.agentId));
    if (account.role === 'CLIENT') return item;
    const { agentId, agentName, tier, startedAt, endsAt, status, listingAvailable } = item;
    return { id: row._id.split(':')[1] + '-' + +startedAt, agentId, agentName, tier, startedAt, endsAt, status, listingAvailable };
  }), nextCursor };
}
async function subscribe(account, body) {
  const { agentId, tier, yearly, trial } = body || {};
  if (typeof agentId !== 'string' || !uuid.test(agentId) || !['Starter', 'Pro'].includes(tier) ||
      typeof yearly !== 'boolean' || typeof trial !== 'boolean') fail(400, 'Invalid subscription selection.');
  const listing = await Listing.findOne({ _id: agentId, ...publicScope }).select('published').lean();
  if (!listing) fail(404, 'Listing unavailable.');
  const plan = listing.published;
  const key = `${account._id}:${agentId}`;
  const now = new Date();
  const current = await Subscription.findById(key).lean();
  if (current && current.endsAt > now) return subscriptionDto(current, true);
  if (trial && (!plan.trial || current?.trialUsed)) fail(409, 'A free trial is unavailable for this listing and account.');
  if (!trial && (plan.pricing !== 'Free' || tier !== 'Starter')) fail(409, 'Paid plans are unavailable until billing is connected.');
  const endsAt = new Date(+now + day * (trial ? 7 : yearly ? 365 : 30));
  const changes = {
    customerId: account._id, agentId, agentName: plan.name, tier, yearly, startedAt: now, endsAt,
    trialEnds: trial ? endsAt : null, trialUsed: trial || Boolean(current?.trialUsed), status: 'Active',
    runLimit: Number(plan.limits), active: false, workspace: '', settings: '', permission: 'Read only', integrations: [],
  };
  try {
    const row = await Subscription.findOneAndUpdate({ _id: key, endsAt: { $lte: now } }, { $set: changes }, { upsert: true, new: true }).lean();
    return subscriptionDto(row, true);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const row = await Subscription.findOne({ _id: key, endsAt: { $gt: now } }).lean();
    if (row) return subscriptionDto(row, true);
    fail(409, 'This subscription changed. Please reload and try again.');
  }
}
async function updateSubscription(account, id, body) {
  const scope = { _id: id, customerId: account._id };
  const current = await Subscription.findOne(scope).lean();
  if (!current) fail(404, 'Subscription unavailable.');
  if (body?.action === 'cancel') {
    const row = await Subscription.findOneAndUpdate({ ...scope, startedAt: current.startedAt }, { $set: { status: 'Canceled' } }, { new: true }).lean();
    if (!row) fail(409, 'This subscription has changed.');
    return subscriptionDto(row, Boolean(await Listing.exists({ _id: row.agentId, ...publicScope })));
  }
  if (body?.action !== 'configure') fail(400, 'Invalid subscription action.');
  const listing = await Listing.findOne({ _id: current.agentId, ...publicScope }).select('published').lean();
  if (!listing || current.endsAt <= new Date()) fail(409, 'This agent is unavailable or access has expired.');
  const { integrations } = body;
  const supported = integrationsFor(listing.published);
  if (!Array.isArray(integrations) || integrations.length > supported.length || !integrations.every(value => supported.includes(value))) fail(400, 'Choose supported integrations.');
  const fields = {
    workspace: text(body.workspace, 80, 'workspace name', true),
    settings: text(body.settings, 600, 'agent instructions'),
    permission: choice(body.permission, permissions, 'permission'),
    integrations: [...new Set(integrations)], active: true,
  };
  const row = await Subscription.findOneAndUpdate(
    { ...scope, startedAt: current.startedAt, endsAt: { $gt: new Date() } }, { $set: fields }, { new: true },
  ).lean();
  if (!row) fail(409, 'Access expired. Please reload this subscription.');
  return subscriptionDto(row, true);
}

async function entitlement(account, id) {
  const row = await Subscription.findOne({
    _id: id, customerId: account._id, active: true, endsAt: { $gt: new Date() },
  }).lean();
  if (!row || !(await Listing.exists({ _id: row.agentId, ...publicScope }))) {
    fail(404, 'This agent is unavailable or your access has expired.');
  }
  return subscriptionDto(row, true);
}

module.exports = { catalog, listings, saveListing, reviewListing, subscriptions, subscribe, updateSubscription, entitlement };
