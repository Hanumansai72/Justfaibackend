const mongoose = require("mongoose");
const {
  FreelancerModel,
  EducationModel,
  ExperienceModel,
  LanguageModel,
  ResumeModel,
  SkillModel,
  PortfolioModel,
  VerificationModel,
  ServiceModel,
  ReviewModel,
  FinancialInformationModel,
} = require("../../models");

/**
 * Helper to resolve freelancer by MongoDB ID or slug/name
 */
async function resolveFreelancerDoc(freelancerId) {
  const Freelancer = FreelancerModel.Schema || FreelancerModel;
  let freelancer = null;

  if (mongoose.Types.ObjectId.isValid(freelancerId)) {
    freelancer = await Freelancer.findById(freelancerId).populate(
      "userId",
      "email phone role status"
    );
    if (!freelancer) {
      freelancer = await Freelancer.findOne({ userId: freelancerId }).populate(
        "userId",
        "email phone role status"
      );
    }
  } else {
    const cleanName = freelancerId.replace(/-/g, " ");
    freelancer = await Freelancer.findOne({
      $or: [
        { displayName: new RegExp(`^${cleanName}$`, "i") },
        { displayName: new RegExp(cleanName, "i") },
      ],
    }).populate("userId", "email phone role status");
  }

  return freelancer;
}

/**
 * Find all freelancers with search & filtering
 */
async function find_all_freelancers(req, res) {
  try {
    const Freelancer = FreelancerModel.Schema || FreelancerModel;
    const { search, country, availability, minRate, maxRate, skill } = req.query;

    const query = {};

    if (country) {
      query.country = new RegExp(country, "i");
    }

    if (availability) {
      query.availability = availability;
    }

    if (minRate || maxRate) {
      query.hourlyRate = {};
      if (minRate) query.hourlyRate.$gte = parseFloat(minRate);
      if (maxRate) query.hourlyRate.$lte = parseFloat(maxRate);
    }

    if (skill && skill.trim()) {
      query["skills.name"] = new RegExp(skill.trim(), "i");
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), "i");
      query.$or = [
        { displayName: searchRegex },
        { headline: searchRegex },
        { bio: searchRegex },
        { "skills.name": searchRegex },
        { country: searchRegex },
      ];
    }

    const freelancers = await Freelancer.find(query)
      .populate("userId", "email phone role status")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: freelancers.length,
      freelancers: freelancers || [],
    });
  } catch (err) {
    console.error("FIND ALL FREELANCERS ERROR:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to fetch freelancers",
    });
  }
}

/**
 * Find comprehensive Freelancer details by ID with all models included
 */
async function find_freelancer_by_id(req, res) {
  try {
    const { freelancerId } = req.params;
    if (!freelancerId) {
      return res.status(400).json({
        success: false,
        message: "Freelancer ID is required",
      });
    }

    const freelancer = await resolveFreelancerDoc(freelancerId);

    if (!freelancer) {
      return res.status(404).json({
        success: false,
        message: "Freelancer not found",
      });
    }

    return res.status(200).json({
      success: true,
      freelancer,
      educations: freelancer.educations || [],
      experiences: freelancer.experiences || [],
      skills: freelancer.skills || [],
      portfolio: freelancer.portfolio || [],
      languages: freelancer.languages || [],
      resume: freelancer.resume || null,
      reviews: freelancer.reviews || [],
      services: freelancer.services || [],
      verification: freelancer.verification || {},
      financial: freelancer.financial || {},
    });
  } catch (err) {
    console.error("FIND FREELANCER BY ID ERROR:", err);
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to fetch freelancer details",
    });
  }
}

/**
 * Get Freelancer Educations
 */
async function find_freelancer_educations(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const educations = await EducationModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, educations });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Experiences
 */
async function find_freelancer_experiences(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const experiences = await ExperienceModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, experiences });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Skills
 */
async function find_freelancer_skills(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const skills = await SkillModel.getFreelancerSkills(freelancer._id);
    return res.status(200).json({ success: true, skills });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Portfolio
 */
async function find_freelancer_portfolio(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const portfolio = await PortfolioModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, portfolio });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Languages
 */
async function find_freelancer_languages(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const languages = await LanguageModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, languages });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Resume
 */
async function find_freelancer_resume(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const resume = await ResumeModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, resume });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Reviews
 */
async function find_freelancer_reviews(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const reviews = await ReviewModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, reviews });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Services
 */
async function find_freelancer_services(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const services = await ServiceModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, services });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Get Freelancer Verification
 */
async function find_freelancer_verification(req, res) {
  try {
    const { freelancerId } = req.params;
    const freelancer = await resolveFreelancerDoc(freelancerId);
    if (!freelancer) {
      return res.status(404).json({ success: false, message: "Freelancer not found" });
    }
    const verification = await VerificationModel.getByFreelancerId(freelancer._id);
    return res.status(200).json({ success: true, verification });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = {
  find_all_freelancers,
  find_freelancer_by_id,
  find_freelancer_educations,
  find_freelancer_experiences,
  find_freelancer_skills,
  find_freelancer_portfolio,
  find_freelancer_languages,
  find_freelancer_resume,
  find_freelancer_reviews,
  find_freelancer_services,
  find_freelancer_verification,
};
