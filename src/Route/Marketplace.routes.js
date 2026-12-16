const router = require('express').Router();
const auth = require('../services/marketplaceAuth.service');
const service = require('../services/marketplace.service');
const authRate = require('../middlewares/authRate.middleware');
const apiRate = require('../middlewares/RateLimiter.middleware');

const wrap = handler => async (req, res, next) => {
  try { await handler(req, res, next); }
  catch (error) {
    if (error.status && error.status < 500) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};
const allow = (...roles) => wrap((req, res, next) => {
  if (!roles.includes(req.marketplace.account.role)) auth.fail(403, 'This account cannot perform this marketplace action.');
  next();
});

router.get('/catalog', apiRate, wrap(async (req, res) => res.json(await service.catalog(req.query.cursor))));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.post('/login', authRate, wrap(auth.login));
router.post('/logout', wrap(auth.logout));
router.use(apiRate, wrap(auth.authenticate));
router.get('/session', wrap(auth.session));
router.get('/listings', allow('FREELANCER', 'ADMIN'), wrap(async (req, res) => {
  res.json(await service.listings(req.marketplace.account, req.query.cursor));
}));
router.put('/listings/:id', allow('FREELANCER'), wrap(async (req, res) => {
  const account = await auth.publicAccount(req.marketplace.account);
  const listing = await service.saveListing({ _id: req.marketplace.account._id, name: account.name }, req.params.id, req.body);
  res.json({ listing });
}));
router.post('/listings/:id/review', allow('ADMIN'), wrap(async (req, res) => {
  res.json({ listing: await service.reviewListing(req.marketplace.account, req.params.id, req.body) });
}));
router.get('/subscriptions', allow('CLIENT', 'FREELANCER', 'ADMIN'), wrap(async (req, res) => {
  res.json(await service.subscriptions(req.marketplace.account, req.query.cursor));
}));
router.post('/subscriptions', allow('CLIENT'), wrap(async (req, res) => {
  res.json({ subscription: await service.subscribe(req.marketplace.account, req.body) });
}));
router.get('/subscriptions/:id/entitlement', allow('CLIENT'), wrap(async (req, res) => {
  res.json({ subscription: await service.entitlement(req.marketplace.account, req.params.id) });
}));
router.patch('/subscriptions/:id', allow('CLIENT'), wrap(async (req, res) => {
  res.json({ subscription: await service.updateSubscription(req.marketplace.account, req.params.id, req.body) });
}));

module.exports = router;
