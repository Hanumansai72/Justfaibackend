const {createHash}=require('node:crypto');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
function minor(value){
 const text=typeof value==='number'?String(value):value;
 if(typeof text!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(text))fail(400,'Enter a nonnegative amount with at most two decimal places.');
 const [whole,fraction='']=text.split('.');const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(amount)||amount>100000000000)fail(400,'Amount exceeds the supported limit.');return amount;
}
function requestKey(value){if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(value))fail(400,'A valid request key is required.');return value;}
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function provisionHours(){const value=Number(process.env.MILESTONE_PROVISION_PERIOD_HOURS||96);if(!Number.isSafeInteger(value)||value<1||value>720)throw new Error('Invalid provision configuration.');return value;}
const settled=a=>['AVAILABLE','REFUNDED','SETTLED'].includes(a.state);
const canRelease=(a,now,project)=>a.state==='PROVISION_HOLD'&&!a.adminHold&&!a.disputeIds?.length&&new Date(a.provisionEndsAt)<=now&&project&&!project.deletedAt&&['IN_PROGRESS','COMPLETED'].includes(project.status);
module.exports={minor,requestKey,hash,provisionHours,settled,canRelease,fail};
