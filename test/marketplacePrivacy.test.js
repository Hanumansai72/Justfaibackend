const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const mongoose=require('mongoose');
const inject=(file,value)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports:value};};
const query=value=>({skip(){return this;},limit(){return this;},select(){return this;},populate(){return this;},sort(){return this;},then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}});
const talent={_id:'aaaaaaaaaaaaaaaaaaaaaaaa',displayName:'Talent',headline:'Developer',hourlyRate:1000,
  financial:{accountNumber:'PRIVATE_BANK',taxNumber:'PRIVATE_TAX'},userId:{email:'PRIVATE_EMAIL',phone:'PRIVATE_PHONE'},
  resume:{url:'PRIVATE_RESUME'},verification:{identityVerified:true,bankVerified:true},skills:[{name:'React',privateField:'PRIVATE_SKILL'}],
  reviews:[{rating:5,clientId:{email:'PRIVATE_REVIEW'}}]};
inject('../src/models/index.js',{FreelancerModel:{Schema:{countDocuments:()=>query(1),find:()=>query([talent]),findById:()=>query(talent)}}});
inject('../src/models/Client/Client.model.js',{});
inject('../src/models/Client/application.model.js',{collection:{name:'applicationtrackers'},find:()=>query([])});
inject('../src/models/Freelancer/freelancer_deliverable.model.js',{});
inject('../src/models/Freelancer/Notification.model.js',{Schema:{}});
inject('../src/services/notification.service.js',{});
inject('../src/config/redis.js',{delCache:async()=>{}});
mongoose.models.Freelancer={};
let project;
const projects={aggregate:async pipeline=>{assert.deepEqual(pipeline[0].$match.status.$in,['OPEN','Active']);assert.equal(pipeline[0].$match.hiredFreelancerId,null);assert.ok(pipeline.some(stage=>stage.$lookup));return [{rows:[project],total:[{count:1}]}];},populate:async rows=>rows,find(filter){assert.deepEqual(filter.status.$in,['OPEN','Active']);assert.equal(filter.hiredFreelancerId,null);return query([project]);},findById:()=>query(project)};
inject('../src/models/Client/Project.model.js',projects);
inject('../src/services/workWorkflow.service.js',{projectDetail:async()=>{throw Object.assign(new Error('Project not found or unavailable.'),{status:404});}});
const clients=require('../src/controllers/Client/ClientTalent.controller');
const jobs=require('../src/controllers/Freelancer/FreelancerProject.controller');
const response=()=>({code:200,status(code){this.code=code;return this;},json(value){this.body=value;return this;}});
test('talent list and detail allowlists retain display fields without private data',async()=>{
 for(const [handler,req] of [[clients.find_all_freelancers,{query:{}}],[clients.find_freelancer_by_id,{params:{freelancerId:talent._id}}]]){
  const res=response();await handler(req,res);assert.equal(res.code,200);
  assert.ok(!JSON.stringify(res.body).includes('PRIVATE_'));
  const record=res.body.freelancer || res.body.freelancers[0];assert.equal(record.displayName,'Talent');assert.equal(record.skills[0].name,'React');assert.deepEqual(record.verification,{identityVerified:true});
 }
});
test('public jobs omit client contact details, financial data and private project records',async()=>{
 project={_id:'bbbbbbbbbbbbbbbbbbbbbbbb',status:'OPEN',title:'Public job',Budget:1000,clientId:{_id:talent._id,fullName:'Client',email:'PRIVATE_EMAIL',phonenumber:'PRIVATE_PHONE'},
 escrowLocked:500,creationRequestKey:'PRIVATE_KEY',customTerms:'PRIVATE_TERMS',miscellaneousFiles:[{url:'PRIVATE_FILE'}],milestones:[{title:'Plan',amount:1000,activity:['PRIVATE_EVENT'],changeRequests:['PRIVATE_REQUEST']}]};
 for(const handler of [jobs.Get_project,jobs.get_project_by_id]){const res=response();await handler({params:{id:project._id},query:{}},res);assert.equal(res.code,200);assert.ok(!JSON.stringify(res.body).includes('PRIVATE_'));const record=res.body.project || res.body.projects[0];assert.equal(record.clientId.fullName,'Client');assert.equal(record.milestones[0].title,'Plan');assert.equal(record.escrowLocked,undefined);}
});
test('unpublished project detail is unavailable, and hired project detail delegates participant authorization',async()=>{
 for(const status of ['DRAFT','Awaiting Review','Archived','Paused']){project={_id:talent._id,status};const res=response();await jobs.get_project_by_id({params:{id:talent._id}},res);assert.equal(res.code,404);}
 project={_id:talent._id,status:'IN_PROGRESS',hiredFreelancerId:'cccccccccccccccccccccccc'};const res=response();await jobs.get_project_by_id({params:{id:talent._id},user:{id:'foreign'}},res);assert.equal(res.code,404);
});

 test('personalized job pages use only the authenticated freelancer and public pages omit matches',async()=>{
 const workflow=require('../src/services/workWorkflow.service');
 const freelancerId='cccccccccccccccccccccccc';let batches=0;
 workflow.actor=async user=>({role:user.role,freelancerId});
 inject('../src/services/matching.service.js',{forPairs:async pairs=>{batches++;assert.equal(pairs.length,1);assert.equal(pairs[0].freelancerId,freelancerId);return [{score:81,algorithmVersion:'project-fit-v1'}];}});
 project={_id:talent._id,status:'OPEN',title:'Project'};
 const output=response();await jobs.Get_project({query:{freelancerId:talent._id},user:{role:'FREELANCER',id:'user'}},output);
 assert.equal(output.code,200);assert.equal(output.body.projects[0].match.score,81);
 const publicPage=response();await jobs.Get_project({query:{freelancerId:talent._id}},publicPage);assert.equal(publicPage.body.projects[0].match,null);assert.equal(batches,1);
 const denied=response();await jobs.Get_project({query:{},user:{role:'CLIENT',id:'user'}},denied);assert.equal(denied.code,403);assert.equal(batches,1);
 });
