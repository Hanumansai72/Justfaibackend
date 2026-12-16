const {allowedOrigin}=require('../config/cors');
module.exports=function workOrigin(req,res,next){
  const origin=req.headers.origin;
  if(!origin){if(req.headers['sec-fetch-site']==='cross-site')return res.status(403).json({success:false,message:'Untrusted work request origin.'});return next();}
  const configured=new Set([process.env.FRONTEND_URL,process.env.PROJECT_CREATION_ORIGINS].filter(Boolean).flatMap(value=>value.split(',')).map(value=>value.trim()));
  if(!allowedOrigin(origin) && !configured.has(origin))return res.status(403).json({success:false,message:'Untrusted work request origin.'});
  return next();
};
