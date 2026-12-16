const {redisClient,isRedisConnected}=require('../config/redis');
function createStore(prefix){
  if(!redisClient && process.env.NODE_ENV!=='production')return undefined;
  return {
    init(options){this.windowMs=options.windowMs;},
    async increment(key){
      if(!redisClient || !isRedisConnected())throw Object.assign(new Error('Rate limit service is temporarily unavailable.'),{status:503});
      const result=await redisClient.eval("local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end;return {n,redis.call('PTTL',KEYS[1])}",1,prefix+key,this.windowMs);
      return {totalHits:Number(result[0]),resetTime:new Date(Date.now()+Number(result[1]))};
    },
    async decrement(key){await redisClient.decr(prefix+key);},
    async resetKey(key){await redisClient.del(prefix+key);}
  };
}
module.exports={createStore};
