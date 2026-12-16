const pick = (value, fields) => Object.fromEntries(fields.filter(field => value?.[field] !== undefined).map(field => [field, value[field]]));
const records = (values, fields) => (values || []).map(value => pick(value, fields));
const talentFields = ['_id','displayName','headline','bio','profilePhoto','coverPhoto','country','state','city','timezone','preferredLanguage','experienceYears','hourlyRate','minimumBudget','maximumBudget','currency','availability','employmentType','profileStrength','trustScore','createdAt','updatedAt'];
const talentProjection = [...talentFields, 'skills','portfolio','experiences','educations','languages','reviews','services','verification.identityVerified'].join(' ');
function talent(document) {
  const value = document.toObject ? document.toObject() : document;
  return {...pick(value, talentFields),
    skills: records(value.skills, ['_id','skillId','name','years','level','verified']),
    portfolio: (value.portfolio || []).map(item => ({...pick(item, ['_id','title','description','projectUrl','githubUrl','completionDate','tags']), media: records(item.media, ['url','type'])})),
    experiences: records(value.experiences, ['_id','company','role','employment','startDate','endDate','current','description']),
    educations: records(value.educations, ['_id','institution','degree','fieldOfStudy','startDate','endDate']),
    languages: records(value.languages, ['_id','language','proficiency']),
    reviews: records(value.reviews, ['_id','rating','communication','quality','deadline','comment','createdAt']),
    services: records(value.services, ['_id','title','description','startingPrice','deliveryDays','revisions']),
    verification: {identityVerified: value.verification?.identityVerified === true}};
}
const publishedStates = ['OPEN','Active'];
const projectFields = ['_id','title','category','description','skills','skillRequirements','deliveryRequirements','projectBrief','targetDays','durationMonths','pdrUrl','currency','Budget','Negotable','pricingType','status','createdAt','updatedAt'];
const projectProjection = [...projectFields,'clientId','hiredFreelancerId','milestones._id','milestones.title','milestones.description','milestones.amount','milestones.dueDate','milestones.durationDays'].join(' ');
function project(document) {
  const value = document.toObject ? document.toObject() : document;
  const client = pick(value.clientId || value.client, ['_id','fullName','name','companyName']);
  return {...pick(value, projectFields), clientId: client, client,
    milestones: records(value.milestones, ['_id','title','description','amount','dueDate','durationDays'])};
}
module.exports = {talent,talentProjection,project,projectProjection,publishedStates};
