const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {validateDateOfBirth,validateFreelancerProfile,safeUrl}=require('../src/validation/signup');
const today=new Date('2026-10-07T12:00:00Z');
test('requires 18 on the exact birthday, not only the birth year',()=>{
  assert.equal(validateDateOfBirth('2008-10-07',today),'2008-10-07');
  assert.throws(()=>validateDateOfBirth('2008-10-08',today),/at least 18/);
  assert.throws(()=>validateDateOfBirth('2010-01-01',today),/at least 18/);
});
test('rejects missing, future, impossible and malformed dates',()=>{
  for(const date of [undefined,null,'','2008-02-30','2027-10-07','01-01-2000',{},'1900-01-01'])assert.throws(()=>validateDateOfBirth(date,today));
});
test('validates professional fields and makes portfolio optional',()=>{
  const form={dateOfBirth:'2000-01-01',phoneNumber:'+91 98765 43210',country:'India',city:'Hyderabad',hourlyRate:'1500.50',skills:['React']};
  const value=validateFreelancerProfile(form);assert.equal(value.phoneNumber,'+919876543210');assert.equal(value.hourlyRate,1500.5);assert.equal(value.portfolioUrl,'');
  for(const bad of [{hourlyRate:-1},{hourlyRate:'Infinity'},{hourlyRate:NaN},{skills:[]},{phoneNumber:'123'},{city:''},{portfolioUrl:'javascript:alert(1)'}])assert.throws(()=>validateFreelancerProfile({...form,...bad}));
  assert.equal(safeUrl('https://example.com/work'),'https://example.com/work');
});
const inject=(file,value)=>{const key=require.resolve(path.resolve(__dirname,file));require.cache[key]={id:key,filename:key,loaded:true,exports:value};};
let creates,skills;
const identity={email:'adult@example.test',fullName:'Adult Freelancer',picture:null,googleId:'google-user'};
inject('../src/models/index.js',{UserModel:{findByEmail:async()=>null,create:async()=>{creates++;throw new Error('Unexpected account creation');}},FreelancerModel:{},SkillModel:{upsertSkill:async()=>{skills++;return {id:'skill',name:'React'};}}});
inject('../src/services/googleAuth.service.js',{verifyGoogleTokenOrCode:async()=>identity});
const auth=require('../src/controllers/Freelancer/FreelancerAuth.controller');
const response=()=>({code:200,cookies:[],status(code){this.code=code;return this;},json(data){this.data=data;return this;},cookie(...args){this.cookies.push(args);return this;}});
beforeEach(()=>{creates=0;skills=0;});
test('new Google identity returns a signup challenge without creating an account or session',async()=>{
  const res=response();await auth.freelancerGoogleLogin({body:{access_token:'test-only'}},res);assert.equal(res.code,200);assert.equal(res.data.requiresSignup,true);assert.ok(res.data.signupToken);assert.equal(creates,0);assert.equal(res.cookies.length,0);
});
test('underage Google completion is rejected before any account or catalog write',async()=>{
  const first=response();await auth.freelancerGoogleLogin({body:{access_token:'test-only'}},first);
  const res=response();await auth.freelancerGoogleSignup({body:{signupToken:first.data.signupToken,dateOfBirth:'2015-10-07',phoneNumber:'+919876543210',country:'India',city:'Hyderabad',hourlyRate:100,skills:['React']}},res);
  assert.equal(res.code,400);assert.match(res.data.message,/at least 18/);assert.equal(creates,0);assert.equal(skills,0);assert.equal(res.cookies.length,0);
});
test('underage email signup is rejected on the server before account creation',async()=>{
  const res=response();await auth.usersignup({body:{email:'child@example.test',password:'test-password',fullName:'Child',dateOfBirth:'2015-01-01',phoneNumber:'+919876543210',country:'India',city:'Hyderabad',hourlyRate:100,skills:['React']}},res);assert.equal(res.code,400);assert.equal(creates,0);
});
test('signup-only token cannot authorize API access or another portal signup',()=>{
  const {signupChallenge,readSignupToken}=require('../src/services/authSession.service');
  const token=signupChallenge(identity,'FREELANCER').signupToken;assert.throws(()=>readSignupToken(token,'CLIENT'));
  const res=response();let next=false;require('../src/middlewares/Auth.middleware')({cookies:{token},headers:{}},res,()=>{next=true;});assert.equal(res.code,401);assert.equal(next,false);
});

inject('../src/models/Client/login.model.js',{findOne:async()=>null,create:async()=>{creates++;throw new Error('Unexpected account creation');}});
const clientAuth=require('../src/controllers/Client/ClientAuth.controller');
test('client Google and email signup reject minors without creating a session or account',async()=>{
 const {signupChallenge}=require('../src/services/authSession.service');
 for(const [handler,body] of [[clientAuth.clientGoogleSignup,{signupToken:signupChallenge(identity,'CLIENT').signupToken,dateOfBirth:'2015-10-07'}],[clientAuth.clientSignup,{email:'child@example.test',password:'test-password',fullName:'Child',dateOfBirth:'2015-10-07'}]]){
  const output=response();await handler({body},output);assert.equal(output.code,400);assert.match(output.data.message,/at least 18/);assert.equal(creates,0);assert.equal(output.cookies.length,0);
 }
});
