const {paginate}=require('../../services/listPagination.service');
const mongoose = require("mongoose");
const Project = require("../../models/Client/Project.model");
const Client = require("../../models/Client/Client.model");
const Freelancer = require("../../models/Freelancer/Freelancer.model");
const ApplicationTracker = require("../../models/Client/application.model");
const NotificationService = require("../../services/notification.service");
const jwt = require("jsonwebtoken");
const { getCache, setCache, delCache } = require("../../config/redis");
const { createHash } = require('node:crypto');
const documentStorage = require('../../services/deliveryFiles.service');
const { validateProjectCreation, ProjectInputError } = require('../../validation/projectCreation');


/**
 * Create a new Client Project
 */
async function createProject(req, res) {
  let client;
  let requestKey;
  let requestHash;
  let uploadedDocuments = [];
  let documentsCommitted = false;
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized. Client ID not found in token." });
    }
    if (req.user?.role !== 'CLIENT') return res.status(403).json({ message:'Only client accounts can create projects.' });

    const pdrFiles = req.files?.pdr || [];
    const referenceFiles = req.files?.references || [];
    if(pdrFiles.length !== 1 || !/\.(pdf|docx)$/i.test(pdrFiles[0].originalname)) return res.status(400).json({message:'Upload one required PDR document as PDF or DOCX.'});
    const documentFiles = [...pdrFiles,...referenceFiles];
    documentStorage.validate(documentFiles);
    const fundingPlan=req.body.fundingPlan;
    if(!['full','milestone'].includes(fundingPlan))return res.status(400).json({message:'Choose first milestone or full-project demo funding.'});
    const projectInput = validateProjectCreation(req.body, {requirePdr:false});
    if(!['INR','USD'].includes(projectInput.currency))return res.status(400).json({message:'Demo project funding supports INR and USD.'});
    requestKey = req.headers?.['idempotency-key'];
    if(!requestKey)return res.status(400).json({message:'A creation request key is required for funded publishing.'});
    if (requestKey !== undefined && (typeof requestKey !== 'string' || !/^[a-zA-Z0-9-]{16,100}$/.test(requestKey))) return res.status(400).json({ message:'Invalid creation request key.' });
    requestHash = createHash('sha256').update(JSON.stringify([projectInput,fundingPlan])).update(JSON.stringify(documentFiles.map(file => [file.originalname,file.mimetype,createHash('sha256').update(file.buffer).digest('hex')]))).digest('hex');

    // Locate client by User ID or Email
    client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    if (!client) {
      return res.status(404).json({ message: "Client profile not found. Please log in again." });
    }

    if (client.status !== 'ACTIVE') return res.status(403).json({message:'This client account cannot create projects.'});
    if (requestKey) {
      await Project.init();
      const existing = await Project.findOne({clientId:client._id, creationRequestKey:requestKey}).select('+creationRequestHash');
      if (existing) {
        if (existing.creationRequestHash !== requestHash) return res.status(409).json({message:'This creation request was already used with different project data.'});
        const persisted = existing.toObject(); delete persisted.creationRequestHash; delete persisted.creationRequestKey; for(const key of ['jobMatchState','jobMatchCursor','jobMatchLease','jobMatchLeaseUntil'])delete persisted[key];
        return res.status(200).json({message:'Project already created', project:persisted, replayed:true});
      }
    }

    uploadedDocuments = await documentStorage.upload(documentFiles, {folder:'justfai-project-documents'});
    let newProject;const session=await mongoose.startSession();
    try{await session.withTransaction(async()=>{
    [newProject] = await Project.create([{
      ...projectInput,
      pdrDocument:uploadedDocuments[0],
      referenceFiles:uploadedDocuments.slice(1),
      clientId: client._id,
      status: 'Active',financePolicyVersion:'demo-finance-v1',
      jobMatchState:projectInput.skills.length ? 'pending' : 'none',
      escrowLocked: 0,
      ...(requestKey ? {creationRequestKey:requestKey, creationRequestHash:requestHash} : {}),
    }],{session});
    await require('../../services/finance.service').reserveNew(req.user,newProject,fundingPlan,session);
    });}finally{await session.endSession();}

    documentsCommitted = true;
    // Targeted cache invalidation for client projects
    try { await delCache(`projects:client:${client._id}`); } catch { console.warn('Project created; cache invalidation pending.'); }

    const persisted = newProject.toObject();
    if(persisted.pdrDocument) delete persisted.pdrDocument.publicId;
    (persisted.referenceFiles || []).forEach(file => delete file.publicId); delete persisted.creationRequestHash; delete persisted.creationRequestKey; for(const key of ['jobMatchState','jobMatchCursor','jobMatchLease','jobMatchLeaseUntil'])delete persisted[key];
    res.status(201).json({
      message: "Project posted successfully",
      project: persisted,
    });

  } catch (err) {
    if(uploadedDocuments.length && !documentsCommitted && !err.hasErrorLabel?.('UnknownTransactionCommitResult')) await documentStorage.remove(uploadedDocuments);
    if ([400,403,409,503].includes(err.status)) return res.status(err.status).json({message:err.message});
    if (err instanceof ProjectInputError) return res.status(400).json({message:err.message});
    if (err.code === 11000 && requestKey && client) {
      try {
        const existing = await Project.findOne({clientId:client._id, creationRequestKey:requestKey}).select('+creationRequestHash');
        if (existing?.creationRequestHash === requestHash) {
          const persisted = existing.toObject(); delete persisted.creationRequestHash; delete persisted.creationRequestKey; for(const key of ['jobMatchState','jobMatchCursor','jobMatchLease','jobMatchLeaseUntil'])delete persisted[key];
          return res.status(200).json({message:'Project already created', project:persisted, replayed:true});
        }
        return res.status(409).json({message:'This creation request conflicts with an existing submission.'});
      } catch {
        console.error('CREATE PROJECT ERROR: Duplicate submission lookup unavailable.');
        return res.status(500).json({message:'Unable to confirm project creation. Check your projects before retrying.'});
      }
    }
    console.error('CREATE PROJECT ERROR:', err.name || 'Error');
    res.status(500).json({ message: 'Unable to create project. Please try again.' });
  }
}

