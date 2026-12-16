const express = require('express');
const rateLimit = require('express-rate-limit');
const Subscription = require('../models/PushSubscription.model');
const {configuration, endpointHash, validSubscription} = require('../services/push.service');
const {allowedOrigin} = require('../config/cors');
const router = express.Router();
router.get('/config', (req, res) => {
  const config = configuration();
  res.set('Cache-Control', 'no-store');
  return config ? res.json({publicKey: config.publicKey}) : res.status(503).json({message: 'Push notifications are not configured on the server.'});
});
router.use(rateLimit({windowMs: 300000, limit: 30}));
router.use((req, res, next) => {
  if (!req.headers.origin || !allowedOrigin(req.headers.origin) || !req.is('application/json'))
    return res.status(403).json({message: 'Notification settings must be changed from your portal.'});
  next();
});
router.post('/subscriptions', async (req, res, next) => {
  if (!configuration()) return res.status(503).json({message: 'Push notifications are not configured on the server.'});
  if (!validSubscription(req.body)) return res.status(400).json({message: 'Invalid browser push subscription.'});
  try {
    await Subscription.findOneAndUpdate({endpointHash: endpointHash(req.body.endpoint)}, {$set: {
      userId: req.user.id, role: req.user.role, endpoint: req.body.endpoint, keys: req.body.keys,
      origin: new URL(req.headers.origin).origin,
    }}, {upsert: true, runValidators: true});
    res.status(201).json({success: true});
  } catch (error) { next(error); }
});
router.delete('/subscriptions', async (req, res, next) => {
  if (typeof req.body.endpoint !== 'string') return res.status(400).json({message: 'Browser subscription required.'});
  try {
    await Subscription.deleteOne({endpointHash: endpointHash(req.body.endpoint), userId: req.user.id, role: req.user.role});
    res.json({success: true});
  } catch (error) { next(error); }
});
module.exports = router;
