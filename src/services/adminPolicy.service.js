const User = require("../models/User.model").Schema;
const { Dispute } = require("../models/Finance.model");
const roles = {
  ADMIN: [
    "dashboard",
    "users.read",
    "users.manage",
    "projects.read",
    "disputes.read",
    "disputes.assign",
    "disputes.resolve",
    "audit.read",
    "finance.read",
  ],
  DISPUTE_RESOLVER: ["dashboard", "disputes.read", "disputes.resolve"],
};
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const permissions = (role) => roles[role] || [];
async function principal(claims, session) {
  if (!claims?.id) fail(401, "Sign in to JustfAI Admin.");
  const account = await User.findById(claims.id)
    .select("email role status tokenVersion developmentAdmin adminUsername")
    .session(session || null);
  if (
    !account ||
    !roles[account.role] ||
    account.status !== "ACTIVE" ||
    account.role !== claims.role ||
    (account.tokenVersion || 0) !== (claims.tokenVersion || 0)
  )
    fail(403, "Your administrator access is unavailable.");
  if (
    account.developmentAdmin &&
    (!["development","test"].includes(process.env.NODE_ENV) ||
      process.env.ENABLE_DEV_ADMIN !== "true")
  )
    fail(403, "Development administrator is disabled.");
  return account;
}
function requirePermission(account, permission) {
  if (!permissions(account.role).includes(permission))
    fail(403, "You do not have permission for this action.");
}
function caseScope(account) {
  return account.role === "ADMIN" ? {} : { assignedResolverId: account._id };
}
async function authorizeResolution(claims, disputeId, session) {
  const account = await principal(claims, session);
  requirePermission(account, "disputes.resolve");
  if (
    !(await Dispute.exists({ _id: disputeId, ...caseScope(account) }).session(
      session || null,
    ))
  )
    fail(404, "Dispute unavailable.");
  return account;
}
module.exports = {
  roles,
  permissions,
  principal,
  requirePermission,
  caseScope,
  authorizeResolution,
  fail,
};
