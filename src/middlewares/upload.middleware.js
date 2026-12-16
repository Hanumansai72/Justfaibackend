const multer=require('multer');
module.exports=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:2,parts:3,fieldSize:100},
 fileFilter(req,file,next){if(!/\.(pdf|txt)$/i.test(file.originalname))return next(Object.assign(new Error('Invalid file type. Upload PDF or TXT.'),{status:400}));next(null,true);}});
