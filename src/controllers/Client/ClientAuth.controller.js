const bcrypt = require("bcryptjs");
const { validateDateOfBirth, phone: validPhone } = require('../../validation/signup');
const { issueSession, signupChallenge, readSignupToken, authError, randomPassword } = require('../../services/authSession.service');
const {clearSession}=require('../../services/sessionCookies.service');
const Client = require("../../models/Client/login.model");
const { verifyGoogleTokenOrCode } = require("../../services/googleAuth.service");

/**
 * Register a new Client
 */
async function clientSignup(req, res) {
  try {
    const { email, password, fullName, phonenumber, Phone, companyName } = req.body;
    const phone = validPhone(phonenumber || Phone || "", false);
    const dateOfBirth = validateDateOfBirth(req.body.dateOfBirth);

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
      dateOfBirth,
      password: hashedPassword,
      role: "CLIENT",
      status: "ACTIVE",
      fullName: fullName.trim(),
      phonenumber: String(phone).trim(),
      companyName: companyName ? companyName.trim() : null,
    });

    const userInfo = {
      id: newClient._id,
      email: newClient.email,
      fullName: newClient.fullName,
      role: newClient.role,
      tokenVersion: newClient.tokenVersion || 0,
    };

    issueSession(res,userInfo);

    res.status(201).json({
      success: true,
      message: "Client registered successfully",
      user: userInfo,
    });
  } catch (err) {
    console.error("CLIENT SIGNUP ERROR:", err);
    return authError(res, err);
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
      return res.status(401).json({ success:false,message: "Invalid email or password." });
    }

    if (client.role !== "CLIENT" || client.status !== "ACTIVE") return res.status(403).json({success:false,message:"Client access required."});
    const isMatch = await bcrypt.compare(password, client.password);
    if (!isMatch) {
      return res.status(401).json({ success:false,message: "Invalid email or password." });
    }

    const userInfo = {
      id: client._id,
      email: client.email,
      fullName: client.fullName,
      role: client.role,
      tokenVersion: client.tokenVersion || 0,
    };

    issueSession(res,userInfo);

    res.status(200).json({
      success: true,
      message: "Login successful",
      user: userInfo,
    });
  } catch (err) {
    console.error("CLIENT LOGIN ERROR:", err);
    return authError(res, err);
  }
}

/**
 * Client Logout
 */
async function clientLogout(req, res) {
  try {
    await require('../../services/authSession.service').revokeSessions(req,'CLIENT');
    clearSession(res,'CLIENT');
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
    res.status(200).json({ client, sessionExpiresAt:req.user.exp*1000 });
  } catch (err) {
    console.error("GET PROFILE ERROR:", err);
    return authError(res, err);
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
    return authError(res, err);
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
    client.tokenVersion = (client.tokenVersion || 0) + 1;
    await client.save();

    clearSession(res,'CLIENT');
    res.status(200).json({ success: true, message: 'Password changed. Please log in again.' });
  } catch (err) {
    console.error("CHANGE PASSWORD ERROR:", err);
    return authError(res, err);
  }
}

/**
 * Client Google Login / Signup
 */
async function clientGoogleLogin(req,res) {
  try {
    const identity=await verifyGoogleTokenOrCode(req.body);
    const client=await Client.findOne({email:identity.email});
    if(!client || !client.dateOfBirth)return res.json(signupChallenge(identity,'CLIENT'));
    validateDateOfBirth(client.dateOfBirth);
    if(client.role!=='CLIENT' || client.status!=='ACTIVE')return res.status(403).json({success:false,message:'This account cannot access the client portal.'});
    const user={id:client._id,email:client.email,fullName:client.fullName,role:'CLIENT',tokenVersion:client.tokenVersion || 0,picture:identity.picture}; issueSession(res,user); return res.json({success:true,user});
  } catch(error) { return authError(res,error); }
}

async function clientGoogleSignup(req,res) {
  try {
    const identity=readSignupToken(req.body.signupToken,'CLIENT');
    const dateOfBirth=validateDateOfBirth(req.body.dateOfBirth);
    const phonenumber=validPhone(req.body.phonenumber || '',false);
    let client=await Client.findOne({email:identity.email});
    if(client) {
      if(client.role!=='CLIENT' || client.status!=='ACTIVE')return res.status(403).json({success:false,message:'Client access required.'});
      if(client.dateOfBirth && client.dateOfBirth!==dateOfBirth)return res.status(400).json({success:false,message:'Your saved date of birth cannot be changed here.'});
      client.dateOfBirth=dateOfBirth; client.googleId=identity.googleId;
      if(phonenumber)client.phonenumber=phonenumber;
      await client.save();
    } else { client=await Client.create({email:identity.email,password:await bcrypt.hash(randomPassword(),10),role:'CLIENT',status:'ACTIVE',isVerified:true,fullName:identity.fullName,dateOfBirth,googleId:identity.googleId,phonenumber}); }
    const user={id:client._id,email:client.email,fullName:client.fullName,role:'CLIENT',tokenVersion:client.tokenVersion || 0,picture:identity.picture}; issueSession(res,user); return res.json({success:true,user});
  } catch(error) { return authError(res,error); }
}

module.exports = {
  clientSignup,
  clientLogin,
  clientLogout,
  clientGoogleLogin,
  clientGoogleSignup,
  getprofile,
  updateProfile,
  changePassword,
};
