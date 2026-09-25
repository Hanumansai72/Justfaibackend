const ClientAuth = require("./ClientAuth.controller");
const ClientProject = require("./ClientProject.controller");
const ClientTalent = require("./ClientTalent.controller");

module.exports = {
  ClientAuth,
  ClientProject,
  ClientTalent,
  ...ClientAuth,
  ...ClientProject,
  ...ClientTalent,
};
