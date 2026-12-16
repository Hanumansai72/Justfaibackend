const {test}=require('node:test');const assert=require('node:assert/strict');const mongoose=require('mongoose');
const {Aggregator}=require('mingo');
const Project=require('../src/models/Client/Project.model');const Client=require('../src/models/Client/Client.model');
const Freelancer=require('../src/models/Freelancer/Freelancer.model').Schema;const Skill=require('../src/models/Freelancer/Skill.model').Schema;
const Application=require('../src/models/Client/application.model');
const redis=require('../src/config/redis');const cache=new Map();redis.getCache=async key=>cache.get(key);redis.setCache=async(key,value,ttl)=>{assert.equal(ttl,300);cache.set(key,value);};
const matching=require('../src/services/matching.service');
const oid=()=>new mongoose.Types.ObjectId();const clientId=oid(),freelancerId=oid(),projectId=oid(),historyId=oid();
const chain=rows=>({select(){return this;},lean:async()=>rows});
test('batch evidence uses real aggregation, verified reviews and input-revision cache invalidation',async()=>{
 const originals={pfind:Project.find,paggregate:Project.aggregate,ffind:Freelancer.find,faggregate:Freelancer.aggregate,skills:Skill.find,applications:Application.find};
 const now=new Date('2026-10-01'),project={_id:projectId,skills:['React'],category:'Web Development',Budget:100,currency:'INR'};
 const history={_id:historyId,clientId,hiredFreelancerId:freelancerId,category:'Web Development',skills:['React'],status:'COMPLETED',deletedAt:null,milestones:[{dueDate:now,submittedAt:new Date('2026-09-30'),releasedAt:now,submissionVersion:1}]};
 const freelancer={_id:freelancerId,skills:[{name:'React'}],portfolio:[],reviews:[{projectId:historyId,clientId,rating:5},{clientId,rating:1},{projectId:historyId,clientId:oid(),rating:1}]};
 let queries=0;
 try{
  Project.find=()=>{queries++;return chain([project]);};Freelancer.find=()=>{queries++;return chain([freelancer]);};Skill.find=()=>{queries++;return chain([{_id:oid(),name:'React'}]);};
  // Stable catalog IDs are part of the cache fingerprint.
  const catalog=[{_id:oid(),name:'React'}];Skill.find=()=>{queries++;return chain(catalog);};
  Project.aggregate=async pipeline=>{queries++;return new Aggregator(pipeline).run([history]);};
  Freelancer.aggregate=async pipeline=>{queries++;return new Aggregator(pipeline,{collectionResolver:name=>name===Project.collection.name ? [history] : []}).run([freelancer]);};
  const pairs=Array.from({length:20},()=>({projectId,freelancerId,application:{bidamount:100,currency:'INR'}}));
  const results=await matching.forPairs(pairs);assert.equal(queries,5);assert.equal(results.length,20);assert.equal(results[0].evidence.verifiedReviewCount,1);assert.equal(results[0].evidence.onTimeDeliveries,1);assert.equal(results[0].factors.skills,100);
  const previous=results[0],cacheSize=cache.size;const [cached]=await matching.forPairs([pairs[0]]);assert.deepEqual(cached,previous);assert.equal(cache.size,cacheSize);
  Application.find=filter=>{assert.equal(filter.$or.length,1);return chain([{projectId,freelancerId,bidamount:100,currency:'INR'}]);};
  const [recommendation]=await matching.forPairs([{projectId,freelancerId}]);assert.deepEqual(recommendation,previous);
  freelancer.skills=[];const [changed]=await matching.forPairs([pairs[0]]);assert.equal(changed.factors.skills,0);assert.ok(changed.score<previous.score);assert.equal(cache.size,cacheSize+1);
 }finally{Project.find=originals.pfind;Project.aggregate=originals.paggregate;Freelancer.find=originals.ffind;Freelancer.aggregate=originals.faggregate;Skill.find=originals.skills;Application.find=originals.applications;}
});

