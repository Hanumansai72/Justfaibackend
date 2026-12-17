const {test}=require('node:test');const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');
test('Redis cache readiness, bounded requests, recovery retries and SCAN invalidation',async()=>{
 let client;const deleted=[];class Redis extends EventEmitter{constructor(options){super();this.options=options;client=this;}async scan(cursor){return cursor==='0' ? ['1',['tenant:a']] : ['0',['tenant:b']];}async del(...keys){deleted.push(...keys);}async ping(){return 'PONG';}}
 const module={exports:{}};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../src/config/redis.js'),'utf8'),{require:name=>{assert.equal(name,'ioredis');return Redis;},module,process:{env:{ENABLE_REDIS:'true'}},console:{log(){},warn(){}},Date,Math,setTimeout,clearTimeout});const cache=module.exports;
 assert.equal(cache.isRedisConnected(),false);client.emit('connect');const pending=cache.waitForRedis();assert.equal(cache.waitForRedis(),pending);const ping=cache.pingRedis();client.emit('ready');assert.equal(await pending,true);assert.equal(typeof await ping,'number');
 assert.equal(client.options.enableOfflineQueue,false);assert.equal(client.options.maxRetriesPerRequest,1);assert.equal(client.options.commandTimeout,3000);
 for(const retry of [1,10,100,1000])assert.ok(client.options.retryStrategy(retry)>0 && client.options.retryStrategy(retry)<10100);
 await cache.delPattern('tenant:*');assert.deepEqual(deleted,['tenant:a','tenant:b']);client.emit('close');assert.equal(cache.isRedisConnected(),false);client.emit('ready');assert.equal(cache.isRedisConnected(),true);
});
