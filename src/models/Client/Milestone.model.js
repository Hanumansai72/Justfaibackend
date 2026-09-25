const mongoose = require("mongoose");

const deliverableSchema = new mongoose.Schema(
  {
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
    uploadDate: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const milestoneSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: null,
    },
    amount: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "FUNDED", "SUBMITTED", "REVISION_REQUESTED", "APPROVED", "RELEASED", "completed", "in-progress", "upcoming"],
      default: "PENDING",
    },
    dueDate: {
      type: Date,
      default: null,
    },

    deliverable: {
      name: { type: String, default: "" },
      url: { type: String, default: "" },
      type: { type: String, enum: ["link", "file", "url"], default: "link" },
    },
    deliverables: [deliverableSchema],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);



module.exports = { deliverableSchema, milestoneSchema };
