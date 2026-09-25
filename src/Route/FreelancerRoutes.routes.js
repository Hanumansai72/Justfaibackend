const express = require("express");
const { body } = require("express-validator");
const {
  usersignup,
  userlogin,
  userlogout,
  freelancerGoogleLogin,
  getprofile,
  Get_project,
  get_project_by_id,
  SubmitProposal,
  Get_Applications,
  Update_Application_Status,
  Sign_Application_Contract,
  WithdrawProposal,
  freelancer_deliverables,
  get_freelancer_deliverables,
  getFreelancerNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getNotificationStats,
} = require("../controllers/Freelancer");

const upload = require("../middlewares/upload.middleware");
const { validateRequest } = require("../middlewares/validate.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const authenticate = require("../middlewares/Auth.middleware");
const extracter = require("../services/resume_extract");

const router = express.Router();

router.post("/resume-extracter", upload.single("resume"), ratelimiter, extracter);

// Freelancer Authentication Routes
router.post(
  "/register",
  [
    body("email").isEmail().withMessage("Invalid email"),
    body("password").isLength({ min: 8 }).withMessage("Password too short"),
    body("fullName").notEmpty().withMessage("Full name required"),
  ],
  validateRequest,
  ratelimiter,
  usersignup
);

router.get("/profile", authenticate, getprofile);

router.post(
  "/login",
  [
    body("email").isEmail().withMessage("Invalid email"),
    body("password").notEmpty().withMessage("Password required"),
  ],
  validateRequest,
  ratelimiter,
  userlogin
);

// Google Login route
router.post("/google-login", ratelimiter, freelancerGoogleLogin);

router.post("/logout", userlogout);
router.get("/logout", userlogout);

// Freelancer Notifications Endpoints
router.get("/notifications", ratelimiter, authenticate, getFreelancerNotifications);
router.get("/notifications/stats", ratelimiter, authenticate, getNotificationStats);
router.patch("/notifications/read-all", ratelimiter, authenticate, markAllNotificationsAsRead);
router.put("/notifications/read-all", ratelimiter, authenticate, markAllNotificationsAsRead);
router.patch("/notifications/:id/read", ratelimiter, authenticate, markNotificationAsRead);
router.put("/notifications/:id/read", ratelimiter, authenticate, markNotificationAsRead);

// Freelancer Projects & Proposal Endpoints
router.get("/get_all_projects", Get_project);
router.get("/get_project/:id", ratelimiter, get_project_by_id);
router.post("/submit_proposal", ratelimiter, authenticate, SubmitProposal);

router.get("/get_applications", ratelimiter, authenticate, Get_Applications);
router.post("/withdraw_proposal", ratelimiter, authenticate, WithdrawProposal);

router.put("/update_status/:applicationId", ratelimiter, authenticate, Update_Application_Status);
router.put("/sign_contract/:applicationId", ratelimiter, authenticate, Sign_Application_Contract);

// Deliverables Endpoints
router.post("/submit_deliverable", ratelimiter, authenticate, freelancer_deliverables);
router.post("/deliverables", ratelimiter, authenticate, freelancer_deliverables);
router.get("/get_deliverables", ratelimiter, authenticate, get_freelancer_deliverables);
router.get("/deliverables", ratelimiter, authenticate, get_freelancer_deliverables);

module.exports = router;

