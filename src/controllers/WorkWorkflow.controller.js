const workflow = require('../services/workWorkflow.service');
const handle = action => async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try { return res.json(await action(req)); }
  catch (error) { return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to complete this work request. Refresh and try again.' }); }
};
module.exports = {
  listProjects: handle(req => workflow.listProjects(req.user, req.query)),
  projectDetail: handle(req => workflow.projectDetail(req.user, req.params.projectId || 'latest')),
  milestoneDetail: handle(req => workflow.milestoneDetail(req.user, req.params.projectId || 'latest', req.params.milestoneId || 'latest', req.query.page)),
  start: handle(req => workflow.mutate(req.user, req.params.projectId, req.params.milestoneId, 'start')),
  extensionRequest: handle(req => workflow.mutate(req.user,req.params.projectId,req.params.milestoneId,'extension-request',req.body)),
  extensionReview: handle(req => workflow.mutate(req.user,req.params.projectId,req.params.milestoneId,'extension-review',req.body)),
  changeRequest: handle(req => workflow.mutate(req.user,req.params.projectId,req.params.milestoneId,'change-request',req.body)),
  changeReview: handle(req => workflow.mutate(req.user,req.params.projectId,req.params.milestoneId,'change-review',req.body)),
  sign: handle(async req => {const ctx=await workflow.context(req.user,req.params.projectId);if(!ctx.application) workflow.fail(404,'Accepted agreement not found.');return workflow.signAgreement(req.user,String(ctx.application._id),req.body);}),
  agreementPdf: async (req,res) => {
    try {
      const ctx=await workflow.context(req.user,req.params.projectId);
      const buffer=await require('../services/agreementPdf.service').render(ctx.project,ctx.application);
      res.set({'Cache-Control':'private, no-store','Content-Type':'application/pdf','Content-Disposition':`attachment; filename="justfai-agreement-${ctx.project._id}.pdf"`,'X-Content-Type-Options':'nosniff'});
      return res.send(buffer);
    }catch(error){return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to download this agreement.'});}
  },
  submit: handle(req => workflow.mutate(req.user, req.params.projectId || req.body.Project_id || req.body.projectId, req.params.milestoneId || req.body.MilestoneId || req.body.milestoneId, 'submit', req.body, req.files || [])),
  review: handle(req => {
    const action = { REVISION_REQUESTED: 'revision', APPROVED: 'approve', RELEASED: 'approve' }[req.body.status];
    if (!action) workflow.fail(400, 'Unsupported client milestone action.');
    return workflow.mutate(req.user, req.params.projectId || 'latest', req.params.milestoneId || 'latest', action, req.body);
  }),
  projectDocument: async (req,res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const ctx = await workflow.context(req.user,req.params.projectId);
      const Project = require('../models/Client/Project.model');
      const project = await Project.findById(ctx.project._id).select('+pdrDocument.publicId +referenceFiles.publicId');
      const asset = [project.pdrDocument,...(project.referenceFiles || [])].find(file => file && String(file._id) === req.params.assetId);
      if(!asset?.publicId) return res.status(404).json({success:false,message:'Document unavailable.'});
      return res.json({success:true,url:require('../services/deliveryFiles.service').downloadUrl(asset)});
    } catch(error) {return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to open this document.'});}
  },
  download: async (req, res) => {
    try { const url = await workflow.download(req.user, req.params.submissionId, req.params.assetId); res.set('Cache-Control', 'private, no-store'); return res.json({ success: true, url }); }
    catch (error) { return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to open delivery file.' }); }
  },
};
