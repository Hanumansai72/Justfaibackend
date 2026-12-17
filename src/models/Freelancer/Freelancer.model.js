const mongoose = require("mongoose");

const freelancerSkillSchema = new mongoose.Schema(
  {
    skillId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Skill",
    },
    name: String,
    years: {
      type: Number,
      default: 0,
    },
    level: {
      type: String,
      enum: ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"],
      default: "INTERMEDIATE",
    },
    verified: {
      type: Boolean,
      default: false,
    },
  },
  { _id: true }
);

const portfolioMediaSchema = new mongoose.Schema(
  {
    url: String,
    type: { type: String, default: "image" },
  },
  { _id: true }
);

const portfolioSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: String,
    projectUrl: String,
    githubUrl: String,
    completionDate: Date,
    media: [portfolioMediaSchema],
    tags: [String],
  },
  { _id: true, timestamps: true }
);

const experienceSchema = new mongoose.Schema(
  {
    company: { type: String, required: true },
    role: { type: String, required: true },
    employment: String,
    startDate: Date,
    endDate: Date,
    current: { type: Boolean, default: false },
    description: String,
  },
  { _id: true }
);

const educationSchema = new mongoose.Schema(
  {
    institution: { type: String, required: true },
    degree: String,
    fieldOfStudy: String,
    startDate: Date,
    endDate: Date,
  },
  { _id: true }
);

const languageSchema = new mongoose.Schema(
  {
    language: String,
    proficiency: String,
  },
  { _id: true }
);

