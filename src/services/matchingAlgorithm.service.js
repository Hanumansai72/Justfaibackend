const config=require('../config/matching');
const clamp=value=>Math.max(0,Math.min(100,value));
const normalize=value=>{const label=String(value || '').trim().toLowerCase().replace(/\s+/g,' ');return config.aliases[label] || label;};
function taxonomy(catalog=[]){const labels=new Map();for(const item of [...catalog].sort((a,b)=>String(a._id).localeCompare(String(b._id)))){const key=String(item._id);for(const label of [item.name,...(item.aliases || [])])if(!labels.has(normalize(label)))labels.set(normalize(label),key);}return labels;}
function skillKey(skill,labels){const name=typeof skill==='string' ? skill : skill?.name;return labels.get(normalize(name)) || (skill?.skillId ? String(skill.skillId) : 'name:'+normalize(name));}
function calculate(project,freelancer,evidence={},catalog=[]){
 const labels=taxonomy(catalog),requirements=new Map();
 for(const skill of project.skills || []){const key=skillKey(skill,labels);if(!key.endsWith('name:'))requirements.set(key,{name:typeof skill==='string' ? skill : skill?.name,weight:2});}
 for(const item of project.skillRequirements || []){const key=skillKey(item,labels);if(requirements.has(key))requirements.get(key).weight=item.priority==='preferred' ? 1 : 2;}
 const factors={skills:null,experience:null,reviews:null,reliability:null,rateCompatibility:null,portfolio:null,availability:null,recency:null};
 if(!requirements.size)return {score:null,label:'Match data limited',confidence:'limited',algorithmVersion:config.version,factors,reasons:['This project has no usable skill requirements.'],missingSkills:[],matchedSkills:[],weights:{}};
 const freelancerSkills=new Set((freelancer.skills || []).map(skill=>skillKey(skill,labels)));
 const matched=[...requirements].filter(([key])=>freelancerSkills.has(key)),missing=[...requirements].filter(([key])=>!freelancerSkills.has(key));
 factors.skills=100*matched.reduce((sum,[,skill])=>sum+skill.weight,0)/[...requirements.values()].reduce((sum,skill)=>sum+skill.weight,0);
 const reasons=[`Matches ${matched.length} of ${requirements.size} project skills`];
 const relevant=(evidence.history || []).filter(row=>row.category===project.category || (row.skills || []).some(skill=>requirements.has(skillKey(skill,labels))));
 const completed=relevant.reduce((sum,row)=>sum+Number(row.completed || 0),0);
 // Cold-start history has no negative score: omit experience until real work exists.
 if(completed){factors.experience=completed>=7 ? 100 : completed>=4 ? 85 : completed>=2 ? 65 : 45;reasons.push(`${completed} relevant platform projects completed`);}
 const reviewCount=Number(evidence.reviewCount || 0),rating=Number(evidence.averageRating || config.reviewPrior);
 factors.reviews=clamp(((reviewCount*rating+config.reviewPriorCount*config.reviewPrior)/(reviewCount+config.reviewPriorCount))/5*100);
 reasons.push(reviewCount ? `${rating.toFixed(1)} average rating from ${reviewCount} verified project reviews` : 'No verified project reviews yet; neutral rating prior applied');
 const eligible=(evidence.history || []).reduce((sum,row)=>sum+Number(row.eligible || 0),0),onTime=(evidence.history || []).reduce((sum,row)=>sum+Number(row.onTime || 0),0);
 factors.reliability=100*(onTime+config.reliabilityPriorCount*.5)/(eligible+config.reliabilityPriorCount);
 reasons.push(eligible ? `${onTime} of ${eligible} eligible deliveries were on time (confidence adjusted)` : 'No eligible deadline history yet; neutral delivery prior applied');
 const application=evidence.application;
 if(application && application.currency===project.currency && Number(application.bidamount)>0 && Number(project.Budget)>0){factors.rateCompatibility=clamp(100*Math.min(1,Number(project.Budget)/Number(application.bidamount)));reasons.push(Number(application.bidamount)<=Number(project.Budget) ? 'Proposal fits the project budget' : 'Proposal exceeds the project budget');}
 const portfolios=(freelancer.portfolio || []).filter(item=>item && Array.isArray(item.tags) && item.tags.length && (item.projectUrl || item.githubUrl));
 if(portfolios.length){factors.portfolio=100*Math.max(...portfolios.map(item=>{const keys=new Set(item.tags.map(tag=>skillKey(tag,labels)));return [...requirements.keys()].filter(key=>keys.has(key)).length/requirements.size;}));reasons.push('Portfolio relevance is based on self-reported skill tags');}
 const latest=Math.max(0,...relevant.map(row=>new Date(row.latest || 0).getTime()).filter(Number.isFinite));
 if(latest){const age=Math.max(0,(Number(evidence.asOf || Date.now())-latest)/86400000);factors.recency=age<=90 ? 100 : age<=180 ? 80 : age<=365 ? 60 : 40;}
 // No reliable project availability requirement or hourly estimate is collected.
 const total=Object.keys(factors).reduce((sum,key)=>sum+(factors[key]===null ? 0 : config.weights[key]),0);
 const weights=Object.fromEntries(Object.keys(factors).filter(key=>factors[key]!==null).map(key=>[key,config.weights[key]/total]));
 const score=Math.round(clamp(Object.keys(weights).reduce((sum,key)=>sum+factors[key]*weights[key],0)));
 const label=score>=90 ? 'Excellent Match' : score>=80 ? 'Strong Match' : score>=70 ? 'Good Match' : score>=60 ? 'Moderate Match' : 'Limited Match';
 return {score,label,confidence:completed>=7 && reviewCount>=10 && eligible>=10 ? 'high' : completed>=2 || reviewCount>=3 || eligible>=3 ? 'medium' : 'limited',algorithmVersion:config.version,factors:Object.fromEntries(Object.entries(factors).map(([key,value])=>[key,value===null ? null : Math.round(value)])),weights,reasons,matchedSkills:matched.map(([,skill])=>skill.name),missingSkills:missing.map(([,skill])=>skill.name),evidence:{completedRelevantProjects:completed,verifiedReviewCount:reviewCount,eligibleDeliveries:eligible,onTimeDeliveries:onTime},disclaimer:'Project fit, not a prediction or guarantee of hiring or success.'};
}
module.exports={calculate,normalize,taxonomy,skillKey};
