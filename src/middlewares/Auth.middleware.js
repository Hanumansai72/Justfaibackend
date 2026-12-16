const {requestPortal,selectSessionToken,verifySessionToken}=require('../services/sessionCookies.service');
function verifyToken(req,res,next) {
  const role=requestPortal(req);
  const token=selectSessionToken(req,role);
  if (!token) return res.status(401).json({success:false,message:'Authentication required. Please log in.'});
  try {req.user=verifySessionToken(token,role);return next();}
  catch {return res.status(401).json({success:false,message:'Invalid or expired session. Please log in.'});}
}
module.exports=verifyToken;
