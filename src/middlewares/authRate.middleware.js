const rateLimit=require('express-rate-limit');
module.exports=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-7',legacyHeaders:false,store:require('../services/rateLimitStore.service').createStore('auth:rate:'),message:{success:false,message:'Too many authentication attempts. Please try again later.'}});
