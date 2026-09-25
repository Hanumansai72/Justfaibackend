const FreelancerModel = require("./Freelancer.model");

class LanguageModel {
  /**
   * Add a language to freelancer profile
   */
  static async addLanguage(freelancerId, { language, proficiency }) {
    const Freelancer = FreelancerModel.Schema;
    const langItem = { language, proficiency };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { languages: langItem } },
      { new: true }
    ).exec();

    return doc?.languages[doc.languages.length - 1];
  }

  /**
   * Get all languages for freelancer
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("languages").exec();
    return doc?.languages || [];
  }

  /**
   * Remove a language
   */
  static async delete(id) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "languages._id": id },
      { $pull: { languages: { _id: id } } },
      { new: true }
    ).exec();
  }
}

module.exports = LanguageModel;
