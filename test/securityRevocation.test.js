const {test}=require('node:test');
const assert=require('node:assert/strict');
const jwt=require('jsonwebtoken');
const path=require('node:path');
process.env.JWT_SECRET='revocation-test-secret';
const inject=(file,exports)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports};};
let version=0,updates=0,rooms=[];
const Model={updateOne:async(filter,change)=>{assert.equal(filter._id,'account');if((filter.tokenVersion ?? 0)!==version)return {modifiedCount:0};version+=change.$inc.tokenVersion;updates++;return {modifiedCount:1};}};
inject('../src/models/Client/Client.model.js',Model);
inject('../src/socket/index.js',{getIO:()=>({in:room=>({disconnectSockets:force=>{assert.equal(force,true);rooms.push(room);}})})});
const {revokeSessions}=require('../src/services/authSession.service');
const {assertCurrentSession}=require('../src/services/sessionCookies.service');
const origin=require('../src/middlewares/workOrigin.middleware');
test('logout revokes the selected account version once and disconnects its distributed session room',async()=>{
 const token=jwt.sign({id:'account',role:'CLIENT',tokenVersion:0},process.env.JWT_SECRET,{expiresIn:'7d'});
 const request={cookies:{justfai_client_token:token},headers:{}};
 await revokeSessions(request,'CLIENT');await revokeSessions(request,'CLIENT');
 assert.equal(updates,1);assert.equal(version,1);assert.deepEqual(rooms,['session:CLIENT:account','session:CLIENT:account']);
 assert.throws(()=>assertCurrentSession({tokenVersion:0},{tokenVersion:version}),error=>error.status===401);
 assert.doesNotThrow(()=>assertCurrentSession({tokenVersion:1},{tokenVersion:version}));
 assert.doesNotThrow(()=>assertCurrentSession({},{}));
});
test('mutation origin policy rejects untrusted origins and cross-site requests without an origin',()=>{
 for(const headers of [{origin:'https://untrusted.example'},{'sec-fetch-site':'cross-site'}]){
  const response={status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  origin({headers},response,()=>assert.fail('untrusted request passed'));assert.equal(response.code,403);
 }
 let passed=false;origin({headers:{origin:'http://localhost:3000'}},{},()=>passed=true);assert.equal(passed,true);
});
