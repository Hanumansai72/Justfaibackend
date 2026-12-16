const mongoose = require("mongoose");

const freelancer_deliverableschema = new mongoose.Schema(
  {
    Project_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    freelancerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Freelancer",
      required: false,
      default: null,
    },
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: false,
      default: null,
    },
    MilestoneId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Milestone",
      required: false,
      default: null,
    },
    status: {
      type: String,
      enum: [
        "IN_REVIEW",
        "FUNDED",
        "DRAFT", "SUBMITTED",
        "REVISION_REQUESTED",
        "APPROVED",
        "RELEASED",
        "completed",
      ],
      default: "SUBMITTED",
    },
    name: {
      type: String,
      default: "",
    },
    fileUrl: {
      type: String,
      default: "",
    },
    url: {
      type: String,
      default: "",
    },
    type: {
      type: String,
      enum: ["link", "file", "url"],
      default: "link",
    },
    notes: {
      type: String,
      default: "",
    },
    version: { type: Number, default: 1 },
    requestKey: { type: String },
    requestHash: { type: String },
    assets: [{ type: { type: String, enum: ['file', 'link'] }, name: String, url: String, publicId: { type: String, select: false }, mime: String, bytes: Number }],
    reviewFeedback: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', default: null },
    uploadDate: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);
freelancer_deliverableschema.index({ Project_id: 1, MilestoneId: 1, version: -1 });
freelancer_deliverableschema.index({ Project_id: 1, MilestoneId: 1, uploadDate: -1, _id: -1 });
freelancer_deliverableschema.index({ Project_id: 1, MilestoneId: 1, requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } });

const FreelancerDeliverable =
  mongoose.models.FreelancerDeliverable ||
  mongoose.model("FreelancerDeliverable", freelancer_deliverableschema);

module.exports = FreelancerDeliverable;
module.exports.FreelancerDeliverable = FreelancerDeliverable;
module.exports.freelancer_deliverableschema = freelancer_deliverableschema;
