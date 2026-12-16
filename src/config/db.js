const mongoose = require('mongoose');
let connectionPromise;
async function connectDB() {
  if(mongoose.connection.readyState===1)return mongoose.connection;
  const uri=process.env.MONGODB_URI || process.env.mongoURI;
  if(!uri)throw new Error('MONGODB_URI must be configured.');
  if(!connectionPromise)connectionPromise=mongoose.connect(uri,{serverSelectionTimeoutMS:10000,autoIndex:process.env.NODE_ENV!=='production'}).catch(error=>{connectionPromise=null;throw error;});
  return connectionPromise;
}
module.exports={connectDB,mongoose};
