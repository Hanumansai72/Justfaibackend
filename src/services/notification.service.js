const NotificationModel = require("../models/Freelancer/Notification.model");
const FreelancerModel = require("../models/Freelancer/Freelancer.model");
const ApplicationTracker = require("../models/Client/application.model");

class NotificationService {
  /**
   * Create a single notification document
   */
  static async createNotification(data) {
    try {
      if (!data.recipientUserId && !data.recipientFreelancerId && !data.recipientClientId) {
        console.warn("Notification skipped: Missing recipient info");
        return null;
      }

      if(data.recipientClientId && !data.recipientUserId)data.recipientUserId=data.recipientClientId;

      // If only freelancerId is provided, resolve userId
      if (data.recipientFreelancerId && !data.recipientUserId) {
        const freelancer = await FreelancerModel.findById(data.recipientFreelancerId);
        if (freelancer?.userId) {
          data.recipientUserId = freelancer.userId;
        }
      }

      // If only userId is provided, resolve freelancerId
      if (data.recipientUserId && !data.recipientFreelancerId && !data.recipientClientId) {
        const freelancer = await FreelancerModel.findByUserId(data.recipientUserId);
        if (freelancer?._id) {
          data.recipientFreelancerId = freelancer._id;
        }
      }

      const notification = await NotificationModel.create(data);
      const patterns=data.recipientClientId ? [`notifications:client:${data.recipientClientId}*`] : [];
      await Promise.allSettled(patterns.map(pattern=>require('../config/redis').delPattern(pattern)));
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
          currency: application.currency || application.projectId?.currency || "INR",
          status: newStatus,
        },
      });
    } catch (error) {
      console.error("Error in notifyApplicationStatusChange:", error);
      return null;
    }
  }

}

module.exports = NotificationService;
