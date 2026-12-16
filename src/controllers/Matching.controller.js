const mongoose=require('mongoose');
const Project=require('../models/Client/Project.model');
const Client=require('../models/Client/Client.model');
const Freelancer=require('../models/Freelancer/Freelancer.model').Schema;
const workflow=require('../services/workWorkflow.service');
const matching=require('../services/matching.service');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
async function ownedProject(user,projectId){
 if(user?.role!=='CLIENT')fail(403,'Client account required.');
 if(!mongoose.Types.ObjectId.isValid(projectId))fail(400,'Invalid project ID.');
 const client=await Client.findById(user.id);if(!client || client.status!=='ACTIVE')fail(403,'Active client account required.');
 const project=await Project.findOne({_id:projectId,clientId:client._id,deletedAt:null});if(!project)fail(404,'Project not found.');return project;
}
async function self(req,res){try{
 if(req.user?.role!=='FREELANCER')fail(403,'Freelancer account required.');
 if(!mongoose.Types.ObjectId.isValid(req.params.projectId))fail(400,'Invalid project ID.');
 const person=await workflow.actor(req.user),project=await Project.findOne({_id:req.params.projectId,deletedAt:null});
 if(!project || !(['OPEN','Active'].includes(project.status) && !project.hiredFreelancerId) && String(project.hiredFreelancerId)!==String(person.freelancerId))fail(404,'Project not found.');
 const Application=require('../models/Client/application.model');
 const application=await Application.findOne({projectId:project._id,freelancerId:person.freelancerId}).select('bidamount currency').lean();
 const [match]=await matching.forPairs([{projectId:project._id,freelancerId:person.freelancerId,application}]);return res.json({success:true,match});
}catch(error){return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to calculate project fit.'});}}
async function review(req,res){try{
 const project=await ownedProject(req.user,req.params.projectId);
 if(!['COMPLETED','CLOSED'].includes(project.status) || !project.hiredFreelancerId)fail(409,'Reviews are available after the project is completed.');
 const owner=await Client.findById(req.user.id);
 if(owner.email){const assigned=await Freelancer.findById(project.hiredFreelancerId).select('userId').lean();const account=assigned && await require('../models/User.model').Schema.findById(assigned.userId).select('email').lean();if(account?.email?.toLowerCase()===owner.email.toLowerCase())fail(403,'You cannot review your own work.');}
 const rating=req.body.rating,comment=req.body.comment ?? '';
 if(!Number.isInteger(rating) || rating<1 || rating>5 || typeof comment!=='string' || comment.length>3000)fail(400,'Choose a rating from 1 to 5 and a comment up to 3000 characters.');
 const updated=await Freelancer.findOneAndUpdate({_id:project.hiredFreelancerId,'reviews.projectId':{$ne:project._id}},{$push:{reviews:{projectId:project._id,clientId:project.clientId,rating,comment:comment.trim(),createdAt:new Date()}}},{new:true,runValidators:true}).select('_id');
 if(!updated)fail(409,'A review has already been recorded for this project.');
 return res.status(201).json({success:true,message:'Verified project review recorded.'});
}catch(error){return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to record review.'});}}
module.exports={ownedProject,self,review};
