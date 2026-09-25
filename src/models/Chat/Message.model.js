const mongoose = require("mongoose");

const messageAttachmentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["file", "image", "link", "archive"], default: "file" },
    name: { type: String, required: true },
    url: { type: String, required: true },
    fileSize: { type: String, default: null },
  },
  { _id: true }
);

const messageSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    senderRole: {
      type: String,
      enum: ["client", "freelancer"],
      required: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
    },
    senderAvatar: {
      type: String,
      default: "",
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    attachments: [messageAttachmentSchema],
    status: {
      type: String,
      enum: ["sent", "delivered", "read"],
      default: "sent",
    },
    readBy: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, required: true },
        readAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Indexes for fast project chat queries
messageSchema.index({ projectId: 1, createdAt: 1 });
messageSchema.index({ projectId: 1, status: 1 });

module.exports = mongoose.model("ChatMessage", messageSchema);
