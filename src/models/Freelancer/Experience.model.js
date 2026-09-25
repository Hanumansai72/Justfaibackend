const FreelancerModel = require("./Freelancer.model");

class ExperienceModel {
  /**
   * Add Work Experience for a Freelancer
   */
  static async create(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const expItem = {
      company: data.company,
      role: data.role,
      employment: data.employment || "FULL_TIME",
      startDate: data.startDate ? new Date(data.startDate) : new Date(),
      endDate: data.endDate ? new Date(data.endDate) : null,
      current: data.current || false,
      description: data.description || null,
    };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { experiences: expItem } },
      { new: true }
    ).exec();

    return doc?.experiences[doc.experiences.length - 1];
  }

  /**
   * Get all experiences for a freelancer
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("experiences").exec();
    return doc?.experiences || [];
  }

  /**
   * Update experience item
   */
  static async update(id, updateData) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    for (const [key, value] of Object.entries(updateData)) {
      if (key === "startDate" || key === "endDate") {
        updateObj[`experiences.$.${key}`] = value ? new Date(value) : null;
      } else {
        updateObj[`experiences.$.${key}`] = value;
      }
    }

    return await Freelancer.findOneAndUpdate(
      { "experiences._id": id },
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Delete experience item
   */
  static async delete(id) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "experiences._id": id },
      { $pull: { experiences: { _id: id } } },
      { new: true }
    ).exec();
  }
}

module.exports = ExperienceModel;