const reviewSchema = new mongoose.Schema(
  {
    projectId: {type:mongoose.Schema.Types.ObjectId,ref:"Project"},
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: "Client" },
    rating: { type: Number, required: true },
    communication: Number,
    quality: Number,
    deadline: Number,
    comment: String,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const serviceSchema = new mongoose.Schema(
  {
    title: String,
    description: String,
    startingPrice: Number,
    deliveryDays: Number,
    revisions: Number,
  },
  { _id: true }
);

const verificationSchema = new mongoose.Schema(
  {
    identityVerified: { type: Boolean, default: false },
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    bankVerified: { type: Boolean, default: false },
  },
  { _id: false }
);

const financialInformationSchema = new mongoose.Schema(
  {
    bankName: String,
    accountHolder: String,
    accountNumber: String,
    ifsc: String,
    upi: String,
    paypal: String,
    taxNumber: String,
  },
  { _id: false }
);

const freelancerSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    headline: {
      type: String,
      required: true,
      trim: true,
    },
    bio: {
      type: String,
      default: null,
    },
    profilePhoto: {
      type: String,
      default: null,
    },
    coverPhoto: {
      type: String,
      default: null,
    },
    country: {
      type: String,
      default: "Unknown",
    },
    state: {
      type: String,
      default: null,
    },
    city: {
      type: String,
      default: null,
    },
    timezone: {
      type: String,
      default: null,
    },
    preferredLanguage: {
      type: String,
      default: "English",
    },
    experienceYears: {
      type: Number,
      default: 0,
    },
    hourlyRate: {
      type: Number,
      default: 0,
    },
    minimumBudget: {
      type: Number,
      default: null,
    },
    maximumBudget: {
      type: Number,
      default: null,
    },
    currency: {
      type: String,
      default: "INR",
    },
    availability: {
      type: String,
      enum: ["AVAILABLE", "BUSY", "VACATION"],
      default: "AVAILABLE",
    },
    employmentType: {
      type: String,
      enum: ["FULL_TIME", "PART_TIME", "FREELANCER", "CONTRACT"],
      default: "FREELANCER",
    },
    onboardingCompletedAt: { type: Date, default: null },
    profileCompletion: {
      type: Number,
      default: 0,
    },
    profileStrength: {
      type: Number,
      default: 0,
    },
    aiMatchScore: {
      type: Number,
      default: null,
    },
    trustScore: {
      type: Number,
      default: null,
    },
    skills: [freelancerSkillSchema],
    portfolio: [portfolioSchema],
    experiences: [experienceSchema],
    educations: [educationSchema],
    languages: [languageSchema],
    reviews: [reviewSchema],
    services: [serviceSchema],
    verification: verificationSchema,
    financial: financialInformationSchema,
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

freelancerSchema.virtual("user", {
  ref: "User",
  localField: "userId",
  foreignField: "_id",
  justOne: true,
});

const Freelancer = mongoose.model("Freelancer", freelancerSchema);

class FreelancerModel {
  /**
   * Create Freelancer profile
   */
  static async create(data, options) {
    const freelancer = new Freelancer({
      userId: data.userId,
      displayName: data.displayName,
      headline: data.headline,
      bio: data.bio || null,
      profilePhoto: data.profilePhoto || null,
      coverPhoto: data.coverPhoto || null,
      country: data.country || "Unknown",
      state: data.state || null,
      city: data.city || null,
      timezone: data.timezone || null,
      preferredLanguage: data.preferredLanguage || "English",
      experienceYears: Number(data.experienceYears) || 0,
      hourlyRate: data.hourlyRate ? parseFloat(data.hourlyRate) : 0,
      minimumBudget: data.minimumBudget ? parseFloat(data.minimumBudget) : null,
      maximumBudget: data.maximumBudget ? parseFloat(data.maximumBudget) : null,
      currency: data.currency || "INR",
      availability: data.availability || "AVAILABLE",
      employmentType: data.employmentType || "FREELANCER",
      onboardingCompletedAt: data.onboardingCompletedAt || null,
      skills: data.skills || [],
      portfolio: data.portfolio || [],
      profileCompletion: data.profileCompletion || 0,
      profileStrength: data.profileStrength || 0,
    });
    return await freelancer.save(options);
  }

  /**
   * Find Freelancer profile by userId
   */
  static async findByUserId(userId) {
    if (!userId) return null;
    return await Freelancer.findOne({ userId })
      .populate("user", "email phone dateOfBirth role status emailVerified phoneVerified")
      .exec();
  }

  /**
   * Find Freelancer by profile ID
   */
  static async findById(id) {
    if (!id) return null;
    return await Freelancer.findById(id)
      .populate("user", "email phone role status")
      .exec();
  }

  /**
   * Get full profile by userId
   */
  static async getFullProfileByUserId(userId) {
    if (!userId) return null;
    return await Freelancer.findOne({ userId })
      .populate("user", "email phone dateOfBirth role status emailVerified phoneVerified")
      .exec();
  }

  /**
   * Update Freelancer profile
   */
  static async update(id, updateData) {
    return await Freelancer.findByIdAndUpdate(id, { $set: updateData }, { new: true, runValidators: true }).exec();
  }

  /**
   * Update Freelancer profile by UserId
   */
  static async updateByUserId(userId, updateData) {
    return await Freelancer.findOneAndUpdate({ userId }, { $set: updateData }, { new: true, runValidators: true }).exec();
  }

  /**
   * Search / Filter Freelancers with pagination
   */
  static async search(filters = {}) {
    const {
      country,
      availability,
      employmentType,
      minHourlyRate,
      maxHourlyRate,
      minExperience,
      page = 1,
      limit = 10,
    } = filters;

    const query = {};

    if (country) query.country = country;
    if (availability) query.availability = availability;
    if (employmentType) query.employmentType = employmentType;
    if (minExperience) query.experienceYears = { $gte: Number(minExperience) };
    if (minHourlyRate || maxHourlyRate) {
      query.hourlyRate = {};
      if (minHourlyRate) query.hourlyRate.$gte = parseFloat(minHourlyRate);
      if (maxHourlyRate) query.hourlyRate.$lte = parseFloat(maxHourlyRate);
    }

    const total = await Freelancer.countDocuments(query);
    const freelancers = await Freelancer.find(query)
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit))
      .sort({ createdAt: -1 })
      .exec();

    return {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      data: freelancers,
    };
  }

  /**
   * Delete Freelancer profile
   */
  static async delete(id) {
    return await Freelancer.findByIdAndDelete(id).exec();
  }
}

FreelancerModel.Schema = Freelancer;
module.exports = FreelancerModel;
