const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Project = require('../models/Client/Project.model');
const Application = require('../models/Client/application.model');
const Delivery = require('../models/Freelancer/freelancer_deliverable.model');
const Freelancer = require('../models/Freelancer/Freelancer.model').Schema;
const Client = require('../models/Client/Client.model');
const User = require('../models/User.model').Schema;
const Notification = require('../models/Freelancer/Notification.model').Schema;
const {assertCurrentSession}=require('./sessionCookies.service');
const schedule = require('./workSchedule.service');
const agreementService = require('./workAgreement.service');
const requestService = require('./workRequests.service');
const { delCache, delPattern } = require('../config/redis');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const id = value => String(value?._id || value || '');
const complete = milestone => ['APPROVED', 'RELEASED', 'CANCELLED', 'completed'].includes(milestone.status);
const activeProject = project => ['HIRED', 'IN_PROGRESS'].includes(project.status);
const validId = value => { if (!mongoose.Types.ObjectId.isValid(value)) fail(400, 'Invalid resource reference.'); return value; };
const currentMilestone = project => project.milestones.find(m => !complete(m));
const scoped = (query, session) => session ? query.session(session) : query;
const minorUnits = value => Math.round(Number(value || 0) * 100);

async function actor(user, session) {
  if (!user?.id) fail(401, 'Authentication required.');
  if (user.role === 'CLIENT') {
    const client = await scoped(Client.findById(user.id), session);
    if (!client || client.status !== 'ACTIVE') fail(403, 'Active client account required.');
    assertCurrentSession(user,client);
    return { role: user.role, userId: user.id, clientId: client._id };
  }
  if (user.role !== 'FREELANCER') fail(403, 'Project participant account required.');
  const account = await scoped(User.findById(user.id).select('status tokenVersion'), session);
  if (!account || account.status !== 'ACTIVE') fail(403, 'Active freelancer account required.');
  assertCurrentSession(user,account);
  const freelancer = await scoped(Freelancer.findOne({ userId: user.id }).select('_id userId displayName'), session);
  if (!freelancer) fail(403, 'Freelancer profile required.');
  return { role: user.role, userId: user.id, freelancerId: freelancer._id };
}

async function context(user, projectId, milestoneId, session) {
  const person = await actor(user, session);
  const query = { deletedAt: null, ...(person.role === 'CLIENT' ? { clientId: person.clientId } : { hiredFreelancerId: person.freelancerId }) };
  if (projectId !== 'latest') query._id = validId(projectId);
  const project = await scoped(Project.findOne(query).sort({ updatedAt: -1 }).populate('clientId', 'fullName companyName').populate('hiredFreelancerId', 'displayName profilePhoto userId'), session);
  if (!project) fail(404, 'Project not found or unavailable.');
  const application = project.hiredFreelancerId ? await scoped(Application.findOne({ projectId: project._id, freelancerId: project.hiredFreelancerId._id, status: 'ACCEPTED' }).select('_id signedByFreelancer termsAgreed signedAt freelancerSignature clientSignature clientSignedAt agreementCompletedAt agreementSnapshot agreementText'), session) : null;
  let milestone;
  if (milestoneId) {
    milestone = milestoneId === 'latest' ? currentMilestone(project) || project.milestones[project.milestones.length - 1] : project.milestones.find(m => id(m) === id(validId(milestoneId)));
    if (!milestone) fail(404, 'Milestone not found.');
  }
  let allocation=null,financialHold=false;
  if(project.financePolicyVersion){const models=require('../models/Finance.model');if(milestone)allocation=await scoped(models.Allocation.findOne({projectId:project._id,milestoneId:milestone._id}),session);financialHold=!!await scoped(models.Dispute.exists({projectId:project._id,active:true,$or:[{milestoneId:null},...(milestone?[{milestoneId:milestone._id}]:[])]}),session);}
  return { person, project, application, milestone, allocation, financialHold };
}

