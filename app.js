const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
require("./src/config/db"); // Connects to MongoDB

const userroutes = require("./src/Route/FreelancerRoutes.routes");
const clientroutes = require("./src/Route/ClientRoutes.routes");
const chatroutes = require("./src/Route/ChatRoutes.routes");

const app = express();

app.set("trust proxy", 1);
app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, postman)
      if (!origin) return callback(null, true);
      if (
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:") ||
        origin.includes("vercel.app")
      ) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
  })
);


app.use("/api/freelancers", userroutes);
app.use("/api/clients", clientroutes);
app.use("/api/client", clientroutes); // Route alias for singular /api/client requests
app.use("/api/chat", chatroutes);

module.exports = app;
