const mongoose = require("mongoose");
const Project = require("../../models/Client/Project.model");
const Client = require("../../models/Client/Client.model");
const Freelancer = require("../../models/Freelancer/Freelancer.model");
const ApplicationTracker = require("../../models/Client/application.model");
const NotificationService = require("../../services/notification.service");
const jwt = require("jsonwebtoken");
const { getCache, setCache, delCache } = require("../../config/redis");


/**
 * Create a new Client Project
 */
async function createProject(req, res) {
  try {
    const {
      title,
      category,
      description,
      skills,
      currency,
      Budget,
      Negotable,
      termsType,
      customTerms,
      deliverables,
      milestones,
      status,
    } = req.body;

    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized. Client ID not found in token." });
    }

    // Locate client by User ID or Email
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    if (!client) {
      return res.status(404).json({ message: "Client profile not found. Please log in again." });
    }

    if (!title || !title.trim()) {
      return res.status(400).json({ message: "Project title is required." });
    }

    if (!description || !description.trim()) {
      return res.status(400).json({ message: "Project description is required." });
    }

    const budgetNum = parseFloat(Budget);
    if (isNaN(budgetNum) || budgetNum <= 0) {
      return res.status(400).json({ message: "Valid project budget is required." });
    }

    // Normalize skills to string array
    let parsedSkills = [];
    if (Array.isArray(skills)) {
      parsedSkills = skills.map((s) => String(s).trim()).filter(Boolean);
    } else if (typeof skills === "string") {
      parsedSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    const newProject = await Project.create({
      clientId: client._id,
      title: title.trim(),
      category: category || "Web Development",
      description: description.trim(),
      skills: parsedSkills,
      currency: currency || "USD",
      Budget: budgetNum,
      Negotable: Negotable !== undefined ? Boolean(Negotable) : true,
      pricingType: "milestone",
      termsType: termsType || "COMPANY_DEFINED",
      customTerms: customTerms || "",
      deliverables: Array.isArray(deliverables) ? deliverables : [],
      milestones: Array.isArray(milestones) ? milestones : [],
      status: status || "Active",
      escrowLocked: budgetNum,
    });

    // Targeted cache invalidation for client projects
    await delCache(`projects:client:${client._id}`);

    // Notify matching freelancers asynchronously based on required skills
    NotificationService.notifySkillMatchedJobPost(newProject).catch((err) => {
      console.error("Failed to notify freelancers of new matching job:", err);
    });

    res.status(201).json({
      message: "Project posted successfully",
      project: newProject,
    });

  } catch (err) {
    console.error("CREATE PROJECT ERROR:", err);
    res.status(500).json({ message: err.message || "Failed to create project" });
  }
}

/**
 * Get all Freelancers for Client Directory
 */