function permissions({ person, project, milestone, application, allocation, financialHold }, latest) {
  const assigned = person.role === 'FREELANCER' && id(project.hiredFreelancerId) === id(person.freelancerId);
  const owner = person.role === 'CLIENT' && id(project.clientId) === id(person.clientId);
  const agreementComplete = schedule.signed(application);
  const sequential = !!milestone && id(currentMilestone(project)) === id(milestone);
  const legacyFunded = !!milestone && minorUnits(milestone.amount) > 0 && Number.isSafeInteger(minorUnits(milestone.amount)) && minorUnits(project.escrowLocked) >= minorUnits(milestone.amount);
  const funded=project.financePolicyVersion?allocation?.state==='FUNDED'&&!allocation.adminHold:legacyFunded;
  const frozen=financialHold||project.cancellation?.status==='PENDING';
  const work = !frozen && assigned && activeProject(project) && agreementComplete && sequential && funded;
  return {
    role: person.role, assigned, owner, agreementComplete, funded, sequential,
    canStart: work && ['PENDING', 'upcoming', 'FUNDED'].includes(milestone?.status),
    canSubmit: project.financePolicyVersion ? work&&!complete(milestone) : assigned && !!milestone && !complete(milestone),
    canUploadDraft: assigned&&!!milestone&&!complete(milestone)&&!['CANCELLED','CLOSED'].includes(project.status),
    canRequestChange: (assigned || owner) && agreementComplete && activeProject(project) && !!milestone && !complete(milestone),
    canRequestExtension: assigned && agreementComplete && activeProject(project) && sequential && !!milestone?.dueDate && !complete(milestone),
    canReviewExtension: owner && agreementComplete && activeProject(project) && sequential && !!milestone?.dueDate && !complete(milestone),
    canRequestRevision: !frozen && owner && agreementComplete && sequential && activeProject(project) && milestone?.status === 'SUBMITTED' && !!latest && ['SUBMITTED', 'IN_REVIEW'].includes(latest.status),
    canApprove: !frozen && owner && agreementComplete && sequential && activeProject(project) && milestone?.status === 'SUBMITTED' && funded && !!latest && ['SUBMITTED', 'IN_REVIEW'].includes(latest.status),
    canSign: assigned && !!application && !application.signedByFreelancer && activeProject(project),
    canSignClient: owner && !!application && !application.clientSignedAt && activeProject(project),
  };
}

function projectSummary(project, application) {
  const milestones = project.milestones || [];
  const completed = milestones.filter(complete).length;
  const current = currentMilestone(project);
  const agreementComplete = schedule.signed(application);
  const label = !project.hiredFreelancerId ? project.status.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : ['COMPLETED','CLOSED','CANCELLED'].includes(project.status) ? project.status==='COMPLETED'?'Work complete · payments pending':project.status : ['Paused','DISPUTED','Archived'].includes(project.status) ? project.status : !agreementComplete ? 'Agreement Pending' : current?.status === 'SUBMITTED' ? 'Awaiting Client Review' : current?.status === 'REVISION_REQUESTED' ? 'Revision Required' : current?.status === 'in-progress' ? 'In Progress' : current && Number(project.escrowLocked || 0) < Number(current.amount) ? 'Funding Needed' : 'Ready to Start';
  return { completed, total: milestones.length, progress: milestones.length ? Math.round(completed / milestones.length * 100) : null, currentMilestone: current ? { _id: current._id, title: current.title, amount: current.amount, status: current.status, dueDate: current.dueDate } : null, agreementComplete, label };
}

async function projectDetail(user, projectId) {
  const ctx = await context(user, projectId);
  const project = ctx.project.toObject ? ctx.project.toObject() : { ...ctx.project };
  project.milestones = project.milestones.map(({ activity, ...milestone }) => milestone);
  return { success: true, project, agreement: ctx.application, summary: projectSummary(ctx.project, ctx.application), permissions: permissions(ctx) };
}

