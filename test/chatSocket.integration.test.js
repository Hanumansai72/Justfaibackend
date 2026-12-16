const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const path=require('node:path');const {io:connect}=require('socket.io-client');
const inject=(file,exports)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports};};
const projectId='aaaaaaaaaaaaaaaaaaaaaaaa';let messages=[];
inject('../src/config/redis.js',{redisConfig:null});
inject('../src/services/sessionCookies.service.js',{cookieNames:role=>({token:role+'_token'}),verifySessionToken:(token,role)=>{if(token!==role)throw Error('Wrong session');return {id:role==='CLIENT'?'client':'freelancer',role,exp:Math.floor(Date.now()/1000)+60};}});
inject('../src/services/workWorkflow.service.js',{actor:async user=>user,context:async(user,id)=>{if(id!==projectId)throw Object.assign(Error('Forbidden project'),{status:403});return {person:user};}});
inject('../src/models/Chat/Message.model.js',{updateMany:async()=>{}});
inject('../src/services/chat.service.js',{send:async(user,id,body,files,delivered)=>{if(id!==projectId)throw Object.assign(Error('Forbidden'),{status:403});const previous=messages.find(m=>m.requestKey===body.requestKey);if(previous)return {created:false,message:previous};const message={_id:String(messages.length+1).padStart(24,'0'),projectId:id,senderId:user.id,content:body.content,status:delivered?'delivered':'sent',requestKey:body.requestKey};messages.push(message);return {created:true,message};},read:async(user,id,through)=>({projectId:id,readByUserId:user.id,through})});
const {initSocket}=require('../src/socket');
const event=(socket,name)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for '+name)),5000);socket.once(name,data=>{clearTimeout(timer);resolve(data);});if(name==='connect')socket.once('connect_error',error=>{clearTimeout(timer);reject(error);});});
const ack=(socket,name,payload)=>new Promise((resolve,reject)=>socket.timeout(5000).emit(name,payload,(error,response)=>error?reject(error):resolve(response)));
test('real sockets exchange messages, typing, receipts and presence with strict room access',async()=>{
 const server=http.createServer();const io=initSocket(server);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port;const clients=[];
 const client=role=>{const socket=connect(url,{transports:['websocket'],auth:{portal:role,token:role},reconnection:false});clients.push(socket);return socket;};
 try{
  const freelancer=client('FREELANCER'),owner=client('CLIENT');await Promise.all([event(freelancer,'connect'),event(owner,'connect')]);
  assert.match((await ack(freelancer,'join_project',{projectId:'bbbbbbbbbbbbbbbbbbbbbbbb'})).error,/Forbidden/);
  await ack(freelancer,'join_project',{projectId});assert.deepEqual((await ack(owner,'join_project',{projectId})).onlineUsers.sort(),['client','freelancer']);
  const received=event(owner,'message:new');const reply=await ack(freelancer,'send_message',{projectId,content:'Hello client',requestKey:'message_request_0001'});assert.equal(reply.success,true);assert.equal((await received).content,'Hello client');assert.equal(reply.message.status,'delivered');
  await ack(freelancer,'send_message',{projectId,content:'Hello client',requestKey:'message_request_0001'});assert.equal(messages.length,1);
  const typing=event(owner,'typing:start');freelancer.emit('typing:start',{projectId});assert.equal((await typing).userId,'freelancer');
  const read=event(freelancer,'messages:read');await ack(owner,'mark_read',{projectId,through:reply.message._id});assert.equal((await read).readByUserId,'client');
  const secondTab=client('CLIENT');await event(secondTab,'connect');await ack(secondTab,'join_project',{projectId});const present=event(freelancer,'presence:update');owner.disconnect();assert.ok((await present).onlineUsers.includes('client'));
  const absent=event(freelancer,'presence:update');secondTab.disconnect();assert.deepEqual((await absent).onlineUsers,['freelancer']);
  const rejected=connect(url,{transports:['websocket'],auth:{portal:'CLIENT',token:'FREELANCER'},reconnection:false});clients.push(rejected);assert.match((await event(rejected,'connect_error')).message,/Authentication/);
 }finally{clients.forEach(socket=>socket.disconnect());await new Promise(resolve=>io.close(resolve));}
});
