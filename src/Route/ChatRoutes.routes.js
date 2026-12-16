const express = require("express");
const router = express.Router();
const authorizeProject=async(req,res,next)=>{try{await require('../services/workWorkflow.service').context(req.user,req.params.projectId);next();}catch(error){res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Chat unavailable.'});}};
const authenticate = require("../middlewares/Auth.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const {
  getProjectMessages,
  markMessagesRead,
  getConversations, sendMessage, downloadDocument,
} = require("../controllers/Chat/chat.controller");

// All chat routes require authentication
router.get("/conversations", ratelimiter, authenticate, getConversations);
router.get("/projects/:projectId/messages", ratelimiter, authenticate, getProjectMessages);
router.put("/projects/:projectId/read", ratelimiter, authenticate, require("../middlewares/workOrigin.middleware"), markMessagesRead);
router.post("/projects/:projectId/messages", ratelimiter, authenticate, require("../middlewares/workOrigin.middleware"), authorizeProject, require("../middlewares/chatUpload.middleware"), sendMessage);
router.get("/messages/:messageId/documents/:assetId", ratelimiter, authenticate, downloadDocument);

module.exports = router;