const pageNumber = value => Math.max(1, Math.min(10000, parseInt(value, 10) || 1));
async function milestoneDetail(user, projectId, milestoneId, page = 1) {
  const ctx = await context(user, projectId, milestoneId);
  const query = { Project_id: ctx.project._id, MilestoneId: ctx.milestone._id };
  const pageIndex = pageNumber(page);
  const [latestSubmission, submissions, total] = await Promise.all([
    Delivery.findOne({...query,status:{$ne:'DRAFT'}}).select('-requestKey -requestHash').sort({ uploadDate: -1, _id: -1 }).lean(),
    Delivery.find(query).select('-requestKey -requestHash').sort({ uploadDate: -1, _id: -1 }).skip((pageIndex - 1) * 10).limit(10).lean(),
    Delivery.countDocuments(query),
  ]);
  const milestones = ctx.project.milestones.map(m => ({ _id:m._id,title:m.title,status:m.status,amount:m.amount,dueDate:m.dueDate }));
  const project = { _id:ctx.project._id,title:ctx.project.title,status:ctx.project.status,clientId:ctx.project.clientId,hiredFreelancerId:ctx.project.hiredFreelancerId,currency:ctx.project.currency,deliveryRequirements:ctx.project.deliveryRequirements,escrowLocked:ctx.project.escrowLocked,escrowReleased:ctx.project.escrowReleased,milestones };
  const milestone = ctx.milestone.toObject ? ctx.milestone.toObject() : {...ctx.milestone};
  delete milestone.activity;
  return { success: true, project, milestone, milestones, agreement: ctx.application, summary: projectSummary(ctx.project, ctx.application), permissions: permissions(ctx, latestSubmission), deadline: schedule.deadline(ctx.milestone), payment: ctx.project.financePolicyVersion ? await require('./finance.service').payment(ctx) : schedule.payment(ctx), latestSubmission, submissions, history: { page: pageIndex, total, totalPages: Math.max(1, Math.ceil(total / 10)) }, activity: (ctx.milestone.activity || []).slice(-30).reverse() };
}

async function listProjects(user, options = {}) {
  const person = await actor(user);
  const tab = options.tab || 'ongoing';
  const statuses = { ongoing: ['IN_PROGRESS', 'Paused', 'DISPUTED'], accepted: ['HIRED'], completed: ['COMPLETED','CLOSED','CANCELLED'] };
  if (!statuses[tab]) fail(400, 'Invalid work filter.');
  const query = { deletedAt: null, status: { $in: statuses[tab] }, ...(person.role === 'CLIENT' ? { clientId: person.clientId, hiredFreelancerId: { $ne: null } } : { hiredFreelancerId: person.freelancerId }) };
  if(options.reviewOnly==='true') {
    if(person.role!=='CLIENT')fail(403,'Client review scope required.');
    query.$expr={$let:{vars:{current:{$arrayElemAt:[{$filter:{input:'$milestones',as:'milestone',cond:{$not:[{$in:['$$milestone.status',['APPROVED','RELEASED','completed']]}]}}},0]}},in:{$eq:['$$current.status','SUBMITTED']}}};
  }
  const page = pageNumber(options.page);
  const [projects, total] = await Promise.all([
    Project.find(query).select('_id title status currency Budget escrowLocked hiredFreelancerId clientId milestones._id milestones.title milestones.amount milestones.status milestones.dueDate updatedAt').populate('clientId', 'fullName companyName').populate('hiredFreelancerId', 'displayName profilePhoto').sort({ updatedAt: -1,_id:-1 }).skip((page - 1) * 12).limit(12).lean(),
    Project.countDocuments(query),
  ]);
  const agreements = await Application.find({ projectId: { $in: projects.map(p => p._id) }, status: 'ACCEPTED' }).select('projectId signedByFreelancer termsAgreed signedAt freelancerSignature clientSignature clientSignedAt').lean();
  const byProject = new Map(agreements.map(a => [id(a.projectId), a]));
  return { success: true, projects: projects.map(project => { const summary = projectSummary(project, byProject.get(id(project))); const { milestones, ...card } = project; return { ...card, summary }; }), pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / 12)) } };
}

