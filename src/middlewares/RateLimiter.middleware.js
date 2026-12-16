const rateLimit=require('express-rate-limit');
module.exports=rateLimit({windowMs:15*60*1000,limit:process.env.NODE_ENV==='production' ? 500 : 5000,standardHeaders:'draft-7',legacyHeaders:false,store:require('../services/rateLimitStore.service').createStore('api:rate:'),message:{success:false,message:'Maximum request limit reached. Please try again later.'}});
