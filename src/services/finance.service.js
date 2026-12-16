const mongoose=require('mongoose');
const {randomUUID}=require('node:crypto');
const {Wallet,Allocation,Journal,Dispute,Withdrawal,Payout,Audit}=require('../models/Finance.model');
const Project=require('../models/Client/Project.model');
const Notification=require('../models/Freelancer/Notification.model').Schema;
const rules=require('./financeRules.service');
const {minor,requestKey,hash,provisionHours,settled,canRelease,fail}=rules;
const id=value=>String(value?._id||value||'');
function enabled(){if(process.env.DEMO_FINANCE_ENABLED==='false'||process.env.NODE_ENV==='production'&&process.env.DEMO_FINANCE_ENABLED!=='true')fail(503,'Demo financial workflows are disabled in this environment.');}
const actor=(user,session)=>require('./workWorkflow.service').actor(user,session);
const context=(user,p,m,session)=>require('./workWorkflow.service').context(user,p,m,session);
const currency=value=>{if(!['INR','USD'].includes(value))fail(400,'Choose INR or USD.');return value;};
async function wallet(person,code,session){
 let doc=await Wallet.findOne({ownerId:person.userId,role:person.role,currency:code,environment:'DEMO'}).session(session);
 if(!doc){[doc]=await Wallet.create([{ownerId:person.userId,role:person.role,currency:code}],{session});}return doc;
}
async function moveWallet(doc,bucket,delta,session){
 if(!Number.isSafeInteger(delta))fail(400,'Invalid money movement.');
 const result=await Wallet.updateOne({_id:doc._id,[bucket]:{$gte:Math.max(0,-delta),$lte:Number.MAX_SAFE_INTEGER-Math.max(0,delta)}},{$inc:{[bucket]:delta,version:1}},{session,runValidators:true});
 if(!result.matchedCount)fail(409,'Available funds changed or are insufficient. Refresh and retry.');
}
async function barrier(project,session){
 const result=await Project.updateOne({_id:project._id,deletedAt:null,$or:[{workflowVersion:project.workflowVersion||0},...(project.workflowVersion?[]:[{workflowVersion:{$exists:false}}])]},{$inc:{workflowVersion:1}},{session,timestamps:false});
 if(!result.matchedCount)fail(409,'Project changed. Refresh and retry.');project.workflowVersion=(project.workflowVersion||0)+1;
}
async function journal(session,data){
 await Journal.create([data],{session});
 await Audit.create([{eventKey:data.operationKey,projectId:data.projectId,milestoneId:data.milestoneId,disputeId:data.disputeId,actorId:data.actorId,actorRole:data.actorRole,type:data.type,details:data.details}],{session});
}
async function notify(session,recipients,type,title,description,metadata,key){
 for(const recipient of recipients.filter(r=>r.recipientUserId))await Notification.create([{...recipient,type,title,description,tag:type,metadata,eventKey:`${key}:${recipient.recipientUserId}`}],{session});
}
const parties=ctx=>[{recipientUserId:ctx.project.clientId._id,recipientClientId:ctx.project.clientId._id},{recipientUserId:ctx.project.hiredFreelancerId?.userId,recipientFreelancerId:ctx.project.hiredFreelancerId?._id}];
async function command(user,type,body,run){
 enabled();const person=await actor(user),key=`${person.role}:${person.userId}:${type}:${requestKey(body.requestKey)}`,fingerprint=hash(body);
 const existing=await Journal.findOne({operationKey:key});if(existing){if(existing.requestHash!==fingerprint)fail(409,'This request key was used for different data.');return {success:true,replayed:true};}
 const session=await mongoose.startSession();let result;
 try{await session.withTransaction(async()=>{
  await actor(user,session);
  const prior=await Journal.findOne({operationKey:key}).session(session);if(prior){if(prior.requestHash!==fingerprint)fail(409,'This request key was used for different data.');result={replayed:true};return;}
  const data=await run(person,session,key);
  await journal(session,{operationKey:key,requestHash:fingerprint,type,actorId:person.userId,actorRole:person.role,ownerIds:[person.userId,...(data.ownerIds||[])],currency:data.currency||'INR',lines:data.lines||[{account:'system:event',delta:0}],...data.journal});
  result=data.result||{};
 });return {success:true,...result};
 }catch(error){if(error.code===11000){const prior=await Journal.findOne({operationKey:key});if(prior&&prior.requestHash===fingerprint)return {success:true,replayed:true};}throw error;}finally{await session.endSession();}
}
const bounds=query=>{const limit=20,page=Math.max(1,Math.min(10000,parseInt(query?.page,10)||1));return {limit,page,skip:(page-1)*limit};};
async function summary(user,query={}){
 enabled();const person=await actor(user),code=currency(query.currency||'INR'),doc=await Wallet.findOne({ownerId:person.userId,role:person.role,currency:code,environment:'DEMO'}).lean();
 const filter={currency:code,environment:'DEMO',...(person.role==='CLIENT'?{clientId:person.clientId}:{freelancerUserId:person.userId})};
 const totals=await Allocation.aggregate([{$match:{...filter,...(person.role==='CLIENT'?{clientId:new mongoose.Types.ObjectId(person.clientId)}:{freelancerUserId:new mongoose.Types.ObjectId(person.userId)})}},{$group:{_id:'$state',amount:{$sum:'$amount'}}}]);
 const byState=Object.fromEntries(totals.map(row=>[row._id,row.amount]));
 const holds=await Allocation.find({...filter,$or:[{state:{$in:['PROVISION_HOLD','DISPUTE_HOLD']}},{adminHold:true}]}).select('adminHold projectId milestoneId amount state provisionEndsAt approvedAt currency').sort({provisionEndsAt:1,_id:1}).limit(20).lean();
 const {limit,page,skip}=bounds(query);const ledgerFilter={ownerIds:person.userId,currency:code,environment:'DEMO'};
 const [entries,total,withdrawals,methods]=await Promise.all([Journal.find(ledgerFilter).select('-requestHash').sort({createdAt:-1,_id:-1}).skip(skip).limit(limit).lean(),Journal.countDocuments(ledgerFilter),Withdrawal.find({ownerId:person.userId,currency:code,environment:'DEMO'}).sort({createdAt:-1,_id:-1}).limit(20).lean(),Payout.find({ownerId:person.userId,active:true}).limit(10).lean()]);
 return {success:true,environment:'DEMO',currency:code,role:person.role,summary:{available:doc?.available||0,processing:doc?.processing||0,withdrawn:doc?.withdrawn||0,reserved:byState.FUNDED||0,provision:byState.PROVISION_HOLD||0,disputed:byState.DISPUTE_HOLD||0},holds,entries,withdrawals,methods,pagination:{page,total,hasMore:skip+entries.length<total},policy:{provisionHours:provisionHours(),minimumWithdrawal:minor(process.env.DEMO_MIN_WITHDRAWAL||'100'),fees:0}};
}
async function topup(user,body){
 if(Object.keys(body).some(k=>!['amount','currency','method','requestKey'].includes(k)))fail(400,'Use sample payment methods without financial credentials.');
 const amount=minor(body.amount),code=currency(body.currency||'INR');if(amount<10000||amount>10000000)fail(400,'Demo top-ups must be between 100 and 100,000.');if(code==='USD'&&body.method==='UPI')fail(400,'Use the sample card for USD demo funding.');if(!['UPI','CARD'].includes(body.method))fail(400,'Select a demo UPI or card method.');
 return command(user,'DEMO_TOPUP',body,async(person,session,key)=>{
  const doc=await wallet(person,code,session);await moveWallet(doc,'available',amount,session);
  await notify(session,[{recipientUserId:person.userId,...(person.role==='CLIENT'?{recipientClientId:person.clientId}:{recipientFreelancerId:person.freelancerId})}],'payment','Demo funds added','Sample funds are available. No external payment occurred.',{currency:code,budget:amount/100},key);
  return {currency:code,lines:[{account:'system:demo-source',delta:-amount},{account:`wallet:${doc._id}:available`,delta:amount}],journal:{details:`${body.method} simulation only`}};
 });
}
async function quote(user,projectId,body){
 enabled();const ctx=await context(user,projectId);if(!ctx.project.financePolicyVersion)fail(409,'Existing agreements need reconciliation before ledger funding.');if(ctx.person.role!=='CLIENT')fail(403,'Only the client can fund this project.');if(['CLOSED','CANCELLED','DISPUTED','COMPLETED'].includes(ctx.project.status))fail(409,'This project cannot accept funding.');
 const milestones=body.plan==='full'?ctx.project.milestones:ctx.project.milestones.filter(m=>id(m)===id(body.milestoneId||ctx.project.milestones.find(m=>!['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status))));
 if(!['full','milestone'].includes(body.plan)||!milestones.length)fail(400,'Select a project funding plan.');
 const allocations=await Allocation.find({projectId:ctx.project._id}).lean();
 const items=milestones.filter(m=>!['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status)&&!allocations.some(a=>id(a.milestoneId)===id(m)));
 const amount=items.reduce((sum,m)=>sum+minor(m.amount),0),doc=await Wallet.findOne({ownerId:ctx.person.userId,role:'CLIENT',currency:ctx.project.currency,environment:'DEMO'}).lean();
 return {success:true,currency:ctx.project.currency,amount,available:doc?.available||0,shortfall:Math.max(0,amount-(doc?.available||0)),milestoneIds:items.map(m=>id(m)),projectVersion:ctx.project.workflowVersion||0,updatedAt:ctx.project.updatedAt};
}
async function fund(user,projectId,body){
 return command(user,'PROJECT_FUND',{...body,projectId},async(person,session,key)=>{
  const ctx=await context(user,projectId,null,session);if(!ctx.project.financePolicyVersion)fail(409,'Existing agreements need reconciliation before ledger funding.');if(person.role!=='CLIENT')fail(403,'Only the client can fund this project.');
  if(['COMPLETED','CLOSED','CANCELLED','DISPUTED','Paused'].includes(ctx.project.status))fail(409,'Funding is paused or closed.');
  if(body.expectedVersion!==(ctx.project.workflowVersion||0))fail(409,'Project funding changed. Review a fresh quote.');
  await barrier(ctx.project,session);
  if(!Array.isArray(body.milestoneIds)||!body.milestoneIds.length||new Set(body.milestoneIds).size!==body.milestoneIds.length)fail(400,'Review the funding quote first.');
  const phases=body.milestoneIds.map(value=>ctx.project.milestones.find(m=>id(m)===value));
  if(phases.some(m=>!m||['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status)))fail(409,'Milestone funding changed. Review the quote.');
  if(await Allocation.exists({projectId:ctx.project._id,milestoneId:{$in:body.milestoneIds}}).session(session))fail(409,'These milestones already have an allocation. Refresh.');
  if(minor(ctx.project.escrowLocked)>0 && !(await Allocation.exists({projectId:ctx.project._id}).session(session)))fail(409,'Legacy escrow requires reconciliation before demo funding.');
  if(await Dispute.exists({projectId:ctx.project._id,active:true,$or:[{milestoneId:null},{milestoneId:{$in:phases.map(m=>m._id)}}]}).session(session))fail(409,'Resolve the affected dispute before funding.');
  const total=phases.reduce((sum,m)=>sum+minor(m.amount),0);if(total!==body.expectedAmount||total<=0)fail(409,'Funding amount changed. Review the quote.');
  const doc=await wallet(person,ctx.project.currency,session);await moveWallet(doc,'available',-total,session);
  const allocations=await Allocation.create(phases.map(m=>({projectId:ctx.project._id,milestoneId:m._id,clientId:person.clientId,currency:ctx.project.currency,amount:minor(m.amount),freelancerUserId:ctx.project.hiredFreelancerId?.userId})),{session,ordered:true});
  await Project.updateOne({_id:ctx.project._id},{$set:{escrowLocked:(minor(ctx.project.escrowLocked)+total)/100}},{session});
  await notify(session,parties(ctx),'payment','Demo project funded','Milestone funds have been reserved in the demo ledger.',{projectId:ctx.project._id},key);
  return {currency:ctx.project.currency,lines:[{account:`wallet:${doc._id}:available`,delta:-total},...allocations.map(a=>({account:`allocation:${a._id}:funded`,delta:a.amount}))],journal:{projectId:ctx.project._id},result:{projectId:ctx.project._id}};
 });
}

async function approve(ctx,submission,at,session){
 enabled();await barrier(ctx.project,session);
 const a=await Allocation.findOne({projectId:ctx.project._id,milestoneId:ctx.milestone._id}).session(session);
 if(!a||a.state!=='FUNDED'||a.amount!==minor(ctx.milestone.amount)||a.adminHold)fail(409,'Fund this milestone through the demo wallet before approval. Legacy escrow is not withdrawable.');
 if(await Dispute.exists({projectId:ctx.project._id,active:true,$or:[{milestoneId:null},{milestoneId:ctx.milestone._id}]}).session(session))fail(409,'A dispute blocks approval.');
 const hours=ctx.application?.agreementSnapshot?.financePolicy?.provisionHours||provisionHours(),key=`approval:${ctx.milestone._id}:${submission._id}`;
 Object.assign(a,{state:'PROVISION_HOLD',approvedAt:at,provisionStartsAt:at,provisionEndsAt:new Date(at.getTime()+hours*3600000),provisionHours:hours,policyVersion:'demo-finance-v1',submissionId:submission._id,freelancerUserId:ctx.project.hiredFreelancerId.userId});await a.save({session});
 await journal(session,{operationKey:key,requestHash:hash([id(submission),a.amount]),type:'PROVISION_STARTED',currency:a.currency,actorId:ctx.person.userId,actorRole:'CLIENT',ownerIds:[ctx.person.userId,a.freelancerUserId],projectId:ctx.project._id,milestoneId:ctx.milestone._id,lines:[{account:`allocation:${a._id}:funded`,delta:-a.amount},{account:`allocation:${a._id}:provision`,delta:a.amount}],details:`Available after ${a.provisionEndsAt.toISOString()}, subject to holds`});
 return a;
}
async function payment(ctx){
 const a=await Allocation.findOne({projectId:ctx.project._id,milestoneId:ctx.milestone._id}).lean();
 if(!a)return {...require('./workSchedule.service').payment(ctx),ledgerVerified:false,withdrawable:false,status:ctx.milestone.releasedAt?'LEGACY_RECONCILIATION_REQUIRED':'FUNDING_REQUIRED'};
 return {status:a.adminHold?'ADMIN_HOLD':a.state,adminHold:a.adminHold,ledgerVerified:true,currency:a.currency,milestoneAmount:a.amount/100,allocatedEscrow:settled(a)?0:a.amount/100,fundingRequired:0,projectEscrowLocked:ctx.project.escrowLocked,projectEscrowReleased:ctx.project.escrowReleased,approvedAt:a.approvedAt,provisionEndsAt:a.provisionEndsAt,releasedAt:a.releasedAt,withdrawable:a.state==='AVAILABLE',bankPayoutStatus:'DEMO_ONLY'};
}
async function projectDisputes(user,projectId){const ctx=await context(user,projectId);return Dispute.find({projectId:ctx.project._id}).select('-evidence.publicId').sort({createdAt:-1}).limit(20).lean();}
async function openDispute(user,projectId,body){
 if(!['NON_DELIVERY','QUALITY','SCOPE','PAYMENT','UNRESPONSIVE','OTHER'].includes(body.reason)||typeof body.description!=='string'||!body.description.trim()||body.description.length>10000)fail(400,'Choose a reason and explain the dispute.');
 return command(user,'DISPUTE_OPENED',{...body,projectId},async(person,session,key)=>{
  const ctx=await context(user,projectId,body.milestoneId||null,session);
  if(!ctx.project.hiredFreelancerId||['CLOSED','CANCELLED'].includes(ctx.project.status))fail(409,'Disputes require an assigned, unsettled project.');
  await barrier(ctx.project,session);const now=new Date(),scopeKey=`${projectId}:${body.milestoneId||'project'}`;
  const existing=await Dispute.findOne({scopeKey,active:true}).session(session);
  if(existing){if(existing.claims.length>=100)fail(409,'Response limit reached.');existing.claims.push({actorId:person.userId,role:person.role,text:body.description.trim(),requestKey:body.requestKey});await existing.save({session});return {currency:ctx.project.currency,journal:{projectId:ctx.project._id,disputeId:existing._id,details:'Additional participant claim'},result:{disputeId:existing._id}};}
  const filter={projectId:ctx.project._id,...(ctx.milestone?{milestoneId:ctx.milestone._id}:{})};
  const allocations=await Allocation.find(filter).session(session);
  if(ctx.milestone&&ctx.milestone.releasedAt&&!allocations.length)fail(409,'Legacy release requires exceptional reconciliation.');
  if(ctx.milestone&&allocations.some(a=>settled(a)||a.provisionEndsAt&&a.provisionEndsAt<=now))fail(409,'The ordinary dispute window has ended. Contact support for exceptional review.');
  const affected=allocations.filter(a=>!settled(a)&&(!a.provisionEndsAt||a.provisionEndsAt>now));
  if(!ctx.milestone&&!affected.length&&ctx.project.status==='COMPLETED')fail(409,'No eligible project funds remain in the dispute window.');
  const [d]=await Dispute.create([{projectId:ctx.project._id,milestoneId:ctx.milestone?._id||null,scopeKey,clientId:ctx.project.clientId._id,freelancerUserId:ctx.project.hiredFreelancerId.userId,openedBy:person.userId,openedRole:person.role,reason:body.reason,description:body.description.trim(),currency:ctx.project.currency,amount:affected.reduce((sum,a)=>sum+a.amount,0),allocationIds:affected.map(a=>a._id),claims:[{actorId:person.userId,role:person.role,text:body.description.trim(),requestKey:body.requestKey}]}],{session});
  const lines=[];for(const a of affected){if(a.state!=='DISPUTE_HOLD'){a.previousState=a.state;lines.push({account:`allocation:${a._id}:${a.state==='FUNDED'?'funded':'provision'}`,delta:-a.amount},{account:`allocation:${a._id}:disputed`,delta:a.amount});a.state='DISPUTE_HOLD';}a.disputeIds.push(d._id);await a.save({session});}
  if(!ctx.milestone)await Project.updateOne({_id:ctx.project._id},{$set:{status:'DISPUTED',resumeStatus:ctx.project.status}},{session});
  await notify(session,parties(ctx),'alert','Dispute opened','Affected payments are on hold. Evidence and responses can still be shared.',{projectId:ctx.project._id,milestoneId:ctx.milestone?._id,additionalData:{disputeId:id(d)}},key);
  return {currency:ctx.project.currency,ownerIds:[ctx.project.clientId._id,ctx.project.hiredFreelancerId.userId],lines:lines.length?lines:undefined,journal:{projectId:ctx.project._id,milestoneId:ctx.milestone?._id,disputeId:d._id},result:{disputeId:d._id}};
 });
}
async function disputeContext(user,disputeId,session){if(!mongoose.isValidObjectId(disputeId))fail(400,'Invalid dispute reference.');const d=await Dispute.findById(disputeId).session(session||null);if(!d)fail(404,'Dispute unavailable.');await context(user,id(d.projectId),null,session);return d;}
async function listDisputes(user,query={}){enabled();const person=await actor(user),{page,limit,skip}=bounds(query),filter={...(person.role==='CLIENT'?{clientId:person.clientId}:{freelancerUserId:person.userId}),active:query.resolved!=='true'};const [records,total]=await Promise.all([Dispute.find(filter).select('-evidence.publicId').sort({createdAt:-1,_id:-1}).skip(skip).limit(limit).lean(),Dispute.countDocuments(filter)]);return {success:true,records,pagination:{page,total,hasMore:skip+records.length<total}};}
async function getDispute(user,disputeId){enabled();const d=await disputeContext(user,disputeId);return {success:true,dispute:d};}
async function respond(user,disputeId,body){if(typeof body.text!=='string'||!body.text.trim()||body.text.length>10000)fail(400,'Enter a response of up to 10,000 characters.');return command(user,'DISPUTE_RESPONSE',{...body,disputeId},async(person,session,key)=>{const d=await disputeContext(user,disputeId,session);if(!d.active)fail(409,'This case is resolved.');if(d.claims.length>=100)fail(409,'Response limit reached. Contact support.');const ctx=await context(user,id(d.projectId),null,session);await barrier(ctx.project,session);d.claims.push({actorId:person.userId,role:person.role,text:body.text.trim(),requestKey:body.requestKey});await d.save({session});await notify(session,parties(ctx),'alert','Dispute response added','A participant has added a response to the case.',{projectId:d.projectId,additionalData:{disputeId:id(d)}},key);return {currency:d.currency,journal:{disputeId:d._id,projectId:d.projectId}};});}
async function evidence(user,disputeId,body,files){
 const storage=require('./deliveryFiles.service');enabled();await disputeContext(user,disputeId);storage.validate(files);if(!files.length)fail(400,'Choose evidence files.');requestKey(body.requestKey);
 const fingerprint=files.map(f=>hash([f.originalname,createFileHash(f.buffer)]));const priorKey=`${user.role}:${user.id}:DISPUTE_EVIDENCE:${body.requestKey}`;
 if(await Journal.exists({operationKey:priorKey}))return command(user,'DISPUTE_EVIDENCE',{requestKey:body.requestKey,fingerprint,disputeId},async()=>({}));
 const uploaded=await storage.upload(files,{folder:'justfai-dispute-evidence'});let committed=false;
 try{const result=await command(user,'DISPUTE_EVIDENCE',{requestKey:body.requestKey,fingerprint,disputeId},async(person,session,key)=>{const d=await disputeContext(user,disputeId,session);if(!d.active||d.evidence.length+uploaded.length>20)fail(409,'Evidence cannot be added to this case.');d.evidence.push(...uploaded.map(a=>({actorId:person.userId,...a})));await d.save({session});return {currency:d.currency,journal:{projectId:d.projectId,disputeId:d._id,details:'Private evidence attached'}};});committed=true;if(result.replayed)await storage.remove(uploaded);return result;}catch(error){if(!error.hasErrorLabel?.('UnknownTransactionCommitResult'))await storage.remove(uploaded);throw error;}
}
const createFileHash=buffer=>require('node:crypto').createHash('sha256').update(buffer).digest('hex');
async function evidenceDownload(user,disputeId,assetId){const d=await disputeContext(user,disputeId);const privateCase=await Dispute.findById(d._id).select('+evidence.publicId');const file=privateCase.evidence.find(a=>id(a)===assetId);if(!file)fail(404,'Evidence unavailable.');return {success:true,url:require('./deliveryFiles.service').downloadUrl(file)};}

async function addPayout(user,body){if(Object.keys(body).some(k=>!['requestKey'].includes(k)))fail(400,'Only the sample demo card is supported. Do not submit financial credentials.');return command(user,'DEMO_PAYOUT_ADDED',body,async(person,session)=>{if(person.role!=='FREELANCER')fail(403,'Freelancer access required.');let method=await Payout.findOne({ownerId:person.userId,active:true}).session(session);if(!method)[method]=await Payout.create([{ownerId:person.userId}],{session});return {result:{method}};});}
async function withdraw(user,body){if(Object.keys(body).some(k=>!['amount','currency','payoutMethodId','requestKey'].includes(k)))fail(400,'Use a sample payout method without financial credentials.');if(!mongoose.isValidObjectId(body.payoutMethodId))fail(400,'Select a sample payout method.');const amount=minor(body.amount),code=currency(body.currency||'INR'),minimum=minor(process.env.DEMO_MIN_WITHDRAWAL||'100');if(amount<minimum)fail(400,`Minimum demo withdrawal is ${minimum/100} ${code}.`);return command(user,'WITHDRAWAL_REQUEST',body,async(person,session,key)=>{if(person.role!=='FREELANCER')fail(403,'Only freelancers can withdraw earned funds.');const method=await Payout.findOne({_id:body.payoutMethodId,ownerId:person.userId,active:true,environment:'DEMO'}).session(session);if(!method)fail(400,'Select your sample demo payout method.');const doc=await wallet(person,code,session);await moveWallet(doc,'available',-amount,session);await moveWallet(doc,'processing',amount,session);const [w]=await Withdrawal.create([{ownerId:person.userId,currency:code,amount,payoutMethodId:method._id,requestKey:body.requestKey,status:'PROCESSING'}],{session});await notify(session,[{recipientUserId:person.userId,recipientFreelancerId:person.freelancerId}],'payment','Demo withdrawal processing','Sample withdrawal only. No bank transfer has occurred.',{currency:code,budget:amount/100},key);return {currency:code,lines:[{account:`wallet:${doc._id}:available`,delta:-amount},{account:`wallet:${doc._id}:processing`,delta:amount}],journal:{withdrawalId:w._id},result:{withdrawal:w}};});}
async function finishWithdrawal(user,withdrawalId,body){if(!mongoose.isValidObjectId(withdrawalId))fail(400,'Invalid withdrawal reference.');if(!['COMPLETED','FAILED','CANCELLED'].includes(body.outcome))fail(400,'Choose a demo completion, failure or cancellation.');return command(user,'WITHDRAWAL_DEMO_RESULT',{...body,withdrawalId},async(person,session,key)=>{if(person.role!=='FREELANCER')fail(403,'Freelancer access required.');const w=await Withdrawal.findOne({_id:withdrawalId,ownerId:person.userId}).session(session);if(!w)fail(404,'Withdrawal unavailable.');if(w.status===body.outcome)return {currency:w.currency,result:{withdrawal:w}};if(w.status!=='PROCESSING')fail(409,'Withdrawal is already finalized.');const doc=await wallet(person,w.currency,session),bucket=body.outcome==='COMPLETED'?'withdrawn':'available';await moveWallet(doc,'processing',-w.amount,session);await moveWallet(doc,bucket,w.amount,session);w.status=body.outcome;w.completedAt=new Date();await w.save({session});await notify(session,[{recipientUserId:person.userId,recipientFreelancerId:person.freelancerId}],'payment',`Demo withdrawal ${body.outcome.toLowerCase()}`,'This result is simulated. No external payout has been verified.',{currency:w.currency,budget:w.amount/100},key);return {currency:w.currency,lines:[{account:`wallet:${doc._id}:processing`,delta:-w.amount},{account:`wallet:${doc._id}:${bucket}`,delta:w.amount}],journal:{withdrawalId:w._id},result:{withdrawal:w}};});}
async function closeIfReady(project,session){
 if(!project.milestones.length||!project.milestones.every(m=>['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status)))return;
 if(await Dispute.exists({projectId:project._id,active:true}).session(session))return;
 const allocations=await Allocation.find({projectId:project._id}).session(session);
 if(project.milestones.some(m=>m.status!=='CANCELLED'&&!allocations.some(a=>id(a.milestoneId)===id(m)&&settled(a)))||allocations.some(a=>!settled(a)||a.adminHold))return;
 const signed=await require('../models/Client/application.model').findOne({projectId:project._id,status:'ACCEPTED'}).session(session);if(project.milestones.some(m=>m.status!=='CANCELLED')&&!require('./workSchedule.service').signed(signed))return;
 if(!['COMPLETED','IN_PROGRESS'].includes(project.status))return;
 await Project.updateOne({_id:project._id},{$set:{status:'CLOSED',closedAt:new Date(),escrowLocked:0}},{session});
 const key=`closed:${project._id}`;
 if(!(await Audit.exists({eventKey:key}).session(session)))await Audit.create([{eventKey:key,projectId:project._id,type:'PROJECT_CLOSED',actorRole:'SYSTEM',details:'Required work and project financial allocations settled'}],{session});
 await notify(session,[{recipientUserId:project.clientId._id||project.clientId,recipientClientId:project.clientId._id||project.clientId},{recipientUserId:signed?.freelancerUserId||allocations.find(a=>a.freelancerUserId)?.freelancerUserId,recipientFreelancerId:project.hiredFreelancerId?._id||project.hiredFreelancerId}],'system','Project closed','Project obligations are settled. Demo wallet withdrawals remain a separate action.',{projectId:project._id},key);
}
async function releaseOne(allocationId,lease){
 const session=await mongoose.startSession();try{await session.withTransaction(async()=>{
  const a=await Allocation.findOne({_id:allocationId,lease}).session(session);if(!a)return;
  const project=await Project.findOne({_id:a.projectId,deletedAt:null}).session(session);const now=new Date();
  if(!canRelease(a,now,project))return;const phase=project.milestones.find(m=>id(m)===id(a.milestoneId));if(!phase||!['APPROVED','RELEASED','completed','CANCELLED'].includes(phase.status)||!a.approvedAt)return;if(await Dispute.exists({projectId:a.projectId,active:true,$or:[{milestoneId:null},{milestoneId:a.milestoneId}]}).session(session))return;if(minor(project.escrowLocked)<a.amount)fail(409,'Allocation totals require reconciliation.');await barrier(project,session);
  const account=await require('../models/User.model').Schema.findById(a.freelancerUserId).session(session);if(!account||account.status!=='ACTIVE'){await Allocation.updateOne({_id:a._id},{$set:{adminHold:true}},{session});return;}
  const person={userId:id(a.freelancerUserId),role:'FREELANCER'},doc=await wallet(person,a.currency,session);
  await moveWallet(doc,'available',a.amount,session);a.state='AVAILABLE';a.releasedAt=now;a.lease=undefined;a.leaseUntil=new Date(0);await a.save({session});
  await Project.updateOne({_id:project._id},{$set:{escrowLocked:(minor(project.escrowLocked)-a.amount)/100,escrowReleased:(minor(project.escrowReleased)+a.amount)/100,'milestones.$[m].releasedAt':now}},{session,arrayFilters:[{'m._id':a.milestoneId}]});
  const key=`provision-release:${a._id}`;await journal(session,{operationKey:key,requestHash:hash([id(a),a.amount]),type:'PROVISION_RELEASE',currency:a.currency,ownerIds:[a.clientId,a.freelancerUserId],actorRole:'SYSTEM',projectId:a.projectId,milestoneId:a.milestoneId,lines:[{account:`allocation:${a._id}:provision`,delta:-a.amount},{account:`wallet:${doc._id}:available`,delta:a.amount}]});
  await notify(session,[{recipientUserId:a.freelancerUserId,recipientFreelancerId:project.hiredFreelancerId},{recipientUserId:a.clientId,recipientClientId:a.clientId}],'payment','Demo milestone funds available','The provision period has ended. These sample funds are available in the demo wallet.',{projectId:a.projectId,milestoneId:a.milestoneId,currency:a.currency,budget:a.amount/100},key);
  project.escrowLocked=(minor(project.escrowLocked)-a.amount)/100;await closeIfReady(project,session);
 });}finally{await session.endSession();}
}
async function drainProvision(){enabled();for(let i=0;i<20;i++){const lease=randomUUID(),now=new Date(),a=await Allocation.findOneAndUpdate({state:'PROVISION_HOLD',adminHold:false,disputeIds:{$size:0},provisionEndsAt:{$lte:now},leaseUntil:{$lte:now}},{$set:{lease,leaseUntil:new Date(Date.now()+60000)}},{new:true,sort:{provisionEndsAt:1}});if(!a)break;try{await releaseOne(a._id,lease);}catch(error){console.warn('Provision release deferred:',error.status||error.name);}finally{await Allocation.updateOne({_id:a._id,lease},{$unset:{lease:1},$set:{leaseUntil:new Date(Date.now()+30000)}}).catch(()=>{});}}}
function startProvisionWorker(){let running=false;const tick=async()=>{if(running)return;running=true;try{await drainProvision();}catch(error){if(error.status!==503)console.warn('Provision worker will retry.');}finally{running=false;}};const timer=setInterval(tick,15000);timer.unref();tick();return timer;}

async function adminAuthorization(body,proof,session){
 if(proof?.adminClaims){const account=await require("./adminPolicy.service").authorizeResolution(proof.adminClaims,body.disputeId,session);if(String(account._id)!==body.actorId)fail(403,"Actor mismatch.");return account;}
 const secret=process.env.ADMIN_RESOLUTION_SECRET,allowed=(process.env.ADMIN_RESOLUTION_ACTOR_IDS||'').split(',');
 if(!mongoose.isValidObjectId(body.actorId)||!secret||secret.length<32||!allowed.includes(body.actorId)||!Number.isSafeInteger(body.issuedAt)||Math.abs(Date.now()-body.issuedAt)>300000)fail(403,'Privileged resolution authorization required.');
 const crypto=require('node:crypto'),expected=crypto.createHmac('sha256',secret).update(JSON.stringify(body)).digest('hex');
 if(typeof proof!=='string'||proof.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(proof),Buffer.from(expected)))fail(403,'Privileged resolution authorization required.');
}
async function setAdministrativeHold(body,proof){
 enabled();await adminAuthorization(body,proof);requestKey(body.requestKey);
 if(typeof body.hold!=='boolean'||typeof body.notes!=='string'||!body.notes.trim()||body.notes.length>3000||!mongoose.isValidObjectId(body.allocationId))fail(400,'Provide a hold decision, allocation and reason.');
 const key=`admin-hold:${body.requestKey}`,fingerprint=hash({...body,issuedAt:undefined});
 const session=await mongoose.startSession();try{await session.withTransaction(async()=>{
  const prior=await Journal.findOne({operationKey:key}).session(session);if(prior){if(prior.requestHash!==fingerprint)fail(409,'Hold key conflict.');return;}
  const a=await Allocation.findById(body.allocationId).session(session);if(!a||settled(a))fail(409,'Only unsettled allocations can receive a hold.');
  const project=await Project.findById(a.projectId).session(session);if(!project)fail(404,'Project unavailable.');await barrier(project,session);a.adminHold=body.hold;await a.save({session});
  await journal(session,{operationKey:key,requestHash:fingerprint,type:body.hold?'ADMIN_HOLD_SET':'ADMIN_HOLD_CLEARED',currency:a.currency,actorId:body.actorId,actorRole:'ADMIN',ownerIds:[a.clientId,...(a.freelancerUserId?[a.freelancerUserId]:[])],projectId:a.projectId,milestoneId:a.milestoneId,lines:[{account:'system:event',delta:0}],details:body.notes});
  await notify(session,[{recipientUserId:a.clientId,recipientClientId:a.clientId},{recipientUserId:a.freelancerUserId,recipientFreelancerId:project.hiredFreelancerId}],'alert',body.hold?'Administrative hold applied':'Administrative hold cleared','The decision is recorded. Dispute holds remain in effect until resolved.',{projectId:a.projectId,milestoneId:a.milestoneId},key);
 });return {success:true};}finally{await session.endSession();}
}
// Internal operational boundary only. No participant route exposes this command.
async function resolveDispute(body,proof){
 enabled();await adminAuthorization(body,proof);requestKey(body.requestKey);
 if(!['ACCEPTED','CANCELLED','CONTINUE'].includes(body.workOutcome)||typeof body.notes!=='string'||!body.notes.trim()||body.notes.length>10000)fail(400,'Provide a work outcome and resolution notes.');
 const key=`admin-resolution:${body.requestKey}`,fingerprint=hash({...body,issuedAt:undefined}),prior=await Journal.findOne({operationKey:key});if(prior){if(prior.requestHash!==fingerprint)fail(409,'Resolution key conflict.');return {success:true,replayed:true};}
 const session=await mongoose.startSession();try{await session.withTransaction(async()=>{
  await adminAuthorization(body,proof,session);
  const replay=await Journal.findOne({operationKey:key}).session(session);if(replay){if(replay.requestHash!==fingerprint)fail(409,'Resolution key conflict.');return;}
  const d=await Dispute.findById(body.disputeId).session(session);if(!d||!d.active)fail(409,'The case is already resolved or unavailable.');
  const project=await Project.findOne({_id:d.projectId,deletedAt:null}).session(session);if(!project)fail(409,'Project unavailable.');await barrier(project,session);
  const affected=await Allocation.find({_id:{$in:d.allocationIds}}).session(session);
  if(body.workOutcome==='CONTINUE'&&affected.some(a=>a.previousState==='PROVISION_HOLD'))fail(409,'Approved work cannot be reset through a continuing-work award.');
  if(body.workOutcome==='CONTINUE'&&body.awards?.some(a=>a.client!==0))fail(409,'Continuing work requires unchanged allocations. Use a signed amendment for budget changes.');
  const overlapping=await Dispute.find({projectId:d.projectId,active:true,_id:{$ne:d._id},allocationIds:{$in:d.allocationIds}}).session(session);
  if(proof?.adminClaims)for(const other of overlapping)await require("./adminPolicy.service").authorizeResolution(proof.adminClaims,id(other),session);
  if(overlapping.some(other=>!body.relatedCaseIds?.includes(id(other))||other.allocationIds.some(a=>!d.allocationIds.some(x=>id(x)===id(a)))))fail(409,'Resolve the broader overlapping scope and explicitly include every affected case.');
  if(!Array.isArray(body.awards)||body.awards.length!==affected.length||new Set(body.awards.map(a=>a.allocationId)).size!==affected.length)fail(400,'Provide one award for every affected allocation.');
  const client=await wallet({userId:id(d.clientId),role:'CLIENT'},d.currency,session),freelancer=await wallet({userId:id(d.freelancerUserId),role:'FREELANCER'},d.currency,session),lines=[];let clientTotal=0,freelancerTotal=0;
  for(const a of affected){
   const award=body.awards.find(row=>row.allocationId===id(a));if(!award||!Number.isSafeInteger(award.client)||!Number.isSafeInteger(award.freelancer)||award.client<0||award.freelancer<0||award.client+award.freelancer!==a.amount||a.state!=='DISPUTE_HOLD')fail(400,'Awards must exactly distribute the affected held amount.');
   clientTotal+=award.client;freelancerTotal+=award.freelancer;lines.push({account:`allocation:${a._id}:disputed`,delta:-a.amount});
   if(award.client){await moveWallet(client,'available',award.client,session);lines.push({account:`wallet:${client._id}:available`,delta:award.client});}
   a.disputeIds=[];a.clientAward=award.client;a.freelancerAward=award.freelancer;
   // A split creates a remaining provision only for the freelancer award.
   if(award.freelancer&&body.workOutcome!=='CONTINUE'){
    const originalEnd=a.provisionEndsAt||new Date(Date.now()+provisionHours()*3600000);
    if(originalEnd>new Date()){a.amount=award.freelancer;a.state='PROVISION_HOLD';a.provisionStartsAt=a.provisionStartsAt||new Date();a.provisionEndsAt=originalEnd;a.approvedAt=a.approvedAt||new Date();a.freelancerUserId=d.freelancerUserId;lines.push({account:`allocation:${a._id}:provision`,delta:award.freelancer});}
    else{await moveWallet(freelancer,'available',award.freelancer,session);a.state='SETTLED';a.releasedAt=new Date();lines.push({account:`wallet:${freelancer._id}:available`,delta:award.freelancer});}
   }else if(award.freelancer){a.amount=award.freelancer;a.state='FUNDED';lines.push({account:`allocation:${a._id}:funded`,delta:award.freelancer});}
   else{a.state='REFUNDED';}await a.save({session});
   const m=project.milestones.id(a.milestoneId);if(m&&body.workOutcome!=='CONTINUE'){m.status=body.workOutcome==='ACCEPTED'?'APPROVED':'CANCELLED';if(body.workOutcome==='ACCEPTED')m.approvedAt=new Date();}
  }
  const amountReturned=clientTotal+affected.filter(a=>a.state==='SETTLED').reduce((sum,a)=>sum+a.freelancerAward,0);
  if(minor(project.escrowLocked)<amountReturned)fail(409,'Project allocations require reconciliation.');
  project.escrowLocked=(minor(project.escrowLocked)-amountReturned)/100;project.escrowReleased=(minor(project.escrowReleased)+affected.filter(a=>a.state==='SETTLED').reduce((sum,a)=>sum+a.freelancerAward,0))/100;
  if(project.status==='DISPUTED')project.status=project.resumeStatus||'IN_PROGRESS';
  if(project.milestones.every(m=>['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status)))project.status='COMPLETED';
  const next=project.milestones.find(m=>!['APPROVED','RELEASED','completed','CANCELLED'].includes(m.status));if(project.financePolicyVersion&&body.workOutcome!=='CONTINUE'&&next&&!next.dueDate){next.deadlineStartedAt=new Date();next.dueDate=require('./workSchedule.service').plusDays(next.deadlineStartedAt,next.durationDays);}
  await project.save({session});
  for(const current of [d,...overlapping]){current.active=false;current.status='RESOLVED';current.resolvedAt=new Date();current.resolvedBy=body.actorId;current.resolutionType=clientTotal&&freelancerTotal?'SPLIT':clientTotal?'CLIENT':freelancerTotal?'FREELANCER':(['CLIENT','FREELANCER'].includes(body.decision)?body.decision:'NO_FUNDS');current.clientAmount=body.awards.filter(a=>current.allocationIds.some(x=>id(x)===a.allocationId)).reduce((sum,a)=>sum+a.client,0);current.freelancerAmount=body.awards.filter(a=>current.allocationIds.some(x=>id(x)===a.allocationId)).reduce((sum,a)=>sum+a.freelancer,0);current.resolutionNotes=body.notes;await current.save({session});}
  await journal(session,{operationKey:key,requestHash:fingerprint,type:'DISPUTE_RESOLVED',currency:d.currency,actorId:body.actorId,actorRole:proof?.adminClaims?.role||'ADMIN',ownerIds:[d.clientId,d.freelancerUserId],projectId:d.projectId,disputeId:d._id,lines:lines.length?lines:[{account:'system:event',delta:0}],details:body.notes.slice(0,3000)});
  await notify(session,[{recipientUserId:d.clientId,recipientClientId:d.clientId},{recipientUserId:d.freelancerUserId,recipientFreelancerId:project.hiredFreelancerId}],'alert','Dispute resolved','The recorded award and work outcome are available in the dispute detail. No external payment occurred.',{projectId:d.projectId,additionalData:{disputeId:id(d)}},key);
  await closeIfReady(project,session);
 });return {success:true};}finally{await session.endSession();}
}
async function cancellation(user,projectId,body){
 if(!['REQUEST','ACCEPT','DECLINE'].includes(body.action)||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>3000)fail(400,'Choose an action and provide a reason.');
 return command(user,'CANCELLATION',{...body,projectId},async(person,session,key)=>{
  const ctx=await context(user,projectId,null,session),project=ctx.project;await barrier(project,session);
  if(['CLOSED','CANCELLED'].includes(project.status)||await Dispute.exists({projectId:project._id,active:true}).session(session))fail(409,'Closed projects and unresolved disputes cannot be cancelled.');
  if(body.action==='REQUEST'&&project.hiredFreelancerId){if(project.cancellation?.status==='PENDING')fail(409,'A cancellation request is already pending.');project.cancellation={status:'PENDING',requestedBy:person.userId,reason:body.reason,requestedAt:new Date()};await project.save({session});await notify(session,parties(ctx),'system','Cancellation requested','Review the scope and settlement before agreeing.',{projectId:project._id},key);return {currency:project.currency,journal:{projectId:project._id,details:body.reason}};}
  if(project.hiredFreelancerId){if(project.cancellation?.status!=='PENDING'||id(project.cancellation.requestedBy)===id(person.userId))fail(403,'The other participant must review this request.');if(body.action==='DECLINE'){project.cancellation.status='DECLINED';await project.save({session});return {currency:project.currency,journal:{projectId:project._id,details:body.reason}};}}
  else if(person.role!=='CLIENT'||body.action!=='REQUEST')fail(403,'Only the owner can cancel before hiring.');
  const allocations=await Allocation.find({projectId:project._id}).session(session);if(allocations.some(a=>['PROVISION_HOLD','DISPUTE_HOLD'].includes(a.state)||a.adminHold))fail(409,'Approved or held funds must settle before cancellation can finish.');
  const doc=await wallet({userId:id(project.clientId),role:'CLIENT'},project.currency,session),lines=[];
  if(minor(project.escrowLocked)!==allocations.filter(a=>a.state==='FUNDED').reduce((sum,a)=>sum+a.amount,0))fail(409,'Recorded funding requires reconciliation before cancellation.');
  for(const a of allocations.filter(a=>a.state==='FUNDED')){await moveWallet(doc,'available',a.amount,session);a.state='REFUNDED';a.clientAward=a.amount;await a.save({session});lines.push({account:`allocation:${a._id}:funded`,delta:-a.amount},{account:`wallet:${doc._id}:available`,delta:a.amount});}

  project.milestones.forEach(m=>{if(!['APPROVED','RELEASED','completed'].includes(m.status))m.status='CANCELLED';});project.status='CANCELLED';project.cancelledAt=new Date();project.escrowLocked=0;project.cancellation={...project.cancellation,status:'ACCEPTED',reviewedBy:person.userId,reviewedAt:new Date(),reason:body.reason};await project.save({session});
  await notify(session,parties(ctx),'system','Project cancelled','Unspent funded allocations returned to the client demo wallet. Accepted earnings are retained.',{projectId:project._id},key);
  return {currency:project.currency,ownerIds:[project.clientId._id||project.clientId],lines:lines.length?lines:undefined,journal:{projectId:project._id,details:body.reason}};
 });
}
async function reserveNew(user,project,plan,session){
 enabled();const person=await actor(user,session),doc=await wallet(person,project.currency,session),phases=plan==='full'?project.milestones:project.milestones.slice(0,1);
 if(!['full','milestone'].includes(plan)||!phases.length)fail(400,'Choose milestone 1 or full-project funding.');
 const total=phases.reduce((sum,m)=>sum+minor(m.amount),0);if(total<=0)fail(400,'Fund a positive milestone amount.');await moveWallet(doc,'available',-total,session);
 const allocations=await Allocation.create(phases.map(m=>({projectId:project._id,milestoneId:m._id,clientId:project.clientId,currency:project.currency,amount:minor(m.amount)})),{session,ordered:true});
 project.escrowLocked=total/100;await project.save({session});
 await journal(session,{operationKey:`project-create-fund:${project._id}`,requestHash:hash([plan,total]),type:'PROJECT_FUND',currency:project.currency,actorId:person.userId,actorRole:'CLIENT',ownerIds:[person.userId],projectId:project._id,lines:[{account:`wallet:${doc._id}:available`,delta:-total},...allocations.map(a=>({account:`allocation:${a._id}:funded`,delta:a.amount}))]});
}
module.exports={enabled,summary,topup,quote,fund,approve,payment,projectDisputes,openDispute,listDisputes,getDispute,respond,evidence,evidenceDownload,addPayout,withdraw,finishWithdrawal,drainProvision,startProvisionWorker,resolveDispute,setAdministrativeHold,cancellation,reserveNew,rules};
