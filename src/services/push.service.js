const crypto = require('node:crypto');
const webPush = require('web-push');
const Subscription = require('../models/PushSubscription.model');
const endpointHash = endpoint => crypto.createHash('sha256').update(endpoint).digest('hex');
function configuration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject ? {publicKey, privateKey, subject} : null;
}
function validSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    const hosts = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) return false;
    if (!hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) return false;
    if (value.endpoint.length > 2048) return false;
    const key = value.keys?.p256dh, auth = value.keys?.auth;
    return /^[A-Za-z0-9_-]+={0,2}$/.test(key || '') && /^[A-Za-z0-9_-]+={0,2}$/.test(auth || '') &&
      Buffer.from(key, 'base64url').length === 65 && Buffer.from(key, 'base64url')[0] === 4 && Buffer.from(auth, 'base64url').length === 16;
  } catch { return false; }
}
async function deliver(notification, renew = async()=>{}) {
  const vapidDetails = configuration();
  if (!vapidDetails) throw new Error('Push delivery is not configured');
  const role = notification.recipientClientId ? 'CLIENT' : notification.recipientFreelancerId ? 'FREELANCER' : undefined;
  const recipients = [notification.recipientUserId, notification.recipientClientId].filter(Boolean);
  const subscriptions = await Subscription.find({userId: {$in: recipients}, ...(role ? {role} : {})}).select('+endpoint');
  let retry = false;
  for (const subscription of subscriptions) {
    await renew();
    const deliveryKey = `${subscription.endpointHash}:${subscription.userId}`;
    if ((notification.pushDelivered || []).includes(deliveryKey)) continue;
    const payload = JSON.stringify({id: String(notification._id), recipient: String(subscription.userId),
      title: String(notification.title).slice(0, 120), body: String(notification.description).slice(0, 500), url: '/notifications'});
    try {
      await webPush.sendNotification({endpoint: subscription.endpoint, keys: subscription.keys}, payload,
        {vapidDetails, TTL: 86400, urgency: 'normal', timeout: 10000});
      await notification.constructor.updateOne({_id: notification._id}, {$addToSet: {pushDelivered: deliveryKey}});
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) await Subscription.deleteOne({_id: subscription._id});
      else retry = true;
      // Never log capability URLs, encryption keys or notification content.
    }
  }
  return !retry;
}
async function drainPushQueue(notificationId) {
  if (!configuration()) return;
  const Notification = require('../models/Freelancer/Notification.model').Schema;
  for (let i = 0; i < 50; i++) {
    const now = new Date(),lease=crypto.randomUUID();
    const notification = await Notification.findOneAndUpdate({pushState: 'pending', pushNextAt: {$lte: now}, ...(notificationId ? {_id: notificationId} : {})},
      {$set: {pushNextAt: new Date(Date.now() + 10 * 60 * 1000),pushLease:lease}, $inc: {pushAttempts: 1}}, {new: true, sort: {createdAt: 1}}).select('+pushAttempts +pushDelivered');
    if (!notification) break;
    let complete = false;
    try { complete = await deliver(notification,async()=>{const result=await Notification.updateOne({_id:notification._id,pushLease:lease},{$set:{pushNextAt:new Date(Date.now()+10*60*1000)}});if(result.matchedCount===0)throw new Error('Push lease lost.');}); } catch { /* Retry on the next worker pass. */ }
    const exhausted = notification.pushAttempts >= 10 || Date.now() - notification.createdAt.getTime() > 86400000;
    await Notification.updateOne({_id: notification._id,pushLease:lease}, {$unset:{pushLease:1},$set: {
      pushState: complete ? 'sent' : exhausted ? 'failed' : 'pending',
      pushNextAt: new Date(Date.now() + Math.min(3600000, 15000 * 2 ** notification.pushAttempts)),
    }});
  }
}
function startPushWorker() {
  if (!configuration()) { console.warn('Background push disabled: configure VAPID keys and subject.'); return; }
  let running = false;
  const tick = async () => { if (running) return; running = true; try { await drainPushQueue(); } catch { console.warn('Push queue temporarily unavailable; will retry.'); } finally { running = false; } };
  const timer = setInterval(tick, 5000); timer.unref(); tick();
  return timer;
}
module.exports = {configuration, endpointHash, validSubscription, deliver, drainPushQueue, startPushWorker};
