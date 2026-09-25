const FreelancerModel = require("./Freelancer.model");

class ResumeModel {
  /**
   * Upsert Resume for a Freelancer
   */
  static async upsert(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      {
        $set: {
          resume: {
            fileUrl: data.fileUrl,
            parsedData: data.parsedData || null,
            score: data.score ? parseFloat(data.score) : null,
          },
        },
      },
      { new: true }
    ).exec();
  }

  /**
   * Get resume by FreelancerId
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("resume").exec();
    return doc?.resume || null;
  }

  /**
   * Delete resume
   */
  static async delete(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $unset: { resume: 1 } },
      { new: true }
    ).exec();
  }
}

module.exports = ResumeModel;
