const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const Project = require("../../models/Client/Project.model");
const ApplicationTracker = require("../../models/Client/application.model");
const Client = require("../../models/Client/Client.model");
const FreelancerDeliverable = require("../../models/Freelancer/freelancer_deliverable.model");
const Freelancer = mongoose.models.Freelancer || (require("../../models/Freelancer/Freelancer.model").Schema ? mongoose.model("Freelancer") : null);
const NotificationService = require("../../services/notification.service");


/**
 * Get all Open Projects for Freelancers to browse & apply
 */
async function Get_project(req, res) {
  try {
    const openStatuses = ["OPEN", "DRAFT", "Active", "Awaiting Review"];
    const projects = await Project.find({ status: { $in: openStatuses } })
      .populate("clientId", "fullName name email phonenumber companyName")
      .populate("client", "fullName name email phonenumber companyName")
      .populate("hiredFreelancer", "displayName headline profilePhoto")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      projects,
    });
  } catch (error) {
    console.error("Error in Get_project:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to get projects",
    });
  }
}

/**
 * Get single Project by ID
 */
async function get_project_by_id(req, res) {
  try {
    const project_id = req.params.id;
    if (!project_id) {
      return res.status(400).json({
        success: false,
        message: "Project ID is required",
      });
    }

    const project = await Project.findById(project_id)
      .populate("clientId", "fullName name email phonenumber companyName")
      .populate("client", "fullName name email phonenumber companyName")
      .populate("hiredFreelancer", "displayName headline profilePhoto");

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    return res.status(200).json({
      success: true,
      project,
      milestones: project.milestones || [],
    });
  } catch (error) {
    console.error("Error in get_project_by_id:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to get project",
    });
  }
}

/**
 * Withdraw a Freelancer's submitted Proposal
 */
async function WithdrawProposal(req, res) {
  try {
    const { projectId, freelancerId } = req.body;
    if (!projectId || !freelancerId) {
      return res.status(400).json({
        success: false,
        message: "Project ID and freelancer ID are required",
      });
    }

    const application = await ApplicationTracker.findOne({ projectId, freelancerId });
    if (!application) {
      return res.status(404).json({
        success: false,
        message: "Application not found",
      });
    }

    application.status = "WITHDRAWN";
    await application.save();

    return res.status(200).json({
      success: true,
      message: "Proposal withdrawn successfully",
      application,
    });
  } catch (error) {
    console.error("Error in WithdrawProposal:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to withdraw proposal",
    });
  }
}

/**
 * Submit a proposal for a project
 */
async function SubmitProposal(req, res) {
  try {
    const {
      projectId,
      coverletter,
      bidamount,
      currency,
      duration,
      startDate,
      weeklyHours,
      timezone,
    } = req.body;

    if (
      !projectId ||
      !coverletter ||
      !bidamount ||
      !currency ||
      !duration ||
      !startDate ||
      !weeklyHours ||
      !timezone
    ) {
      return res.status(400).json({
        success: false,
        message: "Project ID, cover letter, bid amount, currency, duration, start date, weekly hours, and timezone are required",
      });
    }

    const project = await Project.findById(projectId);
    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication token not found",
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || "JUSTFAI"
    );

    if (decoded.role !== "FREELANCER") {
      return res.status(403).json({
        success: false,
        message: "Only freelancers can submit proposals",
      });
    }

    let freelancerProfileId = decoded.freelancerId || req.body.freelancerId || null;

    const FreelancerSchema = Freelancer?.Schema || mongoose.models.Freelancer || Freelancer;

    if (freelancerProfileId && mongoose.Types.ObjectId.isValid(freelancerProfileId)) {
      const flProfile = await FreelancerSchema.findById(freelancerProfileId);
      if (!flProfile) {
        // If it was a userId instead of freelancerId
        const flByUser = await FreelancerSchema.findOne({ userId: freelancerProfileId });
        if (flByUser) {
          freelancerProfileId = flByUser._id;
        }
      }
    }

    if (!freelancerProfileId && decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
      const flByUser = await FreelancerSchema.findOne({ userId: decoded.id });
      if (flByUser) {
        freelancerProfileId = flByUser._id;
      }
    }

    if (!freelancerProfileId || !mongoose.Types.ObjectId.isValid(freelancerProfileId)) {
      return res.status(400).json({
        success: false,
        message: "Freelancer profile not found. Please complete your freelancer profile before submitting proposals.",
      });
    }

    // Prevent proposal after project is already accepted
    const alreadyAccepted = await ApplicationTracker.exists({
      projectId,
      status: "ACCEPTED",
    });
    if (alreadyAccepted) {
      return res.status(409).json({
        success: false,
        message: "This project has already been accepted by another freelancer",
      });
    }

    // Prevent duplicate proposals
    const existingApplication = await ApplicationTracker.exists({
      projectId,
      freelancerId: freelancerProfileId,
    });
    if (existingApplication) {
      return res.status(409).json({
        success: false,
        message: "You have already submitted a proposal for this project",
      });
    }

    const application = new ApplicationTracker({
      projectId,
      coverletter,
      bidamount: Number(bidamount),
      currency: currency || "USD",
      duration,
      startDate: startDate || "",
      weeklyHours: weeklyHours || "40 hrs / week",
      timezone: timezone || "PST (Pacific Standard Time)",
      status: "APPLIED",
      clientId: project.clientId,
      freelancerId: freelancerProfileId,
    });

    await application.save();

    await application.populate([
      { path: "projectId" },
      { path: "clientId", select: "fullName name email phonenumber companyName" },
      { path: "freelancerId", select: "displayName headline profilePhoto hourlyRate rating skills" },
    ]);

    return res.status(201).json({
      success: true,
      message: "Proposal submitted successfully",
      application,
    });
  } catch (error) {
    console.error("Error in SubmitProposal:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to submit proposal",
    });
  }
}

