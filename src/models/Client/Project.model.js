const mongoose = require("mongoose");

const deliverableItemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["link", "file"], default: "link" },
    name: { type: String, required: true },
    url: { type: String, required: true },
    fileSize: { type: String, default: null },
  },
  { _id: true }
);

const milestoneItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    amount: { type: Number, required: true },
    dueDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["PENDING", "FUNDED", "SUBMITTED", "REVISION_REQUESTED", "APPROVED", "RELEASED", "completed", "in-progress", "upcoming"],
      default: "PENDING",
    },
    // Milestone-specific deliverable (File or URL)
    deliverable: {
      type: { type: String, enum: ["link", "file", "url"], default: "link" },
      name: { type: String, default: "" },
      url: { type: String, default: "" },
    },
    deliverables: [deliverableItemSchema],
  },
  { _id: true, timestamps: true }
);

const projectSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: true,
    },
    hiredFreelancerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Freelancer",
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      default: "Web Development",
    },
    description: {
      type: String,
      required: true,
    },
    skills: {
      type: [String],
      default: [],
    },
    currency: {
      type: String,
      default: "USD",
    },
    Budget: {
      type: Number,
      required: true,
    },
    Negotable: {
      type: Boolean,
      default: true,
    },
    pricingType: {
      type: String,
      default: "milestone",
    },
    termsType: {
      type: String,
      enum: ["COMPANY_DEFINED", "CLIENT_DEFINED"],
      default: "COMPANY_DEFINED",
    },
    customTerms: {
      type: String,
      default: "",
    },
    deliverables: [deliverableItemSchema],
    // Miscellaneous files & project roadmap attachments
    miscellaneousFiles: [deliverableItemSchema],
    roadmapUrl: {
      type: String,
      default: "",
    },
    milestones: [milestoneItemSchema],
    status: {
      type: String,
      enum: ["DRAFT", "OPEN", "HIRED", "IN_PROGRESS", "COMPLETED", "DISPUTED", "Active", "Awaiting Review", "Paused", "Archived"],
      default: "Active",
    },
    escrowLocked: {
      type: Number,
      default: 0,
    },
    escrowReleased: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

projectSchema.virtual("client", {
  ref: "Client",
  localField: "clientId",
  foreignField: "_id",
  justOne: true,
});

projectSchema.virtual("hiredFreelancer", {
  ref: "Freelancer",
  localField: "hiredFreelancerId",
  foreignField: "_id",
  justOne: true,
});

const Project = mongoose.models.Project || mongoose.model("Project", projectSchema);

module.exports = Project;
