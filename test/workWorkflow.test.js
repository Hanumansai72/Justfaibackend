const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const mongoose=require('mongoose');
const inject=(file,value)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports:value};};
const ids={client:'aaaaaaaaaaaaaaaaaaaaaaaa',user:'bbbbbbbbbbbbbbbbbbbbbbbb',freelancer:'cccccccccccccccccccccccc',project:'dddddddddddddddddddddddd',milestone:'eeeeeeeeeeeeeeeeeeeeeeee',next:'ffffffffffffffffffffffff',application:'111111111111111111111111',other:'222222222222222222222222'};
const id=value=>String(value?._id || value || '');
const clone=value=>structuredClone(value);
let project,application,deliveries,notifications,notificationFailure,removed,nextId,queue,active;
function matches(doc,query){return Object.entries(query).every(([field,expected])=>{const value=doc[field];if(field==='milestones')return doc.milestones.some(m=>matches(m,expected.$elemMatch));if(expected?.$in)return expected.$in.map(id).includes(id(value));if(expected?.$gte!=null)return value>=expected.$gte;if(expected?.$ne!=null)return id(value)!==id(expected.$ne);if(field==='updatedAt')return new Date(value).getTime()===new Date(expected).getTime();if(expected==null)return value==null;return id(value)===id(expected);});}
class Query{
 constructor(read){this.read=read;this.offset=0;this.count=Infinity;this.order=null;}
 select(){return this;}populate(){return this;}session(){return this;}lean(){return this;}sort(order){this.order=order;return this;}skip(offset){this.offset=offset;return this;}limit(count){this.count=count;return this;}
 then(resolve,reject){return Promise.resolve().then(()=>{let data=this.read();if(Array.isArray(data)){if(this.order)data.sort((a,b)=>Object.entries(this.order).reduce((result,[field,dir])=>result || (a[field]>b[field] ? dir : a[field]<b[field] ? -dir : 0),0));data=data.slice(this.offset,this.offset+this.count);}return data;}).then(resolve,reject);}
}
const q=read=>new Query(read);
function apply(doc,update){for(const [field,value] of Object.entries(update.$set || {})){const parts=field.split('.');let target=doc;for(const part of parts.slice(0,-1))target=target[part];target[parts.at(-1)]=clone(value);}for(const [field,value] of Object.entries(update.$inc || {}))doc[field]+=value;for(const [field,value] of Object.entries(update.$push || {})){const parts=field.split('.');let target=doc;for(const part of parts.slice(0,-1))target=target[part];const leaf=parts.at(-1);target[leaf]=[...(target[leaf] || []),...value.$each].slice(value.$slice);}}
inject('../src/models/Client/Project.model.js',{
 findOne:query=>q(()=>matches(project,query) ? clone(project) : null),find:query=>q(()=>matches(project,query) ? [clone(project)] : []),countDocuments:query=>q(()=>matches(project,query) ? 1 : 0),
 findOneAndUpdate:(query,update,options)=>q(()=>{assert.ok(options.session);if(!matches(project,query))return null;apply(project,update);project.updatedAt=new Date(project.updatedAt.getTime()+1);return clone(project);}),
});
inject('../src/models/Client/Client.model.js',{findById:value=>q(()=>value===ids.client && active ? {_id:ids.client,status:'ACTIVE'} : null)});
inject('../src/models/User.model.js',{Schema:{findById:value=>q(()=>value===ids.user && active || value===ids.other ? {_id:value,status:'ACTIVE'} : null)}});
inject('../src/models/Freelancer/Freelancer.model.js',{Schema:{findOne:query=>q(()=>query.userId===ids.user ? {_id:ids.freelancer,userId:ids.user} : {_id:ids.other,userId:ids.other})}});
inject('../src/models/Client/application.model.js',{findOne:query=>q(()=>matches(application,query) ? clone(application) : null),find:query=>q(()=>matches(application,query) ? [clone(application)] : []),findOneAndUpdate:(query,update,options)=>q(()=>{assert.ok(options.session);if(!matches(application,query))return null;apply(application,update);return clone(application);})});
inject('../src/models/Freelancer/freelancer_deliverable.model.js',{
 findOne:query=>q(()=>deliveries.filter(d=>matches(d,query)).sort((a,b)=>b.version-a.version)[0] || null),findById:value=>q(()=>deliveries.find(d=>id(d)===value) || null),find:query=>q(()=>deliveries.filter(d=>matches(d,query)).map(clone)),countDocuments:query=>q(()=>deliveries.filter(d=>matches(d,query)).length),
 create:async(docs,options)=>{assert.ok(options.session);const created=docs.map(doc=>({...clone(doc),_id:String(++nextId).padStart(24,'0'),assets:(doc.assets || []).map(asset=>({...asset,_id:String(++nextId).padStart(24,'0')}))}));deliveries.push(...created);return created;},
 findOneAndUpdate:(query,update,options)=>q(()=>{assert.ok(options.session);const doc=deliveries.find(d=>matches(d,query));if(!doc)return null;apply(doc,update);return clone(doc);}),
});
inject('../src/models/Freelancer/Notification.model.js',{Schema:{create:async(docs,options)=>{assert.ok(options.session);if(notificationFailure)throw Error('Notification write failed');notifications.push(...clone(docs));}}});
inject('../src/config/redis.js',{delCache:async()=>{},delPattern:async()=>{}});inject('../src/socket/index.js',{getIO:()=>null});
const fileValidation=require('../src/services/deliveryFiles.service').validate;
inject('../src/services/deliveryFiles.service.js',{validate:fileValidation,upload:async files=>files.map(file=>({type:'file',name:file.originalname,bytes:file.size,mime:file.mimetype,publicId:'private/file'})),remove:async assets=>{removed+=assets.length;},downloadUrl:()=> 'https://storage.example.test/signed-file'});
mongoose.startSession=async()=>({endSession:async()=>{},withTransaction:async work=>{const previous=queue;let finish;queue=new Promise(resolve=>{finish=resolve;});await previous;const snapshot=clone({project,application,deliveries,notifications});try{await work();}catch(error){({project,application,deliveries,notifications}=snapshot);throw error;}finally{finish();}}});
let allocationState='FUNDED',financeApprovals=0;
inject('../src/models/Finance.model.js',{Audit:{create:async()=>{}},Allocation:{findOne:()=>q(()=>({state:allocationState,adminHold:false}))},Dispute:{exists:()=>q(()=>false)}});
inject('../src/services/finance.service.js',{approve:async()=>{financeApprovals++;allocationState='PROVISION_HOLD';},payment:async()=>({ledgerVerified:true,status:allocationState})});
const workflow=require('../src/services/workWorkflow.service');
const freelancer={id:ids.user,role:'FREELANCER'},client={id:ids.client,role:'CLIENT'};
const delivery=(requestKey='delivery_request_0001')=>({notes:'Completed the agreed scope.',links:[{name:'Repository',url:'https://example.test/repo'}],requestKey});
const run=(user,action,body={},milestoneId=ids.milestone,files=[])=>workflow.mutate(user,ids.project,milestoneId,action,body,files);
beforeEach(()=>{active=true;removed=0;nextId=10;notifications=[];deliveries=[];notificationFailure=false;queue=Promise.resolve();project={_id:ids.project,clientId:{_id:ids.client,fullName:'Fixture client'},hiredFreelancerId:{_id:ids.freelancer,userId:ids.user,displayName:'Fixture freelancer'},deletedAt:null,title:'Fixture project',currency:'INR',Budget:1000,escrowLocked:1000,escrowReleased:0,status:'IN_PROGRESS',updatedAt:new Date(),milestones:[{_id:ids.milestone,title:'Phase one',amount:500,status:'FUNDED',durationDays:7,submissionVersion:0,activity:[]},{_id:ids.next,title:'Phase two',amount:500,status:'PENDING',durationDays:7,submissionVersion:0,activity:[]}]};application={_id:ids.application,projectId:ids.project,freelancerId:ids.freelancer,status:'ACCEPTED',signedByFreelancer:true,termsAgreed:true,signedAt:new Date(),freelancerSignature:'Fixture freelancer',clientSignature:'Fixture client',clientSignedAt:new Date(),agreementText:'Accepted terms'};});
test('accepted agreement moves into ongoing on signing, and signing replay is harmless',async()=>{project.status='HIRED';application.signedByFreelancer=false;application.termsAgreed=false;assert.equal((await workflow.listProjects(freelancer,{tab:'accepted'})).projects.length,1);assert.equal((await workflow.listProjects(freelancer,{tab:'ongoing'})).projects.length,0);const signed=await workflow.signAgreement(freelancer,ids.application,{termsAgreed:true,freelancerSignature:'Fixture freelancer'});assert.equal(signed.project.status,'IN_PROGRESS');assert.equal(signed.application.agreementText,'Accepted terms');assert.ok(signed.application.signedAt);assert.equal((await workflow.listProjects(freelancer,{tab:'ongoing'})).projects.length,1);await workflow.signAgreement(freelancer,ids.application,{termsAgreed:true,freelancerSignature:'Fixture freelancer'});assert.equal(notifications.length,1);});
test('start, submit, revision, resubmission and approval retain versions and derive project completion',async()=>{await run(freelancer,'start');const sent=await run(freelancer,'submit',delivery());assert.equal(sent.milestone.status,'SUBMITTED');assert.equal(sent.latestSubmission.version,1);assert.equal(notifications.at(-1).recipientClientId,ids.client);const assets=clone(deliveries[0].assets);await run(client,'revision',{submissionId:sent.latestSubmission._id,comment:'Fix the mobile layout.'});assert.equal(project.milestones[0].revisionFeedback,'Fix the mobile layout.');assert.equal(deliveries[0].reviewFeedback,'Fix the mobile layout.');assert.equal(notifications.at(-1).recipientFreelancerId,ids.freelancer);const second=await run(freelancer,'submit',delivery('delivery_request_0002'));assert.equal(second.latestSubmission.version,2);assert.deepEqual(deliveries[0].assets,assets);await run(client,'approve',{submissionId:second.latestSubmission._id});assert.equal(project.escrowLocked,500);assert.equal(project.escrowReleased,500);assert.equal(project.milestones[1].status,'PENDING');const next=await workflow.milestoneDetail(freelancer,ids.project,ids.next);assert.equal(next.permissions.canStart,true);assert.equal(next.summary.progress,50);await run(freelancer,'start',{},ids.next);const last=await run(freelancer,'submit',delivery('delivery_request_0003'),ids.next);await run(client,'approve',{submissionId:last.latestSubmission._id},ids.next);assert.equal(project.status,'COMPLETED');assert.ok(project.completedAt);assert.equal(project.escrowReleased,1000);});
test('foreign freelancer, foreign client, logged out and inactive users cannot access work',async()=>{for(const user of [{id:ids.other,role:'FREELANCER'},{id:ids.other,role:'CLIENT'},null])await assert.rejects(workflow.milestoneDetail(user,ids.project,ids.milestone),error=>[401,403,404].includes(error.status));active=false;await assert.rejects(run(freelancer,'start'),error=>error.status===403);assert.equal(notifications.length,0);});
test('unsigned, unfunded and future milestones cannot start',async()=>{application.termsAgreed=false;await assert.rejects(run(freelancer,'start'),error=>error.status===409);application.termsAgreed=true;project.escrowLocked=0;await assert.rejects(run(freelancer,'start'),error=>error.status===409);project.escrowLocked=1000;await assert.rejects(run(freelancer,'start',{},ids.next),error=>error.status===409);project.status='Paused';await assert.rejects(run(freelancer,'start'),error=>error.status===409);});
test('caller-supplied participant and financial fields cannot change delivery ownership or escrow',async()=>{await run(freelancer,'start');await run(freelancer,'submit',{...delivery(),freelancerId:ids.other,clientId:ids.other,status:'RELEASED',approved:true});assert.equal(deliveries[0].freelancerId,ids.freelancer);assert.equal(deliveries[0].clientId,ids.client);assert.equal(deliveries[0].status,'SUBMITTED');assert.equal(project.escrowReleased,0);});
test('concurrent submit requests and same-key retries create one delivery and one notification',async()=>{await run(freelancer,'start');const results=await Promise.allSettled([run(freelancer,'submit',delivery()),run(freelancer,'submit',delivery())]);assert.equal(results.filter(result=>result.status==='fulfilled').length,2);assert.equal(deliveries.length,1);await run(freelancer,'submit',delivery(deliveries[0].requestKey));assert.equal(deliveries.length,1);assert.equal(notifications.filter(n=>n.tag==='submitted').length,1);await assert.rejects(run(freelancer,'submit',{...delivery(deliveries[0].requestKey),notes:'Different content'}),error=>error.status===409);});
test('concurrent approvals record one escrow movement, event and approval notification',async()=>{await run(freelancer,'start');const sent=await run(freelancer,'submit',delivery());await Promise.all([run(client,'approve',{submissionId:sent.latestSubmission._id}),run(client,'approve',{submissionId:sent.latestSubmission._id})]);assert.equal(project.escrowReleased,500);assert.equal(notifications.filter(n=>n.tag==='approved').length,1);assert.equal(project.milestones[0].activity.filter(e=>e.action==='approved_and_release_recorded').length,1);});
test('required feedback, stale reviews and insufficient escrow reject writes',async()=>{await run(freelancer,'start');const sent=await run(freelancer,'submit',delivery());for(const body of [{submissionId:sent.latestSubmission._id,comment:''},{submissionId:ids.other,comment:'Fix layout'}])await assert.rejects(run(client,'revision',body),error=>[400,409].includes(error.status));project.escrowLocked=0;await assert.rejects(run(client,'approve',{submissionId:sent.latestSubmission._id}),error=>error.status===409);assert.equal(project.escrowReleased,0);assert.equal(deliveries[0].status,'SUBMITTED');});
test('failed notification rolls back delivery and milestone and removes newly uploaded files',async()=>{await run(freelancer,'start');notificationFailure=true;const buffer=Buffer.from('delivery notes');await assert.rejects(run(freelancer,'submit',delivery(),ids.milestone,[{originalname:'notes.txt',mimetype:'text/plain',size:buffer.length,buffer}]));assert.equal(deliveries.length,0);assert.equal(project.milestones[0].status,'in-progress');assert.equal(removed,1);});
test('unsafe URLs, executable filenames, spoofed file contents and arbitrary file URLs are rejected',()=>{for(const url of ['javascript:alert(1)','file:///secret','https://name:password@example.test'])assert.throws(()=>workflow.validateDelivery({...delivery(),links:[{name:'Unsafe',url}]}));assert.throws(()=>workflow.validateDelivery({...delivery(),fileUrl:'https://example.test/file'}));for(const file of [{originalname:'run.exe',mimetype:'application/octet-stream'},{originalname:'fake.pdf',mimetype:'application/pdf'},{originalname:'../notes.txt',mimetype:'text/plain'}])assert.throws(()=>fileValidation([{...file,size:3,buffer:Buffer.from('bad')}]));});
test('file metadata persists and download is allowed only for the project participants',async()=>{await run(freelancer,'start');const sent=await run(freelancer,'submit',delivery(),ids.milestone,[{originalname:'notes.txt',mimetype:'text/plain',size:5,buffer:Buffer.from('notes')}]);const asset=sent.latestSubmission.assets.find(a=>a.type==='file');assert.equal(asset.bytes,5);assert.equal(await workflow.download(client,sent.latestSubmission._id,asset._id),'https://storage.example.test/signed-file');await assert.rejects(workflow.download({id:ids.other,role:'FREELANCER'},sent.latestSubmission._id,asset._id),error=>error.status===404);});
test('fractional milestone releases preserve exact cents and next-milestone eligibility',async()=>{project.escrowLocked=0.3;project.milestones[0].amount=0.1;project.milestones[1].amount=0.2;await run(freelancer,'start');const sent=await run(freelancer,'submit',delivery());await run(client,'approve',{submissionId:sent.latestSubmission._id});assert.equal(project.escrowLocked,0.2);assert.equal(project.escrowReleased,0.1);assert.equal((await workflow.milestoneDetail(freelancer,ids.project,ids.next)).permissions.canStart,true);});
test('both signatures are required, snapshot stays fixed and seven-day countdown starts after counter-signing',async()=>{
  project.status='HIRED';application.clientSignature='';application.clientSignedAt=null;
  assert.equal((await workflow.milestoneDetail(freelancer,ids.project,ids.milestone)).permissions.canStart,false);
  const signed=await workflow.signAgreement(client,ids.application,{termsAgreed:true,signature:'Fixture client'});
  assert.equal(signed.project.status,'IN_PROGRESS');
  assert.equal(new Date(project.milestones[0].dueDate)-new Date(application.agreementCompletedAt),7*86400000);
  assert.equal(project.milestones[1].dueDate,undefined);
  const snapshot=clone(application.agreementSnapshot);
  await workflow.signAgreement(client,ids.application,{termsAgreed:true,signature:'Attempted replacement'});
  assert.equal(application.clientSignature,'Fixture client');assert.deepEqual(application.agreementSnapshot,snapshot);
});
test('extension reasons, opposing-role approval, idempotency and history preserve escrow',async()=>{
  project.milestones[0].dueDate=new Date(Date.now()+7*86400000);
  const due=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
  const body={reason:'Dependency review needs extra time.',requestedDueDate:due,requestKey:'extension_request_001'};
  await assert.rejects(run(freelancer,'extension-request',{...body,reason:''}),error=>error.status===400);
  await assert.rejects(run(client,'extension-request',body),error=>error.status===403);
  const result=await run(freelancer,'extension-request',body);
  const request=result.milestone.deadlineExtensions[0];
  assert.equal(new Date(project.milestones[0].dueDate).getTime(),new Date(request.previousDueDate).getTime());
  await run(freelancer,'extension-request',body);assert.equal(project.milestones[0].deadlineExtensions.length,1);
  await assert.rejects(run(freelancer,'extension-review',{requestId:request._id,decision:'APPROVED'}),error=>error.status===403);
  await Promise.all([run(client,'extension-review',{requestId:request._id,decision:'APPROVED'}),run(client,'extension-review',{requestId:request._id,decision:'APPROVED'})]);
  assert.equal(project.milestones[0].deadlineExtensions[0].status,'APPROVED');
  assert.equal(new Date(project.milestones[0].dueDate).toISOString().slice(0,10),due);
  assert.equal(notifications.filter(n=>n.tag==='extension_approved').length,1);assert.equal(project.escrowLocked,1000);
});
test('scope changes require the other participant and do not rewrite original scope or money',async()=>{
  const body={title:'Add accessible navigation',reason:'Updated accessibility needs',proposedChange:'Add keyboard navigation and documented focus behavior.',impact:'Additional implementation work',requestKey:'scope_change_request_001'};
  const result=await run(client,'change-request',body);const request=result.milestone.changeRequests[0];
  await assert.rejects(run(client,'change-review',{requestId:request._id,decision:'APPROVED'}),error=>error.status===403);
  await run(freelancer,'change-review',{requestId:request._id,decision:'APPROVED'});
  await run(freelancer,'change-review',{requestId:request._id,decision:'APPROVED'});
  assert.equal(project.milestones[0].changeRequests[0].status,'APPROVED');
  assert.equal(project.milestones[0].title,'Phase one');assert.equal(project.escrowLocked,1000);assert.equal(project.Budget,1000);
  assert.equal(notifications.filter(n=>n.tag==='change_approved').length,1);
});


