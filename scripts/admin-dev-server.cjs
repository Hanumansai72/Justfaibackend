require("dotenv").config();
process.env.NODE_ENV ||= "development";
if (!["development", "test"].includes(process.env.NODE_ENV))
  throw new Error("Use the normal backend server for production.");
const { connectDB } = require("../src/config/db");
const auth = require("../src/services/adminAuth.service");
async function start() {
  await connectDB();
  await auth.provision();
  const server = require("../app").listen(
    Number(process.env.ADMIN_PORT || 8032),
    "127.0.0.1",
    () => console.log("Local Admin API ready."),
  );
  const stop = () =>
    server.close(async () => {
      await require("mongoose").disconnect();
      require("../src/config/redis").redisClient?.disconnect();
      process.exit(0);
    });
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
start().catch((error) => {
  console.error("Admin startup failed:", error.name);
  process.exit(1);
});
