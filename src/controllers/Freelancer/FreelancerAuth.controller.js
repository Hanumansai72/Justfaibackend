const bcrypt = require("bcryptjs");
const { mongoose } = require('../../config/db');
const { validateFreelancerProfile, isFreelancerComplete, safeUrl, text: cleanText } = require('../../validation/signup');
const { issueSession, signupChallenge, readSignupToken, authError, randomPassword } = require('../../services/authSession.service');
const userInfo = (user, profile) => ({id:user.id,freelancerId:profile?.id || null,email:user.email,fullName:profile?.displayName || '',title:profile?.headline || '',role:user.role,tokenVersion:user.tokenVersion || 0,requiresOnboarding:!isFreelancerComplete(user,profile)});
async function profileInput(valid) {
  const skills = await SkillModel.upsertSkills(valid.skills);
  return {...valid,skills:skills.map(skill=>({skillId:skill.id,name:skill.name,level:'INTERMEDIATE'}))};
}
async function createFreelancer(body, identity) {
  const input=validateFreelancerProfile(body);
  const email=identity ? identity.email : cleanText(body.email,'email',254,true).toLowerCase();
  if(!identity && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof body.password!=='string' || body.password.length<8)) throw Object.assign(new Error('Enter a valid email and a password of at least 8 characters.'),{status:400});
  const fullName=cleanText(identity?.fullName || body.fullName,'full name',160,true);
  const headline=cleanText(body.title || 'Freelancer','headline',200,true);
  if(await UserModel.Schema.exists({$or:[{email},{phone:input.phoneNumber}]}))throw Object.assign(new Error('Account already exists.'),{status:409});
  const [valid,passwordHash]=await Promise.all([profileInput(input),bcrypt.hash(identity ? randomPassword() : body.password,10)]);
  return mongoose.connection.transaction(async session=>{
    const user=await UserModel.create({email,phone:valid.phoneNumber,dateOfBirth:valid.dateOfBirth,googleId:identity?.googleId,passwordHash,role:'FREELANCER',status:'ACTIVE',emailVerified:!!identity},{session});
    const profile=await FreelancerModel.create({userId:user.id,displayName:fullName,headline,country:valid.country,city:valid.city,hourlyRate:valid.hourlyRate,skills:valid.skills,portfolio:valid.portfolioUrl ? [{title:valid.portfolioTitle,projectUrl:valid.portfolioUrl}] : [],profilePhoto:identity?.picture || null,onboardingCompletedAt:new Date()},{session});
    return {user,profile};
  });
}
const {clearSession}=require('../../services/sessionCookies.service');
const { UserModel, FreelancerModel, SkillModel } = require("../../models");
const { verifyGoogleTokenOrCode } = require("../../services/googleAuth.service");

/**
 * Freelancer Signup Endpoint Handler
 */
async function usersignup(req,res) {
  try { const {user,profile}=await createFreelancer(req.body); const info=userInfo(user,profile); issueSession(res,info); return res.status(201).json({success:true,user:info}); }
  catch(error) { return authError(res,error); }
}

/**
 * Freelancer Login Endpoint Handler
 */
async function userlogin(req,res) {
  try {
    const {email,password}=req.body;
    const user=typeof email==='string' ? await UserModel.findByEmail(email) : null;
    if(!user || typeof password!=='string' || !(await bcrypt.compare(password,user.passwordHash)))return res.status(401).json({success:false,message:'Invalid email or password.'});
    if(user.role!=='FREELANCER' || user.status!=='ACTIVE')return res.status(403).json({success:false,message:'This account cannot access the freelancer portal.'});
    const profile=await FreelancerModel.findByUserId(user.id); const info=userInfo(user,profile); issueSession(res,info);
    return res.json({success:true,user:info,requiresOnboarding:info.requiresOnboarding});
  } catch(error) { return authError(res,error); }
}

/**
 * Freelancer Logout Handler
 */
async function userlogout(req, res) {
  try {
    await require('../../services/authSession.service').revokeSessions(req,'FREELANCER');
    clearSession(res,'FREELANCER');
    return res.status(200).json({ success: true, message: "Logged out successfully" });
  } catch (err) {
    console.error("LOGOUT ERROR:", err);
    return res.status(500).json({ success: false, message: "Failed to log out" });
  }
}

/**
 * Get Authenticated Freelancer Profile
 */
async function getprofile(req,res) {
  try {
    const user=await UserModel.findById(req.user.id);
    if(!user || user.role!=='FREELANCER' || user.status!=='ACTIVE')return res.status(403).json({success:false,message:'Freelancer access required.'});
    const profile=await FreelancerModel.getFullProfileByUserId(user.id);
    return res.json({success:true,data:profile,user:{...userInfo(user,profile),sessionExpiresAt:req.user.exp*1000},requiresOnboarding:!isFreelancerComplete(user,profile)});
  } catch(error) { return authError(res,error); }
}

/**
 * Freelancer Google Login / Signup
 */
