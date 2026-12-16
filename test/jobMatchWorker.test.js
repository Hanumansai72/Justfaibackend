const {test}=require('node:test');
const assert=require('node:assert/strict');
const mongoose=require('mongoose');
const Project=require('../src/models/Client/Project.model');
const Freelancer=require('../src/models/Freelancer/Freelancer.model').Schema;
const Notification=require('../src/models/Freelancer/Notification.model').Schema;
const matching=require('../src/services/matching.service');
const {drainJobMatches}=require('../src/services/jobMatchWorker.service');

test('the real project schema persists private fanout state and indexes pending claims',()=>{
  const project=new Project({title:'Job',description:'Description',clientId:new mongoose.Types.ObjectId(),jobMatchState:'pending'});
  assert.equal(project.jobMatchState,'pending');
  assert.equal(project.jobMatchLeaseUntil.getTime(),0);
  for(const field of ['jobMatchState','jobMatchCursor','jobMatchLeaseUntil','jobMatchLease'])assert.equal(Project.schema.path(field).options.select,false);
  assert.ok(Project.schema.indexes().some(([key])=>key.jobMatchState===1 && key.jobMatchLeaseUntil===1));
});

test('job matches page through a durable cursor, use stable keys and preserve business timestamps',async()=>{
  const original={claim:Project.findOneAndUpdate,find:Project.findOne,update:Project.updateOne,freelancers:Freelancer.find,bulk:Notification.bulkWrite,session:mongoose.startSession,match:matching.forPairs};
  let cursor,lease,state='pending',ended=0,fail=false;
  const notifications=new Set();
  const records=Array.from({length:26},(_,i)=>({_id:String(i+1).padStart(24,'0'),userId:`user-${i}`}));
  const job={_id:'project',title:'React project',skills:['React'],Budget:100,currency:'USD',status:'Active'};
  try{
    matching.forPairs=async pairs=>{assert.ok(pairs.length<=25);return pairs.map((pair,index)=>({score:75,confidence:'limited',algorithmVersion:'project-fit-v1',matchedSkills:index===0 ? [] : ['React']}));};
    Project.findOneAndUpdate=(filter,change,options)=>({select:async()=>{
      assert.equal(filter.jobMatchState,'pending');assert.equal(options.timestamps,false);
      if(state!=='pending')return null;
      lease=change.$set.jobMatchLease;return {...job,jobMatchCursor:cursor};
    }});
    Project.findOne=filter=>({session:async()=>{assert.equal(filter.jobMatchLease,lease);return job;}});
    Freelancer.find=filter=>({select:()=>({sort:()=>({limit:limit=>({lean:async()=>{
      assert.equal(limit,25);assert.equal(filter['skills.name'],undefined);
      return records.filter(row=>!filter._id || row._id>filter._id.$gt).slice(0,limit);
    }})})})});
    Notification.bulkWrite=async(operations,{session})=>{
      assert.ok(session);if(fail)throw new Error('temporary failure');
      for(const {updateOne:op} of operations){assert.equal(op.upsert,true);assert.equal(op.update.$setOnInsert.pushState,'pending');assert.equal(op.update.$setOnInsert.metadata.currency,'USD');assert.equal(op.update.$setOnInsert.metadata.additionalData.matchScore,75);notifications.add(op.filter.jobMatchKey);}
    };
    Project.updateOne=async(filter,change,options)=>{
      assert.equal(filter.jobMatchLease,lease);assert.equal(options.timestamps,false);
      if(change.$set.jobMatchState){state=change.$set.jobMatchState;cursor=change.$set.jobMatchCursor;}
    };
    mongoose.startSession=async()=>({withTransaction:async callback=>callback(),endSession:async()=>{ended++;}});
    fail=true;await assert.rejects(drainJobMatches(),/temporary failure/);assert.equal(cursor,undefined);assert.equal(state,'pending');
    fail=false;await drainJobMatches();assert.equal(notifications.size,24);assert.equal(state,'pending');
    // Simulate replay after a crash: upserts retain one notification per recipient.
    cursor=undefined;await drainJobMatches();assert.equal(notifications.size,24);
    await drainJobMatches();assert.equal(notifications.size,24);assert.equal(state,'complete');assert.equal(ended,4);
    await drainJobMatches();assert.equal(ended,4);
  }finally{
    Project.findOneAndUpdate=original.claim;Project.findOne=original.find;Project.updateOne=original.update;
    Freelancer.find=original.freelancers;Notification.bulkWrite=original.bulk;mongoose.startSession=original.session;matching.forPairs=original.match;
  }
});
