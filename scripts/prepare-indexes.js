// Dry run by default. Run --apply only against a reviewed database backup.
require('dotenv').config();
const mongoose=require('mongoose');
mongoose.set('autoIndex',false);
async function main(){
  const uri=process.env.MONGODB_URI || process.env.mongoURI;
  if(!uri)throw new Error('Configure MONGODB_URI.');
  await mongoose.connect(uri,{autoIndex:false,serverSelectionTimeoutMS:10000});
  const Application=require('../src/models/Client/application.model');
  const Project=require('../src/models/Client/Project.model');
  const Message=require('../src/models/Chat/Message.model');
  const duplicates=await Application.aggregate([{$group:{_id:{project:'$projectId',freelancer:'$freelancerId'},count:{$sum:1}}},{$match:{count:{$gt:1}}},{$facet:{total:[{$count:'count'}],examples:[{$limit:20}]}}]).allowDiskUse(true);
  const plan=[
    [Application,{projectId:1,freelancerId:1},{unique:true,name:'proposal_per_freelancer'}],
    [Application,{freelancerId:1,status:1,createdAt:-1,_id:-1},{name:'freelancer_application_page'}],
    [Application,{projectId:1,status:1,createdAt:-1,_id:-1},{name:'project_application_page'}],
    [Project,{clientId:1,deletedAt:1,createdAt:-1,_id:-1},{name:'client_project_page'}],
    [Project,{deletedAt:1,status:1,hiredFreelancerId:1,createdAt:-1,_id:-1},{name:'public_job_page'}],
    [Message,{projectId:1,createdAt:-1,_id:-1},{name:'conversation_last_message'}],
    [Message,{projectId:1,senderId:1,status:1,_id:1},{name:'conversation_unread'}]
  ];
  const schemas=[Application,Project,Message,require('../src/models/Freelancer/Notification.model').Schema,require('../src/models/Freelancer/freelancer_deliverable.model'),require('../src/models/PushSubscription.model'),...Object.values(require('../src/models/Marketplace.model'))];
  for(const Model of schemas)for(const [key,options] of Model.schema.indexes())if(!plan.some(([candidate,existing])=>candidate===Model && JSON.stringify(key)===JSON.stringify(existing)))plan.push([Model,key,options]);
  console.log(JSON.stringify({mode:process.argv.includes('--apply') ? 'apply' : 'dry-run',duplicateProposalGroups:duplicates[0]?.total[0]?.count || 0,duplicateExamples:duplicates[0]?.examples || [],indexes:plan.map(([Model,key,options])=>({collection:Model.collection.name,key,...options}))},null,2));
  if(!process.argv.includes('--apply'))return;
  if(duplicates[0]?.total[0]?.count)throw new Error('Resolve duplicate proposals before applying indexes. No records have been deleted.');
  for(const [Model,key,options] of plan){
    const existing=await Model.collection.indexes().catch(error=>{
      if(error.code===26)return [];
      throw error;
    });
    const equivalent=existing.find(index=>JSON.stringify(index.key)===JSON.stringify(key) && !!index.unique===!!options.unique && JSON.stringify(index.partialFilterExpression)===JSON.stringify(options.partialFilterExpression) && index.expireAfterSeconds===options.expireAfterSeconds);
    if(!equivalent)await Model.collection.createIndex(key,options);
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
