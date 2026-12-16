const multer=require('multer');
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5,fields:3,fieldSize:20000}}).array('files',5);
module.exports=(req,res,next)=>{if(!req.is('multipart/form-data'))return next();upload(req,res,error=>error ? res.status(400).json({success:false,message:'Attach up to five documents, each at most 10 MB.'}) : next());};
