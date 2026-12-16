const CATEGORIES = require('../config/projectCategories.json');
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'];
class ProjectInputError extends Error {}
const fail = message => { throw new ProjectInputError(message); };
function text(value, label, max, required = true) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const result = value.trim();
  if ((required && !result) || result.length > max) fail(`${label} must contain ${required ? '1' : '0'}–${max} characters.`);
  return result;
}
function money(value, label, positive = true) {
  if (!['string', 'number'].includes(typeof value) || (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value.trim()))) fail(`${label} must be a valid amount with at most two decimal places.`);
  const number = Number(value);
  const cents = Math.round(number * 100);
  if (!Number.isFinite(number) || !Number.isSafeInteger(cents) || (positive ? number <= 0 : number < 0) || Math.abs(number * 100 - cents) > 0.000001) fail(`${label} is outside the supported amount range.`);
  return cents / 100;
}
function list(value, label, max) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) fail(`${label} must be an array with at most ${max} items.`);
  return value;
}
function url(value, label) {
  const raw = text(value, label, 2048);
  let parsed;
  try { parsed = new URL(raw); } catch { fail(`${label} must be a valid HTTP or HTTPS URL.`); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) fail(`${label} must use HTTP or HTTPS without credentials.`);
  return parsed.href;
}
function attachment(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) fail('Each attachment must be an object.');
  if (!['link', 'file', 'url'].includes(item.type)) fail('Invalid attachment type.');
  const category = item.category ?? 'miscellaneous';
  if (!['roadmap', 'specification', 'reference', 'miscellaneous'].includes(category)) fail('Invalid attachment category.');
  return { type: item.type === 'url' ? 'link' : item.type, name: text(item.name, 'Attachment name', 255), url: url(item.url, 'Attachment URL'), category, ...(item.fileSize == null ? {} : {fileSize:text(item.fileSize, 'File size', 50)}) };
}
function validateProjectCreation(body, {requirePdr = true, minimumBudget = 5000} = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Project data must be an object.');
  const title = text(body.title, 'Project title', 150);
  const description = text(body.description, 'Project description', 10000);
  if (!CATEGORIES.includes(body.category)) fail('Select a supported project category.');
  if (!CURRENCIES.includes(body.currency)) fail('Select a supported currency.');
  const durationMonths = body.durationMonths == null || body.durationMonths === '' ? 1 : Number(body.durationMonths);
  if (!['string','number','undefined'].includes(typeof body.durationMonths) && body.durationMonths !== null || !Number.isSafeInteger(durationMonths) || durationMonths < 1 || durationMonths > 36) fail('Project duration must be 1–36 whole months.');
  const targetDays = body.targetDays == null ? null : Number(body.targetDays);
  if (targetDays != null && (!['string','number'].includes(typeof body.targetDays) || !Number.isSafeInteger(targetDays) || targetDays < 1 || targetDays > 1080 || targetDays > durationMonths * 30)) fail('Project target must be 1–1080 days within the chosen project duration.');
  let projectBrief = null;
  if(body.projectBrief != null) {
    const brief = body.projectBrief;
    if(typeof brief !== 'object' || Array.isArray(brief)) fail('Invalid project brief.');
    if(!['none','specific'].includes(brief.technologyPreference)) fail('Invalid technology preference.');
    projectBrief = {projectType:text(brief.projectType,'Project type',200),business:text(brief.business,'Business details',200,false),goal:text(brief.goal,'Project goal',3000,false),features:list(brief.features,'Project features',50).map(feature=>text(feature,'Feature',200)),technologyPreference:brief.technologyPreference};
  }
  const Budget = money(body.Budget, 'Project budget');
  if (Budget < minimumBudget) fail('Project budget must be at least ₹5,000.');
  const skills = list(body.skills, 'Skills', 50).map(skill => text(skill, 'Skill', 100));
  if (!skills.length || new Set(skills.map(s => s.toLowerCase())).size !== skills.length) fail('Add at least one skill and remove duplicate skills.');
  const termsType = body.termsType ?? 'COMPANY_DEFINED';
  if (!['COMPANY_DEFINED', 'CLIENT_DEFINED'].includes(termsType)) fail('Select valid agreement terms.');
  const customTerms = termsType === 'CLIENT_DEFINED' ? text(body.customTerms, 'Custom terms', 10000) : '';
  if (body.Negotable !== undefined && typeof body.Negotable !== 'boolean') fail('Negotiable must be a boolean.');
  const milestones = list(body.milestones, 'Milestones', 100).map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail('Each milestone must be an object.');
    const result = { title:text(item.title, 'Milestone title', 150), description:text(item.description, 'Milestone description', 10000, false), amount:item.amount == null || item.amount === '' ? null : money(item.amount, 'Milestone amount', false), status:'PENDING', dueDate:null };
    if (item.durationDays != null) {
      if (!Number.isSafeInteger(item.durationDays) || item.durationDays <= 0) fail('Milestone duration must be a positive whole number of days.');
      result.durationDays = item.durationDays;
    }
    if (item.dueDate != null) {
      if (typeof item.dueDate !== 'string' || !Number.isFinite(Date.parse(item.dueDate))) fail('Invalid milestone due date.');
      result.dueDate = new Date(item.dueDate);
    }
    if (item.deliverable?.url) result.deliverable = attachment(item.deliverable);
    result.deliverables = list(item.deliverables, 'Milestone attachments', 50).map(attachment);
    return result;
  });
  const unset = milestones.filter(m => m.durationDays == null && !m.dueDate);
  const remaining = (targetDays || durationMonths * 30) - milestones.reduce((sum,m) => sum + (m.durationDays || 0),0);
  if (unset.length && remaining < unset.length) fail('Project duration does not leave enough days for every milestone.');
  unset.forEach((m,index) => {m.durationDays = Math.floor(remaining / unset.length) + (index < remaining % unset.length ? 1 : 0);});
  if ((body.durationMonths != null || targetDays != null) && remaining < 0) fail('Milestone days exceed the project duration.');
  const automaticAmounts = milestones.filter(m => m.amount == null);
  const explicitCents = milestones.reduce((sum,m) => sum + Math.round((m.amount || 0) * 100),0);
  const remainingCents = Math.max(0,Math.round(Budget * 100) - explicitCents);
  automaticAmounts.forEach((m,index) => {m.amount = (Math.floor(remainingCents / automaticAmounts.length) + (index < remainingCents % automaticAmounts.length ? 1 : 0)) / 100;});
  const totalCents = milestones.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  if (!Number.isSafeInteger(totalCents) || totalCents > Math.round(Budget * 100)) fail('Milestone total cannot exceed the project budget.');
  const skillRequirements = list(body.skillRequirements, 'Skill requirements', 50).map(item => {
    if (!item || typeof item !== 'object' || !skills.includes(item.name)) fail('Skill requirements must match selected skills.');
    if (!['Beginner', 'Intermediate', 'Expert'].includes(item.level) || !['1-2 Years', '3-5 Years', '5+ Years'].includes(item.experience)) fail('Invalid skill requirement.');
    if(item.priority!==undefined && !['required','preferred'].includes(item.priority))fail('Invalid skill priority.');
    return { name:item.name, level:item.level, experience:item.experience,priority:item.priority || 'required' };
  });
  const deliverables = list(body.deliverables, 'Attachments', 50).map(attachment);
  const miscellaneousFiles = list(body.miscellaneousFiles, 'Additional attachments', 50).map(attachment);
  const roadmapUrl = body.roadmapUrl ? url(body.roadmapUrl, 'Roadmap URL') : '';
  const pdrUrl = requirePdr || body.pdrUrl ? url(body.pdrUrl, 'PDR document link') : '';
  // Ownership, financial balances and status are deliberately absent from this allowlist.
  let deliveryRequirements;try{deliveryRequirements=require('../services/deliverableRequirements.service').normalize(body.deliveryRequirements);}catch(error){fail(error.message);}
  return { deliveryRequirements, targetDays, projectBrief, durationMonths, title, description, category:body.category, currency:body.currency, Budget, skills, skillRequirements, Negotable:body.Negotable ?? true, pricingType:'milestone', termsType, customTerms, milestones, deliverables, miscellaneousFiles, roadmapUrl, pdrUrl };
}
module.exports = { validateProjectCreation, ProjectInputError, money, url };
