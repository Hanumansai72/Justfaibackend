function pageOptions(query={}) {
  const page=Math.max(1,Math.min(10000,parseInt(query.page,10) || 1));
  const limit=Math.max(1,Math.min(50,parseInt(query.limit,10) || 20));
  return {page,limit,skip:(page-1)*limit};
}
async function paginate(query, options, count) {
  const {page,limit,skip}=pageOptions(options);
  const [records,total]=await Promise.all([query.skip(skip).limit(limit),count()]);
  return {records,pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+records.length<total}};
}
const projectListStatus={$switch:{branches:[
  ...[['COMPLETED','Completed'],['CLOSED','Completed'],['CANCELLED','Archived'],['Awaiting Review','Awaiting Review'],['Paused','Paused'],['Archived','Archived'],['DRAFT','Draft'],['DISPUTED','Disputed']].map(([status,label])=>({case:{$eq:['$status',status]},then:label})),
  {case:{$or:[{$eq:[{$ifNull:['$hiredFreelancerId',null]},null]},{$eq:[{$size:{$ifNull:['$milestones',[]]}},0]}]},then:'Hiring'},
  {case:{$allElementsTrue:[{$map:{input:{$ifNull:['$milestones',[]]},as:'milestone',in:{$in:['$$milestone.status',['completed','Completed','APPROVED','RELEASED']]}}}]},then:'Completed'},
  {case:{$anyElementTrue:[{$map:{input:{$ifNull:['$milestones',[]]},as:'milestone',in:{$in:['$$milestone.status',['review','Review','SUBMITTED','awaiting-review']]}}}]},then:'Awaiting Review'}
],default:'Active'}};
module.exports={pageOptions,paginate,projectListStatus};
