const {redisClient,isRedisConnected}=require('../config/redis');
const local=new Map();
async function consume(userId){
 const bucket=Math.floor(Date.now()/60000);let count;
 if(redisClient && isRedisConnected()){
  try{count=await redisClient.eval("local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],70) end;return n",1,'chat:rate:'+userId+':'+bucket);}catch{throw Object.assign(new Error('Chat is temporarily unavailable. Retry shortly.'),{status:503});}
 }else if(process.env.NODE_ENV==='production'){throw Object.assign(new Error('Chat is temporarily unavailable. Retry shortly.'),{status:503});}
 else{for(const [key,value] of local)if(value.bucket!==bucket)local.delete(key);const previous=local.get(userId);count=previous?.bucket===bucket ? previous.count+1 : 1;local.set(userId,{bucket,count});}
 if(count>30)throw Object.assign(new Error('Too many messages. Wait a minute before sending again.'),{status:429});
}
module.exports={consume};
