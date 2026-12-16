const mongoose = require("mongoose");

const ClientSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
    },
    tokenVersion: { type: Number, default: 0 },
    dateOfBirth: { type: String, default: null },
    googleId: { type: String, default: null },
    phonenumber: {
      type: String,
      required: false,
      default: "",
      trim: true,
    },
    role: {
      type: String,
      default: "CLIENT",
      required: true,
    },
    status: {
      type: String,
      default: "ACTIVE",
      required: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    companyName: {
      type: String,
      default: null,
      trim: true,
    },
    website: {
      type: String,
      default: null,
      trim: true,
    },
    industry: {
      type: String,
      default: null,
      trim: true,
    },
  },
  { timestamps: true }
);

// Statics for helper queries
ClientSchema.statics.findByUserId = function (userId) {
  if (!userId) return null;
  return this.findById(userId);
};

ClientSchema.statics.findByEmail = function (email) {
  if (!email) return null;
  return this.findOne({ email: email.trim().toLowerCase() });
};

const Client = mongoose.models.Client || mongoose.model("Client", ClientSchema);

Client.findByUserId = function (userId) {
  if (!userId) return null;
  return this.findById(userId);
};

Client.findByEmail = function (email) {
  if (!email) return null;
  return this.findOne({ email: email.trim().toLowerCase() });
};

module.exports = Client;