/**
 * Get all Freelancers for Client Directory
 */
const get_all_freelancers=require('./ClientTalent.controller').find_all_freelancers;

/**
 * Get all Projects posted by the Client
 */
async function getallproject(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    if (!client || client.status !== 'ACTIVE' || req.user.role !== 'CLIENT') return res.status(403).json({ message: 'Active client account required.' });
    // Read current owner-scoped state so deletion and edits are reflected immediately.
    const query={clientId:client._id,deletedAt:req.query.deleted==='true' ? {$ne:null} : null};
    if(req.query.projectId && req.query.projectId!=='all') {
      if(!mongoose.Types.ObjectId.isValid(req.query.projectId))return res.status(400).json({success:false,message:'Invalid project ID.'});
      query._id=req.query.projectId;
    }
    if(req.query.status && req.query.status!=='All' && req.query.status!=='Deleted') {
      if(!['Active','Hiring','Awaiting Review','Completed','Paused','Archived','Draft','Disputed'].includes(req.query.status))return res.status(400).json({success:false,message:'Invalid project filter.'});
      query.$expr={$eq:[require('../../services/listPagination.service').projectListStatus,req.query.status]};
    }
    if(req.query.search)query.title={$regex:String(req.query.search).trim().slice(0,200).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'};
    const selector=req.query.projection==='selector';
    let rows=Project.find(query).sort({createdAt:-1,_id:-1});
    if(selector)rows=rows.select('_id title');
    const {records:projects,pagination}=await paginate(rows,req.query,()=>Project.countDocuments(query));

    res.status(200).json({ projects,pagination });
  } catch (err) {
    console.error('GET ALL PROJECTS ERROR:', err.name || 'Error');
    res.status(500).json({ message: 'Unable to load projects.' });
  }
}

/**
 * Get Applications submitted to Client's Projects (Excludes WITHDRAWN applications)
 */
