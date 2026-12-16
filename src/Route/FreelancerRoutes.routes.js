const express = require("express");
const { body } = require("express-validator");
const {
  usersignup,
  userlogin,
  userlogout,
  freelancerGoogleLogin,
  freelancerGoogleSignup,
  completeOnboarding,
  getprofile,
  updateProfilePhoto,
  updateProfile,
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
  getFreelancerEarnings,
} = require("../controllers/Freelancer");

const upload = require("../middlewares/upload.middleware");
const { validateRequest } = require("../middlewares/validate.middleware");
const ratelimiter = require("../middlewares/RateLimiter.middleware");
const authenticate = require("../middlewares/Auth.middleware");
const extracter = require("../services/resume_extract");

const router = express.Router();
const authRate=require('../middlewares/authRate.middleware');
router.use(['/login','/register','/signup','/google-login','/google-signup'],authRate);
const work = require('../controllers/WorkWorkflow.controller');
const deliveryUpload = require('../middlewares/deliveryUpload.middleware');
const workOrigin = require('../middlewares/workOrigin.middleware');
router.use(require('../middlewares/portalAccess.middleware')('FREELANCER'));
router.use('/finance',require('./Finance.routes'));
router.use('/push', require('./Push.routes'));
router.post('/google-signup', ratelimiter, freelancerGoogleSignup);
router.put('/onboarding', authenticate, completeOnboarding);
router.get('/skills', async(req,res)=>{try {res.json({success:true,skills:await require('../models').SkillModel.getAllCatalogSkills()});} catch {res.status(503).json({success:false,message:'Unable to load skills.'});}});

router.post("/resume-extracter", ratelimiter, upload.single("resume"), extracter);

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
router.put("/profile", authenticate, updateProfile);
router.patch("/profile", authenticate, updateProfile);
router.put("/profile/photo", authenticate, updateProfilePhoto);
router.post("/profile/photo", authenticate, updateProfilePhoto);
router.delete("/profile/photo", authenticate, (req, res) => updateProfilePhoto({ ...req, body: { profilePhoto: null } }, res));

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
router.get('/matched-projects', ratelimiter, authenticate, Get_project);
router.get("/get_project/:id", ratelimiter, authenticate, get_project_by_id);
router.post("/submit_proposal", ratelimiter, authenticate, SubmitProposal);

router.get("/get_applications", ratelimiter, authenticate, Get_Applications);
router.post("/withdraw_proposal", ratelimiter, authenticate, WithdrawProposal);

router.put("/update_status/:applicationId", ratelimiter, authenticate, Update_Application_Status);
router.put("/sign_contract/:applicationId", ratelimiter, authenticate, workOrigin, Sign_Application_Contract);

// Deliverables Endpoints
router.post("/submit_deliverable", ratelimiter, authenticate, workOrigin, deliveryUpload, work.submit);
router.post("/deliverables", ratelimiter, authenticate, workOrigin, deliveryUpload, work.submit);
router.get("/get_deliverables", ratelimiter, authenticate, get_freelancer_deliverables);
router.get("/deliverables", ratelimiter, authenticate, get_freelancer_deliverables);
router.get('/work/projects', ratelimiter, authenticate, work.listProjects);
router.get('/work/projects/:projectId', ratelimiter, authenticate, work.projectDetail);
router.post('/work/projects/:projectId/agreement/sign',ratelimiter,authenticate,workOrigin,work.sign);
router.get('/work/projects/:projectId/agreement/pdf',ratelimiter,authenticate,work.agreementPdf);
router.post('/work/projects/:projectId/milestones/:milestoneId/extensions',ratelimiter,authenticate,workOrigin,work.extensionRequest);
router.post('/work/projects/:projectId/milestones/:milestoneId/changes',ratelimiter,authenticate,workOrigin,work.changeRequest);
router.post('/work/projects/:projectId/milestones/:milestoneId/changes/review',ratelimiter,authenticate,workOrigin,work.changeReview);
router.get('/work/projects/:projectId/milestones/:milestoneId', ratelimiter, authenticate, work.milestoneDetail);
router.post('/work/projects/:projectId/milestones/:milestoneId/start', ratelimiter, authenticate, workOrigin, work.start);
router.post('/work/projects/:projectId/milestones/:milestoneId/delivery', ratelimiter, authenticate, workOrigin, deliveryUpload, work.submit);
router.get('/work/projects/:projectId/documents/:assetId',ratelimiter,authenticate,work.projectDocument);
router.get('/work/deliveries/:submissionId/files/:assetId', ratelimiter, authenticate, work.download);

// Earnings / Payments
router.get("/earnings", ratelimiter, authenticate, getFreelancerEarnings);

router.get('/projects/:projectId/match',ratelimiter,authenticate,require('../controllers/Matching.controller').self);
module.exports = router;
