const express = require("express");
const router = express.Router();
const authenticate = require("../middlewares/Auth.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const {
  getProjectMessages,
  markMessagesRead,
  getConversations,
} = require("../controllers/Chat/chat.controller");

// All chat routes require authentication
router.get("/conversations", ratelimiter, authenticate, getConversations);
router.get("/projects/:projectId/messages", ratelimiter, authenticate, getProjectMessages);
router.put("/projects/:projectId/read", ratelimiter, authenticate, markMessagesRead);

module.exports = router;