async function Get_Applications(req,res) {
  try {
    if(req.user?.role!=='CLIENT')return res.status(403).json({success:false,message:'Client access required.'});
    const owner=await Client.findById(req.user.id);
    if(!owner || owner.status!=='ACTIVE')return res.status(403).json({success:false,message:'Client access restricted.'});
    const {page,limit,skip}=require('../../services/listPagination.service').pageOptions(req.query);
    const scope={'ownedProject.clientId':new mongoose.Types.ObjectId(owner._id),'ownedProject.deletedAt':null};
    if(req.query.projectId){
      if(!mongoose.Types.ObjectId.isValid(req.query.projectId) || !await Project.findOne({_id:req.query.projectId,clientId:owner._id,deletedAt:null}))return res.status(404).json({success:false,message:'Project not found.'});
      scope.projectId=new mongoose.Types.ObjectId(req.query.projectId);
    }
    const status=req.query.status;
    if(status && !['ALL','APPLIED','VIEWED','SHORTLISTED','ACCEPTED','REJECTED','CLOSED'].includes(status))return res.status(400).json({success:false,message:'Invalid application status.'});
    const filter=status && status!=='ALL' ? {status:status==='CLOSED' ? {$in:['REJECTED','WITHDRAWN']} : status} : {};
    const search=String(req.query.search || '').trim().slice(0,200).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(search)filter.$or=['freelancerId.displayName','freelancerId.headline','freelancerId.skills.name','projectId.title'].map(field=>({[field]:{$regex:search,$options:'i'}}));
    const sort=req.query.sort==='bid-low' ? {bidamount:1,_id:1} : req.query.sort==='name' ? {'freelancerId.displayName':1,_id:1} : {createdAt:-1,_id:-1};
    const pipeline=[{$match:{status:{$ne:'WITHDRAWN'}}},
      {$lookup:{from:Project.collection?.name || 'projects',localField:'projectId',foreignField:'_id',pipeline:[{$project:{title:1,Budget:1,currency:1,status:1,clientId:1,deletedAt:1}}],as:'ownedProject'}},
      {$unwind:'$ownedProject'},{$match:scope},
      {$lookup:{from:Freelancer.Schema?.collection?.name || 'freelancers',localField:'freelancerId',foreignField:'_id',pipeline:[{$project:{displayName:1,headline:1,profilePhoto:1,hourlyRate:1,skills:1,city:1,country:1}}],as:'talent'}},
      {$set:{projectId:'$ownedProject',freelancerId:{$arrayElemAt:['$talent',0]}}},{$unset:['ownedProject','talent']},
      {$facet:{rows:[{$match:filter},{$sort:sort},{$skip:skip},{$limit:limit}],total:[{$match:filter},{$count:'total'}],counts:[{$group:{_id:'$status',count:{$sum:1}}}]}}
    ];
    const [result]=await ApplicationTracker.aggregate(pipeline);
    const applications=result?.rows || [],total=result?.total[0]?.total || 0;
    const matches=await require('../../services/matching.service').forPairs(applications.map(application=>({projectId:application.projectId,freelancerId:application.freelancerId,application:{bidamount:application.bidamount,currency:application.currency}})));
    applications.forEach((application,index)=>{application.match=matches[index];});
    return res.json({success:true,applications,counts:Object.fromEntries((result?.counts || []).map(row=>[row._id,row.count])),pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+applications.length<total}});
  } catch {return res.status(500).json({success:false,message:'Unable to load applications. Please try again.'});}
}

/**
 * Get a specific project by Project ID
 */
async function getprojectbyid(req, res) {
  try {
    const { projectId } = req.params;
    if (req.user.role !== 'CLIENT') return res.status(403).json({ message: 'Client account required.' });
    const client = await Client.findById(req.user.id || req.user._id);
    if (!client || client.status !== 'ACTIVE') return res.status(403).json({ message: 'Active client account required.' });
    const query = { clientId: client._id, deletedAt: null };
    if (projectId && projectId !== 'latest') {
      if (mongoose.Types.ObjectId.isValid(projectId)) query._id = projectId;
      else query.title = projectId;
    }
    const project = await Project.findOne(query).sort({ createdAt: -1 })
      .populate('clientId', 'fullName email companyName').populate('hiredFreelancerId');

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    res.status(200).json({ project });
  } catch (err) {
    console.error("GET PROJECT BY ID ERROR:", err);
    res.status(500).json({ message: 'Unable to load project.' });
  }
}

/**
 * Add a Milestone to a Client Project
 */