test('assigned freelancer can deliver without signatures, funding, start, sequence or deadline',async()=>{
  project.status='HIRED';project.escrowLocked=0;application.termsAgreed=false;application.signedByFreelancer=false;application.clientSignedAt=null;
  delete project.milestones[1].durationDays;
  const before=await workflow.milestoneDetail(freelancer,ids.project,ids.next);assert.equal(before.permissions.canSubmit,true);assert.equal(before.permissions.canStart,false);
  const sent=await run(freelancer,'submit',delivery(),ids.next);assert.equal(sent.latestSubmission.version,1);assert.equal(sent.milestone.status,'SUBMITTED');
  project.status='Paused';const updated=await run(freelancer,'submit',delivery('delivery_update_0002'),ids.next);assert.equal(updated.latestSubmission.version,2);
  assert.equal(project.escrowLocked,0);assert.equal(project.escrowReleased,0);
  await assert.rejects(run({id:ids.other,role:'FREELANCER'},'submit',delivery()),error=>error.status===404);
  project.milestones[1].status='RELEASED';await assert.rejects(run(freelancer,'submit',delivery('finalized_request_001'),ids.next),error=>error.status===409);
});


test('client may sign first; completion starts only the first deadline and release starts the next',async()=>{
  project.status='HIRED';application.signedByFreelancer=false;application.termsAgreed=false;
  application.clientSignedAt=null;application.signedAt=null;application.freelancerSignature='';
  const first=await workflow.signAgreement(client,ids.application,{termsAgreed:true,signature:'Fixture client'});
  assert.equal(first.project.status,'HIRED');assert.equal(project.milestones[0].dueDate,undefined);
  const signed=await workflow.signAgreement(freelancer,ids.application,{termsAgreed:true,signature:'Fixture freelancer'});
  assert.equal(signed.project.status,'IN_PROGRESS');assert.ok(application.agreementSnapshot);
  assert.equal(new Date(project.milestones[0].dueDate)-new Date(application.agreementCompletedAt),7*86400000);
  assert.equal(project.milestones[1].dueDate,undefined);
  const submission=await run(freelancer,'submit',delivery());
  await run(client,'approve',{submissionId:submission.latestSubmission._id});
  assert.equal(new Date(project.milestones[1].dueDate)-new Date(project.milestones[0].releasedAt),7*86400000);
  const detail=await workflow.milestoneDetail(freelancer,ids.project,ids.next);
  assert.equal(detail.payment.status,'FUNDED');assert.equal(detail.deadline.daysRemaining,7);
});

