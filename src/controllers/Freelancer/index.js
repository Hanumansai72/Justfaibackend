const FreelancerAuth = require("./FreelancerAuth.controller");
const FreelancerProject = require("./FreelancerProject.controller");
const NotificationController = require("./Notification.controller");
const FreelancerEarnings = require("./FreelancerEarnings.controller");

module.exports = {
  FreelancerAuth,
  FreelancerProject,
  NotificationController,
  FreelancerEarnings,
  ...FreelancerAuth,
  ...FreelancerProject,
  ...NotificationController,
  ...FreelancerEarnings,
};

