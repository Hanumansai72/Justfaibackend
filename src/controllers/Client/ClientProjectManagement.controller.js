const mongoose = require('mongoose');
const Project = require('../../models/Client/Project.model');
const Client = require('../../models/Client/Client.model');
const { money, validateProjectCreation, ProjectInputError } = require('../../validation/projectCreation');
const { delCache } = require('../../config/redis');
const pendingStates = ['PENDING', 'pending', 'Pending', 'upcoming', 'Upcoming'];
const preDelivery = project => !project.hiredFreelancerId && Number(project.escrowLocked || 0) === 0 && Number(project.escrowReleased || 0) === 0 && project.milestones.every(m => pendingStates.includes(m.status));
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, `${label} must contain 1–${max} characters.`);
  return value.trim();
};
async function ownedProject(req, deleted = false) {
  if (req.user?.role !== 'CLIENT') fail(403, 'Only client accounts can manage projects.');
  if (!mongoose.Types.ObjectId.isValid(req.params.projectId)) fail(400, 'Invalid project ID.');
  const client = await Client.findById(req.user.id || req.user._id);
  if (!client || client.status !== 'ACTIVE') fail(403, 'This account cannot manage projects.');
  const project = await Project.findOne({ _id: req.params.projectId, clientId: client._id, deletedAt: deleted ? { $ne: null } : null });
  if (!project) fail(404, 'Project not found.');
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) fail(400, 'Invalid project data.');
  if (typeof req.body.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(req.body.expectedUpdatedAt))) fail(400, 'Refresh the project before making changes.');
  if (new Date(req.body.expectedUpdatedAt).getTime() !== project.updatedAt.getTime()) fail(409, 'This project changed. Refresh it before saving.');
  return project;
}
async function clearProjectCaches(project) {
  try { await Promise.all([delCache(`projects:client:${project.clientId}`), delCache(`project:${project._id}`)]); }
  catch { console.warn('Project management cache invalidation unavailable.'); }
}
function sendError(res, error) {
  const status = error instanceof ProjectInputError ? 400 : error.status || 500;
  return res.status(status).json({ success: false, message: status === 500 ? 'Unable to save project changes. Please try again.' : error.message });
}
async function updateProject(req, res) {
  try {
    const project = await ownedProject(req);
    if (req.body.fullEdit === true) {
      // Full edits use the same allowlist and validation as project creation.
      // Financial and contractual data is immutable after delivery starts.
      if (!preDelivery(project)) fail(409, 'Budget, milestones, attachments and terms cannot change after assignment, funding or delivery has started.');
      const input = validateProjectCreation({...req.body,projectBrief:req.body.projectBrief ?? project.projectBrief,targetDays:req.body.targetDays ?? (Number(req.body.durationMonths) === Number(project.durationMonths) ? project.targetDays : null),pdrUrl:req.body.pdrUrl ?? project.pdrUrl,deliveryRequirements:req.body.deliveryRequirements ?? project.deliveryRequirements}, {requirePdr:Boolean(project.pdrUrl),minimumBudget:Math.min(5000,Number(project.Budget))});
      const originalMilestones = new Map(project.milestones.map(item => [String(item._id), item]));
      const milestones = input.milestones.map((item, index) => {
        const supplied = req.body.milestones[index];
        const original = supplied?._id ? originalMilestones.get(String(supplied._id)) : null;
        return original ? { ...item, _id: original._id, status: original.status, createdAt: original.createdAt } : item;
      });
      const updated = await Project.findOneAndUpdate(
        { _id: project._id, clientId: project.clientId, deletedAt: null, updatedAt: project.updatedAt },
        { $set: { ...input, milestones } },
        { new: true, runValidators: true }
      );
      if (!updated) fail(409, 'This project changed. Refresh it before saving.');
      await clearProjectCaches(updated);
      return res.json({ success: true, message: 'Project updated.', project: updated });
    }
    if(project.hiredFreelancerId)fail(409,'Assigned project scope is immutable. Use the agreed change-request workflow.');
    const changes = {};
    if('deliveryRequirements' in req.body){if(!preDelivery(project))fail(409,'Delivery requirements cannot change after assignment, funding or delivery.');changes.deliveryRequirements=require('../../services/deliverableRequirements.service').normalize(req.body.deliveryRequirements);}
    if ('title' in req.body) changes.title = text(req.body.title, 'Title', 150);
    if ('description' in req.body) changes.description = text(req.body.description, 'Description', 10000);
    if ('category' in req.body) {
      if (!require('../../config/projectCategories.json').includes(req.body.category)) fail(400, 'Select a supported category.');
      changes.category = req.body.category;
    }
    if ('skills' in req.body) {
      if (!Array.isArray(req.body.skills) || !req.body.skills.length || req.body.skills.length > 50) fail(400, 'Add 1–50 skills.');
      changes.skills = req.body.skills.map(skill => text(skill, 'Skill', 100));
      if (new Set(changes.skills.map(skill => skill.toLowerCase())).size !== changes.skills.length) fail(400, 'Remove duplicate skills.');
      changes.skillRequirements = changes.skills.map(name => project.skillRequirements.find(skill => skill.name === name)).filter(Boolean).map(skill => ({ name: skill.name, level: skill.level, experience: skill.experience,priority:skill.priority || 'required' }));
    }
    if ('skillRequirements' in req.body) {
      const skills = changes.skills || project.skills;
      if (!Array.isArray(req.body.skillRequirements) || req.body.skillRequirements.length > 50 || req.body.skillRequirements.some(item =>
        !item || typeof item !== 'object' || !skills.includes(item.name) || !['Beginner', 'Intermediate', 'Expert'].includes(item.level) || !['1-2 Years', '3-5 Years', '5+ Years'].includes(item.experience) || (item.priority!==undefined && !['required','preferred'].includes(item.priority))
      )) fail(400, 'Skill requirements must match the selected skills.');
      changes.skillRequirements = req.body.skillRequirements.map(({ name, level, experience,priority }) => ({ name, level, experience,priority:priority || 'required' }));
    }
    if ('Budget' in req.body) {
      changes.Budget = money(req.body.Budget, 'Project budget');
      if (changes.Budget !== project.Budget && !preDelivery(project)) fail(409, 'Budget cannot change after talent is assigned, funding or delivery has started.');
      if (project.milestones.reduce((sum, milestone) => sum + Math.round(milestone.amount * 100), 0) > Math.round(changes.Budget * 100)) fail(400, 'Budget cannot be less than the allocated milestone total.');
    }
    if ('Negotable' in req.body) {
      if (typeof req.body.Negotable !== 'boolean') fail(400, 'Negotiable must be a boolean.');
      changes.Negotable = req.body.Negotable;
    }
    if (!Object.keys(changes).length) fail(400, 'No editable changes supplied.');
    const updated = await Project.findOneAndUpdate({ _id: project._id, clientId: project.clientId, deletedAt: null, updatedAt: project.updatedAt }, { $set: changes }, { new: true, runValidators: true });
    if (!updated) fail(409, 'This project changed. Refresh it before saving.');
    await clearProjectCaches(updated);
    return res.json({ success: true, message: 'Project updated.', project: updated });
  } catch (error) { return sendError(res, error); }
}
async function deleteProject(req, res) {
  try {
    const project = await ownedProject(req);
    if (!preDelivery(project)) fail(409, 'Projects with assigned talent, funds or delivery activity cannot be deleted.');
    const updated = await Project.findOneAndUpdate({ _id: project._id, clientId: project.clientId, deletedAt: null, updatedAt: project.updatedAt }, { $set: { deletedAt: new Date() } }, { new: true });
    if (!updated) fail(409, 'This project changed. Refresh it before deleting.');
    await clearProjectCaches(updated);
    return res.json({ success: true, message: 'Project deleted. You can undo this action.', project: { _id: updated._id, updatedAt: updated.updatedAt, deletedAt: updated.deletedAt, title: updated.title } });
  } catch (error) { return sendError(res, error); }
}
async function restoreProject(req, res) {
  try {
    const project = await ownedProject(req, true);
    const updated = await Project.findOneAndUpdate({ _id: project._id, clientId: project.clientId, deletedAt: { $ne: null }, updatedAt: project.updatedAt }, { $set: { deletedAt: null } }, { new: true });
    if (!updated) fail(409, 'This project changed. Refresh before restoring.');
    await clearProjectCaches(updated);
    return res.json({ success: true, message: 'Project restored.', project: updated });
  } catch (error) { return sendError(res, error); }
}
module.exports = { updateProject, deleteProject, restoreProject };
