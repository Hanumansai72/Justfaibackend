const mongoose = require("mongoose");

const deliverableItemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["link", "file"], default: "link" },
    name: { type: String, required: true },
    url: { type: String, required: true },
    fileSize: { type: String, default: null },
    category: { type: String, default: 'miscellaneous' },
  },
  { _id: true }
);

const documentSchema = new mongoose.Schema({
 name:{type:String,required:true,maxlength:160}, type:{type:String,default:'file'},
 publicId:{type:String,required:true,select:false}, bytes:{type:Number,required:true}, mime:{type:String,required:true}
});
const milestoneItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    amount: { type: Number, required: true },
    dueDate: { type: Date, default: null },
    durationDays: { type: Number, default: null },
    deadlineStartedAt: { type: Date, default: null },
    changeRequests: [{
      title: { type: String, maxlength: 160 }, reason: { type: String, maxlength: 3000 },
      proposedChange: { type: String, maxlength: 10000 }, impact: { type: String, maxlength: 3000 },
      requestKey: { type: String, maxlength: 100 }, requestedBy: mongoose.Schema.Types.ObjectId,
      requestedRole: { type: String, enum: ['CLIENT','FREELANCER'] }, requestedAt: Date,
      status: { type: String, enum: ['PENDING','APPROVED','REJECTED'], default: 'PENDING' },
      reviewedBy: mongoose.Schema.Types.ObjectId, reviewedAt: Date, reviewComment: { type: String, maxlength: 3000 },
    }],
    deadlineExtensions: [{
      reason: { type: String, maxlength: 3000 }, requestKey: { type: String, maxlength: 100 }, requestedDueDate: Date,
      previousDueDate: Date, requestedAt: Date, requestedBy: mongoose.Schema.Types.ObjectId,
      status: { type: String, enum: ['PENDING','APPROVED','REJECTED'], default: 'PENDING' },
      reviewedAt: Date, reviewedBy: mongoose.Schema.Types.ObjectId, reviewComment: { type: String, maxlength: 3000 },
    }],
    status: {
      type: String,
      enum: ["PENDING", "FUNDED", "SUBMITTED", "REVISION_REQUESTED", "APPROVED", "RELEASED", "CANCELLED", "completed", "in-progress", "upcoming"],
      default: "PENDING",
    },
    // Milestone-specific deliverable (File or URL)
    deliverable: {
      type: { type: String, enum: ["link", "file", "url"], default: "link" },
      name: { type: String, default: "" },
      url: { type: String, default: "" },
    },
    deliverables: [deliverableItemSchema],
    startedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    revisionFeedback: { type: String, default: '' },
    revisionRequestedAt: { type: Date, default: null },
    submissionVersion: { type: Number, default: 0 },
    activity: [{ action: String, actorId: mongoose.Schema.Types.ObjectId, actorRole: String, at: Date, submissionId: mongoose.Schema.Types.ObjectId }],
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
    deletedAt: { type: Date, default: null },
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
    durationMonths: { type:Number, min:1, max:36, default:1 },
    skills: {
      type: [String],
      default: [],
    },
    skillRequirements: [{ name:String, level:String, experience:String,priority:{type:String,enum:['required','preferred'],default:'required'} }],
    deliveryRequirements: {mode:{type:String,enum:['any','files','links','files_and_links'],default:'any'},fileTypes:[{type:String,enum:require('../../services/deliverableRequirements.service').FILE_TYPES}],instructions:{type:String,maxlength:3000,default:''}},
    creationRequestKey: { type:String, select:false },
    creationRequestHash: { type:String, select:false },
    jobMatchState: { type:String, enum:['none','pending','complete'], default:'none', select:false },
    jobMatchCursor: { type:mongoose.Schema.Types.ObjectId, default:null, select:false },
    jobMatchLeaseUntil: { type:Date, default:()=>new Date(0), select:false },
    jobMatchLease: { type:String, select:false },
    currency: {
      type: String,
      default: "INR",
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
    targetDays: {type:Number,default:null,min:1,max:1080},
    projectBrief: {type:new mongoose.Schema({projectType:String,business:String,goal:String,features:[String],technologyPreference:{type:String,enum:['none','specific']}},{_id:false}),default:null},
    pdrDocument: {type:documentSchema,default:null},
    referenceFiles: [documentSchema],
    pdrUrl: { type: String, default: "", maxlength: 2048 },
    roadmapUrl: {
      type: String,
      default: "",
    },
    milestones: [milestoneItemSchema],
    status: {
      type: String,
      enum: ["DRAFT", "OPEN", "HIRED", "IN_PROGRESS", "COMPLETED", "CLOSED", "CANCELLED", "DISPUTED", "Active", "Awaiting Review", "Paused", "Archived"],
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
    workflowVersion: {type:Number,default:0,min:0},
    financePolicyVersion: {type:String,default:null},
    resumeStatus: String,
    closedAt: Date,
    cancelledAt: Date,
    cancellation: {status:{type:String,enum:['PENDING','ACCEPTED','DECLINED']},requestedBy:mongoose.Schema.Types.ObjectId,requestedAt:Date,reviewedBy:mongoose.Schema.Types.ObjectId,reviewedAt:Date,reason:{type:String,maxlength:3000}},
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Deleted projects are unavailable to normal reads/writes, including job discovery.
// Recovery queries explicitly request deletedAt; internal creation replay keeps its key lookup.
projectSchema.pre(/^find/, async function hideDeletedProjects() {
  const query = this.getFilter();
  if (!Object.prototype.hasOwnProperty.call(query, 'deletedAt') && !Object.prototype.hasOwnProperty.call(query, 'creationRequestKey')) this.where({ deletedAt: null });
});
projectSchema.index({clientId:1, creationRequestKey:1}, { unique:true, partialFilterExpression:{creationRequestKey:{$type:'string'}} });
projectSchema.index({ hiredFreelancerId: 1, deletedAt: 1, status: 1, updatedAt: -1 });
projectSchema.index({jobMatchState:1,jobMatchLeaseUntil:1,createdAt:1});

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
