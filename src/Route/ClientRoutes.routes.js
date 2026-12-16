const express = require("express");
const { body } = require("express-validator");
const { validateRequest } = require("../middlewares/validate.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const authenticate = require("../middlewares/Auth.middleware");
const projectCreationOrigin = require('../middlewares/projectCreationOrigin.middleware');
const { updateProject, deleteProject, restoreProject } = require('../controllers/Client/ClientProjectManagement.controller');
const {
  clientSignup,
  clientLogin,
  clientLogout,
  clientGoogleLogin,
  clientGoogleSignup,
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
const authRate=require('../middlewares/authRate.middleware');
router.use(['/login','/register','/signup','/google-login','/google-signup'],authRate);
const work = require('../controllers/WorkWorkflow.controller');
router.use(require('../middlewares/portalAccess.middleware')('CLIENT'));
router.use('/finance',require('./Finance.routes'));
router.use('/push', require('./Push.routes'));
router.post('/google-signup', ratelimiter, clientGoogleSignup);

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
router.post("/postproject", ratelimiter, authenticate, projectCreationOrigin, require("../middlewares/projectDocuments.middleware"), createProject);
router.post("/addmilestone/:projectId", ratelimiter, authenticate, addMilestone);
router.get('/financial-overview',ratelimiter,authenticate,require('../controllers/Client/ClientFinancial.controller').overview);
router.get("/getprojects", ratelimiter, authenticate, getallproject);
router.get("/getproject/:projectId", ratelimiter, authenticate, getprojectbyid);
router.patch('/projects/:projectId', ratelimiter, authenticate, projectCreationOrigin, updateProject);
router.delete('/projects/:projectId', ratelimiter, authenticate, projectCreationOrigin, deleteProject);
router.patch('/projects/:projectId/restore', ratelimiter, authenticate, projectCreationOrigin, restoreProject);
router.put("/projects/:projectId/terms", ratelimiter, authenticate, updateProjectTerms);
router.put("/projects/terms", ratelimiter, authenticate, updateProjectTerms);

// Milestone & Deliverables routes
router.get("/milestone-history", ratelimiter, authenticate, getMilestoneHistory);
router.get("/milestone/:projectId/:milestoneId", ratelimiter, authenticate, getMilestoneDetails);
router.get("/milestone", ratelimiter, authenticate, getMilestoneDetails);
router.get('/work/projects', ratelimiter, authenticate, work.listProjects);
router.get('/work/projects/:projectId', ratelimiter, authenticate, work.projectDetail);
router.post('/work/projects/:projectId/agreement/sign',ratelimiter,authenticate,projectCreationOrigin,work.sign);
router.get('/work/projects/:projectId/agreement/pdf',ratelimiter,authenticate,work.agreementPdf);
router.post('/work/projects/:projectId/milestones/:milestoneId/extensions/review',ratelimiter,authenticate,projectCreationOrigin,work.extensionReview);
router.post('/work/projects/:projectId/milestones/:milestoneId/changes',ratelimiter,authenticate,projectCreationOrigin,work.changeRequest);
router.post('/work/projects/:projectId/milestones/:milestoneId/changes/review',ratelimiter,authenticate,projectCreationOrigin,work.changeReview);
router.get('/work/projects/:projectId/documents/:assetId',ratelimiter,authenticate,work.projectDocument);
router.get('/work/deliveries/:submissionId/files/:assetId', ratelimiter, authenticate, work.download);
router.put("/milestones/:projectId/:milestoneId/status", ratelimiter, authenticate, projectCreationOrigin, updateMilestoneStatus);
router.put("/milestones/status", ratelimiter, authenticate, projectCreationOrigin, updateMilestoneStatus);

// Protected Client Notification routes
router.get("/notifications", ratelimiter, authenticate, getClientNotifications);
router.get("/notifications/stats", ratelimiter, authenticate, getClientNotificationStats);
router.put("/notifications/:id/read", ratelimiter, authenticate, markNotificationAsRead);
router.put("/notifications/read-all", ratelimiter, authenticate, markAllNotificationsAsRead);

// Freelancer routes
router.get("/get_freelancers", find_all_freelancers);
router.get("/get_freelancer/:freelancerId", find_freelancer_by_id);

router.post('/projects/:projectId/review',ratelimiter,authenticate,projectCreationOrigin,require('../controllers/Matching.controller').review);
module.exports = router;
