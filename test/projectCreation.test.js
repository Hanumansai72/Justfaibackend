const {test} = require('node:test');
const assert = require('node:assert/strict');
const {validateProjectCreation, ProjectInputError} = require('../src/validation/projectCreation');
const originGuard = require('../src/middlewares/projectCreationOrigin.middleware');
const RealProject = require('../src/models/Client/Project.model');
const valid = () => ({pdrUrl:'https://example.com/pdr.pdf',title:'QA test fixture',description:'A real-shaped test fixture used only in unit tests.',category:'Web Development',currency:'INR',Budget:'5000.10',skills:['React'],Negotable:false,termsType:'CLIENT_DEFINED',customTerms:'Deliver the agreed scope.',milestones:[{title:'Plan',amount:10.1,durationDays:3}],deliverables:[{type:'link',name:'Specification',url:'https://example.com/spec',category:'specification'}],miscellaneousFiles:[],roadmapUrl:'https://example.com/spec'});
test('valid amounts, duration, metadata and agreement survive normalization',()=>{
  const result=validateProjectCreation(valid());
  assert.equal(result.Budget,5000.1);assert.equal(result.Negotable,false);assert.equal(result.milestones[0].durationDays,3);assert.equal(result.deliverables[0].category,'specification');assert.equal(result.customTerms,'Deliver the agreed scope.');
});
test('ownership, paid states and caller supplied publication status are not assignable',()=>{
  const result=validateProjectCreation({...valid(),ownerId:'other-user',clientId:'other-client',admin:true,status:'COMPLETED',escrowLocked:999,escrowReleased:999,milestones:[{title:'Plan',amount:10,status:'RELEASED'}]});
  for(const key of ['ownerId','clientId','admin','status','escrowLocked','escrowReleased']) assert.equal(result[key],undefined);
  assert.equal(result.milestones[0].status,'PENDING');
});
test('rejects malformed objects, missing fields, invalid choices, numbers and decimal precision',()=>{
  for(const data of [null,[],{...valid(),title:[]},{...valid(),title:' '.repeat(4)},{...valid(),title:'x'.repeat(151)},{...valid(),description:null},{...valid(),description:'x'.repeat(10001)},{...valid(),category:'Unknown'},{...valid(),currency:'Unknown'},{...valid(),skills:[{}]},{...valid(),skills:[]},{...valid(),skills:['React','react']}]) assert.throws(()=>validateProjectCreation(data),ProjectInputError);
  for(const Budget of [-1,0,Infinity,NaN,'100x','1e9','1.001',Number.MAX_VALUE,{},null]) assert.throws(()=>validateProjectCreation({...valid(),Budget}),ProjectInputError);
});
test('rejects milestone overflow, negative amounts, paid status tampering and unsafe URLs',()=>{
  for(const milestones of [[{title:'',amount:10}],[{title:'Plan',amount:-1}],[{title:'Plan',amount:5001}],[{title:'Plan',amount:5,durationDays:-2}],[{title:'Plan',amount:5,deliverable:{type:'link',name:'Spec',url:'javascript:alert(1)'}}],null]) assert.throws(()=>validateProjectCreation({...valid(),milestones}),ProjectInputError);
  for(const link of ['javascript:alert(1)','data:text/html,hello','ftp://example.com','https://user:pass@example.com','not-a-url','https://example.com/'+ 'x'.repeat(2048)]) assert.throws(()=>validateProjectCreation({...valid(),deliverables:[{type:'link',name:'Spec',url:link}]}),ProjectInputError);
});
test('free text is preserved as data and partial milestone allocation remains supported',()=>{
  const data=valid();data.title='<b>Harmless markup QA</b>';data.description="Ordinary text with apostrophes and {$ne: null}.";
  assert.equal(validateProjectCreation(data).title,data.title);assert.equal(validateProjectCreation(data).milestones.length,1);
});
test('creation origin guard rejects a foreign browser origin and accepts the local UI',()=>{
  let status,called=false;const res={status(code){status=code;return this;},json(){return this;}};
  originGuard({headers:{origin:'https://untrusted.example'}},res,()=>{called=true;});assert.equal(status,403);assert.equal(called,false);
  originGuard({headers:{origin:'http://localhost:3000'}},res,()=>{called=true;});assert.equal(called,true);
});
test('real Mongoose model validates the embedded creation document without database writes',()=>{
 const document=new RealProject({...validateProjectCreation(valid()),clientId:'aaaaaaaaaaaaaaaaaaaaaaaa',status:'Active',escrowLocked:0});
 assert.equal(document.validateSync(),undefined);assert.equal(document.milestones[0].durationDays,3);assert.equal(document.deliverables[0].category,'specification');assert.equal(document.milestones[0].status,'PENDING');
});

