const mongoose=require('mongoose');
const {createHash}=require('node:crypto');
const Project=require('../models/Client/Project.model');
const Freelancer=require('../models/Freelancer/Freelancer.model').Schema;
const Skill=require('../models/Freelancer/Skill.model').Schema;
const Application=require('../models/Client/application.model');
const {getCache,setCache}=require('../config/redis');
const algorithm=require('./matchingAlgorithm.service');
const config=require('../config/matching');
const id=value=>String(value?._id || value);
const oid=value=>new mongoose.Types.ObjectId(id(value));
async function forPairs(pairs){
 if(!pairs.length)return [];
 if(pairs.length>50)throw new Error('Match batch exceeds page limit');
 const started=Date.now(),freelancerIds=[...new Set(pairs.map(pair=>id(pair.freelancerId)))].filter(value=>mongoose.Types.ObjectId.isValid(value)).map(oid);
 const projectIds=[...new Set(pairs.map(pair=>id(pair.projectId)))].filter(value=>mongoose.Types.ObjectId.isValid(value)).map(oid);
 const missingProposals=pairs.filter(pair=>pair.application===undefined && mongoose.Types.ObjectId.isValid(id(pair.projectId)) && mongoose.Types.ObjectId.isValid(id(pair.freelancerId)));
 const [projects,freelancers,history,reviews,applications]=await Promise.all([
  Project.find({_id:{$in:projectIds},deletedAt:null}).select('_id skills skillRequirements category Budget currency updatedAt').lean(),
  Freelancer.find({_id:{$in:freelancerIds}}).select('_id skills portfolio.tags portfolio.projectUrl portfolio.githubUrl updatedAt').lean(),
  Project.aggregate([{$match:{hiredFreelancerId:{$in:freelancerIds},deletedAt:null}},{$project:{hiredFreelancerId:1,category:1,skills:1,completed:{$cond:[{$eq:['$status','COMPLETED']},1,0]},milestones:1}},
   {$set:{eligible:{$filter:{input:{$ifNull:['$milestones',[]]},as:'m',cond:{$and:[{$ne:[{$ifNull:['$$m.releasedAt',null]},null]},{$ne:[{$ifNull:['$$m.dueDate',null]},null]},{$ne:[{$ifNull:['$$m.submittedAt',null]},null]},{$lte:[{$ifNull:['$$m.submissionVersion',0]},1]}]}}}}},
   {$group:{_id:{freelancer:'$hiredFreelancerId',category:'$category',skills:'$skills'},completed:{$sum:'$completed'},eligible:{$sum:{$size:'$eligible'}},onTime:{$sum:{$size:{$filter:{input:'$eligible',as:'m',cond:{$lte:['$$m.submittedAt','$$m.dueDate']}}}}},latest:{$max:{$max:'$milestones.releasedAt'}}}},{$project:{_id:0,freelancerId:'$_id.freelancer',category:'$_id.category',skills:'$_id.skills',completed:1,eligible:1,onTime:1,latest:1}}]),
  Freelancer.aggregate([{$match:{_id:{$in:freelancerIds}}},{$unwind:'$reviews'},{$match:{'reviews.projectId':{$exists:true},'reviews.rating':{$gte:1,$lte:5}}},{$lookup:{from:Project.collection.name,localField:'reviews.projectId',foreignField:'_id',as:'reviewProject'}},{$unwind:'$reviewProject'},{$match:{$expr:{$and:[{$eq:['$reviewProject.hiredFreelancerId','$_id']},{$eq:['$reviewProject.clientId','$reviews.clientId']},{$eq:['$reviewProject.status','COMPLETED']},{$eq:[{$ifNull:['$reviewProject.deletedAt',null]},null]}]}}},{$group:{_id:{freelancer:'$_id',project:'$reviews.projectId'},rating:{$first:'$reviews.rating'}}},{$group:{_id:'$_id.freelancer',reviewCount:{$sum:1},averageRating:{$avg:'$rating'}}}]),
  missingProposals.length ? Application.find({$or:missingProposals.map(pair=>({projectId:oid(pair.projectId),freelancerId:oid(pair.freelancerId)}))}).select('projectId freelancerId bidamount currency').lean() : []
 ]);
 const names=[...new Set([...projects.flatMap(project=>project.skills || []),...freelancers.flatMap(freelancer=>(freelancer.skills || []).map(skill=>skill?.name)),...history.flatMap(row=>row.skills || []),...freelancers.flatMap(freelancer=>(freelancer.portfolio || []).flatMap(item=>item?.tags || []))].filter(value=>typeof value==='string'))];
 const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const catalog=names.length ? await Skill.find({$or:[{name:{$in:names.map(name=>new RegExp('^'+escape(name)+'$','i'))}},{aliases:{$in:names.map(algorithm.normalize)}}]}).select('_id name aliases').lean() : [];
 const projectMap=new Map(projects.map(project=>[id(project),project])),freelancerMap=new Map(freelancers.map(freelancer=>[id(freelancer),freelancer]));
 let hits=0;
 const result=await Promise.all(pairs.map(async pair=>{
  const project=projectMap.get(id(pair.projectId)),freelancer=freelancerMap.get(id(pair.freelancerId));if(!project || !freelancer)return null;
  const proposal=pair.application===undefined ? applications.find(application=>id(application.projectId)===id(project) && id(application.freelancerId)===id(freelancer)) : pair.application;
  const evidence={history:history.filter(row=>id(row.freelancerId)===id(freelancer)),...(reviews.find(row=>id(row._id)===id(freelancer)) || {}),application:proposal ? {bidamount:proposal.bidamount,currency:proposal.currency} : null,asOf:Math.floor(Date.now()/86400000)*86400000};
  // Fingerprint every scoring input: any profile, project, review or work change
  // immediately selects a new cache key. Old entries expire after five minutes.
  const revision=createHash('sha256').update(JSON.stringify({project,freelancer,evidence,catalog})).digest('hex').slice(0,32);
  const key=`match:${id(project)}:${id(freelancer)}:${config.version}:${revision}`;
  try{const cached=await getCache(key);if(cached){hits++;return cached;}}catch{}
  const match=algorithm.calculate(project,freelancer,evidence,catalog);
  try{await setCache(key,match,config.ttl);}catch{}
  return match;
 }));
 console.info('Matching batch',{version:config.version,pairs:pairs.length,cacheHits:hits,latencyMs:Date.now()-started});
 return result;
}
module.exports={forPairs};
