const NotificationModel = require("../../models/Freelancer/Notification.model");
const FreelancerModel = require("../../models/Freelancer/Freelancer.model");

/**
 * Helper to get freelancerId from request user
 */
async function getFreelancerIdFromReq(req) {
  if (req.user?.freelancerId) {
    return req.user.freelancerId;
  }
  const userId = req.user?.id || req.user?._id;
  if (userId) {
    const freelancer = await FreelancerModel.findByUserId(userId);
    return freelancer?._id || null;
  }
  return null;
}

/**
 * Get all notifications for the authenticated freelancer
 * Supports filter ('all', 'unread', 'job', 'proposal', etc.) and pagination
 */
async function getFreelancerNotifications(req, res) {
  try {
    const freelancerId = await getFreelancerIdFromReq(req);
    if (!freelancerId) {
      return res.status(404).json({
        success: false,
        message: "Freelancer profile not found for the authenticated user",
      });
    }

    const { filter = "all", page = 1, limit = 20 } = req.query;

    const result = await NotificationModel.findByFreelancerId(freelancerId, {
      filter,
      page: parseInt(page, 10) || 1,
      limit: parseInt(limit, 10) || 20,
    });

    return res.status(200).json({
      success: true,
      message: "Notifications fetched successfully",
      notifications: result.items,
      total: result.total,
      unreadCount: result.unreadCount,
      page: result.page,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error("Error in getFreelancerNotifications:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch notifications",
    });
  }
}

/**
 * Mark a single notification as read
 */
async function markNotificationAsRead(req, res) {
  try {
    const { id } = req.params;
    const freelancerId = await getFreelancerIdFromReq(req);

    if (!freelancerId) {
      return res.status(404).json({
        success: false,
        message: "Freelancer profile not found",
      });
    }

    const notification = await NotificationModel.markAsRead(id, freelancerId);
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found or access denied",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      notification,
    });
  } catch (error) {
    console.error("Error in markNotificationAsRead:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update notification",
    });
  }
}

/**
 * Mark all notifications as read for the authenticated freelancer
 */
async function markAllNotificationsAsRead(req, res) {
  try {
    const freelancerId = await getFreelancerIdFromReq(req);
    if (!freelancerId) {
      return res.status(404).json({
        success: false,
        message: "Freelancer profile not found",
      });
    }

    const updateResult = await NotificationModel.markAllAsRead(freelancerId);

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
      modifiedCount: updateResult.modifiedCount || updateResult.nModified || 0,
    });
  } catch (error) {
    console.error("Error in markAllNotificationsAsRead:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to mark notifications as read",
    });
  }
}

/**
 * Get notification summary stats for badges/counters
 */
async function getNotificationStats(req, res) {
  try {
    const freelancerId = await getFreelancerIdFromReq(req);
    if (!freelancerId) {
      return res.status(404).json({
        success: false,
        message: "Freelancer profile not found",
      });
    }

    const stats = await NotificationModel.getStats(freelancerId);

    return res.status(200).json({
      success: true,
      message: "Notification stats fetched successfully",
      stats,
    });
  } catch (error) {
    console.error("Error in getNotificationStats:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch notification stats",
    });
  }
}

module.exports = {
  getFreelancerNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getNotificationStats,
};
