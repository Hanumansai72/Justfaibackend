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
            default: "USD"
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

const ApplicationTracker = mongoose.model("ApplicationTracker", ApplicationTrackerSchema);

module.exports = ApplicationTracker;
