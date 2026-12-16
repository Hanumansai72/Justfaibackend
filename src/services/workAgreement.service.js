const mongoose=require('mongoose');
const Project=require('../models/Client/Project.model');
const Application=require('../models/Client/application.model');
const Notification=require('../models/Freelancer/Notification.model').Schema;
const schedule=require('./workSchedule.service');
async function sign(user,applicationId,body,{actor,context,fail,id,complete,activeProject,invalidate}){
  const signature=body.signature || body.freelancerSignature;
  if(body.termsAgreed!==true || typeof signature!=='string' || !signature.trim() || signature.length>160)fail(400,'Agree to the terms and enter your signature.');
  if(!mongoose.Types.ObjectId.isValid(applicationId))fail(400,'Invalid agreement reference.');
  const person=await actor(user);
  const existing=await Application.findOne({_id:applicationId,...(person.role==='CLIENT' ? {} : {freelancerId:person.freelancerId}),status:'ACCEPTED'});
  if(!existing)fail(404,'Accepted agreement not found.');
  const session=await mongoose.startSession();
  let application,project;
  try{
    await session.withTransaction(async()=>{
      const ctx=await context(user,id(existing.projectId),null,session);
      application=ctx.application;
      if(!application || id(application)!==id(existing))fail(404,'Agreement not found.');
      if(person.role==='CLIENT' ? application.clientSignedAt : application.signedByFreelancer){project=ctx.project;return;}
      if(!activeProject(ctx.project))fail(409,'This agreement cannot currently be signed.');
      const at=new Date();
      if(ctx.project.financePolicyVersion){const finance=require('../models/Finance.model');const allocation=await finance.Allocation.findOne({projectId:ctx.project._id,milestoneId:ctx.project.milestones[0]?._id,state:'FUNDED'}).session(session);if(!allocation)fail(409,'Fund the first milestone before signing.');}
      const agreementText=application.agreementText || (ctx.project.termsType==='CLIENT_DEFINED' ? ctx.project.customTerms : 'All deliverables created under this project transfer to the client upon full milestone release. Both parties agree to hold proprietary data and credentials in strict confidentiality.');
      const signatureFields=person.role==='CLIENT' ? {clientSignature:signature.trim(),clientSignedAt:at} : {termsAgreed:true,signedByFreelancer:true,freelancerSignature:signature.trim(),signedAt:at};
      const snapshot=application.agreementSnapshot || {financePolicy:ctx.project.financePolicyVersion?{version:'demo-finance-v1',environment:'DEMO',provisionHours:require('./financeRules.service').provisionHours(),nextMilestoneStarts:'approval',disputeWindow:'before provision end',withdrawal:'demo only'}:null,title:ctx.project.title,description:ctx.project.description,deliveryRequirements:ctx.project.deliveryRequirements,skills:ctx.project.skills || [],projectId:id(ctx.project),budget:ctx.project.Budget,currency:ctx.project.currency,client:ctx.project.clientId.fullName || ctx.project.clientId.companyName,freelancer:ctx.project.hiredFreelancerId.displayName,terms:agreementText,createdAt:at,milestones:ctx.project.milestones.map(m=>({title:m.title,description:m.description,amount:m.amount,durationDays:m.durationDays,dueDate:m.dueDate,deliverables:[...(m.deliverables || []).map(item=>({name:item.name,url:item.url})),...(m.deliverable?.url ? [{name:m.deliverable.name,url:m.deliverable.url}] : [])]}))};
      const bothSigned=schedule.signed({...((application.toObject && application.toObject()) || application),...signatureFields});
      application=await Application.findOneAndUpdate({_id:existing._id,status:'ACCEPTED',...(person.role==='CLIENT' ? {clientSignedAt:null} : {signedByFreelancer:{$ne:true}})},{$set:{...signatureFields,agreementText,agreementSnapshot:snapshot,...(bothSigned ? {agreementCompletedAt:at} : {})}},{new:true,session,runValidators:true});
      if(!application)fail(409,'The agreement changed. Refresh before signing.');
      const changes={status:bothSigned ? 'IN_PROGRESS' : ctx.project.status};
      const index=ctx.project.milestones.findIndex(m=>!complete(m)),first=ctx.project.milestones[index];
      const due=bothSigned && first && !first.dueDate && schedule.plusDays(at,first.durationDays);
      if(due){changes[`milestones.${index}.dueDate`]=due;changes[`milestones.${index}.deadlineStartedAt`]=at;}
      project=await Project.findOneAndUpdate({_id:ctx.project._id,updatedAt:ctx.project.updatedAt,hiredFreelancerId:ctx.project.hiredFreelancerId._id,deletedAt:null},{$set:changes},{new:true,session,runValidators:true});
      if(!project)fail(409,'The project changed. Refresh before signing.');
      const recipient=person.role==='CLIENT' ? {recipientUserId:ctx.project.hiredFreelancerId.userId,recipientFreelancerId:ctx.project.hiredFreelancerId._id} : {recipientUserId:ctx.project.clientId._id,recipientClientId:ctx.project.clientId._id};
      await Notification.create([{...recipient,type:'milestone',title:bothSigned ? 'Agreement signed by both participants' : 'Project agreement signature recorded',description:`${person.role==='CLIENT' ? 'The client' : 'The freelancer'} signed the agreement for ${project.title}.${bothSigned ? ' The milestone deadline has begun. Arrange funding before work starts.' : ' The other participant must also sign.'}`,tag:'agreement_signed',metadata:{projectId:project._id,applicationId:application._id}}],{session});
    });
    await invalidate(await context(user,id(project)));
    return {success:true,application,project};
  }finally{await session.endSession();}
}
module.exports={sign};