test('unsigned participants cannot raise scope changes and a declined extension retains its deadline',async()=>{
  project.milestones[0].dueDate=new Date(Date.now()+7*86400000);
  application.clientSignedAt=null;
  await assert.rejects(run(client,'change-request',{title:'Extra',reason:'Needed',proposedChange:'Extra work',requestKey:'scope_unsigned_0001'}),error=>error.status===409);
  application.clientSignedAt=new Date();
  const original=project.milestones[0].dueDate.getTime();
  const request=await run(freelancer,'extension-request',{reason:'Dependency delay',requestedDueDate:new Date(Date.now()+14*86400000).toISOString().slice(0,10),requestKey:'extension_decline_001'});
  await run(client,'extension-review',{requestId:request.milestone.deadlineExtensions[0]._id,decision:'REJECTED',comment:'Keep the agreed date.'});
  assert.equal(project.milestones[0].dueDate.getTime(),original);
  assert.equal(project.milestones[0].deadlineExtensions[0].status,'REJECTED');
});


test('agreement PDF is participant-scoped and only available after both signatures',async()=>{
  const controller=require('../src/controllers/WorkWorkflow.controller');
  const response=()=>({statusCode:200,set(){return this;},status(value){this.statusCode=value;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}});
  project.status='HIRED';application.signedByFreelancer=false;application.termsAgreed=false;application.clientSignedAt=null;
  let res=response();await controller.agreementPdf({user:client,params:{projectId:ids.project}},res);assert.equal(res.statusCode,409);
  await assert.rejects(workflow.signAgreement({id:ids.other,role:'CLIENT'},ids.application,{termsAgreed:true,signature:'Foreign'}),error=>[403,404].includes(error.status));
  await workflow.signAgreement(freelancer,ids.application,{termsAgreed:true,signature:'Fixture freelancer'});
  await workflow.signAgreement(client,ids.application,{termsAgreed:true,signature:'Fixture client'});
  for(const user of [client,freelancer]){res=response();await controller.agreementPdf({user,params:{projectId:ids.project}},res);assert.equal(res.statusCode,200);assert.ok(Buffer.isBuffer(res.body));assert.equal(res.body.subarray(0,4).toString(),'%PDF');}
  res=response();await controller.agreementPdf({user:{id:ids.other,role:'FREELANCER'},params:{projectId:ids.project}},res);assert.equal(res.statusCode,404);
});

