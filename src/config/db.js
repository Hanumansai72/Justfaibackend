const mongoose = require("mongoose");
require("dotenv").config();

const mongoURI = "mongodb://hanumansai72_db_user:1bzz278cMk1G4tgN@ac-stvnz5z-shard-00-00.mmul0uw.mongodb.net:27017,ac-stvnz5z-shard-00-01.mmul0uw.mongodb.net:27017,ac-stvnz5z-shard-00-02.mmul0uw.mongodb.net:27017/Justfai?ssl=true&replicaSet=atlas-ie0lqd-shard-0&authSource=admin"

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(mongoURI);
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    console.error("❌ MongoDB Connection Error:", error.message);
    // Don't crash immediately in dev, allow retries if needed
    if (process.env.NODE_ENV === "production") {
      process.exit(1);
    }
  }
};

module.exports = { connectDB, mongoose };