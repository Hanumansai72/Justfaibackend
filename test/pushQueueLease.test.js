const {test}=require('node:test');const assert=require('node:assert/strict');
const Notification=require('../src/models/Freelancer/Notification.model').Schema;
const Subscription=require('../src/models/PushSubscription.model');const webPush=require('web-push');
const service=require('../src/services/push.service');
test('push workers renew and finalize only their own lease, and stop delivery after lease loss',async()=>{
 process.env.VAPID_PUBLIC_KEY='test';process.env.VAPID_PRIVATE_KEY='test';process.env.VAPID_SUBJECT='https://example.test';
 const originals={claim:Notification.findOneAndUpdate,update:Notification.updateOne,subscriptions:Subscription.find,send:webPush.sendNotification};
 try{
  for(const loseLease of [false,true]){
   let claimed=false,lease,sent=0,renewed=0,finalized=0;
   const notification={_id:'notification',recipientUserId:'recipient',title:'Update',description:'Update',pushAttempts:1,createdAt:new Date(),pushDelivered:[],constructor:Notification};
   Notification.findOneAndUpdate=(query,change)=>({select:async()=>{if(claimed)return null;claimed=true;lease=change.$set.pushLease;assert.ok(lease);assert.ok(change.$set.pushNextAt>Date.now());return notification;}});
   Notification.updateOne=async(filter,change)=>{
    if(change.$addToSet)return {matchedCount:1};
    assert.equal(filter.pushLease,lease);
    if(change.$unset){finalized++;assert.equal(change.$set.pushState,loseLease ? 'pending' : 'sent');return {matchedCount:loseLease ? 0 : 1};}
    renewed++;return {matchedCount:loseLease ? 0 : 1};
   };
   Subscription.find=()=>({select:async()=>[{endpoint:'https://fcm.googleapis.com/test',keys:{},endpointHash:'hash',userId:'recipient'}]});
   webPush.sendNotification=async()=>{assert.ok(renewed>0);sent++;};
   await service.drainPushQueue();assert.equal(sent,loseLease ? 0 : 1);assert.equal(finalized,1);
  }
 }finally{Notification.findOneAndUpdate=originals.claim;Notification.updateOne=originals.update;Subscription.find=originals.subscriptions;webPush.sendNotification=originals.send;}
});
