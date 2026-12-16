require('dotenv').config();
const express=require('express');
const cors=require('cors');
const cookieParser=require('cookie-parser');
const path=require('node:path');
const {connectDB}=require('./src/config/db');
if(process.env.NODE_ENV==='production' && !process.env.JWT_SECRET)throw new Error('JWT_SECRET must be configured.');
require('./src/services/adminAuth.service').productionSafety();
const app=express();
app.set('trust proxy',1);
const mobileSecurity=require('helmet')({
  crossOriginResourcePolicy:{policy:'same-origin'},
  contentSecurityPolicy:{directives:{
    scriptSrc:["'self'",'https://accounts.google.com'],
    styleSrc:["'self'","'unsafe-inline'",'https://fonts.googleapis.com','https://accounts.google.com','https://cdn.jsdelivr.net','https://cdnjs.cloudflare.com'],
    fontSrc:["'self'",'data:','https://fonts.gstatic.com','https://cdn.jsdelivr.net','https://cdnjs.cloudflare.com'],
    imgSrc:["'self'",'data:','blob:','https:'],
    frameSrc:['https://accounts.google.com'],
    connectSrc:["'self'",'https://accounts.google.com','https://justfaibackend.vercel.app','wss://justfaibackend.vercel.app'],
  }},
});
for(const portal of ['client','freelancer']){
  const mount='/mobile/'+portal;
  const directory=path.join(__dirname,'mobile-web',portal);
  app.use(mount,mobileSecurity,express.static(directory,{redirect:false}));
  app.get(mount+'/{*route}',(req,res,next)=>{
    if(path.extname(req.params.route?.at(-1)||''))return next();
    res.sendFile(path.join(directory,'index.html'),error=>{if(error)next(error);});
  });
}
app.use(require('helmet')({crossOriginResourcePolicy:{policy:'cross-origin'}}));
app.use(cors(require('./src/config/cors').options));
app.use(express.json({limit:'1mb'}));
app.use(cookieParser());
app.use((req,res,next)=>['GET','HEAD','OPTIONS'].includes(req.method) && !req.path.endsWith('/logout') ? next() : require('./src/middlewares/workOrigin.middleware')(req,res,next));
app.get('/api/ready',async(req,res)=>{
  const database=await connectDB().then(()=>true,()=>false);
  const redis=await require('./src/config/redis').pingRedis()!==null;
  const ready=database && (process.env.NODE_ENV!=='production' || redis);
  res.status(ready?200:503).json({success:ready,database,redis});
});
app.get('/api/health',(req,res)=>res.json({success:true,service:'justfai'}));
app.use(async(req,res,next)=>{try {await connectDB();next();} catch {res.status(503).json({success:false,message:'The authentication service is temporarily unavailable. Please try again.'});}});
app.use('/api/admin',require('./src/Route/Admin.routes'));
app.use('/api/marketplace',require('./src/Route/Marketplace.routes'));
app.use('/api/freelancers',require('./src/Route/FreelancerRoutes.routes'));
app.use('/api/clients',require('./src/Route/ClientRoutes.routes'));
app.use('/api/client',require('./src/Route/ClientRoutes.routes'));
app.use('/api/chat',require('./src/Route/ChatRoutes.routes'));
app.use((req,res)=>res.status(404).json({success:false,message:'Endpoint not found.'}));
app.use((error,req,res,next)=>{
  if(res.headersSent)return next(error);
  const upload=error.name==='MulterError' || /Invalid file type/.test(error.message);
  const resume=/resume/.test(req.path);
  const status=upload || error.type==='entity.parse.failed' ? 400 : [400,401,403,404,409,413,429,503].includes(error.status) ? error.status : 500;
  res.status(status).json({success:false,message:upload ? error.code==='LIMIT_FILE_SIZE' ? `Upload a file smaller than ${resume ? 5 : 10} MB.` : resume ? 'Upload a PDF or TXT resume.' : 'Upload a supported PDF, DOC, DOCX or TXT document.' : status===503 ? 'The service is temporarily unavailable. Please retry.' : 'Unable to process this request. Please try again.'});
});
module.exports=app;
