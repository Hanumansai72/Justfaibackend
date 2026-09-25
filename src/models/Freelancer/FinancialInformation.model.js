const FreelancerModel = require("./Freelancer.model");

class FinancialInformationModel {
  /**
   * Upsert Financial Information for a Freelancer
   */
  static async upsert(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    if (data.bankName !== undefined) updateObj["financial.bankName"] = data.bankName;
    if (data.accountHolder !== undefined) updateObj["financial.accountHolder"] = data.accountHolder;
    if (data.accountNumber !== undefined) updateObj["financial.accountNumber"] = data.accountNumber;
    if (data.ifsc !== undefined) updateObj["financial.ifsc"] = data.ifsc;
    if (data.upi !== undefined) updateObj["financial.upi"] = data.upi;
    if (data.paypal !== undefined) updateObj["financial.paypal"] = data.paypal;
    if (data.taxNumber !== undefined) updateObj["financial.taxNumber"] = data.taxNumber;

    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Get financial details by freelancerId
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("financial").exec();
    return doc?.financial || null;
  }
}

module.exports = FinancialInformationModel;
