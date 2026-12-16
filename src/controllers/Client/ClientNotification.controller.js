const NotificationModel = require("../../models/Freelancer/Notification.model");
const Client = require("../../models/Client/Client.model");
const { getCache, setCache, delPattern } = require("../../config/redis");

/**
 * Get Client Notifications with Redis caching
 */
async function getClientNotifications(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    // Resolve client
    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }
    const clientId = client ? client._id : userId;

    const filter = ['all','unread','job','proposal','message','payment','alert','system','milestone'].includes(req.query.filter) ? req.query.filter : 'all';
    const page = Math.max(1,Math.min(10000,parseInt(req.query.page,10) || 1));
    const limit = Math.max(1,Math.min(50,parseInt(req.query.limit,10) || 20));
    const cacheKey = `notifications:client:${clientId}:${filter}:${page}:${limit}`;

    // Redis cache lookup
    const cached = await getCache(cacheKey);
    if (cached) {
      return res.status(200).json({ success: true, fromCache: true, ...cached });
    }

    const data = await NotificationModel.findByClientId(clientId, {
      filter,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
    });

    // Cache for 60 seconds
    await setCache(cacheKey, data, 60);

    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    console.error("GET CLIENT NOTIFICATIONS ERROR:", err);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please retry." });
  }
}

/**
 * Mark a single notification as read
 */
async function markNotificationAsRead(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;
    const { id } = req.params;

    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }
    const clientId = client ? client._id : userId;

    const updated = await NotificationModel.markAsReadForClient(id, clientId);

    // Targeted cache invalidation
    await delPattern(`notifications:client:${clientId}*`);

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      notification: updated,
    });
  } catch (err) {
    console.error("MARK READ ERROR:", err);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please retry." });
  }
}

/**
 * Mark all notifications as read for client
 */
async function markAllNotificationsAsRead(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;

    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }
    const clientId = client ? client._id : userId;

    await NotificationModel.markAllAsReadForClient(clientId);

    // Invalidate client notifications cache
    await delPattern(`notifications:client:${clientId}*`);

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
    });
  } catch (err) {
    console.error("MARK ALL READ ERROR:", err);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please retry." });
  }
}

/**
 * Get notification statistics for client
 */
async function getClientNotificationStats(req, res) {
  try {
    const userId = req.user?.id || req.user?._id;

    let client = await Client.findById(userId);
    if (!client && req.user?.email) {
      client = await Client.findOne({ email: req.user.email });
    }
    const clientId = client ? client._id : userId;

    const stats = await NotificationModel.getClientStats(clientId);
    return res.status(200).json({ success: true, stats });
  } catch (err) {
    console.error("GET CLIENT NOTIFICATION STATS ERROR:", err);
    return res.status(500).json({ success: false, message: "Unable to process this request. Please retry." });
  }
}

module.exports = {
  getClientNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getClientNotificationStats,
};