async function addMilestone(req, res) {
  try {
    if (req.user?.role !== 'CLIENT') return res.status(403).json({success:false,message:'Client account required.'});
    const client = await Client.findById(req.user.id);
    if (!client || client.status !== 'ACTIVE') return res.status(403).json({success:false,message:'Active client account required.'});
    const { projectId } = req.params;
    const { title, description, amount, dueDate } = req.body;
    if (!mongoose.Types.ObjectId.isValid(projectId)) return res.status(400).json({success:false,message:'Invalid project reference.'});
    const owned = await Project.findOne({_id:projectId,clientId:client._id,deletedAt:null});
    if (!owned) return res.status(404).json({success:false,message:'Project not found.'});
    if (owned.hiredFreelancerId || owned.escrowLocked || owned.escrowReleased || owned.milestones.some(m=>!['PENDING','upcoming'].includes(m.status))) return res.status(409).json({success:false,message:'Milestone scope is locked after hiring or funding.'});
    if (typeof title !== 'string' || !title.trim() || title.length>150 || (description != null && (typeof description !== 'string' || description.length>10000)) || !Number.isFinite(Number(amount)) || Number(amount)<=0 || owned.milestones.length>=100 || owned.milestones.reduce((sum,m)=>sum+Math.round(m.amount*100),0)+Math.round(Number(amount)*100)>Math.round(owned.Budget*100) || (dueDate && !Number.isFinite(Date.parse(dueDate)))) return res.status(400).json({success:false,message:'Enter valid milestone details within the project budget.'});

    const milestone = {
      title,
      description: description || null,
      amount: parseFloat(amount) || 0,
      dueDate: dueDate ? new Date(dueDate) : null,
      status: "PENDING",
    };

    const project = await Project.findOneAndUpdate(
      {_id:projectId,clientId:client._id,deletedAt:null,updatedAt:owned.updatedAt,hiredFreelancerId:null},
      { $push: { milestones: milestone } },
      { new: true,runValidators:true }
    );

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    documentsCommitted = true;
    // Targeted cache invalidation
    await delCache(`project:${projectId}`);
    if (project.clientId) {
      await delCache(`projects:client:${project.clientId}`);
    }

    res.status(201).json({
      message: "Milestone added successfully",
      milestones: project.milestones,
    });
  } catch (err) {
    console.error("ADD MILESTONE ERROR:", err);
    res.status(500).json({ message: "Unable to process this request. Please retry." });
  }
}

/**
 * Update Milestone Status (Approve & Release payment, Request Revision)
 */
const { updateMilestoneStatus, getMilestoneDetails } = require('./ClientMilestone.controller');

async function getMilestoneHistory(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    if (!client || client.status !== 'ACTIVE' || req.user?.role !== 'CLIENT') return res.status(403).json({success:false,message:'Active client account required.'});
    const query={clientId:new mongoose.Types.ObjectId(client._id),deletedAt:null};
    if(req.query.projectId){if(!mongoose.Types.ObjectId.isValid(req.query.projectId))return res.status(400).json({success:false,message:'Invalid project ID.'});query._id=new mongoose.Types.ObjectId(req.query.projectId);}
    const {page,limit,skip}=require('../../services/listPagination.service').pageOptions(req.query);
    const [result]=await Project.aggregate([{$match:query},{$unwind:{path:'$milestones',includeArrayIndex:'phaseIndex'}},
      {$set:{amountCents:{$round:[{$multiply:[{$ifNull:['$milestones.amount',0]},100]},0]},released:{$or:[{$eq:['$milestones.status','RELEASED']},{$ne:[{$ifNull:['$milestones.releasedAt',null]},null]}]},currency:{$ifNull:['$currency','INR']}}},
      {$facet:{rows:[{$sort:{'milestones.releasedAt':-1,updatedAt:-1,'milestones._id':-1}},{$skip:skip},{$limit:limit},
        {$lookup:{from:Freelancer.Schema?.collection?.name || 'freelancers',localField:'hiredFreelancerId',foreignField:'_id',pipeline:[{$project:{displayName:1,profilePhoto:1}}],as:'freelancer'}},
        {$project:{_id:0,id:'$milestones._id',milestoneId:'$milestones._id',projectId:'$_id',projectTitle:'$title',title:'$milestones.title',phaseIndex:1,rawAmount:{$divide:['$amountCents',100]},currency:1,status:'$milestones.status',date:{$ifNull:['$milestones.releasedAt',{$ifNull:['$milestones.dueDate','$updatedAt']}]},freelancer:{$arrayElemAt:['$freelancer',0]},deliverables:{$ifNull:['$milestones.deliverables',[]]}}}],
        stats:[{$group:{_id:'$currency',totalCount:{$sum:1},releasedCount:{$sum:{$cond:['$released',1,0]}},releasedCents:{$sum:{$cond:['$released','$amountCents',0]}}}}]
      }}]);
    const stats=result?.stats || [],total=stats.reduce((sum,row)=>sum+row.totalCount,0);
    const releasedCount=stats.reduce((sum,row)=>sum+row.releasedCount,0);
    const history=(result?.rows || []).map(row=>({...row,phase:`Phase ${row.phaseIndex+1}`,amount:`${row.currency} ${row.rawAmount.toLocaleString('en-IN')}`,date:row.date ? new Date(row.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : '—'}));
    return res.json({success:true,count:total,history,currencyTotals:Object.fromEntries(stats.map(row=>[row._id,row.releasedCents/100])),summary:{totalCount:total,releasedCount,progressPercent:total ? Math.round(releasedCount/total*100) : 0},pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+history.length<total},projects:[...new Map(history.map(row=>[String(row.projectId),{id:row.projectId,title:row.projectTitle}])).values()]});
  }catch{return res.status(500).json({success:false,message:'Unable to load milestone history. Please retry.'});}
}

