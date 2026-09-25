const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { UserModel, FreelancerModel, SkillModel } = require("../../models");
const cloudinary = require("../../middlewares/cloudnary.middleware.js");
const { verifyGoogleTokenOrCode } = require("../../services/googleAuth.service");

async function upload(req, res) {
  try {
    const cloudinarys = await cloudinary.uploader.upload("C://JustFai//Backend//344.PNG");

    res.status(200).json({
      message: cloudinarys.secure_url,
    });
  } catch (err) {
    console.error("UPLOAD ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Freelancer Signup Endpoint Handler
 */
async function usersignup(req, res) {
  try {
    const {
      email,
      password,
      fullName,
      title,
      phoneNumber,
      country,
      state,
      city,
      bio,
      experienceYears,
      availability,
      employmentType,
      hourlyRate,
      skills = [],
    } = req.body;

    const normalizedEmail = (email || "").trim().toLowerCase();

    // 1. Check if user with given email already exists
    const existingUser = await UserModel.findByEmail(normalizedEmail);
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "A user with this email already exists",
      });
    }

    // 2. Hash password securely
    const hashedPassword = await bcrypt.hash(password, 10);

    // 3. Create Root User record
    const newUser = await UserModel.create({
      email: normalizedEmail,
      phone: phoneNumber || null,
      passwordHash: hashedPassword,
      role: "FREELANCER",
      status: "ACTIVE",
    });

    // 4. Create Freelancer profile record
    const freelancerProfile = await FreelancerModel.create({
      userId: newUser.id,
      displayName: fullName,
      headline: title || fullName,
      bio: bio || null,
      country: country || "Unknown",
      state: state || null,
      city: city || null,
      experienceYears: Number(experienceYears) || 0,
      availability: availability || "AVAILABLE",
      employmentType: employmentType || "FREELANCER",
      hourlyRate: hourlyRate ? parseFloat(hourlyRate) : 0,
    });

    // 5. Attach skills if provided
    const skillList = Array.isArray(skills)
      ? skills
      : (typeof skills === "string" ? skills.split(",") : []);

    if (skillList.length > 0) {
      for (const skillName of skillList) {
        if (typeof skillName === "string" && skillName.trim()) {
          try {
            const skill = await SkillModel.upsertSkill(skillName.trim());
            await SkillModel.addSkillToFreelancer(freelancerProfile.id, {
              skillId: skill.id,
              level: "INTERMEDIATE",
            });
          } catch (skillErr) {
            console.warn("Skill attach warning:", skillErr.message);
          }
        }
      }
    }

    // 6. Generate JWT Authentication Token
    const token = jwt.sign(
      { id: newUser.id, freelancerId: freelancerProfile.id, email: newUser.email, role: newUser.role },
      process.env.JWT_SECRET || "JUSTFAI",
      { expiresIn: "7d" }
    );
    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const userInfo = {
      id: newUser.id,
      freelancerId: freelancerProfile.id,
      email: newUser.email,
      fullName: freelancerProfile.displayName,
      title: freelancerProfile.headline,
      role: newUser.role,
    };

    res.cookie("user_info", encodeURIComponent(JSON.stringify(userInfo)), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    // 7. Return Response
    return res.status(201).json({
      success: true,
      message: "Freelancer registered successfully",
      user: userInfo,
    });
  } catch (err) {
    console.error("FREELANCER SIGNUP ERROR:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to register freelancer",
    });
  }
}

/**
 * Freelancer Login Endpoint Handler
 */
async function userlogin(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await UserModel.findByEmail(normalizedEmail);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found. Please check your email or sign up." });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: "Invalid email or password. Please try again." });
    }

    const freelancer = await FreelancerModel.findByUserId(user.id);

    const token = jwt.sign(
      { id: user.id, freelancerId: freelancer?.id, email: user.email, role: user.role },
      process.env.JWT_SECRET || "JUSTFAI",
      { expiresIn: "7d" }
    );
    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const userInfo = {
      id: user.id,
      freelancerId: freelancer?.id || null,
      email: user.email,
      fullName: freelancer?.displayName || "",
      title: freelancer?.headline || "",
      role: user.role,
    };

    res.cookie("user_info", encodeURIComponent(JSON.stringify(userInfo)), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      success: true,
      message: "Login successful",
      user: userInfo,
    });
  } catch (err) {
    console.error("FREELANCER LOGIN ERROR:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to log in",
    });
  }
}

