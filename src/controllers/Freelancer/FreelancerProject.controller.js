const marketplace = require('../../services/marketplacePresentation.service');
const {selectSessionToken}=require('../../services/sessionCookies.service');
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const Project = require("../../models/Client/Project.model");
const ApplicationTracker = require("../../models/Client/application.model");
const Client = require("../../models/Client/Client.model");
const FreelancerDeliverable = require("../../models/Freelancer/freelancer_deliverable.model");
const Freelancer = mongoose.models.Freelancer || (require("../../models/Freelancer/Freelancer.model").Schema ? mongoose.model("Freelancer") : null);
const NotificationService = require("../../services/notification.service");
const Notification = require('../../models/Freelancer/Notification.model').Schema;
const {delCache}=require('../../config/redis');
const PLATFORM_TERMS='All deliverables created under this project transfer to the client upon full milestone release. Both parties agree to hold proprietary data and credentials in strict confidentiality.';
async function ownFreelancer(req) { return req.user?.role==='FREELANCER' ? Freelancer.findOne({userId:req.user.id}) : null; }


/**
 * Get all Open Projects for Freelancers to browse & apply
 */
async function Get_project(req, res) {
  try {
    const person=req.user ? await require('../../services/workWorkflow.service').actor(req.user) : null;
    if(person && person.role!=='FREELANCER')return res.status(403).json({success:false,message:'Freelancer account required.'});
    const openStatuses = marketplace.publishedStates;

    const {page,limit,skip}=require('../../services/listPagination.service').pageOptions(req.query);
    const search=typeof req.query?.search==='string' ? req.query.search.trim().slice(0,200) : '';
    const match={deletedAt:null,status:{$in:openStatuses},hiredFreelancerId:null};
    if(search)match.$or=['title','description','category','skills'].map(field=>({[field]:{$regex:search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'}}));
    const result=await Project.aggregate([
      {$match:match},
      {$lookup:{from:ApplicationTracker.collection.name,let:{project:'$_id'},pipeline:[{$match:{$expr:{$and:[{$eq:['$projectId','$$project']},{$eq:['$status','ACCEPTED']}]}}},{$limit:1},{$project:{_id:1}}],as:'accepted'}},
      {$match:{'accepted.0':{$exists:false}}},
      {$sort:{createdAt:-1,_id:-1}},
      {$facet:{rows:[{$skip:skip},{$limit:limit},{$project:Object.fromEntries(marketplace.projectProjection.split(' ').map(field=>[field,1]))}],total:[{$count:'count'}]}}
    ]);
    const projects=await Project.populate(result[0]?.rows || [],{path:'clientId',select:'fullName name companyName'});
    const total=result[0]?.total[0]?.count || 0;
    const matches=person ? await require('../../services/matching.service').forPairs(projects.map(project=>({projectId:project._id,freelancerId:person.freelancerId}))) : [];
    return res.status(200).json({
      success: true,
      projects: projects.map((project,index)=>({...marketplace.project(project),match:matches[index] || null})),
      pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+projects.length<total},
    });
  } catch (error) {
    console.error("Error in Get_project:", error);
    return res.status(error.status || 500).json({
      success: false,
      message: "Failed to get projects",
    });
  }
}

/**
 * Get single Project by ID
 */
async function get_project_by_id(req, res) {
  try {
    const project_id = req.params.id;
    if (!project_id) {
      return res.status(400).json({
        success: false,
        message: "Project ID is required",
      });
    }

    const project = await Project.findById(project_id)
      .select(marketplace.projectProjection).populate("clientId", "fullName name companyName")
      .populate("client", "fullName name companyName")
      .populate("hiredFreelancer", "displayName headline profilePhoto");

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    if(project.hiredFreelancerId) return res.json(await require('../../services/workWorkflow.service').projectDetail(req.user,project_id));
    if (!marketplace.publishedStates.includes(project.status)) return res.status(404).json({success:false,message:"Project not found or unavailable."});
    const publicProject = marketplace.project(project);
    return res.status(200).json({
      success: true,
      project: publicProject,
      milestones: publicProject.milestones,
    });
  } catch (error) {
    console.error("Error in get_project_by_id:", error);
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Unable to load project",
    });
  }
}

/**
 * Withdraw a Freelancer's submitted Proposal
 */
async function WithdrawProposal(req,res) {
  try {
    const freelancer=await ownFreelancer(req);
    if(!freelancer)return res.status(403).json({success:false,message:'Freelancer access required.'});
    const application=await ApplicationTracker.findOneAndUpdate({projectId:req.body.projectId,freelancerId:{$in:[freelancer._id,req.user.id]},status:{$in:['APPLIED','VIEWED','SHORTLISTED']}},{$set:{status:'WITHDRAWN',withdrawnAt:new Date()}},{new:true});
    if(!application)return res.status(409).json({success:false,message:'This proposal cannot be withdrawn.'});
    return res.json({success:true,application});
  } catch {return res.status(500).json({success:false,message:'Unable to withdraw proposal.'});}
}

/**
 * Submit a proposal for a project
 */
async function SubmitProposal(req, res) {
  try {
    const {
      projectId,
      coverletter,
      bidamount,
      currency,
      duration,
      startDate,
      weeklyHours,
      timezone,
    } = req.body;

    if (
      !projectId ||
      !coverletter ||
      !bidamount ||
      !currency ||
      !duration ||
      !startDate ||
      !weeklyHours ||
      !timezone
    ) {
      return res.status(400).json({
        success: false,
        message: "Project ID, cover letter, bid amount, currency, duration, start date, weekly hours, and timezone are required",
      });
    }

    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    const freelancer=await ownFreelancer(req);
    if(!freelancer)return res.status(403).json({success:false,message:'Freelancer access required.'});
    const freelancerProfileId=freelancer._id;
    if(!marketplace.publishedStates.includes(project.status) || project.hiredFreelancerId)return res.status(409).json({success:false,message:'This project is not accepting applications.'});
    if(!Number.isFinite(Number(bidamount)) || Number(bidamount)<=0 || Number(bidamount)>100000000 || !['INR','USD'].includes(currency) || typeof coverletter!=='string' || coverletter.length>10000)return res.status(400).json({success:false,message:'Enter a valid proposal and positive bid.'});
    let application;
    const session=await mongoose.startSession();
    try {
      await session.withTransaction(async()=>{
        // A write to the project serializes competing submissions and acceptance.
        const open=await Project.findOneAndUpdate({_id:projectId,deletedAt:null,status:{$in:marketplace.publishedStates},hiredFreelancerId:null},{$inc:{applicationRevision:1}},{session,new:true});
        if(!open)throw Object.assign(new Error('This project is not accepting applications.'),{status:409});
        if(await ApplicationTracker.exists({projectId,status:'ACCEPTED'}).session(session))throw Object.assign(new Error('This project already has an accepted application.'),{status:409});
        if(await ApplicationTracker.exists({projectId,freelancerId:{$in:[freelancerProfileId,req.user.id]}}).session(session))throw Object.assign(new Error('You have already submitted a proposal for this project.'),{status:409});
        application=new ApplicationTracker({projectId,coverletter,bidamount:Number(bidamount),currency,duration,startDate,weeklyHours,timezone,status:'APPLIED',clientId:open.clientId,freelancerId:freelancerProfileId});
        await application.save({session});
      });
    }finally{await session.endSession();}

    await application.populate([
      { path: "projectId" },
      { path: "clientId", select: "fullName name email phonenumber companyName" },
      { path: "freelancerId", select: "displayName headline profilePhoto hourlyRate rating skills" },
    ]);

    return res.status(201).json({
      success: true,
      message: "Proposal submitted successfully",
      application,
    });
  } catch (error) {
    return res.status(error.code===11000 ? 409 : error.status || 500).json({success:false,message:error.code===11000 ? 'You have already submitted a proposal for this project.' : error.status ? error.message : 'Unable to submit your proposal. Please try again.'});
  }
}

/**
 * Get all Applications submitted by the authenticated Freelancer
 */
async function Get_Applications(req, res) {
  try {
    if(req.user?.role!=='FREELANCER')return res.status(403).json({success:false,message:'Freelancer account required.'});
    let decoded = req.user || null;

    if (!decoded) {
      let token = selectSessionToken(req,'FREELANCER');
      if (!token && req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
        token = req.headers.authorization.split(" ")[1];
      }
      if (token) {
        try {
          decoded = jwt.verify(token, process.env.JWT_SECRET || "JUSTFAI");
        } catch (err) {
          // invalid token
        }
      }
    }

    if (!decoded || (!decoded.id && !decoded.freelancerId)) {
      return res.status(401).json({
        success: false,
        message: "Authentication token not found or invalid",
      });
    }

    const FreelancerModel =
      mongoose.models.Freelancer ||
      (require("../../models/Freelancer/Freelancer.model").Schema
        ? mongoose.model("Freelancer")
        : null);

    let flDoc = null;
    if (decoded.freelancerId && mongoose.Types.ObjectId.isValid(decoded.freelancerId)) {
      flDoc = await FreelancerModel.findById(decoded.freelancerId);
    }
    if (!flDoc && decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
      flDoc = await FreelancerModel.findOne({ userId: decoded.id });
    }

    // Collect all valid IDs associated with this freelancer (both User._id and Freelancer._id)
    const possibleIds = [];
    if (decoded.freelancerId && mongoose.Types.ObjectId.isValid(decoded.freelancerId)) {
      possibleIds.push(new mongoose.Types.ObjectId(decoded.freelancerId));
    }
    if (decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
      possibleIds.push(new mongoose.Types.ObjectId(decoded.id));
    }
    if (flDoc) {
      if (flDoc._id) possibleIds.push(flDoc._id);
      if (flDoc.userId && mongoose.Types.ObjectId.isValid(flDoc.userId)) {
        possibleIds.push(new mongoose.Types.ObjectId(flDoc.userId));
      }
    }

    const uniqueIdStrings = [...new Set(possibleIds.map((id) => id.toString()))];
    const uniqueObjectIds = uniqueIdStrings.map((id) => new mongoose.Types.ObjectId(id));

    if (uniqueObjectIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid freelancer ID in token",
      });
    }

    const applicationQuery={freelancerId:{$in:uniqueObjectIds}};
    const tabs={active:{$nin:['ACCEPTED','REJECTED','WITHDRAWN']},shortlisted:'SHORTLISTED',accepted:'ACCEPTED',archived:{$in:['REJECTED','WITHDRAWN']}};
    if(req.query.status && req.query.status!=='all') {
      if(!tabs[req.query.status])return res.status(400).json({success:false,message:'Invalid application filter.'});
      applicationQuery.status=tabs[req.query.status];
    }
    if(req.query.applicationId) {
      if(!mongoose.Types.ObjectId.isValid(req.query.applicationId))return res.status(400).json({success:false,message:'Invalid application ID.'});
      applicationQuery._id=req.query.applicationId;
    }
    const counts=await ApplicationTracker.aggregate([{$match:{freelancerId:{$in:uniqueObjectIds}}},{$group:{_id:'$status',count:{$sum:1}}}]);
    const applicationsQuery = ApplicationTracker.find(applicationQuery)
      .populate({
        path: "projectId",
        populate: {
          path: "clientId",
          select: "fullName name email phonenumber companyName",
        },
      })
      .populate(
        "clientId",
        "fullName name email phonenumber companyName"
      )
      .sort({createdAt:-1,_id:-1});
    const {records:applications,pagination}=await require('../../services/listPagination.service').paginate(applicationsQuery,req.query,()=>ApplicationTracker.countDocuments(applicationQuery));
    const matches=flDoc ? await require('../../services/matching.service').forPairs(applications.map(application=>({projectId:application.projectId?._id || application.projectId,freelancerId:flDoc._id,application:{bidamount:application.bidamount,currency:application.currency}}))) : [];
    return res.status(200).json({
      success: true,
      pagination,
      counts:Object.fromEntries(counts.map(row=>[row._id,row.count])),
      applications:applications.map((application,index)=>({...((application.toObject && application.toObject()) || application),match:matches[index] || null})),
    });
  } catch (error) {
    console.error("Get Applications Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get applications",
    });
  }
}

