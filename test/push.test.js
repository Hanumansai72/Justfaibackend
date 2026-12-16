const {test, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const webPush = require('web-push');
const Subscription = require('../src/models/PushSubscription.model');
const service = require('../src/services/push.service');
const crypto = require('node:crypto');
const keys = webPush.generateVAPIDKeys();
const subscription = {endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: {p256dh: keys.publicKey, auth: crypto.randomBytes(16).toString('base64url')}};
beforeEach(() => {process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey; process.env.VAPID_SUBJECT = 'https://example.com';});
test('accepts browser encryption keys and rejects unsafe push endpoints', () => {
  assert.equal(service.validSubscription(subscription), true);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x'])
    assert.equal(service.validSubscription({...subscription, endpoint}), false);
  assert.equal(service.validSubscription({...subscription, keys: {p256dh: 'broken', auth: 'broken'}}), false);
});
test('pushes encrypted payload to the recipient even without a connected frontend', async () => {
  let query, sent, recorded;
  Subscription.find = input => {query = input; return {select: async () => [{...subscription, _id: 'device', endpointHash: 'hash', userId: 'user'}]};};
  webPush.sendNotification = async (device, payload, options) => {sent = {device, payload: JSON.parse(payload), options};};
  const notification = {_id: 'notification', recipientUserId: 'user', recipientFreelancerId: 'freelancer', title: 'Accepted', description: 'Your application was accepted', pushDelivered: [], constructor: {updateOne: async (filter, update) => {recorded = update;}}};
  assert.equal(await service.deliver(notification), true);
  assert.equal(query.role, 'FREELANCER'); assert.deepEqual(query.userId.$in, ['user']);
  assert.equal(sent.payload.recipient, 'user'); assert.equal(sent.payload.url, '/notifications');
  assert.equal(sent.options.TTL, 86400); assert.equal(recorded.$addToSet.pushDelivered, 'hash:user');
});
test('removes expired endpoints and keeps transient failures for retry', async () => {
  let removed = 0;
  Subscription.find = () => ({select: async () => [{...subscription, _id: 'expired', endpointHash: 'a', userId: 'user'}, {...subscription, _id: 'retry', endpointHash: 'b', userId: 'user'}]});
  Subscription.deleteOne = async () => {removed++;};
  let attempt = 0;
  webPush.sendNotification = async () => {throw {statusCode: ++attempt === 1 ? 410 : 503};};
  assert.equal(await service.deliver({_id: 'n', recipientUserId: 'user', recipientClientId: 'user', title: 'New', description: 'Update'}), false);
  assert.equal(removed, 1);
});
test('retry skips devices that already received this notification', async () => {
  Subscription.find = () => ({select: async () => [{...subscription, endpointHash: 'done', userId: 'user'}]});
  webPush.sendNotification = async () => {assert.fail('Already delivered endpoint must not be sent twice');};
  assert.equal(await service.deliver({_id: 'n', recipientUserId: 'user', title: 'New', description: 'Update', pushDelivered: ['done:user']}), true);
});
