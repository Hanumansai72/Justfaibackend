const { ProjectModel } = require("../../models");
const ChatMessage = require("../../models/Chat/Message.model");
const { getIO } = require("../../socket");

/**
 * Get message history for a specific project
 */
const chat=require('../../services/chat.service');
const respondError=(res,error)=>res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Chat request failed. Please retry.'});
exports.getProjectMessages=async(req,res)=>{try {res.set?.('Cache-Control','private, no-store');return res.json(await chat.history(req.user,req.params.projectId,req.query));}catch(error){return respondError(res,error);}};
exports.markMessagesRead=async(req,res)=>{try{const receipt=await chat.read(req.user,req.params.projectId,req.body?.through);const io=getIO();if(io && receipt.through)io.to('project:'+req.params.projectId).emit('messages:read',receipt);return res.json({success:true,...receipt});}catch(error){return respondError(res,error);}};
exports.sendMessage=async(req,res)=>{try{const io=getIO();const online=io ? (await io.in('project:'+req.params.projectId).fetchSockets()).some(socket=>socket.data.userId!==String(req.user.id)) : false;const result=await chat.send(req.user,req.params.projectId,req.body,req.files||[],online);if(io && result.created)io.to('project:'+req.params.projectId).emit('message:new',result.message);return res.status(result.created?201:200).json({success:true,message:result.message});}catch(error){return respondError(res,error);}};
exports.downloadDocument=async(req,res)=>{try{res.set('Cache-Control','private, no-store');return res.json({success:true,url:await chat.download(req.user,req.params.messageId,req.params.assetId)});}catch(error){return respondError(res,error);}};

/**
 * Get all project conversations for the authenticated user
 */
exports.getConversations=async(req,res)=>{
  try {
    const mongoose=require('mongoose');
    const participant=await require('../../services/workWorkflow.service').actor(req.user);
    const userId=new mongoose.Types.ObjectId(participant.userId);
    const scope={deletedAt:null,...(participant.role==='CLIENT' ? {clientId:new mongoose.Types.ObjectId(participant.clientId)} : {hiredFreelancerId:new mongoose.Types.ObjectId(participant.freelancerId)})};
    if(req.query?.projectId && req.query.projectId!=='all') {
      if(!mongoose.Types.ObjectId.isValid(req.query.projectId))return res.status(400).json({success:false,message:'Invalid project ID.'});
      scope._id=new mongoose.Types.ObjectId(req.query.projectId);
    }
    const {page,limit,skip}=require('../../services/listPagination.service').pageOptions(req.query);
    const pipeline=[{$match:scope},
      {$lookup:{from:ChatMessage.collection.name,let:{project:'$_id'},pipeline:[{$match:{$expr:{$eq:['$projectId','$$project']}}},{$sort:{createdAt:-1,_id:-1}},{$limit:1},{$project:{content:1,senderName:1,createdAt:1,status:1}}],as:'last'}},
      {$lookup:{from:ChatMessage.collection.name,let:{project:'$_id'},pipeline:[{$match:{senderId:{$ne:userId},status:{$ne:'read'},$expr:{$eq:['$projectId','$$project']}}},{$count:'count'}],as:'unread'}},
      {$lookup:{from:participant.role==='CLIENT' ? require('../../models/Freelancer/Freelancer.model').Schema.collection.name : require('../../models/Client/Client.model').collection.name,localField:participant.role==='CLIENT' ? 'hiredFreelancerId' : 'clientId',foreignField:'_id',pipeline:[{$project:{displayName:1,fullName:1,companyName:1,profilePhoto:1}}],as:'party'}},
      {$set:{lastMessage:{$arrayElemAt:['$last',0]},otherParty:{$arrayElemAt:['$party',0]},unreadCount:{$ifNull:[{$arrayElemAt:['$unread.count',0]},0]}}}
    ];
    const filter=req.query?.filter;
    if(filter==='Unread')pipeline.push({$match:{unreadCount:{$gt:0}}});
    if(['Active Projects','accepted'].includes(filter))pipeline.push({$match:{status:{$nin:['COMPLETED','Archived']}}});
    const search=String(req.query?.search || '').trim().slice(0,200).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(search)pipeline.push({$match:{$or:['title','otherParty.displayName','otherParty.fullName','otherParty.companyName','lastMessage.content'].map(field=>({[field]:{$regex:search,$options:'i'}}))}});
    const [result]=await ProjectModel.aggregate([...pipeline,{$facet:{rows:[{$sort:{'lastMessage.createdAt':-1,updatedAt:-1,_id:-1}},{$skip:skip},{$limit:limit},{$project:{title:1,category:1,Budget:1,status:1,otherParty:1,lastMessage:1,unreadCount:1}}],total:[{$count:'total'}]}}]);
    const conversations=(result?.rows || []).map(project=>({id:project._id,projectId:project._id,title:project.title,category:project.category,budget:project.Budget,status:project.status,
      otherParty:{id:project.otherParty?._id || null,name:project.otherParty?.displayName || project.otherParty?.fullName || project.otherParty?.companyName || 'Unassigned freelancer',avatar:project.otherParty?.profilePhoto || '',role:participant.role==='CLIENT' ? 'Freelancer' : 'Client'},lastMessage:project.lastMessage || null,unreadCount:project.unreadCount || 0}));
    const total=result?.total[0]?.total || 0;
    res.set?.('Cache-Control','private, no-store');
    return res.json({success:true,conversations,pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+conversations.length<total}});
  }catch(error){return respondError(res,error);}
};