/**
 * Get all Applications submitted by the authenticated Freelancer
 */
async function Get_Applications(req, res) {
  try {
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication token not found",
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || "JUSTFAI"
    );

    let freelancerId = decoded.freelancerId || null;

    if (!freelancerId && decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
      const FreelancerModel = mongoose.models.Freelancer;
      if (FreelancerModel) {
        const flDoc = await FreelancerModel.findOne({ userId: decoded.id });
        if (flDoc) freelancerId = flDoc._id.toString();
      }
    }

    if (!freelancerId || !mongoose.Types.ObjectId.isValid(freelancerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid freelancer ID in token",
      });
    }

    const applications = await ApplicationTracker.find({
      freelancerId: freelancerId,
    })
      .populate("projectId")
      .populate(
        "clientId",
        "fullName name email phonenumber companyName"
      )
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      applications,
    });
  } catch (error) {
    console.error("Get Applications Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to get applications",
    });
  }
}

/**
 * Update Application Status (e.g., ACCEPTED, REJECTED, SHORTLISTED)
 */
async function Update_Application_Status(req, res) {
  try {
    const { applicationId } = req.params;
    const { status } = req.body;

    const application = await ApplicationTracker.findById(applicationId);
    if (!application) {
      return res.status(404).json({
        success: false,
        message: "Application not found",
      });
    }

    let status_update = null;
    if (status === "ACCEPTED") {
      status_update = await Project.findByIdAndUpdate(application.projectId, {
        status: "HIRED",
        hiredFreelancerId: application.freelancerId,
      });
    }

    if (status) {
      application.status = status;
    }

    await application.save();
    if (status_update) {
      await status_update.save();
    }

    // Trigger freelancer notification
    NotificationService.notifyApplicationStatusChange(application._id, status, {
      clientName: req.user?.fullName || req.user?.name,
    }).catch((err) => {
      console.error("Failed to send status update notification:", err);
    });

    return res.status(200).json({
      success: true,
      message: `Application status updated to ${status}`,
      application,
      status: status === "ACCEPTED" ? "HIRED" : application.status,
    });

  } catch (error) {
    console.error("Error in Update_Application_Status:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update application status",
    });
  }
}

/**
 * Digitally Sign Contract for an Accepted Proposal
 */
async function Sign_Application_Contract(req, res) {
  try {
    const { applicationId } = req.params;
    const { termsAgreed, freelancerSignature } = req.body;

    const application = await ApplicationTracker.findById(applicationId);
    if (!application) {
      return res.status(404).json({
        success: false,
        message: "Application not found",
      });
    }

    if (termsAgreed !== undefined) application.termsAgreed = termsAgreed;
    if (freelancerSignature) {
      application.freelancerSignature = freelancerSignature;
      application.signedByFreelancer = true;
    }

    await application.save();

    return res.status(200).json({
      success: true,
      message: "Contract signed successfully",
      application,
    });
  } catch (error) {
    console.error("Error in Sign_Application_Contract:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to sign contract",
    });
  }
}

/**
 * Submit or upload milestone deliverables by freelancer
 */
