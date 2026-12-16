const mongoose = require("mongoose");

const ApplicationTrackerSchema = new mongoose.Schema(
    {
        projectId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Project",
            required: true
        },
        freelancerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Freelancer",
            required: false,
            default: null
        },
        clientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Client",
            required: false,
            default: null
        },
        coverletter: {
            type: String,
            required: true
        },
        bidamount: {
            type: Number,
            required: true
        },
        currency: {
            type: String,
            enum: ["USD", "INR"],
            default: "INR"
        },
        duration: {
            type: String,
            required: true
        },
        startDate: {
            type: String,
            default: ""
        },
        weeklyHours: {
            type: String,
            default: "40 hrs / week"
        },
        timezone: {
            type: String,
            default: "PST (Pacific Standard Time)"
        },
        status: {
            type: String,
            enum: ["APPLIED", "VIEWED", "SHORTLISTED", "ACCEPTED", "REJECTED", "WITHDRAWN"],
            default: "APPLIED"
        },
        viewedAt: { type: Date, default: null },
        acceptedAt: { type: Date, default: null },
        rejectedAt: { type: Date, default: null },
        withdrawnAt: { type: Date, default: null },
        signedAt: { type: Date, default: null },
        clientSignedAt: { type: Date, default: null },
        agreementCompletedAt: { type: Date, default: null },
        agreementSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
        agreementText: { type: String, default: '' },
        termsAgreed: {
            type: Boolean,
            default: false
        },
        signedByFreelancer: {
            type: Boolean,
            default: false
        },
        freelancerSignature: {
            type: String,
            default: ""
        },
        clientSignature: {
            type: String,
            default: ""
        }
    },
    {
        timestamps: true
    }
);

ApplicationTrackerSchema.index({ projectId: 1, status: 1, freelancerId: 1 });
const ApplicationTracker = mongoose.model("ApplicationTracker", ApplicationTrackerSchema);

module.exports = ApplicationTracker;
