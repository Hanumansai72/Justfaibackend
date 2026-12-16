const bcrypt = require('bcryptjs');
const { createHash, randomBytes } = require('node:crypto');
const Client = require('../models/Client/login.model');
const User = require('../models/User.model').Schema;
const { FreelancerModel } = require('../models');
const { principal: adminPrincipal } = require('./adminPolicy.service');
const { MarketplaceSession } = require('../models/Marketplace.model');

const roles = new Set(['CLIENT', 'FREELANCER', 'ADMIN']);
const cookie = 'justfai_marketplace';
const lifetime = 8 * 60 * 60 * 1000;
const cookieOptions = () => ({
  path: '/api/marketplace', httpOnly: true, sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
});
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const dummyHash = '$2b$12$HEysJJZ51MmCTiiIKRQmOOchpYJIJSLeKHfxpuJSlPS/nkwsyirT2';

async function publicAccount(account) {
  const profile = account.role === 'FREELANCER' ? await FreelancerModel.findByUserId(String(account._id)) : null;
  return {
    id: String(account._id), role: account.role, email: account.email,
    name: account.fullName || profile?.displayName || account.adminUsername || account.email.split('@')[0],
  };
}

async function login(req, res) {
  const { role, identifier, password } = req.body || {};
  if (!roles.has(role) || typeof identifier !== 'string' || !identifier.trim() || identifier.length > 254 ||
      typeof password !== 'string' || !password || password.length > 256) {
    fail(400, 'Choose an account type and enter your JustfAI credentials.');
  }
  const email = identifier.trim().toLowerCase();
  const accounts = role === 'CLIENT' ? Client : User;
  const identity = role === 'ADMIN' ? { $or: [{ email }, { adminUsername: email }] } : { email };
  const account = await accounts.findOne({ ...identity, role });
  const valid = await bcrypt.compare(password, account?.password || account?.passwordHash || dummyHash);
  if (!valid || !account || account.status !== 'ACTIVE') fail(401, 'Invalid credentials or account unavailable.');
  const version = account.tokenVersion || 0;
  if (role === 'ADMIN') await adminPrincipal({ id: account.id, role, tokenVersion: version });
  const user = await publicAccount(account);
  const token = randomBytes(32).toString('hex');
  await MarketplaceSession.create({ _id: hash(token), accountId: account._id, role, tokenVersion: version, expiresAt: new Date(Date.now() + lifetime) });
  const previous = req.cookies?.[cookie];
  if (typeof previous === 'string' && /^[a-f0-9]{64}$/.test(previous)) {
    await MarketplaceSession.deleteOne({ _id: hash(previous) });
  }
  res.cookie(cookie, token, { ...cookieOptions(), maxAge: lifetime }).json({ user });
}

async function authenticate(req, res, next) {
  const token = req.cookies?.[cookie];
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(401, 'Sign in to JustfAI Marketplace.');
  const session = await MarketplaceSession.findOne({ _id: hash(token), expiresAt: { $gt: new Date() } }).lean();
  if (!session || !roles.has(session.role)) fail(401, 'Your Marketplace session has expired.');
  const accounts = session.role === 'CLIENT' ? Client : User;
  const account = await accounts.findById(session.accountId).select('email role status tokenVersion fullName adminUsername developmentAdmin');
  if (!account || account.role !== session.role || account.status !== 'ACTIVE' || (account.tokenVersion || 0) !== session.tokenVersion) {
    fail(401, 'Your Marketplace session is no longer valid.');
  }
  if (account.role === 'ADMIN') await adminPrincipal({ id: account.id, role: account.role, tokenVersion: session.tokenVersion });
  req.marketplace = { account, session };
  next();
}

async function session(req, res) {
  res.json({ user: await publicAccount(req.marketplace.account) });
}

async function logout(req, res) {
  const token = req.cookies?.[cookie];
  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    await MarketplaceSession.deleteOne({ _id: hash(token) });
  }
  res.clearCookie(cookie, cookieOptions()).json({ success: true });
}

module.exports = { login, authenticate, session, logout, publicAccount, fail };
