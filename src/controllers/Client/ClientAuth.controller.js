const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Client = require("../../models/Client/login.model");
const { verifyGoogleTokenOrCode } = require("../../services/googleAuth.service");

/**
 * Register a new Client
 */
async function clientSignup(req, res) {
  try {
    const { email, password, fullName, phonenumber, Phone, companyName } = req.body;
    const phone = phonenumber || Phone || "";

    if (!email || !password || !fullName) {
      return res.status(400).json({ message: "Email, password, and full name are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await Client.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newClient = await Client.create({
      email: normalizedEmail,
      password: hashedPassword,
      role: "CLIENT",
      status: "ACTIVE",
      fullName: fullName.trim(),
      phonenumber: String(phone).trim(),
      companyName: companyName ? companyName.trim() : null,
    });

    const token = jwt.sign(
      { id: newClient._id, email: newClient.email, role: newClient.role, fullName: newClient.fullName },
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
      id: newClient._id,
      email: newClient.email,
      fullName: newClient.fullName,
      role: newClient.role,
    };

    res.cookie("user_info", encodeURIComponent(JSON.stringify(userInfo)), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(201).json({
      success: true,
      message: "Client registered successfully",
      user: userInfo,
    });
  } catch (err) {
    console.error("CLIENT SIGNUP ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Client Login
 */
async function clientLogin(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const client = await Client.findOne({ email: normalizedEmail });
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    const isMatch = await bcrypt.compare(password, client.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign(
      { id: client._id, email: client.email, role: client.role, fullName: client.fullName },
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
      id: client._id,
      email: client.email,
      fullName: client.fullName,
      role: client.role,
    };

    res.cookie("user_info", encodeURIComponent(JSON.stringify(userInfo)), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(200).json({
      success: true,
      message: "Login successful",
      user: userInfo,
    });
  } catch (err) {
    console.error("CLIENT LOGIN ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Client Logout
 */
async function clientLogout(req, res) {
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
    console.error("CLIENT LOGOUT ERROR:", err);
    return res.status(500).json({ success: false, message: "Failed to log out" });
  }
}

/**
 * Get Client Profile
 */
async function getprofile(req, res) {
  try {
    const clientId = req.user.id;
    const client = await Client.findById(clientId).select("-password");
    if (!client) {
      return res.status(404).json({ message: "Client profile not found" });
    }
    res.status(200).json({ client });
  } catch (err) {
    console.error("GET PROFILE ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Update Client Profile (fullName, companyName, phonenumber)
 */
async function updateProfile(req, res) {
  try {
    const clientId = req.user.id;
    const { fullName, companyName, phonenumber } = req.body;

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ message: "Full name is required" });
    }

    const updated = await Client.findByIdAndUpdate(
      clientId,
      {
        fullName: fullName.trim(),
        companyName: companyName ? companyName.trim() : null,
        phonenumber: phonenumber ? String(phonenumber).trim() : "",
      },
      { new: true, runValidators: true }
    ).select("-password");

    if (!updated) {
      return res.status(404).json({ message: "Client not found" });
    }

    res.status(200).json({ success: true, message: "Profile updated successfully", client: updated });
  } catch (err) {
    console.error("UPDATE PROFILE ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Change Client Password (no OTP — verifies current password then saves new hash)
 */
async function changePassword(req, res) {
  try {
    const clientId = req.user.id;
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ message: "All password fields are required" });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ message: "New password and confirm password do not match" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    const client = await Client.findById(clientId);
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    const isMatch = await bcrypt.compare(currentPassword, client.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Current password is incorrect" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    client.password = hashedPassword;
    await client.save();

    res.status(200).json({ success: true, message: "Password changed successfully" });
  } catch (err) {
    console.error("CHANGE PASSWORD ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Client Google Login / Signup
 */
async function clientGoogleLogin(req, res) {
  try {
    const { credential, token, access_token, code } = req.body;
    if (!credential && !token && !access_token && !code) {
      return res.status(400).json({ message: "Google authentication token or code is required" });
    }

    const { email, fullName, picture } = await verifyGoogleTokenOrCode({
      credential,
      token,
      access_token,
      code,
    });

    if (!email) {
      return res.status(400).json({ message: "Unable to retrieve email from Google" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    let client = await Client.findOne({ email: normalizedEmail });

    if (!client) {
      const randomPassword = await bcrypt.hash(`google_oauth_${Date.now()}_${Math.random()}`, 10);
      client = await Client.create({
        email: normalizedEmail,
        password: randomPassword,
        role: "CLIENT",
        status: "ACTIVE",
        isVerified: true,
        fullName: fullName || normalizedEmail.split("@")[0],
      });
    }

    const jwtToken = jwt.sign(
      { id: client._id, email: client.email, role: client.role, fullName: client.fullName },
      process.env.JWT_SECRET || "JUSTFAI",
      { expiresIn: "7d" }
    );

    res.cookie("token", jwtToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    const userInfo = {
      id: client._id,
      email: client.email,
      fullName: client.fullName,
      role: client.role,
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
    console.error("CLIENT GOOGLE LOGIN ERROR:", err);
    return res.status(500).json({ message: err.message || "Failed to authenticate with Google" });
  }
}

module.exports = {
  clientSignup,
  clientLogin,
  clientLogout,
  clientGoogleLogin,
  getprofile,
  updateProfile,
  changePassword,
};
