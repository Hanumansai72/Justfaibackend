const {test}=require('node:test');const assert=require('node:assert/strict');const jwt=require('jsonwebtoken');
process.env.JWT_SECRET='test-only-portal-session-key';
const auth=require('../src/middlewares/Auth.middleware');
const {issueSession}=require('../src/services/authSession.service');
const {clearSession,selectSessionToken,verifySessionToken}=require('../src/services/sessionCookies.service');
const response=()=>({cookies:{},cleared:[],cookie(name,value,options){this.cookies[name]={value,options};},clearCookie(name){this.cleared.push(name);},status(code){this.code=code;return this;},json(data){this.data=data;}});
test('client and freelancer logins retain independent seven-day HttpOnly sessions',()=>{
 const res=response();for(const role of ['CLIENT','FREELANCER'])issueSession(res,{id:role,role});
 for(const portal of ['client','freelancer']){const entry=res.cookies[`justfai_${portal}_token`];const claims=jwt.verify(entry.value,process.env.JWT_SECRET);assert.equal(claims.exp-claims.iat,604800);assert.equal(entry.options.maxAge,604800000);assert.equal(entry.options.httpOnly,true);assert.equal(entry.options.path,'/');}
 const cookies=Object.fromEntries(Object.entries(res.cookies).map(([name,entry])=>[name,entry.value]));
 for(let i=0;i<5;i++)for(const portal of ['clients','freelancers']){const req={originalUrl:`/api/${portal}/profile`,cookies:{...cookies,token:res.cookies.justfai_client_token.value},headers:{}};let passed=false;auth(req,response(),()=>passed=true);assert.equal(passed,true);assert.equal(req.user.role,portal==='clients'?'CLIENT':'FREELANCER');}
});
test('a valid session remains usable after five days and expiration returns 401',()=>{
 for(const days of [5,8]){const iat=Math.floor(Date.now()/1000)-days*86400;const token=jwt.sign({id:'F',role:'FREELANCER',iat},process.env.JWT_SECRET,{expiresIn:'7d'});const res=response();let passed=false;auth({originalUrl:'/api/freelancers/profile',headers:{},cookies:{justfai_freelancer_token:token}},res,()=>passed=true);assert.equal(passed,days===5);if(days===8)assert.equal(res.code,401);}
});
test('missing portal session and a token for another role cannot use the other portal cookie',()=>{
 const token=jwt.sign({id:'C',role:'CLIENT'},process.env.JWT_SECRET,{expiresIn:'7d'});
 for(const cookies of [{justfai_client_token:token,token},{justfai_freelancer_token:token}]){const res=response();auth({originalUrl:'/api/freelancers/profile',headers:{},cookies},res,()=>assert.fail('wrong role accepted'));assert.equal(res.code,401);}
});
test('shared chat selects the requesting portal and verifies the signed role',()=>{
 const cookies={justfai_client_token:'client',justfai_freelancer_token:'freelancer'};
 for(const role of ['CLIENT','FREELANCER'])assert.equal(selectSessionToken({originalUrl:'/api/chat/conversations',headers:{'x-justfai-portal':role},cookies}),role.toLowerCase());
 const signup=jwt.sign({id:'C',role:'CLIENT',purpose:'GOOGLE_SIGNUP'},process.env.JWT_SECRET,{expiresIn:'15m'});assert.throws(()=>verifySessionToken(signup,'CLIENT'));
});
test('logging out one portal only clears that portal session',()=>{
 for(const role of ['CLIENT','FREELANCER']){const res=response();clearSession(res,role);assert.deepEqual(res.cleared,[`justfai_${role.toLowerCase()}_token`,`justfai_${role.toLowerCase()}_user_info`]);}
});
