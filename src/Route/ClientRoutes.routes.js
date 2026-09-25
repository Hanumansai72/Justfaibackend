const express = require("express");
const { body } = require("express-validator");
const { validateRequest } = require("../middlewares/validate.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const authenticate = require("../middlewares/Auth.middleware");
const {
  clientSignup,
  clientLogin,
  clientLogout,
  clientGoogleLogin,
  getprofile,
  updateProfile,
  changePassword,
  createProject,
  addMilestone,
  getallproject,
  getprojectbyid,
  Get_Applications: Get_Client_Applications,
  find_all_freelancers,
  find_freelancer_by_id,
  updateMilestoneStatus,
  getMilestoneDetails,
  getMilestoneHistory,
  updateProjectTerms,
} = require("../controllers/Client");

const {
  getClientNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getClientNotificationStats,
} = require("../controllers/Client/ClientNotification.controller");

const {
  Update_Application_Status,
} = require("../controllers/Freelancer");
const router = express.Router();

// Registration routes (/signup and /register)
router.post(
  "/signup",
  [
    body("email").isEmail().withMessage("Invalid email address"),
    body("password").isLength({ min: 6 }).withMessage("Password must be at least 6 characters"),
    body("fullName").notEmpty().withMessage("Full name is required"),
  ],
  validateRequest,
  clientSignup
);
// Client Applications routes
router.get("/get_applications", ratelimiter, authenticate, Get_Client_Applications);
router.post("/get_applications", ratelimiter, authenticate, Get_Client_Applications);

// Update application status (Accept / Reject / Shortlist)
router.put("/update_status/:applicationId", ratelimiter, authenticate, Update_Application_Status);

router.post(
  "/register",
  [
    body("email").isEmail().withMessage("Invalid email address"),
    body("password").isLength({ min: 6 }).withMessage("Password must be at least 6 characters"),
    body("fullName").notEmpty().withMessage("Full name is required"),
  ],
  validateRequest,
  clientSignup
);

// Login route
router.post(
  "/login",
  [
    body("email").isEmail().withMessage("Invalid email address"),
    body("password").notEmpty().withMessage("Password is required"),
  ],
  validateRequest,
  clientLogin
);

// Google Login route
router.post("/google-login", clientGoogleLogin);

router.post("/logout", clientLogout);
router.get("/logout", clientLogout);

// Protected Profile routes
router.get("/profile", ratelimiter, authenticate, getprofile);
router.put("/profile", ratelimiter, authenticate, updateProfile);
router.put("/change-password", ratelimiter, authenticate, changePassword);

// Protected Project routes
router.post("/postproject", ratelimiter, authenticate, createProject);
router.post("/addmilestone/:projectId", ratelimiter, authenticate, addMilestone);
router.get("/getprojects", ratelimiter, authenticate, getallproject);
router.get("/getproject/:projectId", ratelimiter, authenticate, getprojectbyid);
router.put("/projects/:projectId/terms", ratelimiter, authenticate, updateProjectTerms);
router.put("/projects/terms", ratelimiter, authenticate, updateProjectTerms);

// Milestone & Deliverables routes
router.get("/milestone-history", ratelimiter, authenticate, getMilestoneHistory);
router.get("/milestone/:projectId/:milestoneId", ratelimiter, authenticate, getMilestoneDetails);
router.get("/milestone", ratelimiter, authenticate, getMilestoneDetails);
router.put("/milestones/:projectId/:milestoneId/status", ratelimiter, authenticate, updateMilestoneStatus);
router.put("/milestones/status", ratelimiter, authenticate, updateMilestoneStatus);

// Protected Client Notification routes
router.get("/notifications", ratelimiter, authenticate, getClientNotifications);
router.get("/notifications/stats", ratelimiter, authenticate, getClientNotificationStats);
router.put("/notifications/:id/read", ratelimiter, authenticate, markNotificationAsRead);
router.put("/notifications/read-all", ratelimiter, authenticate, markAllNotificationsAsRead);

// Freelancer routes
router.get("/get_freelancers", find_all_freelancers);
router.get("/get_freelancer/:freelancerId", find_freelancer_by_id);

module.exports = router;