test('client project authorization and completed review ownership cannot be bypassed',async()=>{
 const controller=require('../src/controllers/Matching.controller');const originals={client:Client.findById,project:Project.findOne,update:Freelancer.findOneAndUpdate};
 const response=()=>({code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}});
 let status='COMPLETED',writes=0;
 try{
  Client.findById=async()=>({_id:clientId,status:'ACTIVE'});
  Project.findOne=async query=>String(query.clientId)===String(clientId) && String(query._id)===String(projectId) ? {_id:projectId,clientId,hiredFreelancerId:freelancerId,status} : null;
  await assert.rejects(controller.ownedProject({role:'CLIENT',id:clientId},oid()),error=>error.status===404);
  await assert.rejects(controller.ownedProject({role:'FREELANCER',id:clientId},projectId),error=>error.status===403);
  Freelancer.findOneAndUpdate=(filter,change)=>({select:async()=>{writes++;assert.equal(String(filter['reviews.projectId'].$ne),String(projectId));assert.equal(String(change.$push.reviews.clientId),String(clientId));return writes===1 ? {_id:freelancerId} : null;}});
  const request={user:{role:'CLIENT',id:clientId},params:{projectId:String(projectId)},body:{rating:5,comment:'Delivered',clientId:oid(),verified:true}};
  const first=response();await controller.review(request,first);assert.equal(first.code,201);
  const duplicate=response();await controller.review(request,duplicate);assert.equal(duplicate.code,409);
  status='IN_PROGRESS';const unfinished=response();await controller.review(request,unfinished);assert.equal(unfinished.code,409);assert.equal(writes,2);
  const invalid=response();await controller.review({...request,params:{projectId:'invalid'}},invalid);assert.equal(invalid.code,400);
 }finally{Client.findById=originals.client;Project.findOne=originals.project;Freelancer.findOneAndUpdate=originals.update;}
});

test('freelancers only obtain their own fit and cannot inspect hidden projects',async()=>{
 const controller=require('../src/controllers/Matching.controller'),workflow=require('../src/services/workWorkflow.service'),Application=require('../src/models/Client/application.model');
 const originals={actor:workflow.actor,project:Project.findOne,application:Application.findOne,match:matching.forPairs};
 const response=()=>({code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}});
 let hidden=false;
 try{
  workflow.actor=async()=>({freelancerId});Project.findOne=async()=>({_id:projectId,status:hidden ? 'DRAFT' : 'Active',hiredFreelancerId:null});
  Application.findOne=filter=>{assert.equal(String(filter.freelancerId),String(freelancerId));return chain(null);};
  matching.forPairs=async pairs=>{assert.equal(String(pairs[0].freelancerId),String(freelancerId));return [{score:75}];};
  const req={user:{role:'FREELANCER',id:oid()},params:{projectId:String(projectId)},query:{freelancerId:String(oid())}};
  const output=response();await controller.self(req,output);assert.equal(output.code,200);assert.equal(output.data.match.score,75);
  hidden=true;const denied=response();await controller.self(req,denied);assert.equal(denied.code,404);
  const wrongRole=response();await controller.self({...req,user:{role:'CLIENT'}},wrongRole);assert.equal(wrongRole.code,403);
 }finally{workflow.actor=originals.actor;Project.findOne=originals.project;Application.findOne=originals.application;matching.forPairs=originals.match;}
});

test('a client cannot rate their own work through a second portal account',async()=>{
 const controller=require('../src/controllers/Matching.controller'),User=require('../src/models/User.model').Schema;
 const originals={client:Client.findById,project:Project.findOne,freelancer:Freelancer.findById,user:User.findById};
 const output={code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
 try{
  Client.findById=async()=>({_id:clientId,status:'ACTIVE',email:'same@example.test'});
  Project.findOne=async()=>({_id:projectId,clientId,hiredFreelancerId:freelancerId,status:'COMPLETED'});
  Freelancer.findById=()=>chain({userId:oid()});User.findById=()=>chain({email:'Same@example.test'});
  await controller.review({user:{role:'CLIENT',id:clientId},params:{projectId:String(projectId)},body:{rating:5}},output);
  assert.equal(output.code,403);assert.match(output.data.message,/own work/);
 }finally{Client.findById=originals.client;Project.findOne=originals.project;Freelancer.findById=originals.freelancer;User.findById=originals.user;}
});
