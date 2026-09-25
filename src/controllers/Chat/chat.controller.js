const { ProjectModel, FreelancerModel, ClientModel } = require("../../models");
const ChatMessage = require("../../models/Chat/Message.model");
const { getIO } = require("../../socket");

/**
 * Get message history for a specific project
 */
exports.getProjectMessages = async (req, res) => {
  try {
    const { projectId } = req.params;
    const userId = req.user.id || req.user._id;

    const project = await ProjectModel.findById(projectId);
    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found" });
    }

    // Verify membership
    const isClient = project.clientId && project.clientId.toString() === userId.toString();
    const freelancerId = req.user.freelancerId || userId;
    const isFreelancer = project.hiredFreelancerId && project.hiredFreelancerId.toString() === freelancerId.toString();

    if (!isClient && !isFreelancer) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You are not authorized to view messages for this project",
      });
    }

    const messages = await ChatMessage.find({ projectId }).sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      projectId,
      messages,
    });
  } catch (err) {
    console.error("Error fetching project messages:", err);
    return res.status(500).json({ success: false, message: "Failed to retrieve messages" });
  }
};

/**
 * Mark messages in a project as read by the authenticated user
 */
exports.markMessagesRead = async (req, res) => {
  try {
    const { projectId } = req.params;
    const userId = req.user.id || req.user._id;

    await ChatMessage.updateMany(
      {
        projectId,
        senderId: { $ne: userId },
        status: { $ne: "read" },
      },
      {
        $set: { status: "read" },
        $addToSet: { readBy: { userId, readAt: new Date() } },
      }
    );

    const io = getIO();
    if (io) {
      io.to(`project:${projectId}`).emit("messages:read", {
        projectId,
        readByUserId: userId,
      });
    }

    return res.status(200).json({ success: true, message: "Messages marked as read" });
  } catch (err) {
    console.error("Error marking messages read:", err);
    return res.status(500).json({ success: false, message: "Failed to update read status" });
  }
};

/**
 * Get all project conversations for the authenticated user
 */
exports.getConversations = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;

    // Find projects where user is either client or hired freelancer
    const freelancerId = req.user.freelancerId || userId;
    const projects = await ProjectModel.find({
      $or: [{ clientId: userId }, { hiredFreelancerId: freelancerId }],
    })
      .populate("clientId", "fullName companyName email profilePhoto")
      .populate("hiredFreelancerId", "displayName fullName name email profilePhoto headline");

    const conversations = await Promise.all(
      projects.map(async (p) => {
        // Last message
        const lastMsg = await ChatMessage.findOne({ projectId: p._id }).sort({ createdAt: -1 });

        // Count unread
        const unreadCount = await ChatMessage.countDocuments({
          projectId: p._id,
          senderId: { $ne: userId },
          status: { $ne: "read" },
        });

        const isClient = p.clientId && p.clientId._id && p.clientId._id.toString() === userId.toString();
        const otherParty = isClient ? p.hiredFreelancerId : p.clientId;

        const otherName = otherParty
          ? otherParty.displayName || otherParty.fullName || otherParty.name || otherParty.companyName || "Freelancer"
          : "Unassigned Freelancer";

        const otherAvatar = otherParty ? otherParty.profilePhoto || "" : "";

        return {
          id: p._id,
          projectId: p._id,
          title: p.title,
          category: p.category,
          budget: p.Budget,
          status: p.status || "Active",
          otherParty: {
            id: otherParty?._id || null,
            name: otherName,
            avatar: otherAvatar,
            role: isClient ? "Freelancer" : "Client",
          },
          lastMessage: lastMsg
            ? {
                content: lastMsg.content,
                senderName: lastMsg.senderName,
                createdAt: lastMsg.createdAt,
                status: lastMsg.status,
              }
            : null,
          unreadCount,
        };
      })
    );

    return res.status(200).json({
      success: true,
      conversations,
    });
  } catch (err) {
    console.error("Error fetching conversations:", err);
    return res.status(500).json({ success: false, message: "Failed to load conversations" });
  }
};
