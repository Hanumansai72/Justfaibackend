require('dotenv').config();
const {connectDB} = require('../src/config/db');
const {configuration, startPushWorker} = require('../src/services/push.service');
async function main() {
  if(!configuration())console.warn('Browser push disabled; inbox notifications remain active.');
  await connectDB();
  const timer=startPushWorker();timer?.ref();
  const jobTimer=require('../src/services/jobMatchWorker.service').startJobMatchWorker();jobTimer.ref();
  const stop=async()=>{clearInterval(timer);clearInterval(jobTimer);await require('mongoose').disconnect();require('../src/config/redis').redisClient?.disconnect();process.exit(0);};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
  console.log('JustfAI background push worker running.');
}
main().catch(() => {console.error('Push worker could not start. Check database and VAPID configuration.'); process.exit(1);});