async function get_all_freelancers(req, res) {
  try {
    const FreelancerSchema = Freelancer.Schema || Freelancer;
    const freelancers = await FreelancerSchema.find().populate("userId", "email phone role status");
    res.status(200).json({ success: true, freelancers: freelancers || [] });
  } catch (err) {
    console.error("GET FREELANCERS ERROR:", err);
    res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get all Projects posted by the Client
 */
async function getallproject(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    const clientIdStr = client ? String(client._id) : (userId ? String(userId) : "all");
    const cacheKey = `projects:client:${clientIdStr}`;

    // Safe Redis cache lookup
    const cachedProjects = await getCache(cacheKey);
    if (cachedProjects) {
      return res.status(200).json({ projects: cachedProjects, fromCache: true });
    }

    const query = client ? { clientId: client._id } : {};
    const projects = await Project.find(query).sort({ createdAt: -1 });

    // Cache results for 120 seconds
    await setCache(cacheKey, projects, 120);

    res.status(200).json({ projects });
  } catch (err) {
    console.error("GET ALL PROJECTS ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Get Applications submitted to Client's Projects (Excludes WITHDRAWN applications)
 */
async function Get_Applications(req, res) {
  try {
    let clientId = null;

    const token = req.cookies?.token;

    if (token) {
      try {
        const decoded = jwt.verify(
          token,
          process.env.JWT_SECRET || "JUSTFAI"
        );

        if (decoded?.role === "CLIENT") {
          clientId = decoded.id;
        }
      } catch (err) {
        console.warn("Invalid token:", err.message);
      }
    }

    const query = {
      status: { $ne: "WITHDRAWN" }
    };

    if (req.query.projectId && mongoose.Types.ObjectId.isValid(req.query.projectId)) {
      query.projectId = req.query.projectId;
    }

    if (req.query.status && req.query.status !== "WITHDRAWN") {
      query.status = req.query.status;
    }

    const applications = await ApplicationTracker.find(query)
      .populate("projectId")
      .populate(
        "clientId",
        "fullName name email phonenumber companyName"
      )
      .populate(
        "freelancerId",
        "displayName headline profilePhoto hourlyRate rating skills"
      )
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      applications
    });

  } catch (err) {
    console.error("GET APPLICATIONS ERROR:", err);

    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
}

/**
 * Get a specific project by Project ID
 */
async function getprojectbyid(req, res) {
  try {
    const { projectId } = req.params;
    let project = null;

    // Check Redis cache if valid ObjectId
    const isObjectId = projectId && mongoose.Types.ObjectId.isValid(projectId);
    if (isObjectId) {
      const cached = await getCache(`project:${projectId}`);
      if (cached) {
        return res.status(200).json({ project: cached, fromCache: true });
      }
    }

    if (isObjectId) {
      project = await Project.findById(projectId)
        .populate("clientId", "fullName email companyName")
        .populate("hiredFreelancerId");
    }

    if (!project && projectId && projectId !== "latest") {
      project = await Project.findOne({
        $or: [
          { title: new RegExp(projectId, "i") },
          ...(mongoose.Types.ObjectId.isValid(projectId) ? [{ _id: projectId }] : []),
        ],
      })
        .populate("clientId", "fullName email companyName")
        .populate("hiredFreelancerId");
    }

    // Fallback: fetch latest project for this authenticated client
    if (!project) {
      const userId = req.user?.id || req.user?._id;
      if (userId) {
        project = await Project.findOne({ clientId: userId })
          .sort({ createdAt: -1 })
          .populate("clientId", "fullName email companyName")
          .populate("hiredFreelancerId");
      }
    }

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    // Cache project for 300 seconds
    if (project._id) {
      await setCache(`project:${project._id}`, project, 300);
    }

    res.status(200).json({ project });
  } catch (err) {
    console.error("GET PROJECT BY ID ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Add a Milestone to a Client Project
 */
async function addMilestone(req, res) {
  try {
    const { projectId } = req.params;
    const { title, description, amount, dueDate } = req.body;

    const milestone = {
      title,
      description: description || null,
      amount: parseFloat(amount) || 0,
      dueDate: dueDate ? new Date(dueDate) : null,
      status: "PENDING",
    };

    const project = await Project.findByIdAndUpdate(
      projectId,
      { $push: { milestones: milestone } },
      { new: true }
    );

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    // Targeted cache invalidation
    await delCache(`project:${projectId}`);
    if (project.clientId) {
      await delCache(`projects:client:${project.clientId}`);
    }

    res.status(201).json({
      message: "Milestone added successfully",
      milestones: project.milestones,
    });
  } catch (err) {
    console.error("ADD MILESTONE ERROR:", err);
    res.status(500).json({ message: err.message });
  }
}

/**
 * Update Milestone Status (Approve & Release payment, Request Revision)
 */
async function updateMilestoneStatus(req, res) {
  try {
    const { projectId, milestoneId } = req.params;
    const { status, rating, reviewText, comment } = req.body;
    const userId = req.user?.id || req.user?._id;

    let project = null;
    if (projectId && projectId !== "latest" && mongoose.Types.ObjectId.isValid(projectId)) {
      project = await Project.findById(projectId).populate("hiredFreelancerId");
    }

    if (!project) {
      project = await Project.findOne({ clientId: userId }).sort({ createdAt: -1 }).populate("hiredFreelancerId");
    }

    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found" });
    }

    // Find milestone by ID or index
    let milestone = null;
    if (project.milestones && project.milestones.length > 0) {
      milestone = project.milestones.id ? project.milestones.id(milestoneId) : null;
      if (!milestone) {
        milestone = project.milestones.find(
          (m, idx) => String(m._id) === String(milestoneId) || String(idx) === String(milestoneId)
        );
      }
    }

    if (!milestone) {
      if (project.milestones && project.milestones.length > 0) {
        milestone = project.milestones[0];
      } else {
        return res.status(404).json({ success: false, message: "Milestone not found" });
      }
    }

    if (status) {
      milestone.status = status;
    }

    // If released or approved, update escrow tracking
    if (status === "APPROVED" || status === "RELEASED") {
      const releaseAmount = Number(milestone.amount) || 0;
      project.escrowReleased = (Number(project.escrowReleased) || 0) + releaseAmount;
      project.escrowLocked = Math.max(0, (Number(project.escrowLocked) || Number(project.Budget) || 0) - releaseAmount);

      const allDone = project.milestones.every(
        (m) => m.status === "APPROVED" || m.status === "RELEASED" || m.status === "completed"
      );
      if (allDone) {
        project.status = "COMPLETED";
      }
    }

    // Save review if rating provided
    if (rating && project.hiredFreelancerId) {
      try {
        const ReviewModel = require("../../models/Freelancer/Review.model");
        await ReviewModel.create(project.hiredFreelancerId._id || project.hiredFreelancerId, {
          clientId: userId,
          rating: parseFloat(rating),
          comment: reviewText || comment || "",
        });
      } catch (revErr) {
        console.warn("Milestone review error:", revErr.message);
      }
    }

    await project.save();

    await delCache(`project:${project._id}`);
    await delCache(`projects:client:${userId}`);

    // Notify freelancer
    if (project.hiredFreelancerId) {
      const isApproved = status === "RELEASED" || status === "APPROVED";
      NotificationService.createNotification({
        recipientFreelancerId: project.hiredFreelancerId._id || project.hiredFreelancerId,
        type: "milestone",
        title: isApproved ? "Milestone Payment Released! 💰" : "Milestone Revision Requested ⚠️",
        description: isApproved
          ? `Milestone "${milestone.title}" payment of $${milestone.amount} has been released.`
          : `Client requested a revision on Milestone "${milestone.title}". ${comment || reviewText || ""}`,
        tag: status.toLowerCase(),
        metadata: {
          projectId: project._id,
          milestoneId: milestone._id,
          amount: milestone.amount,
          status,
        },
      }).catch((e) => console.error("Notification failed:", e.message));
    }

    return res.status(200).json({
      success: true,
      message: `Milestone status updated to ${status}`,
      milestone,
      project,
    });
  } catch (err) {
    console.error("UPDATE MILESTONE STATUS ERROR:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get detailed milestone info for review & inspection
 */
async function getMilestoneDetails(req, res) {
  try {
    const { projectId, milestoneId } = req.params;
    const userId = req.user?.id || req.user?._id;

    let project = null;
    if (projectId && projectId !== "latest" && mongoose.Types.ObjectId.isValid(projectId)) {
      project = await Project.findById(projectId)
        .populate("clientId", "fullName email companyName")
        .populate("hiredFreelancerId");
    }

    if (!project) {
      project = await Project.findOne({ clientId: userId })
        .sort({ createdAt: -1 })
        .populate("clientId", "fullName email companyName")
        .populate("hiredFreelancerId");
    }

    if (!project) {
      // As a fallback for demo/portal, find any active project
      project = await Project.findOne({})
        .sort({ createdAt: -1 })
        .populate("clientId", "fullName email companyName")
        .populate("hiredFreelancerId");
    }

    if (!project) {
      return res.status(404).json({ success: false, message: "No project found" });
    }

    let milestone = null;
    if (milestoneId && milestoneId !== "latest" && project.milestones?.length > 0) {
      milestone = project.milestones.id ? project.milestones.id(milestoneId) : null;
      if (!milestone) {
        milestone = project.milestones.find(
          (m, idx) => String(m._id) === String(milestoneId) || String(idx) === String(milestoneId)
        );
      }
    }

    if (!milestone && project.milestones?.length > 0) {
      milestone =
        project.milestones.find((m) => m.status === "SUBMITTED" || m.status === "PENDING" || m.status === "FUNDED") ||
        project.milestones[0];
    }

    return res.status(200).json({
      success: true,
      project,
      milestone,
      milestones: project.milestones || [],
      hiredFreelancer: project.hiredFreelancerId || null,
    });
  } catch (err) {
    console.error("GET MILESTONE DETAILS ERROR:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get unified milestone completion and payment archive for the client
 */
async function getMilestoneHistory(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }

    const query = client ? { clientId: client._id } : {};
    if (req.query.projectId && mongoose.Types.ObjectId.isValid(req.query.projectId)) {
      query._id = req.query.projectId;
    }

    const projects = await Project.find(query)
      .populate("hiredFreelancerId", "displayName profilePhoto hourlyRate rating")
      .sort({ updatedAt: -1 });

    const history = [];
    projects.forEach((proj) => {
      if (Array.isArray(proj.milestones) && proj.milestones.length > 0) {
        proj.milestones.forEach((m, idx) => {
          history.push({
            id: m._id,
            milestoneId: m._id,
            projectId: proj._id,
            projectTitle: proj.title,
            title: m.title,
            phase: `Phase ${idx + 1}`,
            amount: `$${(Number(m.amount) || 0).toLocaleString()} USD`,
            rawAmount: Number(m.amount) || 0,
            status: m.status || "PENDING",
            date: m.dueDate
              ? new Date(m.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
              : new Date(m.updatedAt || proj.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
            score: "96%",
            freelancer: proj.hiredFreelancerId,
            deliverables: m.deliverables || (m.deliverable ? [m.deliverable] : []),
          });
        });
      }
    });

    return res.status(200).json({
      success: true,
      count: history.length,
      history,
      projects: projects.map((p) => ({ id: p._id, title: p.title })),
    });
  } catch (err) {
    console.error("GET MILESTONE HISTORY ERROR:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Update Project Terms, Scope, and Agreement details
 */
async function updateProjectTerms(req, res) {
  try {
    const { projectId } = req.params;
    const { termsType, customTerms, description, objective, deliverables, milestones, status } = req.body;
    const userId = req.user?.id || req.user?._id;

    let project = null;
    if (projectId && projectId !== "latest" && mongoose.Types.ObjectId.isValid(projectId)) {
      project = await Project.findById(projectId);
    }

    if (!project) {
      project = await Project.findOne({ clientId: userId }).sort({ createdAt: -1 });
    }

    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found" });
    }

    if (termsType) project.termsType = termsType;
    if (customTerms !== undefined) project.customTerms = customTerms;
    if (description) project.description = description;
    if (objective) project.description = objective;
    if (Array.isArray(deliverables)) project.deliverables = deliverables;
    if (Array.isArray(milestones) && milestones.length > 0) project.milestones = milestones;
    if (status) project.status = status;

    await project.save();

    await delCache(`project:${project._id}`);
    await delCache(`projects:client:${userId}`);

    return res.status(200).json({
      success: true,
      message: "Project terms and scope updated successfully",
      project,
    });
  } catch (err) {
    console.error("UPDATE PROJECT TERMS ERROR:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = {
  createProject,
  addMilestone,
  getallproject,
  getprojectbyid,
  get_all_freelancers,
  Get_Applications,
  updateMilestoneStatus,
  getMilestoneDetails,
  getMilestoneHistory,
  updateProjectTerms,
};
