const {test,beforeEach} = require('node:test');
const assert=require('node:assert/strict');
const jwt=require('jsonwebtoken');
const path=require('node:path');
const controllerPath=path.resolve(__dirname,'../src/controllers/Client/ClientProject.controller.js');
const inject=(relative,value)=>{const key=require.resolve(path.resolve(__dirname,relative));require.cache[key]={id:key,filename:key,loaded:true,exports:value};};
let stored,creates,notify,dbError,race,lookupError,removed;
const realStorage=require("../src/services/deliveryFiles.service");
inject("../src/services/deliveryFiles.service",{validate:realStorage.validate,upload:async files=>files.map(file=>({name:file.originalname,publicId:"private/document",bytes:file.size,mime:file.mimetype,type:"file"})),remove:async files=>{removed+=files.length;}});
const clientId='aaaaaaaaaaaaaaaaaaaaaaaa';
const doc=value=>({...value,toObject(){const result={...this};delete result.toObject;return result;}});
inject('../src/models/Client/Project.model.js',{init:async()=>{},findOne:()=>({select:async()=>{if(stored && lookupError)throw new Error('Database unavailable');return stored;}}),create:async inputs=>{const input=inputs[0];creates++;if(dbError)throw dbError;stored=doc({...input,_id:'bbbbbbbbbbbbbbbbbbbbbbbb',createdAt:new Date()});if(race)throw Object.assign(new Error('Duplicate key'),{code:11000});return [stored];}});
inject('../src/models/Client/Client.model.js',{findById:async()=>({_id:clientId,status:'ACTIVE'}),findOne:async()=>null});
inject('../src/services/notification.service.js',{notifySkillMatchedJobPost:async()=>{notify++;}});
inject('../src/config/redis.js',{getCache:async()=>null,setCache:async()=>{},delCache:async()=>{}});
require('mongoose').startSession=async()=>({endSession:async()=>{},withTransaction:async run=>run()});
inject('../src/services/finance.service.js',{reserveNew:async(u,p)=>{p.escrowLocked=20;}});
const {createProject}=require(controllerPath);
const body=()=>({fundingPlan:'milestone',pdrUrl:'https://example.com/pdr.pdf',title:'QA test fixture',description:'Controller test only',category:'Web Development',currency:'INR',Budget:5000,skills:['React'],milestones:[{title:'Plan',amount:20}],termsType:'COMPANY_DEFINED'});
const response=()=>({code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}});
const req=()=>({user:{id:clientId,role:'CLIENT'},headers:{'idempotency-key':'project-test-request-123456789'},body:body(),files:{pdr:[{originalname:'pdr.pdf',mimetype:'application/pdf',buffer:Buffer.from('%PDF-1.4 test'),size:Buffer.byteLength('%PDF-1.4 test')}]}});
beforeEach(()=>{stored=null;creates=0;notify=0;dbError=null;race=false;lookupError=false;removed=0;});

test('a concurrent unique-index conflict recovers the same project without another write',async()=>{
 race=true;const res=response();await createProject(req(),res);assert.equal(res.code,200);assert.equal(res.data.replayed,true);assert.equal(res.data.project._id,stored._id);assert.equal(creates,1);assert.equal(notify,0);
});
test('a failed concurrent conflict lookup returns a safe error instead of escaping the controller',async()=>{
 race=true;lookupError=true;const res=response();await createProject(req(),res);assert.equal(res.code,500);assert.equal(res.data.message,'Unable to confirm project creation. Check your projects before retrying.');
});
test('one creation and replay produce one write, correct owner and atomic reserved escrow',async()=>{
 const request=req();request.body.clientId='other-client';request.body.status='COMPLETED';request.body.milestones[0].status='RELEASED';
 const first=response();await createProject(request,first);assert.equal(first.code,201);assert.equal(stored.clientId,clientId);assert.equal(stored.status,'Active');assert.equal(stored.escrowLocked,20);assert.equal(stored.pdrDocument.name,'pdr.pdf');assert.equal(first.data.project.pdrDocument.publicId,undefined);assert.equal(stored.milestones[0].status,'PENDING');
 const second=response();await createProject(request,second);assert.equal(second.code,200);assert.equal(second.data.project._id,first.data.project._id);assert.equal(creates,1);assert.equal(notify,0);assert.equal(stored.jobMatchState,'pending');assert.equal(first.data.project.jobMatchState,undefined);assert.equal(second.data.project.creationRequestHash,undefined);
});
test('key reuse with changed data is a conflict rather than a second record',async()=>{
 const request=req();await createProject(request,response());request.body.Budget=6000;const second=response();await createProject(request,second);assert.equal(second.code,409);assert.equal(creates,1);
});
test('unauthenticated, wrong-role and invalid requests never reach the database',async()=>{
 for(const request of [{...req(),user:null},{...req(),user:{id:clientId,role:'FREELANCER'}},{...req(),body:{...body(),Budget:-1}}]){const res=response();await createProject(request,res);assert.ok([401,403,400].includes(res.code));}assert.equal(creates,0);
});
test('database failures do not expose internal details or report success',async()=>{
 dbError=new Error('Sensitive internal path and database detail');const res=response();await createProject(req(),res);assert.equal(res.code,500);assert.equal(res.data.message,'Unable to create project. Please try again.');assert.equal(removed,1);
});
test('invalid and expired authentication tokens are rejected using a test-only signing key',()=>{
 const old=process.env.JWT_SECRET;process.env.JWT_SECRET='test-only-key-never-used-by-server';
 try {const authenticate=require('../src/middlewares/Auth.middleware');for(const token of ['invalid',jwt.sign({id:clientId,role:'CLIENT'},process.env.JWT_SECRET,{expiresIn:-10})]) {const res=response();let next=false;authenticate({cookies:{token},headers:{}},res,()=>{next=true;});assert.equal(res.code,401);assert.equal(next,false);}} finally {if(old===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=old;}
});


test('creation rejects a missing PDR before storing a project',async()=>{
 const request=req();delete request.files.pdr;const res=response();
 await createProject(request,res);assert.equal(res.code,400);assert.equal(creates,0);
});

test('forged PDR contents are rejected before storage',async()=>{
 const request=req();request.files.pdr[0].buffer=Buffer.from('not a real pdf');request.files.pdr[0].size=request.files.pdr[0].buffer.length;
 const res=response();await createProject(request,res);assert.equal(res.code,400);assert.equal(creates,0);
});
