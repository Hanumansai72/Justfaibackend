const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");
const User = require("../models/User.model").Schema;
const { Audit } = require("../models/Finance.model");
const policy = require("./adminPolicy.service");
const cookie = "justfai_admin_token";
const options = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api/admin",
  maxAge: 8 * 3600000,
});
function productionSafety() {
  if (
    process.env.NODE_ENV === "production" &&
    (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  )
    throw new Error(
      "Configure a JWT_SECRET of at least 32 characters for production administrator sessions.",
    );
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DEV_ADMIN === "true"
  )
    throw new Error(
      "Development administrator provisioning is prohibited in production.",
    );
}
async function provision() {
  productionSafety();
  if (
    process.env.NODE_ENV === "production" &&
    (await User.exists({ developmentAdmin: true, status: "ACTIVE" }))
  )
    throw new Error(
      "Deactivate development administrator accounts before production startup.",
    );
  if (
    process.env.ENABLE_DEV_ADMIN !== "true" ||
    !["development", "test"].includes(process.env.NODE_ENV)
  )
    return;
  const existing = await User.findOne({ adminUsername: "admin" });
  if (existing) return;
  // The weak development password is supplied explicitly by the local environment, never embedded.
  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!password)
    throw new Error(
      "Set DEV_ADMIN_PASSWORD explicitly to provision the development administrator.",
    );
  await User.create({
    email: "admin@justfai.local",
    adminUsername: "admin",
    passwordHash: await bcrypt.hash(password, 12),
    role: "ADMIN",
    status: "ACTIVE",
    developmentAdmin: true,
  });
  console.log("Development admin account available.");
}
function publicUser(account) {
  return {
    id: String(account._id),
    email: account.email,
    username: account.adminUsername,
    role: account.role,
    permissions: policy.permissions(account.role),
  };
}
async function login(req, res) {
  const { identifier, password } = req.body;
  if (
    typeof identifier !== "string" ||
    identifier.length > 254 ||
    typeof password !== "string" ||
    password.length > 256
  )
    policy.fail(400, "Enter your administrator credentials.");
  const login = identifier.trim().toLowerCase();
  const account = await User.findOne({
    $or: [{ email: login }, { adminUsername: login }],
    role: { $in: Object.keys(policy.roles) },
  });
  const valid = await bcrypt.compare(
    password,
    account?.passwordHash ||
      "$2b$12$HEysJJZ51MmCTiiIKRQmOOchpYJIJSLeKHfxpuJSlPS/nkwsyirT2",
  );
  if (!account || !valid)
    policy.fail(401, "Invalid administrator credentials.");
  await policy.principal({
    id: String(account._id),
    role: account.role,
    tokenVersion: account.tokenVersion,
  });
  await Audit.create({
    eventKey: `admin-login:${randomUUID()}`,
    actorId: account._id,
    actorRole: account.role,
    type: "ADMIN_LOGIN",
    details: "Administrator session created",
  });
  const token = jwt.sign(
    {
      id: String(account._id),
      role: account.role,
      tokenVersion: account.tokenVersion || 0,
    },
    process.env.JWT_SECRET || "JUSTFAI",
    { audience: "justfai-admin", issuer: "justfai", expiresIn: "8h" },
  );
  res
    .cookie(cookie, token, options())
    .json({ success: true, user: publicUser(account) });
}
async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.[cookie];
    if (!token) policy.fail(401, "Sign in to JustfAI Admin.");
    req.adminClaims = jwt.verify(token, process.env.JWT_SECRET || "JUSTFAI", {
      audience: "justfai-admin",
      issuer: "justfai",
      algorithms: ["HS256"],
    });
    req.admin = await policy.principal(req.adminClaims);
    next();
  } catch (error) {
    res.status(error.status || 401).json({
      success: false,
      message: error.status
        ? error.message
        : "Your administrator session has expired.",
    });
  }
}
async function logout(req, res) {
  await User.updateOne({ _id: req.admin._id }, { $inc: { tokenVersion: 1 } });
  await Audit.create({
    eventKey: `admin-logout:${randomUUID()}`,
    actorId: req.admin._id,
    actorRole: req.admin.role,
    type: "ADMIN_LOGOUT",
    details: "Administrator sessions revoked",
  });
  const { maxAge, ...opts } = options();
  res.clearCookie(cookie, opts).json({ success: true });
}
module.exports = {
  login,
  authenticate,
  logout,
  provision,
  productionSafety,
  publicUser,
};
