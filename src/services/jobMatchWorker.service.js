const {randomUUID}=require('node:crypto');
const mongoose=require('mongoose');
const Project=require('../models/Client/Project.model');
const Freelancer=require('../models/Freelancer/Freelancer.model').Schema;
const Notification=require('../models/Freelancer/Notification.model').Schema;
const matching=require('./matching.service');
async function drainJobMatches(){
  const lease=randomUUID(),now=new Date();
  const job=await Project.findOneAndUpdate({jobMatchState:'pending',jobMatchLeaseUntil:{$lte:now}},{$set:{jobMatchLease:lease,jobMatchLeaseUntil:new Date(Date.now()+600000)}},{new:true,sort:{createdAt:1},timestamps:false}).select('+jobMatchCursor +jobMatchLease title skills Budget currency clientId deletedAt status');
  if(!job)return;
  let session;
  try{
    // Scan bounded ID pages so canonical aliases are not excluded by a second,
    // raw-label matching formula. No score threshold penalizes cold starts.
    const records=await Freelancer.find(job.jobMatchCursor ? {_id:{$gt:job.jobMatchCursor}} : {}).select('_id userId').sort({_id:1}).limit(25).lean();
    const matches=await matching.forPairs(records.map(record=>({projectId:job._id,freelancerId:record._id})));
    const recipients=records.map((record,index)=>({...record,match:matches[index]})).filter(record=>record.userId && record.match?.matchedSkills?.length>0);
    session=await mongoose.startSession();
    await session.withTransaction(async()=>{
      const current=await Project.findOne({_id:job._id,jobMatchLease:lease}).session(session);
      if(!current)return;
      const eligible=!current.deletedAt && ['OPEN','Active'].includes(current.status) && !current.hiredFreelancerId;
      if(eligible && recipients.length){
        await Notification.bulkWrite(recipients.map(record=>({updateOne:{filter:{jobMatchKey:`${job._id}:${record._id}`},update:{$setOnInsert:{jobMatchKey:`${job._id}:${record._id}`,recipientUserId:record.userId,recipientFreelancerId:record._id,type:'job',title:`New Job Match: ${job.title}`,description:`A project matching your skills was posted. Budget: ${job.currency || 'INR'} ${job.Budget}.`,tag:'new',unread:true,pushState:'pending',pushNextAt:now,pushAttempts:0,pushDelivered:[],metadata:{projectId:job._id,clientId:job.clientId,currency:job.currency,budget:job.Budget,status:job.status,additionalData:{matchScore:record.match.score,matchConfidence:record.match.confidence,algorithmVersion:record.match.algorithmVersion}}}},upsert:true}})),{session,ordered:false});
      }
      await Project.updateOne({_id:job._id,jobMatchLease:lease},{$set:{jobMatchState:!eligible || records.length<25 ? 'complete' : 'pending',jobMatchLeaseUntil:new Date(0),...(records.length ? {jobMatchCursor:records.at(-1)._id} : {})},$unset:{jobMatchLease:1}},{session,timestamps:false});
    });
  }catch(error){
    await Project.updateOne({_id:job._id,jobMatchLease:lease},{$set:{jobMatchLeaseUntil:new Date(Date.now()+30000)},$unset:{jobMatchLease:1}},{timestamps:false}).catch(()=>{});
    throw error;
  }finally{if(session)await session.endSession();}
}
function startJobMatchWorker(){
  let running=false;
  const tick=async()=>{if(running)return;running=true;try{await drainJobMatches();}catch{console.warn('Job notification queue unavailable; retrying.');}finally{running=false;}};
  const timer=setInterval(tick,2000);timer.unref();tick();return timer;
}
module.exports={drainJobMatches,startJobMatchWorker};