test('every UI category is accepted by creation and unsupported categories remain rejected',()=>{
 const catalog=require('../../../justfai-shared/src/data/projectCatalog.json');
 const categories=require('../src/config/projectCategories.json');
 assert.deepEqual(categories,catalog.map(item=>item.id));
 for(const category of categories) assert.equal(validateProjectCreation({...valid(),category}).category,category);
 assert.throws(()=>validateProjectCreation({...valid(),category:'Unsupported category'}),ProjectInputError);
});

test('project duration assigns missing milestone days and validates schedule bounds',()=>{
 const auto=title=>({title,amount:10});
 assert.deepEqual(validateProjectCreation({...valid(),durationMonths:2,milestones:[auto('A'),auto('B'),auto('C')]}).milestones.map(m=>m.durationDays),[20,20,20]);
 assert.deepEqual(validateProjectCreation({...valid(),durationMonths:2,milestones:[{...auto('A'),durationDays:7},auto('B')]}).milestones.map(m=>m.durationDays),[7,53]);
 assert.equal(validateProjectCreation({...valid(),milestones:[auto('A')]}).milestones[0].durationDays,30);
 for(const durationMonths of [0,-1,1.5,37,{},true]) assert.throws(()=>validateProjectCreation({...valid(),durationMonths}),ProjectInputError);
 assert.throws(()=>validateProjectCreation({...valid(),durationMonths:1,milestones:[{...auto('A'),durationDays:31}]}),ProjectInputError);
});


test('new projects require a safe PDR link and preserve it in the model',()=>{
 for(const pdrUrl of [undefined,null,'','  ','javascript:alert(1)','https://user:pass@example.com',{},'https://example.com/'+ 'x'.repeat(2048)]) assert.throws(()=>validateProjectCreation({...valid(),pdrUrl}),ProjectInputError);
 const result=validateProjectCreation({...valid(),pdrUrl:' https://example.com/pdr.pdf '});
 assert.equal(result.pdrUrl,'https://example.com/pdr.pdf');
 assert.equal(new RealProject(result).pdrUrl,result.pdrUrl);
 assert.equal(validateProjectCreation({...valid(),pdrUrl:undefined},{requirePdr:false}).pdrUrl,'');
 assert.throws(()=>validateProjectCreation({...valid(),pdrUrl:'invalid'},{requirePdr:false}),ProjectInputError);
});

test('minimum project budget and automatic milestone allocations are enforced',()=>{
 for(const Budget of [-1,0,4999.99]) assert.throws(()=>validateProjectCreation({...valid(),Budget}),/budget/i);
 const milestone = title => ({title});
 const input = {...valid(),Budget:5000.01,milestones:[milestone('A'),milestone('B'),milestone('C')]};
 assert.deepEqual(validateProjectCreation(input).milestones.map(m=>m.amount),[1666.67,1666.67,1666.67]);
 assert.deepEqual(validateProjectCreation({...input,milestones:[{title:'A',amount:1000},milestone('B'),milestone('C')]}).milestones.map(m=>m.amount),[1000,2000.01,2000]);
 assert.throws(()=>validateProjectCreation({...input,milestones:[{title:'A',amount:6000},milestone('B')]}),/exceed/);
});

test('natural-language brief and an exact six-week target survive normalization',()=>{
 const projectBrief={projectType:'Online store',business:'Clothing shop',goal:'Sell online',features:['Shopping cart','Online payments'],technologyPreference:'none',admin:true};
 const result=validateProjectCreation({...valid(),durationMonths:2,targetDays:42,projectBrief,milestones:[{title:'Plan',amount:1000},{title:'Build',amount:4000}]});
 assert.equal(result.targetDays,42);assert.deepEqual(result.milestones.map(m=>m.durationDays),[21,21]);assert.equal(result.projectBrief.admin,undefined);assert.deepEqual(result.projectBrief.features,projectBrief.features);
 assert.throws(()=>validateProjectCreation({...valid(),targetDays:42}),ProjectInputError);
 assert.throws(()=>validateProjectCreation({...valid(),durationMonths:2,targetDays:42,milestones:[{title:'A',amount:1000,durationDays:43}]}),ProjectInputError);
 for(const targetDays of [-1,0,1.5,1081,{},true])assert.throws(()=>validateProjectCreation({...valid(),targetDays}),ProjectInputError);
 assert.throws(()=>validateProjectCreation({...valid(),projectBrief:{...projectBrief,features:[{}]}}),ProjectInputError);
});