async function freelancerGoogleLogin(req,res) {
  try {
    const identity=await verifyGoogleTokenOrCode(req.body);
    const user=await UserModel.findByEmail(identity.email);
    if(!user)return res.json(signupChallenge(identity,'FREELANCER'));
    if(user.role!=='FREELANCER' || user.status!=='ACTIVE')return res.status(403).json({success:false,message:'This account cannot access the freelancer portal.'});
    const profile=await FreelancerModel.findByUserId(user.id);
    const info=userInfo(user,profile); issueSession(res,info);
    return res.json({success:true,user:info,requiresOnboarding:info.requiresOnboarding});
  } catch(error) { return authError(res,error); }
}

async function freelancerGoogleSignup(req,res) {
  try { const identity=readSignupToken(req.body.signupToken,'FREELANCER'); const {user,profile}=await createFreelancer(req.body,identity); const info=userInfo(user,profile); issueSession(res,info); return res.status(201).json({success:true,user:info}); }
  catch(error) { return authError(res,error); }
}

async function completeOnboarding(req,res) {
  try {
    const user=await UserModel.findById(req.user.id);
    if(!user || user.role!=='FREELANCER' || user.status!=='ACTIVE')return res.status(403).json({success:false,message:'Freelancer access required.'});
    const input=validateFreelancerProfile(req.body);
    if(user.dateOfBirth && user.dateOfBirth!==input.dateOfBirth)throw Object.assign(new Error('Your saved date of birth cannot be changed here.'),{status:400});
    const valid=await profileInput(input);
    let profile=await FreelancerModel.findByUserId(user.id);
    const fields={country:valid.country,city:valid.city,hourlyRate:valid.hourlyRate,skills:valid.skills,onboardingCompletedAt:new Date()};
    if(valid.portfolioUrl)fields.portfolio=[...(profile?.portfolio || []),{title:valid.portfolioTitle,projectUrl:valid.portfolioUrl}];
    if(!profile)profile=await FreelancerModel.create({...fields,userId:user.id,displayName:cleanText(req.body.fullName || user.email.split('@')[0],'name',160,true),headline:'Freelancer'});
    else profile=await FreelancerModel.updateByUserId(user.id,fields);
    const updatedUser=await UserModel.update(user.id,{phone:valid.phoneNumber,dateOfBirth:valid.dateOfBirth});
    const info=userInfo(updatedUser,profile); issueSession(res,info); return res.json({success:true,user:info,data:profile});
  } catch(error) { return authError(res,error); }
}

/**
 * Update Freelancer Profile Photo (or remove it when null)
 */
async function updateProfilePhoto(req, res) {
  try {
    const userId = req.user.id;
    const profilePhoto = safeUrl(req.body.profilePhoto);
    const updated = await FreelancerModel.updateByUserId(userId, { profilePhoto: profilePhoto || null });
    if (!updated) {
      return res.status(404).json({ success: false, message: "Profile not found" });
    }
    return res.status(200).json({ success: true, message: "Profile photo updated", data: updated });
  } catch (err) {
    console.error("UPDATE PROFILE PHOTO ERROR:", err);
    return res.status(500).json({ success: false, message: "Failed to update profile photo" });
  }
}

/**
 * Update Freelancer Profile Details (Bio, Rates, Skills, Availability, etc.)
 */
async function updateProfile(req,res) {
  try {
    const updateData={}; const body=req.body;
    for(const [field,max] of [['displayName',160],['headline',200],['bio',5000],['city',100],['country',100]])if(body[field]!==undefined)updateData[field]=cleanText(body[field],field,max,field!=='bio');
    for(const field of ['hourlyRate','experienceYears'])if(body[field]!==undefined) { const value=Number(body[field]); if(!Number.isFinite(value) || value<0 || value>(field==='hourlyRate' ? 1000000 : 100))throw Object.assign(new Error(`Enter a valid ${field}.`),{status:400}); updateData[field]=value; }
    if(body.availability!==undefined) { if(!['AVAILABLE','BUSY','VACATION'].includes(body.availability))throw Object.assign(new Error('Invalid availability.'),{status:400}); updateData.availability=body.availability; }
    if(body.skills!==undefined) { if(!Array.isArray(body.skills) || body.skills.length>30)throw Object.assign(new Error('Invalid skills.'),{status:400}); updateData.skills=[]; for(const item of body.skills) {const name=cleanText(typeof item==='string' ? item : item?.name,'skill',80,true); const skill=await SkillModel.upsertSkill(name); updateData.skills.push({skillId:skill.id,name:skill.name,level:'INTERMEDIATE'});} }
    const updated=await FreelancerModel.updateByUserId(req.user.id,updateData);
    if(!updated)return res.status(404).json({success:false,message:'Profile not found.'});
    return res.json({success:true,data:updated,message:'Profile updated successfully.'});
  } catch(error) { return authError(res,error); }
}

module.exports = {
  usersignup,
  userlogin,
  userlogout,
  freelancerGoogleLogin,
  freelancerGoogleSignup,
  completeOnboarding,
  getprofile,
  updateProfilePhoto,
  updateProfile,

};
