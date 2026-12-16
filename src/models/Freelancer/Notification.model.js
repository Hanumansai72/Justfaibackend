const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    recipientFreelancerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Freelancer",
      default: null,
      index: true,
    },
    recipientClientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      default: null,
      index: true,
    },
    type: {
      type: String,
      enum: ["job", "proposal", "message", "payment", "alert", "system", "milestone"],
      default: "system",
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    eventKey:{type:String,select:false},
    jobMatchKey:{type:String,select:false},
    pushLease: {type:String, select:false},
    pushState: {type: String, enum: ['pending', 'sent', 'failed'], default: 'pending', select: false},
    pushNextAt: {type: Date, default: Date.now, select: false},
    pushAttempts: {type: Number, default: 0, select: false},
    pushDelivered: {type: [String], default: [], select: false},
    unread: {
      type: Boolean,
      default: true,
      index: true,
    },
    tag: {
      type: String,
      default: null,
    },
    metadata: {
      projectId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Project",
        default: null,
      },
      applicationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ApplicationTracker",
        default: null,
      },
      milestoneId: { type: mongoose.Schema.Types.ObjectId, default: null },
      submissionId: { type: mongoose.Schema.Types.ObjectId, ref: 'FreelancerDeliverable', default: null },
      freelancerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Freelancer', default: null },
      clientId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Client",
        default: null,
      },
      budget: {
        type: Number,
        default: null,
      },
      currency: {
        type: String,
        default: "INR",
      },
      status: {
        type: String,
        default: null,
      },
      additionalData: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

notificationSchema.index({jobMatchKey:1},{unique:true,partialFilterExpression:{jobMatchKey:{$type:'string'}}});
notificationSchema.index({pushState: 1, pushNextAt: 1});
// Indexes for fast querying & sorting
notificationSchema.index({ recipientUserId: 1, createdAt: -1 });
notificationSchema.index({ recipientFreelancerId: 1, createdAt: -1 });
notificationSchema.index({ recipientFreelancerId: 1, unread: 1 });
notificationSchema.index({ recipientClientId: 1, createdAt: -1 });
notificationSchema.index({ recipientClientId: 1, unread: 1 });

notificationSchema.index({eventKey:1},{unique:true,partialFilterExpression:{eventKey:{$type:'string'}}});
const Notification = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);

class NotificationModel {
  static async create(data) {
    const notification = new Notification(data);
    await notification.save();
    // The persistent worker delivers the durable outbox; API writes do not wait on push providers.
    return notification;
  }

  static async findByFreelancerId(freelancerId, { filter = "all", page = 1, limit = 20 } = {}) {
    const query = { recipientFreelancerId: freelancerId };

    if (filter === "unread") {
      query.unread = true;
    } else if (filter && filter !== "all") {
      query.type = filter;
    }

    const skip = (Number(page) - 1) * Number(limit);

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate("metadata.projectId", "title category Budget currency")
        .populate("metadata.clientId", "fullName companyName")
        .lean(),
      Notification.countDocuments(query),
      Notification.countDocuments({ recipientFreelancerId: freelancerId, unread: true }),
    ]);

    return {
      items,
      total,
      unreadCount,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)) || 1,
    };
  }

  static async findByClientId(clientId, { filter = "all", page = 1, limit = 20 } = {}) {
    const query = {
      $or: [
        { recipientClientId: clientId },
        { recipientUserId: clientId },
      ],
    };

    if (filter === "unread") {
      query.unread = true;
    } else if (filter && filter !== "all") {
      query.type = filter;
    }

    const skip = (Number(page) - 1) * Number(limit);

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .populate("metadata.projectId", "title category Budget currency")
        .populate("metadata.freelancerId", "displayName headline profilePhoto")
        .lean(),
      Notification.countDocuments(query),
      Notification.countDocuments({
        $or: [{ recipientClientId: clientId }, { recipientUserId: clientId }],
        unread: true,
      }),
    ]);

    return {
      items,
      total,
      unreadCount,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)) || 1,
    };
  }

  static async markAsRead(notificationId, freelancerId) {
    return await Notification.findOneAndUpdate(
      { _id: notificationId, recipientFreelancerId: freelancerId },
      { $set: { unread: false } },
      { new: true }
    );
  }

  static async markAsReadForClient(notificationId, clientId) {
    return await Notification.findOneAndUpdate(
      {
        _id: notificationId,
        $or: [{ recipientClientId: clientId }, { recipientUserId: clientId }],
      },
      { $set: { unread: false } },
      { new: true }
    );
  }

  static async markAllAsRead(freelancerId) {
    return await Notification.updateMany(
      { recipientFreelancerId: freelancerId, unread: true },
      { $set: { unread: false } }
    );
  }

  static async markAllAsReadForClient(clientId) {
    return await Notification.updateMany(
      {
        $or: [{ recipientClientId: clientId }, { recipientUserId: clientId }],
        unread: true,
      },
      { $set: { unread: false } }
    );
  }

  static async getStats(freelancerId) {
    const [unreadTotal, jobCount, proposalCount, paymentCount] = await Promise.all([
      Notification.countDocuments({ recipientFreelancerId: freelancerId, unread: true }),
      Notification.countDocuments({ recipientFreelancerId: freelancerId, type: "job" }),
      Notification.countDocuments({ recipientFreelancerId: freelancerId, type: "proposal" }),
      Notification.countDocuments({ recipientFreelancerId: freelancerId, type: "payment" }),
    ]);

    return {
      unreadTotal,
      jobCount,
      proposalCount,
      paymentCount,
    };
  }

  static async getClientStats(clientId) {
    const baseQuery = { $or: [{ recipientClientId: clientId }, { recipientUserId: clientId }] };
    const [unreadTotal, proposalCount, milestoneCount, messageCount] = await Promise.all([
      Notification.countDocuments({ ...baseQuery, unread: true }),
      Notification.countDocuments({ ...baseQuery, type: "proposal" }),
      Notification.countDocuments({ ...baseQuery, type: "milestone" }),
      Notification.countDocuments({ ...baseQuery, type: "message" }),
    ]);

    return {
      unreadTotal,
      proposalCount,
      milestoneCount,
      messageCount,
    };
  }
}

NotificationModel.Schema = Notification;
module.exports = NotificationModel;
