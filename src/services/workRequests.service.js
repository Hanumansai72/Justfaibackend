const mongoose=require('mongoose');
async function mutate({ctx,allowed,session,action,body,at,updateProject,notification,id,validId,fail}) {
  const extension=action.startsWith('extension-'),review=action.endsWith('review');
  if(extension ? review ? !allowed.owner : !allowed.assigned : !allowed.canRequestChange) fail(extension ? 403 : 409,extension ? 'Only the assigned freelancer can request extensions and only the client can review them.' : 'Scope changes require a signed, active project and an unfinished milestone.');
  const field=extension ? 'deadlineExtensions' : 'changeRequests';
  const requests=(ctx.milestone[field] || []).map(request=>request.toObject ? request.toObject() : {...request});
  let change={},event;
  if(!review){
    const fields={reason:typeof body.reason==='string' ? body.reason.trim() : ''};
    if(!fields.reason || fields.reason.length>3000 || typeof body.requestKey!=='string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(body.requestKey)) fail(400,'Provide a reason and a valid request key.');
    if(extension){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(body.requestedDueDate || ''))fail(400,'Choose a valid deadline.');
      fields.requestedDueDate=new Date(`${body.requestedDueDate}T23:59:59.999Z`);
      if(!Number.isFinite(fields.requestedDueDate.getTime()) || fields.requestedDueDate.toISOString().slice(0,10)!==body.requestedDueDate)fail(400,'Choose a valid deadline.');
    }else{
      for(const [name,max] of [['title',160],['proposedChange',10000],['impact',3000]]){
        fields[name]=typeof body[name]==='string' ? body[name].trim() : '';
        if((name!=='impact' && !fields[name]) || fields[name].length>max)fail(400,'Provide a change title and proposed scope within the field limits.');
      }
    }
    const prior=requests.find(request=>request.requestKey===body.requestKey);
    if(prior){
      const same=Object.keys(fields).every(name=>name==='requestedDueDate' ? new Date(prior[name]).getTime()===fields[name].getTime() : prior[name]===fields[name]);
      if(!same || id(prior.requestedBy)!==id(ctx.person.userId))fail(409,'This key belongs to another request.');
      return true;
    }
    if(requests.length>=20 || requests.some(request=>request.status==='PENDING'))fail(409,'Review the pending request before creating another. A milestone supports up to twenty requests of each type.');
    if(extension){
      if(!allowed.canRequestExtension)fail(409,'This milestone cannot receive an extension request.');
      if(fields.requestedDueDate<=new Date(ctx.milestone.dueDate) || fields.requestedDueDate<=at || fields.requestedDueDate-new Date(ctx.milestone.dueDate)>365*86400000)fail(400,'Choose a deadline later than today and the current deadline, within one year.');
      fields.previousDueDate=ctx.milestone.dueDate;
    }
    requests.push({_id:new mongoose.Types.ObjectId().toHexString(),...fields,requestKey:body.requestKey,requestedBy:ctx.person.userId,requestedRole:ctx.person.role,requestedAt:at,status:'PENDING'});
    event=extension ? 'extension_requested' : 'change_requested';
  }else{
    if(!['APPROVED','REJECTED'].includes(body.decision))fail(400,'Choose approve or decline.');
    const request=requests.find(request=>id(request)===id(validId(body.requestId)));
    if(!request)fail(404,'Request not found.');
    if(!extension && (id(request.requestedBy)===id(ctx.person.userId) || request.requestedRole===ctx.person.role))fail(403,'The other participant must review this scope change.');
    const reviewComment=typeof body.comment==='string' ? body.comment.trim() : '';
    if(reviewComment.length>3000 || (body.decision==='REJECTED' && !reviewComment))fail(400,'Explain a declined request in 1–3000 characters.');
    if(request.status===body.decision){if((request.reviewComment || '')!==reviewComment)fail(409,'A different decision has already been recorded.');return true;}
    if(request.status!=='PENDING' || (extension && !allowed.canReviewExtension))fail(409,'This request cannot currently be reviewed.');
    if(extension && body.decision==='APPROVED'){
      if(new Date(request.requestedDueDate)<=at || new Date(request.previousDueDate).getTime()!==new Date(ctx.milestone.dueDate).getTime())fail(409,'The proposed deadline expired or the current deadline changed.');
      change.dueDate=request.requestedDueDate;
    }
    Object.assign(request,{status:body.decision,reviewedAt:at,reviewedBy:ctx.person.userId,reviewComment});
    event=`${extension ? 'extension' : 'change'}_${body.decision==='APPROVED' ? 'approved' : 'rejected'}`;
  }
  await updateProject(ctx,session,{...change,[field]:requests},event,at);
  await notification(ctx,session,event);
  return false;
}
module.exports={mutate};