/**
 * Freelancer Logout Handler
 */
async function userlogout(req, res) {
  try {
    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });
    res.clearCookie("user_info", {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });
    return res.status(200).json({ success: true, message: "Logged out successfully" });
  } catch (err) {
    console.error("LOGOUT ERROR:", err);
    return res.status(500).json({ success: false, message: "Failed to log out" });
  }
}

/**
 * Get Authenticated Freelancer Profile
 */
async function getprofile(req, res) {
  try {
    const userId = req.user.id;

    const profile = await FreelancerModel.getFullProfileByUserId(userId);

    if (!profile) {
      return res.status(404).json({ success: false, message: "Profile not found" });
    }

    res.status(200).json({ success: true, data: profile });
  } catch (err) {
    console.error("GET PROFILE ERROR:", err);
    res.status(500).json({ success: false, message: "Failed to fetch profile" });
  }
}

/**
 * Freelancer Google Login / Signup
 */
async function freelancerGoogleLogin(req, res) {
  try {
    const { credential, token, access_token, code } = req.body;
    if (!credential && !token && !access_token && !code) {
      return res.status(400).json({ success: false, message: "Google authentication token or code is required" });
    }

    const { email, fullName, picture } = await verifyGoogleTokenOrCode({
      credential,
      token,
      access_token,
      code,
    });

    if (!email) {
      return res.status(400).json({ success: false, message: "Unable to retrieve email from Google" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    let user = await UserModel.findByEmail(normalizedEmail);
    let freelancer = null;

    if (!user) {
      const randomPassword = await bcrypt.hash(`google_oauth_${Date.now()}_${Math.random()}`, 10);
      user = await UserModel.create({
        email: normalizedEmail,
        passwordHash: randomPassword,
        role: "FREELANCER",
        status: "ACTIVE",
        emailVerified: true,
      });

      freelancer = await FreelancerModel.create({
        userId: user.id,
        displayName: fullName || normalizedEmail.split("@")[0],
        headline: fullName ? `${fullName} - Freelancer` : "Freelancer",
        country: "Unknown",
        experienceYears: 0,
        availability: "AVAILABLE",
        employmentType: "FREELANCER",
        hourlyRate: 0,
        profileImage: picture || null,
      });
    } else {
      freelancer = await FreelancerModel.findByUserId(user.id);
      if (!freelancer) {
        freelancer = await FreelancerModel.create({
          userId: user.id,
          displayName: fullName || user.email.split("@")[0],
          headline: fullName ? `${fullName} - Freelancer` : "Freelancer",
          country: "Unknown",
          experienceYears: 0,
          availability: "AVAILABLE",
          employmentType: "FREELANCER",
          hourlyRate: 0,
          profileImage: picture || null,
        });
      }
    }

    const tokenJwt = jwt.sign(
      { id: user.id, freelancerId: freelancer?.id, email: user.email, role: user.role },
      process.env.JWT_SECRET || "JUSTFAI",
      { expiresIn: "7d" }
    );

    res.cookie("token", tokenJwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const userInfo = {
      id: user.id,
      freelancerId: freelancer?.id || null,
      email: user.email,
      fullName: freelancer?.displayName || fullName || "",
      title: freelancer?.headline || "",
      role: user.role,
      picture: picture || null,
    };

    res.cookie("user_info", encodeURIComponent(JSON.stringify(userInfo)), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      success: true,
      message: "Google login successful",
      user: userInfo,
    });
  } catch (err) {
    console.error("FREELANCER GOOGLE LOGIN ERROR:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to authenticate with Google",
    });
  }
}

module.exports = {
  usersignup,
  userlogin,
  userlogout,
  freelancerGoogleLogin,
  getprofile,
  upload,
};