/**
 * Update Application Status (e.g., ACCEPTED, REJECTED, SHORTLISTED)
 */
async function Update_Application_Status(req,res) {
  const {applicationId}=req.params; const {status}=req.body;
  if(req.user?.role!=='CLIENT')return res.status(403).json({success:false,message:'Only the project owner can review applications.'});
  if(!mongoose.Types.ObjectId.isValid(applicationId) || !['VIEWED','SHORTLISTED','ACCEPTED','REJECTED'].includes(status))return res.status(400).json({success:false,message:'Invalid application action.'});
  let session;
  try {
    const application=await ApplicationTracker.findById(applicationId);
    if(!application)return res.status(404).json({success:false,message:'Application not found.'});
    const project=await Project.findOne({_id:application.projectId,clientId:req.user.id,deletedAt:null});
    if(!project)return res.status(404).json({success:false,message:'Application not found.'});
    if(application.status===status)return res.json({success:true,application});
    if(['ACCEPTED','REJECTED','WITHDRAWN'].includes(application.status) || (status==='VIEWED' && application.status!=='APPLIED'))return res.status(409).json({success:false,message:'This application cannot make that status transition.'});
    const freelancer=await Freelancer.findById(application.freelancerId) || await Freelancer.findOne({userId:application.freelancerId});
    if(!freelancer)return res.status(409).json({success:false,message:'The freelancer profile is unavailable.'});
    session=await mongoose.startSession();
    let updated, notification;
    await session.withTransaction(async()=>{
      const now=new Date();
      if(status==='ACCEPTED') {
        if(project.financePolicyVersion){const cents=require('../../services/financeRules.service').minor;if(application.currency!==project.currency||cents(application.bidamount)!==cents(project.Budget))throw Object.assign(new Error('The bid must match the published currency and milestone total. Agree on a revised bid before accepting.'),{status:409});await require('../../models/Finance.model').Allocation.updateMany({projectId:project._id},{$set:{freelancerUserId:freelancer.userId}},{session});}
        const assigned=await Project.findOneAndUpdate({_id:project._id,clientId:req.user.id,deletedAt:null,hiredFreelancerId:null,status:{$in:['OPEN','Active','Awaiting Review']}},{$set:{status:'HIRED',hiredFreelancerId:freelancer._id}},{new:true,session});
        if(!assigned)throw Object.assign(new Error('This project already has a selected freelancer or is no longer open.'),{status:409});
      }
      const changes={status,clientId:project.clientId};
      if(status==='VIEWED')changes.viewedAt=now;
      if(status==='REJECTED')changes.rejectedAt=now;
      if(status==='ACCEPTED') {changes.acceptedAt=now;changes.freelancerId=freelancer._id;changes.agreementText=project.termsType==='CLIENT_DEFINED' ? project.customTerms : PLATFORM_TERMS;}
      updated=await ApplicationTracker.findOneAndUpdate({_id:application._id,status:application.status},{$set:changes},{new:true,session});
      if(!updated)throw Object.assign(new Error('This application has changed. Refresh and try again.'),{status:409});
      [notification]=await Notification.create([{recipientUserId:freelancer.userId,recipientFreelancerId:freelancer._id,type:'proposal',title:status==='ACCEPTED' ? 'Application accepted' : `Application ${status.toLowerCase()}`,description:status==='ACCEPTED' ? `Your application for “${project.title}” has been accepted. Review the project agreement.` : `Your application for “${project.title}” is now ${status.toLowerCase()}.`,tag:status.toLowerCase(),metadata:{projectId:project._id,applicationId:application._id,clientId:project.clientId,status}}],{session});
    });
    // Notification is committed in the durable outbox; the worker handles delivery.
    await delCache(`projects:client:${project.clientId}`).catch(()=>{});
    await delCache(`project:${project._id}`).catch(()=>{});
    return res.json({success:true,application:updated});
  } catch(error) {return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to update this application. Please try again.'});}
  finally {if(session)await session.endSession();}
}

/**
 * Digitally Sign Contract for an Accepted Proposal
 */
async function Sign_Application_Contract(req,res) {
  try { return res.json(await require('../../services/workWorkflow.service').signAgreement(req.user,req.params.applicationId,req.body)); }
  catch(error) { return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to sign the agreement. Please try again.'}); }
}

const freelancer_deliverables = require('../WorkWorkflow.controller').submit;
async function get_freelancer_deliverables(req,res) {
  try {
    const projectId=req.query.projectId || req.query.Project_id;
    const milestoneId=req.query.milestoneId || req.query.MilestoneId;
    const data=await require('../../services/workWorkflow.service').milestoneDetail(req.user,projectId,milestoneId,req.query.page);
    return res.json({...data,deliverables:data.submissions});
  } catch(error) { return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to load delivery history.'}); }
}



module.exports = {Get_project,get_project_by_id,SubmitProposal,Get_Applications,Update_Application_Status,Sign_Application_Contract,WithdrawProposal,freelancer_deliverables,get_freelancer_deliverables};
