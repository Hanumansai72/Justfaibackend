const FreelancerModel = require("./Freelancer.model");

class VerificationModel {
  /**
   * Upsert verification status for a Freelancer
   */
  static async upsert(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    if (data.identityVerified !== undefined) updateObj["verification.identityVerified"] = data.identityVerified;
    if (data.emailVerified !== undefined) updateObj["verification.emailVerified"] = data.emailVerified;
    if (data.phoneVerified !== undefined) updateObj["verification.phoneVerified"] = data.phoneVerified;
    if (data.bankVerified !== undefined) updateObj["verification.bankVerified"] = data.bankVerified;

    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Get verification data for a freelancer
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("verification").exec();
    return doc?.verification || null;
  }
}

module.exports = VerificationModel;
