const multer = require('multer');
const parse = multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5,fields:1,parts:6,fieldSize:200000}}).fields([{name:'pdr',maxCount:1},{name:'references',maxCount:4}]);
module.exports = (req,res,next) => {
 if (!req.is('multipart/form-data')) return next();
 if(req.user?.role !== 'CLIENT') return res.status(403).json({message:'Client account required.'});
 parse(req,res,error => {
  if(error) return res.status(400).json({message:error.code === 'LIMIT_FILE_SIZE' ? 'Each document must be at most 10 MB.' : 'Upload one PDR and at most four reference documents.'});
  try {req.body = JSON.parse(req.body.project);} catch {return res.status(400).json({message:'Invalid project data.'});}
  next();
 });
};