async function freelancer_deliverables(req, res) {
  try {
    const {
      Project_id,
      projectId,
      freelancerId,
      clientId,
      MilestoneId,
      milestoneId,
      status,
      name,
      fileUrl,
      url,
      type,
      notes,
    } = req.body;

    const targetProjectId = Project_id || projectId;
    const targetMilestoneId = MilestoneId || milestoneId;

    if (!targetProjectId) {
      return res.status(400).json({
        success: false,
        message: "Project ID is required to submit deliverables",
      });
    }

    // Locate project
    const project = await Project.findById(targetProjectId);
    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    // Extract freelancer identity from decoded JWT token
    let token = req.cookies?.token;
    if (!token && req.headers?.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }

    let decoded = req.user;
    if (!decoded && token) {
      try {
        decoded = jwt.verify(token, process.env.JWT_SECRET || "JUSTFAI");
      } catch (e) {
        console.warn("JWT verification notice:", e.message);
      }
    }

    const FreelancerSchema = Freelancer?.Schema || mongoose.models.Freelancer || Freelancer;
    let resolvedFreelancerId = null;

    if (decoded) {
      if (decoded.freelancerId && mongoose.Types.ObjectId.isValid(decoded.freelancerId)) {
        resolvedFreelancerId = decoded.freelancerId;
      } else if (decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
        if (FreelancerSchema) {
          const flProfile = await FreelancerSchema.findOne({ userId: decoded.id });
          if (flProfile) {
            resolvedFreelancerId = flProfile._id;
          }
        }
        if (!resolvedFreelancerId) {
          resolvedFreelancerId = decoded.id;
        }
      }
    }

    if (!resolvedFreelancerId) {
      resolvedFreelancerId = freelancerId || project.hiredFreelancerId || null;
    }

    // Resolve milestone and update milestone status/deliverable if present
    let matchedMilestone = null;
    if (targetMilestoneId && project.milestones && project.milestones.length > 0) {
      matchedMilestone = project.milestones.id
        ? project.milestones.id(targetMilestoneId)
        : project.milestones.find(
            (m, idx) =>
              String(m._id) === String(targetMilestoneId) ||
              String(idx) === String(targetMilestoneId)
          );

      if (matchedMilestone) {
        matchedMilestone.status = status || "SUBMITTED";
        matchedMilestone.deliverable = {
          type: type || (fileUrl ? "file" : "link"),
          name: name || matchedMilestone.title || "Milestone Deliverable",
          url: url || fileUrl || "",
        };

        if (matchedMilestone.deliverables) {
          matchedMilestone.deliverables.push({
            type: type || (fileUrl ? "file" : "link"),
            name: name || "Deliverable Submission",
            url: url || fileUrl || "",
          });
        }
        await project.save();
      }
    }

    // Create Deliverable Record in database
    const deliverable = new FreelancerDeliverable({
      Project_id: targetProjectId,
      freelancerId: resolvedFreelancerId,
      clientId: clientId || project.clientId || null,
      MilestoneId: matchedMilestone?._id || targetMilestoneId || null,
      status: status || "SUBMITTED",
      name:
        name ||
        (matchedMilestone
          ? `${matchedMilestone.title} Deliverable`
          : "Milestone Deliverable"),
      fileUrl: fileUrl || "",
      url: url || fileUrl || "",
      type: type || (fileUrl ? "file" : "link"),
      notes: notes || "",
      uploadDate: new Date(),
    });

    await deliverable.save();

    return res.status(201).json({
      success: true,
      message: "Deliverable submitted successfully",
      deliverable,
      project,
    });
  } catch (err) {
    console.error("Error in submitting the deliverables:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to submit deliverable",
    });
  }
}

/**
 * Get deliverables for a project / milestone
 */
async function get_freelancer_deliverables(req, res) {
  try {
    const { Project_id, projectId, MilestoneId, milestoneId } =
      req.query || req.params;
    const targetProjectId = Project_id || projectId;
    const targetMilestoneId = MilestoneId || milestoneId;

    const query = {};
    if (targetProjectId) query.Project_id = targetProjectId;
    if (targetMilestoneId) query.MilestoneId = targetMilestoneId;

    const deliverables = await FreelancerDeliverable.find(query)
      .populate("Project_id", "title status Budget category")
      .populate("freelancerId", "fullName email profilePhoto")
      .populate("clientId", "fullName name companyName email")
      .sort({ uploadDate: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      deliverables,
    });
  } catch (err) {
    console.error("Error in get_freelancer_deliverables:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to get deliverables",
    });
  }
}

module.exports = {
  Get_project,
  get_project_by_id,
  SubmitProposal,
  Get_Applications,
  Update_Application_Status,
  Sign_Application_Contract,
  WithdrawProposal,
  freelancer_deliverables,
  get_freelancer_deliverables,
};
