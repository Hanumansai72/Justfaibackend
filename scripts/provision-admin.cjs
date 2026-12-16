require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB } = require("../src/config/db");
const User = require("../src/models/User.model").Schema;
const auth = require("../src/services/adminAuth.service");
async function main() {
  auth.productionSafety();
  const {
    ADMIN_BOOTSTRAP_EMAIL: email,
    ADMIN_BOOTSTRAP_USERNAME: username,
    ADMIN_BOOTSTRAP_PASSWORD: password,
    ADMIN_BOOTSTRAP_ROLE: role = "ADMIN",
  } = process.env;
  if (
    !email ||
    !username ||
    !password ||
    password.length < 16 ||
    !["ADMIN", "DISPUTE_RESOLVER"].includes(role)
  )
    throw new Error(
      "Supply an email, username, password of at least 16 characters, and supported administrator role through the environment.",
    );
  if (password.toLowerCase() === username.toLowerCase())
    throw new Error("Use a strong administrator password.");
  await connectDB();
  if (
    await User.exists({
      $or: [
        { email: email.toLowerCase() },
        { adminUsername: username.toLowerCase() },
      ],
    })
  )
    throw new Error(
      "This account already exists. Provisioning never overwrites an existing account.",
    );
  await User.create({
    email: email.toLowerCase(),
    adminUsername: username.toLowerCase(),
    passwordHash: await bcrypt.hash(password, 12),
    role,
    status: "ACTIVE",
  });
  console.log("Administrator provisioned.");
}
main()
  .catch((error) => {
    console.error(
      error.code === 11000 ? "Account already exists." : error.message,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await require("mongoose").disconnect();
    require("../src/config/redis").redisClient?.disconnect();
  });
