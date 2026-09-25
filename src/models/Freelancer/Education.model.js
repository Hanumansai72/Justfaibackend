const FreelancerModel = require("./Freelancer.model");

class EducationModel {
  /**
   * Add Education record for a Freelancer
   */
  static async create(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const eduItem = {
      institution: data.institution,
      degree: data.degree || null,
      fieldOfStudy: data.field || data.fieldOfStudy || null,
      startDate: data.startYear ? new Date(`${data.startYear}-01-01`) : null,
      endDate: data.endYear ? new Date(`${data.endYear}-01-01`) : null,
    };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { educations: eduItem } },
      { new: true }
    ).exec();

    return doc?.educations[doc.educations.length - 1];
  }

  /**
   * Get education history for a freelancer
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("educations").exec();
    return doc?.educations || [];
  }

  /**
   * Update education entry
   */
  static async update(id, updateData) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    for (const [key, value] of Object.entries(updateData)) {
      updateObj[`educations.$.${key}`] = value;
    }

    return await Freelancer.findOneAndUpdate(
      { "educations._id": id },
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Delete education entry
   */
  static async delete(id) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "educations._id": id },
      { $pull: { educations: { _id: id } } },
      { new: true }
    ).exec();
  }
}

module.exports = EducationModel;
