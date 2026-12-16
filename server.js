const dotenv = require("dotenv");
dotenv.config();

const http = require("http");
const app = require("./app");
const { connectDB } = require("./src/config/db");
const { initSocket } = require("./src/socket");

// Ensure critical secrets are present. In production, exit if missing.
if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === "production") {
    console.error("FATAL: JWT_SECRET environment variable is not set. Exiting.");
    process.exit(1);
  } else {
    console.warn("Warning: JWT_SECRET not set. Using a development fallback secret.");
    process.env.JWT_SECRET = "JUSTFAI";
  }
}

const PORT = process.env.PORT || 8031;

const startServer = async () => {
  try {
    if(process.env.NODE_ENV==='production' && !process.env.REDIS_HOST && !process.env.REDIS_URL)throw new Error('Configure REDIS_HOST or REDIS_URL for production chat.');
    await connectDB();
    await require("./src/services/adminAuth.service").provision();
    const httpServer = http.createServer(app);
    const io=initSocket(httpServer);
    const worker=require('./src/services/push.service').startPushWorker();
    const jobWorker=require('./src/services/jobMatchWorker.service').startJobMatchWorker();
    const provisionWorker=process.env.DEMO_FINANCE_ENABLED==='true'||process.env.NODE_ENV!=='production'&&process.env.DEMO_FINANCE_ENABLED!=='false'?require('./src/services/finance.service').startProvisionWorker():null;
    let stopping=false;
    const shutdown=()=>{if(stopping)return;stopping=true;if(worker)clearInterval(worker);clearInterval(jobWorker);if(provisionWorker)clearInterval(provisionWorker);
      const timer=setTimeout(()=>process.exit(1),15000);timer.unref();
      io.close(async()=>{require('./src/config/redis').redisClient?.disconnect();await require('mongoose').disconnect();clearTimeout(timer);process.exit(0);});
    };
    process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);

    httpServer.listen(PORT, () => {
      console.log(`🚀 Server with Socket.IO running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
};

startServer();
