// Maintenance command: dry run by default. --apply adds indexes and normalizes
// previously signed HIRED projects; it never funds or releases money.
require('dotenv').config();
const mongoose=require('mongoose');
const Project=require('../src/models/Client/Project.model');
const Application=require('../src/models/Client/application.model');
const Delivery=require('../src/models/Freelancer/freelancer_deliverable.model');
async function main(){
  const uri=process.env.MONGODB_URI || process.env.mongoURI;
  if(!uri)throw new Error('Configure the intended MONGODB_URI before running maintenance.');
  await mongoose.connect(uri,{serverSelectionTimeoutMS:10000,autoIndex:false,autoCreate:false});
  const normalizeOnly=process.argv.includes('--normalize-only');
  const apply=process.argv.includes('--apply') || normalizeOnly;
  console.log(apply?'Applying workflow preparation.':'Dry run: no writes.');
  if(apply && !normalizeOnly)for(const model of [Project,Application,Delivery])await model.createIndexes();
  else if(!apply)for(const model of [Project,Application,Delivery])console.log(model.modelName,JSON.stringify(model.schema.indexes()));
  let eligible=0,changed=0;
  const cursor=Application.find({status:'ACCEPTED',signedByFreelancer:true,termsAgreed:true,signedAt:{$type:'date'},clientSignedAt:{$type:'date'},freelancerSignature:{$type:'string',$ne:''},clientSignature:{$type:'string',$ne:''}}).select('projectId freelancerId').lean().cursor();
  for await(const agreement of cursor){
    const query={_id:agreement.projectId,hiredFreelancerId:agreement.freelancerId,status:'HIRED',deletedAt:null};
    if(apply){const result=await Project.updateOne(query,{$set:{status:'IN_PROGRESS'}});changed+=result.modifiedCount;}
    else if(await Project.exists(query))eligible++;
  }
  console.log(apply?`Normalized ${changed} previously signed projects.`:`${eligible} previously signed projects can be normalized.`);
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
