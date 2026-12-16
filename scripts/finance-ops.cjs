// Operator CLI only. No participant API exposes these capabilities.
require('dotenv').config();
const fs=require('node:fs/promises'),mongoose=require('mongoose');
const finance=require('../src/services/finance.service'),models=require('../src/models/Finance.model');
async function main(){
 const [action,file]=process.argv.slice(2);finance.enabled();
 if(!['indexes','settle','reconcile-report','resolve','hold'].includes(action))throw new Error('Use indexes, settle, reconcile-report, or resolve <signed-resolution.json>.');
 await require('../src/config/db').connectDB();
 if(action==='indexes'){for(const model of Object.values(models))await model.createIndexes();await require('../src/models/Freelancer/Notification.model').Schema.createIndexes();console.log('Finance indexes ensured.');}
 if(action==='settle'){await finance.drainProvision();console.log('Due demo provisions checked.');}
 if(action==='reconcile-report'){const project=require('../src/models/Client/Project.model');const count=await project.countDocuments({financePolicyVersion:null,$or:[{escrowLocked:{$gt:0}},{escrowReleased:{$gt:0}}]});console.log(JSON.stringify({legacyProjectsRequiringEvidence:count,action:'Read-only report. No balances credited.'}));}
 if(action==='resolve'||action==='hold'){if(!file)throw new Error('Provide a resolution file containing body and proof.');const {body,proof}=JSON.parse(await fs.readFile(file,'utf8'));await finance[action==='resolve'?'resolveDispute':'setAdministrativeHold'](body,proof);console.log('Resolution committed or confirmed as replay.');}
}
main().catch(error=>{console.error(error.status?error.message:'Finance operation failed. Check configuration and authorized input.');process.exitCode=1;}).finally(async()=>{await mongoose.disconnect();require('../src/config/redis').redisClient?.disconnect();});