test('project delivery rules reach milestone responses and reject the wrong type before persistence',async()=>{
 project.deliveryRequirements={mode:'files',fileTypes:['pdf'],instructions:'Final PDF report'};
 const detail=await workflow.milestoneDetail(freelancer,ids.project,ids.milestone);assert.equal(detail.project.deliveryRequirements.mode,'files');
 await assert.rejects(run(freelancer,'submit',delivery()),/requires at least one delivery file/);assert.equal(deliveries.length,0);
 const body={...delivery(),links:[]},buffer=Buffer.from('plain');
 await assert.rejects(run(freelancer,'submit',body,ids.milestone,[{originalname:'notes.txt',mimetype:'text/plain',size:buffer.length,buffer}]),/Accepted delivery file types/);assert.equal(deliveries.length,0);
 const pdf=Buffer.from('%PDF-test');const result=await run(freelancer,'submit',body,ids.milestone,[{originalname:'report.pdf',mimetype:'application/pdf',size:pdf.length,buffer:pdf}]);assert.equal(result.latestSubmission.assets[0].name,'report.pdf');assert.equal(deliveries.length,1);
});

test('ledger approval accepts work without releasing funds and starts the next deadline',async()=>{project.financePolicyVersion='demo-finance-v1';allocationState='FUNDED';financeApprovals=0;const submitted=await run(freelancer,'submit',delivery());await run(client,'approve',{submissionId:submitted.latestSubmission._id});assert.equal(project.milestones[0].status,'APPROVED');assert.equal(project.milestones[0].releasedAt,undefined);assert.equal(project.escrowLocked,1000);assert.equal(project.escrowReleased,0);assert.equal(financeApprovals,1);assert.equal(project.milestones[1].dueDate-project.milestones[0].approvedAt,7*86400000);await run(client,'approve',{submissionId:submitted.latestSubmission._id});assert.equal(financeApprovals,1);});
test('future or unsigned ledger work supports draft upload without becoming reviewable',async()=>{project.financePolicyVersion='demo-finance-v1';allocationState='FUNDED';project.status='HIRED';application.clientSignedAt=null;await assert.rejects(run(freelancer,'submit',delivery(),ids.next),e=>e.status===409);const saved=await run(freelancer,'submit',{...delivery(),draft:'true'},ids.next);assert.equal(deliveries[0].status,'DRAFT');assert.equal(saved.milestone.status,'PENDING');assert.equal(saved.latestSubmission,null);assert.equal(saved.permissions.canSubmit,false);assert.equal(saved.permissions.canUploadDraft,true);});
