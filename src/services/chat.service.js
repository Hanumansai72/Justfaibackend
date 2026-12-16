const mongoose=require('mongoose');
const {createHash}=require('node:crypto');
const Message=require('../models/Chat/Message.model');
const work=require('./workWorkflow.service');
const storage=require('./deliveryFiles.service');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const validId=value=>{if(!mongoose.Types.ObjectId.isValid(value))fail(400,'Invalid chat reference.');return value;};
function publicMessage(value){const message=value.toObject ? value.toObject() : {...value};delete message.requestKey;delete message.requestHash;message.attachments=(message.attachments||[]).map(a=>{const asset=a.toObject ? a.toObject() : {...a};delete asset.publicId;return asset;});return message;}
function validate(body,files=[]){
 const content=typeof body.content==='string' ? body.content.trim() : '';
 if(content.length>5000 || (!content && !files.length))fail(400,'Enter a message or attach a document. Messages can contain up to 5,000 characters.');
 if(body.attachments && (!Array.isArray(body.attachments) || body.attachments.length))fail(400,'Documents must be uploaded through the chat composer.');
 if(typeof body.requestKey!=='string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(body.requestKey))fail(400,'A valid message request key is required.');
 storage.validate(files);
 const requestHash=createHash('sha256').update(JSON.stringify({content,files:files.map(file=>({name:file.originalname,mime:file.mimetype,hash:createHash('sha256').update(file.buffer).digest('hex')}))})).digest('hex');
 return {content,requestKey:body.requestKey,requestHash};
}
async function send(user,projectId,body,files=[],delivered=false){
 const ctx=await work.context(user,validId(projectId));if(!ctx.project.hiredFreelancerId)fail(409,'Assign a freelancer before messaging.');
 const input=validate(body,files);const key={projectId,senderId:ctx.person.userId,requestKey:input.requestKey};
 const previous=await Message.findOne(key).select('+requestKey +requestHash');
 if(previous){if(previous.requestHash!==input.requestHash)fail(409,'This message key was already used for different content.');return {message:publicMessage(previous),created:false};}
 await require('./chatRate.service').consume(ctx.person.userId);
 const assets=await storage.upload(files,{folder:'justfai-chat'});
 try {
  // Recheck ownership after upload; a reassignment must not authorize stale writes.
  await work.context(user,projectId);
  const participant=ctx.person.role==='CLIENT' ? ctx.project.clientId : ctx.project.hiredFreelancerId;
  const saved=await Message.create({projectId,senderId:ctx.person.userId,senderRole:ctx.person.role.toLowerCase(),senderName:participant.fullName || participant.displayName || participant.companyName || 'Project participant',senderAvatar:participant.profilePhoto || '',...input,attachments:assets,status:delivered?'delivered':'sent',readBy:[{userId:ctx.person.userId,readAt:new Date()}]});
  return {message:publicMessage(saved),created:true};
 }catch(error){await storage.remove(assets);if(error.code===11000){const saved=await Message.findOne(key).select('+requestKey +requestHash');if(saved?.requestHash===input.requestHash)return {message:publicMessage(saved),created:false};fail(409,'This message key was already used for different content.');}throw error;}
}
async function history(user,projectId,{before,after,limit=50}={}){
 await work.context(user,validId(projectId));if(before && after)fail(400,'Use one chat cursor.');
 const query={projectId};if(before || after)query._id={[before?'$lt':'$gt']:new mongoose.Types.ObjectId(validId(before||after))};
 const size=Math.max(1,Math.min(100,parseInt(limit,10)||50));
 const rows=await Message.find(query).sort({_id:after?1:-1}).limit(size+1).lean();const hasMore=rows.length>size;const messages=rows.slice(0,size);if(!after)messages.reverse();
 return {success:true,projectId,messages:messages.map(publicMessage),hasMore,nextCursor:messages.length ? String(after?messages.at(-1)._id:messages[0]._id):null};
}
async function read(user,projectId,through){
 const ctx=await work.context(user,validId(projectId));
 if(!through)return {projectId,readByUserId:ctx.person.userId,through:null};
 validId(through);const exists=await Message.exists({_id:through,projectId});if(!exists)fail(404,'Message not found in this project.');
 await Message.updateMany({projectId,_id:{$lte:new mongoose.Types.ObjectId(through)},senderId:{$ne:ctx.person.userId},status:{$ne:'read'}},{$set:{status:'read'},$addToSet:{readBy:{userId:ctx.person.userId,readAt:new Date()}}});
 return {projectId,readByUserId:ctx.person.userId,through};
}
async function download(user,messageId,assetId){
 const message=await Message.findById(validId(messageId));if(!message)fail(404,'Message not found.');await work.context(user,String(message.projectId));
 const asset=message.attachments.find(a=>String(a._id)===String(validId(assetId)));if(!asset?.publicId)fail(404,'Document unavailable.');return storage.downloadUrl(asset);
}
module.exports={send,history,read,download,validate,publicMessage};
