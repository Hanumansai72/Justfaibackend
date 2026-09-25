const NotificationModel = require("../models/Freelancer/Notification.model");
const FreelancerModel = require("../models/Freelancer/Freelancer.model");
const ApplicationTracker = require("../models/Client/application.model");
const Project = require("../models/Client/Project.model");
const Client = require("../models/Client/Client.model");

class NotificationService {
  /**
   * Create a single notification document
   */
  static async createNotification(data) {
    try {
      if (!data.recipientUserId && !data.recipientFreelancerId) {
        console.warn("Notification skipped: Missing recipient info");
        return null;
      }

      // If only freelancerId is provided, resolve userId
      if (data.recipientFreelancerId && !data.recipientUserId) {
        const freelancer = await FreelancerModel.findById(data.recipientFreelancerId);
        if (freelancer?.userId) {
          data.recipientUserId = freelancer.userId;
        }
      }

      // If only userId is provided, resolve freelancerId
      if (data.recipientUserId && !data.recipientFreelancerId) {
        const freelancer = await FreelancerModel.findByUserId(data.recipientUserId);
        if (freelancer?._id) {
          data.recipientFreelancerId = freelancer._id;
        }
      }

      const notification = await NotificationModel.create(data);
      return notification;
    } catch (error) {
      console.error("Error creating notification in NotificationService:", error);
      return null;
    }
  }

  /**
   * Notify freelancer when their proposal / application status changes
   * (e.g. ACCEPTED, SHORTLISTED, REJECTED, VIEWED)
   */
  static async notifyApplicationStatusChange(applicationId, newStatus, extraData = {}) {
    try {
      if (!applicationId || !newStatus) return null;

      const application = await ApplicationTracker.findById(applicationId)
        .populate("projectId", "title Budget currency clientId")
        .populate("freelancerId", "_id userId displayName")
        .populate("clientId", "fullName companyName");

      if (!application || !application.freelancerId) {
        return null;
      }

      const projectTitle = application.projectId?.title || "your applied project";
      const clientName = application.clientId?.fullName || application.clientId?.companyName || extraData.clientName || "The client";
      const freelancerUserId = application.freelancerId.userId || application.freelancerId;
      const freelancerId = application.freelancerId._id || application.freelancerId;

      let title = `Application Status: ${newStatus}`;
      let description = `Your application for "${projectTitle}" has been updated to ${newStatus}.`;
      let tag = newStatus.toLowerCase();

      switch (newStatus.toUpperCase()) {
        case "ACCEPTED":
          title = "Proposal Accepted! 🎉";
          description = `Your proposal for "${projectTitle}" has been accepted by ${clientName}.`;
          tag = "accepted";
          break;
        case "SHORTLISTED":
          title = "Proposal Shortlisted 🌟";
          description = `You have been shortlisted by ${clientName} for "${projectTitle}".`;
          tag = "shortlisted";
          break;
        case "REJECTED":
          title = "Application Update";
          description = `Your proposal for "${projectTitle}" was not selected by ${clientName} this time.`;
          tag = "rejected";
          break;
        case "VIEWED":
          title = "Proposal Viewed 👀";
          description = `${clientName} viewed your proposal for "${projectTitle}".`;
          tag = "viewed";
          break;
        case "WITHDRAWN":
          title = "Proposal Withdrawn";
          description = `Your proposal for "${projectTitle}" has been withdrawn.`;
          tag = "withdrawn";
          break;
      }

      return await this.createNotification({
        recipientUserId: freelancerUserId,
        recipientFreelancerId: freelancerId,
        type: "proposal",
        title,
        description,
        tag,
        metadata: {
          projectId: application.projectId?._id,
          applicationId: application._id,
          clientId: application.clientId?._id || application.projectId?.clientId,
          budget: application.bidamount || application.projectId?.Budget,
          currency: application.currency || application.projectId?.currency || "USD",
          status: newStatus,
        },
      });
    } catch (error) {
      console.error("Error in notifyApplicationStatusChange:", error);
      return null;
    }
  }

  /**
   * Broadcast notifications to freelancers whose skills match a newly created project
   */
  static async notifySkillMatchedJobPost(projectData) {
    try {
      if (!projectData) return [];

      let project = projectData;
      if (typeof projectData === "string") {
        project = await Project.findById(projectData);
      }

      if (!project || !project.skills || project.skills.length === 0) {
        return [];
      }

      // Normalize skills list
      let projectSkills = [];
      if (Array.isArray(project.skills)) {
        projectSkills = project.skills
          .flatMap((s) => (typeof s === "string" ? s.split(",") : []))
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (typeof project.skills === "string") {
        projectSkills = project.skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }

      if (projectSkills.length === 0) {
        return [];
      }

      // Create regex conditions for case-insensitive matching
      const skillRegexPatterns = projectSkills.map(
        (skill) => new RegExp(`^${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
      );

      // Find all freelancers whose skill set contains any of the project skills
      const FreelancerSchema = FreelancerModel.Schema;
      const matchingFreelancers = await FreelancerSchema.find({
        "skills.name": { $in: skillRegexPatterns },
      }).select("_id userId displayName skills");

      if (!matchingFreelancers || matchingFreelancers.length === 0) {
        return [];
      }

      const formattedBudget = project.Budget ? `${project.currency || "$"}${project.Budget}` : "Competitive";
      const createdNotifications = [];

      for (const freelancer of matchingFreelancers) {
        // Find which skills matched for personalized description
        const matchedSkills = (freelancer.skills || [])
          .map((s) => s.name)
          .filter((sName) =>
            projectSkills.some((pSkill) => pSkill.toLowerCase() === (sName || "").toLowerCase())
          );

        const skillText = matchedSkills.length > 0 ? matchedSkills.slice(0, 3).join(", ") : projectSkills.slice(0, 3).join(", ");

        const notification = await this.createNotification({
          recipientUserId: freelancer.userId,
          recipientFreelancerId: freelancer._id,
          type: "job",
          title: `New Job Match: ${project.title}`,
          description: `A new job matching your skills (${skillText}) has been posted. Budget: ${formattedBudget}`,
          tag: "new",
          metadata: {
            projectId: project._id,
            clientId: project.clientId,
            budget: project.Budget,
            currency: project.currency || "USD",
            status: project.status,
          },
        });

        if (notification) {
          createdNotifications.push(notification);
        }
      }

      return createdNotifications;
    } catch (error) {
      console.error("Error in notifySkillMatchedJobPost:", error);
      return [];
    }
  }
}

module.exports = NotificationService;
