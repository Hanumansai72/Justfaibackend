const ClientControllers = require("./Client");
const FreelancerControllers = require("./Freelancer");

module.exports = {
  // Domain namespaces
  Client: ClientControllers,
  Freelancer: FreelancerControllers,

  // Client Controllers
  ClientAuth: ClientControllers.ClientAuth,
  ClientProject: ClientControllers.ClientProject,
  ClientTalent: ClientControllers.ClientTalent,

  // Freelancer Controllers
  FreelancerAuth: FreelancerControllers.FreelancerAuth,
  FreelancerProject: FreelancerControllers.FreelancerProject,

  // Spread all individual handlers for direct destructuring
  ...ClientControllers,
  ...FreelancerControllers,
};
