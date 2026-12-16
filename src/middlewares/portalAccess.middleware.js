const {UserModel,FreelancerModel}=require('../models');
const Client=require('../models/Client/login.model');
const {assertCurrentSession}=require('../services/sessionCookies.service');
const {isFreelancerComplete}=require('../validation/signup');
const publicPaths=new Set(['/signup','/register','/login','/google-login','/google-signup','/logout','/resume-extracter','/skills','/get_all_projects']);
const portalAccess=role=>async(req,res,next)=>{
  if(publicPaths.has(req.path) || (role==='FREELANCER' && req.path.startsWith('/get_project/')))return next();
  const authenticate=require('./Auth.middleware');
  authenticate(req,res,async()=>{
    try {
      if(req.user?.role!==role || req.user?.purpose)return res.status(403).json({success:false,message:'This portal is not available to your account.'});
      const account=role==='CLIENT' ? await Client.findById(req.user.id) : await UserModel.findById(req.user.id);
      if(!account || account.role!==role || account.status!=='ACTIVE')return res.status(403).json({success:false,message:'Account access restricted.'});
      assertCurrentSession(req.user,account);
      if(role==='FREELANCER' && !['/profile','/onboarding'].includes(req.path) && !req.path.startsWith('/push/') && !req.path.startsWith('/profile/')) {
        const profile=await FreelancerModel.findByUserId(account.id);
        if(!isFreelancerComplete(account,profile))return res.status(403).json({success:false,requiresOnboarding:true,message:'Complete your freelancer profile to continue.'});
      }
      return next();
    } catch(error) {if(error.status===401)return res.status(401).json({success:false,message:error.message});return res.status(503).json({success:false,message:'Unable to verify account access. Please try again.'});}
  });
};
module.exports=portalAccess;
