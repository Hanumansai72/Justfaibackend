const {Server}=require('socket.io');
const Redis=require('ioredis');
const {createAdapter}=require('@socket.io/redis-adapter');
const {cookieNames,verifySessionToken}=require('../services/sessionCookies.service');
const {registerChat}=require('./chat.handlers');
let ioInstance=null;
function initSocket(httpServer){
 const cors=require('../config/cors');
 const io=new Server(httpServer,{cors:{...cors.options,credentials:true},allowRequest:(request,callback)=>callback(null,cors.allowedOrigin(request.headers.origin)),maxHttpBufferSize:32000,transports:['polling','websocket']});
 const {redisConfig}=require('../config/redis');
 if(redisConfig && (process.env.ENABLE_REDIS==='true' || process.env.REDIS_HOST || process.env.REDIS_URL)){
  // Pub/sub must queue subscriptions while reconnecting; cache commands remain bounded.
  const adapterConfig={...redisConfig,enableOfflineQueue:true,maxRetriesPerRequest:null,commandTimeout:undefined};
  const pub=process.env.REDIS_URL ? new Redis(process.env.REDIS_URL,adapterConfig) : new Redis(adapterConfig),sub=pub.duplicate();io.adapter(createAdapter(pub,sub));
  pub.on('error',()=>console.warn('Socket adapter unavailable; cross-instance chat requires Redis recovery.'));sub.on('error',()=>{});
  io.on('close',()=>{pub.disconnect();sub.disconnect();});
 }
 io.use(async(socket,next)=>{try{
  const role=String(socket.handshake.auth?.portal || '').toUpperCase();if(!['CLIENT','FREELANCER'].includes(role))throw Error('Portal selection required');
  const cookie=await import('cookie');
  const cookies=(cookie.parseCookie || cookie.parse)(socket.handshake.headers.cookie || '');
  const token=cookies[cookieNames(role).token] || socket.handshake.auth?.token;
  if(!token)throw Error('Authentication required');const decoded=verifySessionToken(token,role);
  await require('../services/workWorkflow.service').actor({id:String(decoded.id),role,tokenVersion:decoded.tokenVersion || 0});
  socket.data={tokenVersion:decoded.tokenVersion || 0,userId:String(decoded.id),role,name:decoded.fullName || decoded.displayName || decoded.name || 'Project participant',expiresAt:decoded.exp*1000};next();
 }catch{next(new Error('Authentication required. Please log in again.'));}});
 io.on('connection',socket=>{socket.join(`session:${socket.data.role}:${socket.data.userId}`);registerChat(io,socket);const remaining=socket.data.expiresAt-Date.now();const timer=setTimeout(()=>socket.disconnect(true),Math.max(1,remaining));timer.unref();socket.once('disconnect',()=>clearTimeout(timer));});
 ioInstance=io;return io;
}
module.exports={initSocket,getIO:()=>ioInstance};
