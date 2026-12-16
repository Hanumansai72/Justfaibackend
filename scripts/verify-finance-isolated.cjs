// Uses a new, random, disposable database. Never inserts test accounts into the application database.
require('dotenv').config();
const mongoose=require('mongoose'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const database=`jf_finance_test_${randomUUID().replaceAll('-','').slice(0,20)}`;
let connected=false;
async function main(){
 const uri=process.env.MONGODB_URI||process.env.mongoURI;if(!uri)throw Error('Database URI required.');
 process.env.DEMO_FINANCE_ENABLED='true';process.env.MILESTONE_PROVISION_PERIOD_HOURS='96';
 await mongoose.connect(uri,{dbName:database,serverSelectionTimeoutMS:10000,autoIndex:false});connected=true;
 assert.equal(mongoose.connection.name,database);assert.match(database,/^jf_finance_test_[a-f0-9]{20}$/);
 const {Wallet,Allocation,Journal,Dispute,Withdrawal,Payout,Audit}=require('../src/models/Finance.model');
 const Project=require('../src/models/Client/Project.model'),Application=require('../src/models/Client/application.model');
 const Client=require('../src/models/Client/Client.model'),User=require('../src/models/User.model').Schema,Freelancer=require('../src/models/Freelancer/Freelancer.model').Schema;
 const Delivery=require('../src/models/Freelancer/freelancer_deliverable.model'),Notification=require('../src/models/Freelancer/Notification.model').Schema;
 for(const model of [Wallet,Allocation,Journal,Dispute,Withdrawal,Payout,Audit,Project,Application,Client,User,Freelancer,Delivery,Notification]){await model.createCollection();await model.createIndexes();}
 const c=new mongoose.Types.ObjectId(),u=new mongoose.Types.ObjectId(),f=new mongoose.Types.ObjectId();
 await Client.collection.insertOne({_id:c,fullName:'Isolated fixture client',email:`${c}@example.invalid`,status:'ACTIVE',tokenVersion:0});
 await User.collection.insertOne({_id:u,name:'Isolated fixture freelancer',email:`${u}@example.invalid`,role:'FREELANCER',status:'ACTIVE',tokenVersion:0});
 await Freelancer.collection.insertOne({_id:f,userId:u,displayName:'Isolated fixture freelancer'});
 const client={id:String(c),role:'CLIENT',tokenVersion:0},freelancer={id:String(u),role:'FREELANCER',tokenVersion:0};
 const finance=require('../src/services/finance.service'),work=require('../src/services/workWorkflow.service');
 const requestKey=()=>randomUUID();
 const topup={amount:'5000',currency:'INR',method:'UPI',requestKey:requestKey()};await Promise.all([finance.topup(client,topup),finance.topup(client,topup)]);
 assert.equal((await Wallet.findOne({ownerId:c})).available,500000);
 const session=await mongoose.startSession();let project;try{await session.withTransaction(async()=>{[project]=await Project.create([{clientId:c,title:'Isolated workflow verification',description:'Disposable test project',category:'Web Development',currency:'INR',Budget:5000,financePolicyVersion:'demo-finance-v1',status:'IN_PROGRESS',hiredFreelancerId:f,milestones:[{title:'First phase',amount:2500,durationDays:7},{title:'Second phase',amount:2500,durationDays:7}]}],{session});await finance.reserveNew(client,project,'full',session);});}finally{await session.endSession();}
 assert.equal((await Wallet.findOne({ownerId:c})).available,0);
 await Application.collection.insertOne({projectId:project._id,freelancerId:f,clientId:c,status:'ACCEPTED',signedByFreelancer:true,termsAgreed:true,freelancerSignature:'Fixture',clientSignature:'Fixture',signedAt:new Date(),clientSignedAt:new Date(),agreementSnapshot:{financePolicy:{provisionHours:96}}});
 const p=String(project._id),m=String(project.milestones[0]._id),next=String(project.milestones[1]._id);
 const delivery=await work.mutate(freelancer,p,m,'submit',{notes:'Completed isolated milestone scope.',links:[{name:'Fixture repository',url:'https://example.invalid/work'}],requestKey:requestKey()});
 await work.mutate(client,p,m,'approve',{submissionId:String(delivery.latestSubmission._id)});
 let allocation=await Allocation.findOne({projectId:p,milestoneId:m});assert.equal(allocation.state,'PROVISION_HOLD');assert.equal(allocation.provisionEndsAt-allocation.approvedAt,96*3600000);
 project=await Project.findById(p);assert.equal(project.milestones[0].status,'APPROVED');assert.equal(project.escrowLocked,5000);assert.ok(project.milestones[1].dueDate);
 await Allocation.updateOne({_id:allocation._id},{$set:{provisionEndsAt:new Date(Date.now()-1000)}});
 await finance.drainProvision();await finance.drainProvision();assert.equal((await Wallet.findOne({ownerId:u})).available,250000);assert.equal(await Journal.countDocuments({type:'PROVISION_RELEASE'}),1);
 const payout=await finance.addPayout(freelancer,{requestKey:requestKey()});const withdrawal=await finance.withdraw(freelancer,{amount:'1000',currency:'INR',payoutMethodId:String(payout.method._id),requestKey:requestKey()});await finance.finishWithdrawal(freelancer,String(withdrawal.withdrawal._id),{outcome:'FAILED',requestKey:requestKey()});assert.equal((await Wallet.findOne({ownerId:u})).available,250000);
 const dispute=await finance.openDispute(client,p,{milestoneId:next,reason:'NON_DELIVERY',description:'Isolated cancellation award',requestKey:requestKey()});allocation=await Allocation.findOne({projectId:p,milestoneId:next});assert.equal(allocation.state,'DISPUTE_HOLD');
 const operator=String(new mongoose.Types.ObjectId());process.env.ADMIN_RESOLUTION_SECRET='isolated-verification-secret-not-a-live-secret';process.env.ADMIN_RESOLUTION_ACTOR_IDS=operator;
 const body={actorId:operator,issuedAt:Date.now(),disputeId:String(dispute.disputeId),requestKey:requestKey(),notes:'Isolated refund resolution',workOutcome:'CANCELLED',awards:[{allocationId:String(allocation._id),client:250000,freelancer:0}]},proof=require('node:crypto').createHmac('sha256',process.env.ADMIN_RESOLUTION_SECRET).update(JSON.stringify(body)).digest('hex');
 await finance.resolveDispute(body,proof);assert.equal((await Project.findById(p)).status,'CLOSED');assert.equal((await Wallet.findOne({ownerId:c})).available,250000);
 assert.equal(await Journal.countDocuments({'lines.delta':{$exists:true}}),await Journal.countDocuments());console.log('Isolated MongoDB workflow passed: atomic reservation, approval/provision, exactly-once release, withdrawal restoration, dispute refund and closure.');
}
main().catch(e=>{console.error('Isolated finance verification failed:',e.status||e.name,e.message.replace(/mongodb[^ ]*/gi,'[redacted]'));process.exitCode=1;}).finally(async()=>{try{if(connected&&mongoose.connection.name===database&&/^jf_finance_test_[a-f0-9]{20}$/.test(database)){await mongoose.connection.dropDatabase();console.log('Disposable verification database removed.');}}catch(error){console.error('Disposable database cleanup failed:',error.name);process.exitCode=1;}finally{await mongoose.disconnect();require('../src/config/redis').redisClient?.disconnect();}});