function validateDelivery(body) {
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (!notes || notes.length > 10000) fail(400, 'Describe the delivery in 1–10,000 characters.');
  let links = body.links || [];
  if (typeof links === 'string') { try { links = JSON.parse(links); } catch { fail(400, 'Invalid delivery links.'); } }
  // Accept the old endpoint payload without trusting its status or participant fields.
  if (!links.length && body.url && body.type !== 'file') links = [{ name: body.name || 'Delivery link', url: body.url }];
  if (!Array.isArray(links) || links.length > 10) fail(400, 'Add at most 10 delivery links.');
  links = links.map(link => {
    if (!link || typeof link.url !== 'string' || link.url.length > 2048 || typeof link.name !== 'string' || !link.name.trim() || link.name.length > 160) fail(400, 'Each link needs a name and valid HTTP or HTTPS URL.');
    let url; try { url = new URL(link.url); } catch { fail(400, 'Enter a valid delivery URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail(400, 'Only HTTP and HTTPS delivery links are supported.');
    return { type: 'link', name: link.name.trim(), url: url.href };
  });
  if (body.fileUrl || body.type === 'file') fail(400, 'Upload delivery files through the delivery form.');
  return { notes, links };
}

function event(ctx, action, at, submissionId) { return { action, at, actorId: ctx.person.userId, actorRole: ctx.person.role, ...(submissionId ? { submissionId } : {}) }; }
async function notification(ctx, session, action, submission) {
  const toClient = ['started', 'submitted', 'extension_requested'].includes(action) || action.startsWith('change_') && ctx.person.role === 'FREELANCER';
  const recipient = toClient ? { recipientUserId: ctx.project.clientId._id, recipientClientId: ctx.project.clientId._id } : { recipientUserId: ctx.project.hiredFreelancerId.userId, recipientFreelancerId: ctx.project.hiredFreelancerId._id };
  if (!recipient.recipientUserId) fail(409, 'The project participant account is unavailable.');
  const titles = { started: 'Milestone started', submitted: 'Milestone delivery submitted', revision: 'Changes requested', approved: 'Milestone approved', extension_requested: 'Deadline extension requested', extension_approved: 'Deadline extension approved', extension_rejected: 'Deadline extension declined', change_requested: 'Scope change requested', change_approved: 'Scope change approved', change_rejected: 'Scope change declined' };
  await Notification.create([{ ...recipient, type: 'milestone', title: titles[action], description: `${ctx.milestone.title} · ${ctx.project.title}${action === 'approved' ? ctx.project.financePolicyVersion?'. Work accepted. Demo funds are held during the provision period.':'. Escrow release is recorded; view Payments for payment details.' : ''}`, tag: action, metadata: { projectId: ctx.project._id, milestoneId: ctx.milestone._id, submissionId: submission?._id, freelancerId: ctx.project.hiredFreelancerId._id, clientId: ctx.project.clientId._id, status: action, currency: ctx.project.currency, budget: ctx.milestone.amount } }], { session });
}

async function invalidate(ctx) {
  await Promise.allSettled([delCache(`project:${ctx.project._id}`), delCache(`projects:client:${id(ctx.project.clientId)}`), delPattern(`notifications:client:${id(ctx.project.clientId)}*`), delPattern(`notifications:freelancer:${id(ctx.project.hiredFreelancerId)}*`), delPattern(`notifications:${id(ctx.project.hiredFreelancerId)}*`)]);
  // Existing Socket.IO participant rooms carry only an invalidation event, never private delivery bytes.
  const io = require('../socket').getIO();
  if (io) io.to(`project:${ctx.project._id}`).emit('work:updated', { projectId: id(ctx.project), milestoneId: id(ctx.milestone) });
}

async function updateProject(ctx, session, changes, action, at, submissionId, release = false) {
  const index = ctx.project.milestones.findIndex(m => id(m) === id(ctx.milestone));
  const set = Object.fromEntries(Object.entries(changes).map(([key, value]) => [`milestones.${index}.${key}`, value]));
  if (action === 'started' && ctx.project.status === 'HIRED') set.status = 'IN_PROGRESS';
  const query = { _id: ctx.project._id, deletedAt: null, updatedAt: ctx.project.updatedAt, milestones: { $elemMatch: { _id: ctx.milestone._id, status: ctx.milestone.status } } };
  if (release || action === 'approved_provision_started') {
    // Calculate in cents; guard the exact balance and updatedAt against concurrent changes.
    if(release){query.escrowLocked = ctx.project.escrowLocked;
    set.escrowLocked = (minorUnits(ctx.project.escrowLocked) - minorUnits(ctx.milestone.amount)) / 100;
    set.escrowReleased = (minorUnits(ctx.project.escrowReleased) + minorUnits(ctx.milestone.amount)) / 100;
    }
    const nextIndex = ctx.project.milestones.findIndex(m => id(m) !== id(ctx.milestone) && !complete(m));
    const next = ctx.project.milestones[nextIndex];
    const nextDue = next && !next.dueDate && schedule.plusDays(at, next.durationDays);
    if (nextDue) { set[`milestones.${nextIndex}.dueDate`] = nextDue; set[`milestones.${nextIndex}.deadlineStartedAt`] = at; }
    if (ctx.project.milestones.length && ctx.project.milestones.every(m => id(m) === id(ctx.milestone) || complete(m))) { set.status = 'COMPLETED'; set.completedAt = at; }
  }
  const updated = await Project.findOneAndUpdate(query, { $set: set, $push: { [`milestones.${index}.activity`]: { $each: [event(ctx, action, at, submissionId)], $slice: -100 } } }, { new: true, runValidators: true, session });
  if (!updated) fail(409, 'The milestone changed. Refresh before trying again.');
  if(ctx.project.financePolicyVersion)await require('../models/Finance.model').Audit.create([{eventKey:`work:${ctx.project._id}:${ctx.milestone._id}:${action}:${submissionId||at.getTime()}`,projectId:ctx.project._id,milestoneId:ctx.milestone._id,actorId:ctx.person.userId,actorRole:ctx.person.role,type:action.toUpperCase(),details:submissionId?`Submission ${submissionId}`:'Milestone workflow transition'}],{session});
}

async function mutate(user, projectId, milestoneId, action, body = {}, files = []) {
  let uploaded = [];
  let session;
  let committed = false;
  let ctx;
  let replayed = false;
  let content;
  let requestKey;
  let requestHash;
  const fileStorage = require('./deliveryFiles.service');
  try {
    // Reject unauthorized uploads before invoking storage.
    ctx = await context(user, projectId, milestoneId);
    if (action === 'submit') {
      if (ctx.person.role !== 'FREELANCER') fail(403, 'Only the assigned freelancer can submit work.');
      content = validateDelivery(body);
      requestKey = body.requestKey;
      if (typeof requestKey !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(requestKey)) fail(400, 'A delivery request key is required.');
      fileStorage.validate(files);
      require('./deliverableRequirements.service').validate(ctx.project.deliveryRequirements,files,content.links);
      requestHash = createHash('sha256').update(JSON.stringify([content,body.draft==='true'])).update(files.map(f => createHash('sha256').update(f.buffer).update(f.originalname).digest('hex')).join(':')).digest('hex');
      const prior = await Delivery.findOne({ Project_id: ctx.project._id, MilestoneId: ctx.milestone._id, requestKey });
      if (prior) { if (prior.requestHash !== requestHash) fail(409, 'This request key was used for a different delivery.'); return milestoneDetail(user, projectId, milestoneId); }
      if (!(body.draft==='true'?permissions(ctx).canUploadDraft:permissions(ctx).canSubmit)) fail(409, 'This milestone is finalized and cannot receive another delivery.');
      uploaded = await fileStorage.upload(files);
    }
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      ctx = await context(user, projectId, milestoneId, session);
      const latest = await Delivery.findOne({ Project_id: ctx.project._id, MilestoneId: ctx.milestone._id, status:{$ne:'DRAFT'} }).sort({ uploadDate: -1, _id: -1 }).session(session);
      const allowed = permissions(ctx, latest);
      const at = new Date();
      if (['extension-request','extension-review','change-request','change-review'].includes(action)) {
        replayed = await requestService.mutate({ctx,allowed,session,action,body,at,updateProject,notification,id,validId,fail});
      } else if (action === 'start') {
        if (ctx.person.role !== 'FREELANCER') fail(403, 'Only the assigned freelancer can start work.');
        if (ctx.milestone.status === 'in-progress') { replayed = true; return; }
        if (!allowed.canStart) fail(409, 'This milestone is not ready to start. Check the agreement, funding and preceding milestones.');
        await updateProject(ctx, session, { status: 'in-progress', startedAt: at }, 'started', at);
        await notification(ctx, session, 'started');
      } else if (action === 'submit') {
        const existing = await Delivery.findOne({ Project_id: ctx.project._id, MilestoneId: ctx.milestone._id, requestKey }).session(session);
        if (existing) { if (existing.requestHash !== requestHash) fail(409, 'This request key was used for a different delivery.'); replayed = true; return; }
        if (!(body.draft==='true'?allowed.canUploadDraft:allowed.canSubmit)) fail(409, 'This milestone cannot currently receive a delivery. Refresh its current state.');
        require('./deliverableRequirements.service').validate(ctx.project.deliveryRequirements,files,content.links);
        const version = Math.max(Number(ctx.milestone.submissionVersion || 0), Number(latest?.version || 0)) + 1;
        const [submission] = await Delivery.create([{ Project_id: ctx.project._id, MilestoneId: ctx.milestone._id, freelancerId: ctx.person.freelancerId, clientId: ctx.project.clientId._id, notes: content.notes, assets: [...uploaded, ...content.links], status: body.draft==='true'?'DRAFT':'SUBMITTED', version, requestKey, requestHash, uploadDate: at }], { session });
        if(body.draft==='true'){await updateProject(ctx,session,{submissionVersion:version},'draft_saved',at,submission._id);return;}
        await updateProject(ctx, session, { status: 'SUBMITTED', submittedAt: at, submissionVersion: version }, version > 1 ? 'resubmitted' : 'submitted', at, submission._id);
        await notification(ctx, session, 'submitted', submission);
      } else if (action === 'revision' || action === 'approve') {
        if (!allowed.owner) fail(403, 'Only the project owner can review work.');
        if (!latest || id(latest) !== id(body.submissionId)) fail(409, 'Review the current submission before making a decision.');
        const ledger=!!ctx.project.financePolicyVersion;
        const target = action === 'revision' ? 'REVISION_REQUESTED' : ledger ? 'APPROVED' : 'RELEASED';
        if (ctx.milestone.status === target && latest.status === (action === 'approve' ? 'APPROVED' : target)) { if(action === 'revision' && latest.reviewFeedback !== String(body.comment || '').trim()) fail(409,'A different revision request has already been recorded.'); replayed = true; return; }
        if (action === 'revision' ? !allowed.canRequestRevision : !allowed.canApprove) fail(409, 'This delivery is not reviewable or recorded escrow is insufficient.');
        const feedback = typeof body.comment === 'string' ? body.comment.trim() : '';
        if (action === 'revision' && (!feedback || feedback.length > 3000)) fail(400, 'Describe the required changes in 1–3000 characters.');
        const reviewed = await Delivery.findOneAndUpdate({ _id: latest._id, status: latest.status }, { $set: { status: action === 'approve' ? 'APPROVED' : target, reviewFeedback: feedback, reviewedAt: at, reviewedBy: ctx.person.clientId } }, { new: true, session, runValidators: true });
        if (!reviewed) fail(409, 'This delivery has already been reviewed.');
        if(action==='approve'&&ledger)await require('./finance.service').approve(ctx,latest,at,session);
        await updateProject(ctx, session, { status: target, ...(action === 'revision' ? { revisionFeedback: feedback, revisionRequestedAt: at } : { approvedAt: at, ...(ledger?{}:{releasedAt:at}) }) }, action === 'revision' ? 'revision_requested' : ledger?'approved_provision_started':'approved_and_release_recorded', at, latest._id, action === 'approve'&&!ledger);
        await notification(ctx, session, action === 'revision' ? 'revision' : 'approved', latest);
      } else fail(400, 'Unsupported milestone action.');
    });
    committed = true;
    if (replayed && uploaded.length) await fileStorage.remove(uploaded);
    if (!replayed) await invalidate(ctx);
    return milestoneDetail(user, projectId, milestoneId);
  } catch (error) {
    if (!committed && uploaded.length && !error.hasErrorLabel?.('UnknownTransactionCommitResult')) await fileStorage.remove(uploaded);
    if (error.code === 11000 && requestKey && ctx) {
      const prior = await Delivery.findOne({ Project_id:ctx.project._id, MilestoneId:ctx.milestone._id, requestKey });
      if (prior && prior.requestHash === requestHash) return milestoneDetail(user,projectId,milestoneId);
      if (prior) fail(409,'This request key was used for a different delivery.');
    }
    throw error;
  } finally { if (session) await session.endSession(); }
}

async function download(user, submissionId, assetId) {
  const delivery = await Delivery.findById(validId(submissionId)).select('+assets.publicId');
  if (!delivery) fail(404, 'Delivery file not found.');
  await context(user, id(delivery.Project_id), id(delivery.MilestoneId));
  const asset = delivery.assets.find(a => id(a) === id(validId(assetId)) && a.type === 'file');
  if (!asset?.publicId) fail(404, 'Delivery file not found.');
  return require('./deliveryFiles.service').downloadUrl(asset);
}

async function signAgreement(user, applicationId, body) {
  return agreementService.sign(user, applicationId, body, {actor,context,fail,id,complete,activeProject,invalidate});
}

module.exports = { actor, context, permissions, projectSummary, validateDelivery, projectDetail, milestoneDetail, listProjects, mutate, download, signAgreement, invalidate, complete, fail };
