const mongoose = require("mongoose");

const messageAttachmentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["file", "image", "link", "archive"], default: "file" },
    name: { type: String, required: true },
    url: { type: String },
    publicId: { type: String },
    bytes: { type: Number },
    mime: { type: String },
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
      default: "",
      trim: true,
      maxlength: 5000,
    },
    requestKey: { type: String, select: false },
    requestHash: { type: String, select: false },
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

messageSchema.index({projectId:1,senderId:1,requestKey:1},{unique:true,partialFilterExpression:{requestKey:{$type:"string"}}});
messageSchema.index({projectId:1,_id:-1});
// Indexes for fast project chat queries
messageSchema.index({ projectId: 1, createdAt: 1 });
messageSchema.index({ projectId: 1, status: 1 });

module.exports = mongoose.model("ChatMessage", messageSchema);
