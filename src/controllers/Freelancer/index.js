const FreelancerAuth = require("./FreelancerAuth.controller");
const FreelancerProject = require("./FreelancerProject.controller");
const NotificationController = require("./Notification.controller");

module.exports = {
  FreelancerAuth,
  FreelancerProject,
  NotificationController,
  ...FreelancerAuth,
  ...FreelancerProject,
  ...NotificationController,
};

