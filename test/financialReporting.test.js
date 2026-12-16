const {test}=require('node:test');
const assert=require('node:assert/strict');
const {aggregate,find}=require('mingo');
const mongoose=require('mongoose');
const path=require('node:path');
const oid=n=>new mongoose.Types.ObjectId(n.toString(16).padStart(24,'0'));
const owner=oid(1),freelancer=oid(2),other=oid(3);
const projects=Array.from({length:25},(_,n)=>({_id:oid(n+10),clientId:owner,hiredFreelancerId:freelancer,title:'INR '+n,currency:'INR',Budget:100.01,escrowLocked:50,deletedAt:null,status:'IN_PROGRESS',updatedAt:new Date(2026,0,n+1),milestones:[{_id:oid(n+100),title:'Paid',amount:0.1,status:'RELEASED',releasedAt:new Date(2026,0,n+1)},{_id:oid(n+200),title:'Approved',amount:0.2,status:'APPROVED'}]}));
projects.push({_id:oid(500),clientId:owner,hiredFreelancerId:freelancer,title:'USD completed without release',currency:'USD',Budget:100,deletedAt:null,status:'COMPLETED',milestones:[{_id:oid(501),amount:100,status:'PENDING'}]}, {_id:oid(600),clientId:other,hiredFreelancerId:other,title:'Foreign',currency:'INR',Budget:900000,deletedAt:null,status:'COMPLETED',milestones:[{_id:oid(601),amount:900000,status:'RELEASED'}]});
const applications=projects.map((project,n)=>({_id:oid(n+1000),freelancerId:freelancer,projectId:project._id,clientId:project.clientId,status:'ACCEPTED',currency:project.currency,bidamount:project.Budget,createdAt:new Date(2026,0,1)}));
applications.push({...applications[0],_id:oid(9999)}); // Legacy duplicate must not inflate earnings.
const collections={projects,clients:[{_id:owner,fullName:'Client'}]};
const evaluate=(rows,pipeline)=>{try{return aggregate(rows,pipeline,{collectionResolver:name=>collections[name] || []});}catch(error){console.error('Aggregation test error:',error.message);throw error;}};
const inject=(file,exports)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports};};
inject('../src/models/Freelancer/Freelancer.model.js',{Schema:{collection:{name:'freelancers'}},findByUserId:async()=>({_id:freelancer})});
inject('../src/models/Client/Client.model.js',{findById:async id=>({_id:new mongoose.Types.ObjectId(id),status:'ACTIVE'})});
inject('../src/models/Client/application.model.js',{aggregate:async pipeline=>evaluate(applications,pipeline)});
const query=filter=>{let offset=0,size=20;return {select(){return this;},sort(){return this;},skip(value){offset=value;return this;},limit(value){size=value;return this;},then(resolve,reject){return Promise.resolve(find(projects,filter).all().slice(offset,offset+size)).then(resolve,reject);}};};
inject('../src/models/Client/Project.model.js',{collection:{name:'projects'},aggregate:async pipeline=>evaluate(projects,pipeline),find:query,countDocuments:async filter=>find(projects,filter).all().length});
inject('../src/services/workWorkflow.service.js',{actor:async user=>({role:'CLIENT',userId:user.id,clientId:user.id})});
const earnings=require('../src/controllers/Freelancer/FreelancerEarnings.controller');
const financial=require('../src/controllers/Client/ClientFinancial.controller');
const res=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('earnings aggregate every owned project, separate currencies, and only count released money',async()=>{
  for(const currency of ['INR','USD']){
    const output=res();await earnings.getFreelancerEarnings({user:{id:String(freelancer)},query:{currency}},output);
    assert.equal(output.code,200);assert.equal(output.body.currencyTotals.INR.totalEarned,2.5);assert.equal(output.body.currencyTotals.INR.pendingAmount,5);
    assert.equal(output.body.currencyTotals.USD.totalEarned,0);assert.equal(output.body.currencyTotals.USD.pendingAmount,100);
    assert.equal(output.body.summary.availableBalance,null);assert.equal(output.body.summary.withdrawalsEnabled,false);
    if(currency==='INR'){assert.equal(output.body.transactions.length,20);assert.equal(output.body.pagination.total,50);assert.equal(output.body.pagination.hasMore,true);assert.equal(output.body.stats.totalProjects,26);}
  }
});
test('client totals include later pages and exact cents without mixing currencies or tenants',async()=>{
  const output=res();await financial.overview({user:{id:String(owner)},query:{currency:'INR'}},output);
  assert.equal(output.code,200);assert.equal(output.body.summary.totalCapital,2500.25);assert.equal(output.body.summary.lockedInEscrow,1250);assert.equal(output.body.summary.readyForDisbursement,2.5);assert.equal(output.body.summary.pending,5);assert.equal(output.body.summary.activeCount,25);
  assert.equal(output.body.projects.length,20);assert.equal(output.body.pagination.total,25);assert.equal(output.body.currencyTotals.USD.totalCapital,100);
});

test('milestone history is bounded and approved work is not counted as released payment',async()=>{
 const output=res();await require('../src/controllers/Client/ClientProject.controller').getMilestoneHistory({user:{id:String(owner),role:'CLIENT'},query:{}},output);
 assert.equal(output.code,200);assert.equal(output.body.history.length,20);assert.equal(output.body.count,51);assert.equal(output.body.summary.releasedCount,25);assert.equal(output.body.currencyTotals.INR,2.5);assert.equal(output.body.currencyTotals.USD,0);assert.equal(output.body.pagination.hasMore,true);
});

test('project filters and literal searches run before pagination, including later pages',async()=>{
 const controller=require('../src/controllers/Client/ClientProject.controller');
 let output=res();await controller.getallproject({user:{id:String(owner),role:'CLIENT'},query:{status:'Completed',page:2}},output);
 assert.equal(output.code,200);assert.equal(output.body.pagination.total,26);assert.equal(output.body.projects.length,6);
 output=res();await controller.getallproject({user:{id:String(owner),role:'CLIENT'},query:{search:'.*'}},output);assert.equal(output.code,200);assert.equal(output.body.pagination.total,0);
});