/**
 * Update Project Terms, Scope, and Agreement details
 */
async function updateProjectTerms(req, res) {
  try {
    const { projectId } = req.params;
    const { termsType, customTerms, description, objective, deliverables, milestones, status } = req.body;
    const userId = req.user?.id || req.user?._id;
    if (Object.keys(req.body || {}).some(key=>!['termsType','customTerms'].includes(key))) return res.status(400).json({success:false,message:'Use the project editor to change project scope. Workflow status is managed by the server.'});

    if (!userId || req.user?.role !== "CLIENT") {
      return res.status(403).json({ success: false, message: "Client access required" });
    }
    const owner = await Client.findById(userId);
    if (!owner || owner.status !== 'ACTIVE') return res.status(403).json({success:false,message:'Active client account required.'});
    if (projectId !== "latest" && !mongoose.Types.ObjectId.isValid(projectId)) {
      return res.status(400).json({ success: false, message: "Invalid project reference" });
    }
    if (termsType && !["CLIENT_DEFINED", "COMPANY_DEFINED"].includes(termsType)) {
      return res.status(400).json({ success: false, message: "Invalid terms type" });
    }
    if (customTerms !== undefined && (typeof customTerms !== "string" || customTerms.length > 20000)) {
      return res.status(400).json({ success: false, message: "Terms must be text of at most 20,000 characters" });
    }
    const query = { clientId: userId, deletedAt: null };
    if (projectId !== "latest") query._id = projectId;
    const project = await Project.findOne(query).sort({ createdAt: -1 });

    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found" });
    }

    if (project.hiredFreelancerId || project.escrowLocked || project.escrowReleased) return res.status(409).json({success:false,message:'Accepted agreement terms are locked after hiring or funding.'});
    const updated = await Project.findOneAndUpdate({_id:project._id,clientId:userId,deletedAt:null,updatedAt:project.updatedAt,hiredFreelancerId:null},{$set:{...(termsType ? {termsType} : {}),...(customTerms !== undefined ? {customTerms} : {})}},{new:true,runValidators:true});
    if (!updated) return res.status(409).json({success:false,message:'This project changed. Refresh before saving terms.'});

    await delCache(`project:${project._id}`);
    await delCache(`projects:client:${userId}`);

    return res.status(200).json({
      success: true,
      message: "Project terms and scope updated successfully",
      project:updated,
    });
  } catch (err) {
    console.error("UPDATE PROJECT TERMS ERROR:", err);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please retry." });
  }
}

module.exports = {
  createProject,
  addMilestone,
  getallproject,
  getprojectbyid,
  get_all_freelancers,
  Get_Applications,
  updateMilestoneStatus,
  getMilestoneDetails,
  getMilestoneHistory,
  updateProjectTerms,
};
