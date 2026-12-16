const jwt = require('jsonwebtoken');
const { randomBytes } = require('node:crypto');
const {cookieNames,cookieOptions}=require('./sessionCookies.service');
function issueSession(res, user) {
  const issuedAt=Math.floor(Date.now()/1000);
  user.sessionExpiresAt=(issuedAt+7*24*60*60)*1000;
  const token = jwt.sign({...user,iat:issuedAt}, process.env.JWT_SECRET || 'JUSTFAI', {expiresIn:'7d'});
  res.cookie(cookieNames(user.role).token, token, cookieOptions());
  res.cookie(cookieNames(user.role).user, encodeURIComponent(JSON.stringify(user)), {...cookieOptions(),httpOnly:false});
}
function signupChallenge(profile, role) {
  const signupToken = jwt.sign({purpose:'GOOGLE_SIGNUP',role,email:profile.email,fullName:profile.fullName,picture:profile.picture,googleId:profile.googleId}, process.env.JWT_SECRET || 'JUSTFAI', {expiresIn:'15m',audience:'justfai-signup'});
  return {success:true,requiresSignup:true,signupToken,googleProfile:{fullName:profile.fullName,email:profile.email,picture:profile.picture}};
}
function readSignupToken(token, role) {
  try { const claims=jwt.verify(token,process.env.JWT_SECRET || 'JUSTFAI',{audience:'justfai-signup'}); if(claims.purpose!=='GOOGLE_SIGNUP' || claims.role!==role)throw new Error(); return claims; }
  catch { throw Object.assign(new Error('Your Google signup has expired. Continue with Google again.'),{status:401}); }
}
function authError(res,error) {
  const status = error.status || (error.code===11000 ? 409 : 500);
  return res.status(status).json({success:false,message:status===409 ? 'An account with this email or phone already exists.' : status<500 ? error.message : 'Unable to complete authentication. Please try again.',field:error.field});
}
async function revokeSessions(req, role) {
  const cookies=require('./sessionCookies.service');
  const token=cookies.selectSessionToken(req,role);
  if(!token)return;
  let user;try{user=cookies.verifySessionToken(token,role);}catch{return;}
  const Model=role==='CLIENT' ? require('../models/Client/Client.model') : require('../models/User.model').Schema;
  const version=user.tokenVersion || 0;
  await Model.updateOne({_id:user.id,...(version ? {tokenVersion:version} : {$or:[{tokenVersion:0},{tokenVersion:{$exists:false}}]})},{$inc:{tokenVersion:1}});
  const io=require('../socket').getIO();
  if(io)io.in(`session:${role}:${user.id}`).disconnectSockets(true);
}
module.exports={revokeSessions,issueSession,signupChallenge,readSignupToken,authError,randomPassword:()=>randomBytes(32).toString('hex')};
