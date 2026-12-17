const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    tokenVersion: { type: Number, default: 0 },
    dateOfBirth: { type: String, default: null },
    googleId: { type: String, default: null },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ["CLIENT", "FREELANCER", "ADMIN", "DISPUTE_RESOLVER"],
      default: "FREELANCER",
    },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE", "SUSPENDED", "PENDING"],
      default: "PENDING",
    },
    adminUsername: { type: String, trim: true, lowercase: true },
    developmentAdmin: { type: Boolean, default: false },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    phoneVerified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);
userSchema.index({ adminUsername: 1 }, { unique: true, sparse: true });
userSchema.index({ role: 1, status: 1, createdAt: -1 });

// Virtuals for relations
userSchema.virtual("client", {
  ref: "Client",
  localField: "_id",
  foreignField: "userId",
  justOne: true,
});

userSchema.virtual("freelancer", {
  ref: "Freelancer",
  localField: "_id",
  foreignField: "userId",
  justOne: true,
});

const User = mongoose.model("User", userSchema);

class UserModel {
  /**
   * Create a new User
   */
  static async create(data, options) {
    const user = new User({
      email: data.email,
      ...(data.phone ? { phone: data.phone } : {}),
      dateOfBirth: data.dateOfBirth || null,
      googleId: data.googleId || null,
      passwordHash: data.passwordHash,
      role: data.role || "FREELANCER",
      status: data.status || "PENDING",
      emailVerified: data.emailVerified || false,
      phoneVerified: data.phoneVerified || false,
    });
    return await user.save(options);
  }

  /**
   * Find user by ID
   */
  static async findById(id, includeProfile = false) {
    if (!id) return null;
    let query = User.findById(id);
    if (includeProfile) {
      query = query.populate("freelancer").populate("client");
    }
    return await query.exec();
  }

  /**
   * Find user by Email
   */
  static async findByEmail(email) {
    if (!email) return null;
    return await User.findOne({ email: email.trim().toLowerCase() })
      .populate("freelancer")
      .populate("client")
      .exec();
  }

  /**
   * Find user by Phone
   */
  static async findByPhone(phone) {
    if (!phone) return null;
    return await User.findOne({ phone }).exec();
  }

  /**
   * Update user details
   */
  static async update(id, updateData) {
    return await User.findByIdAndUpdate(id, { $set: updateData }, { new: true }).exec();
  }

  /**
   * Update User verification status
   */
  static async updateVerification(id, { emailVerified, phoneVerified }) {
    const data = {};
    if (emailVerified !== undefined) data.emailVerified = emailVerified;
    if (phoneVerified !== undefined) data.phoneVerified = phoneVerified;

    return await User.findByIdAndUpdate(id, { $set: data }, { new: true }).exec();
  }

  /**
   * Delete User
   */
  static async delete(id) {
    return await User.findByIdAndDelete(id).exec();
  }
}

UserModel.Schema = User;
module.exports = UserModel;
