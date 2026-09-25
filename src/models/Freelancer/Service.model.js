const FreelancerModel = require("./Freelancer.model");

class ServiceModel {
  /**
   * Create a Service offering (Gig)
   */
  static async create(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const serviceItem = {
      title: data.title,
      description: data.description || null,
      startingPrice: parseFloat(data.startingPrice),
      deliveryDays: Number(data.deliveryDays),
      revisions: Number(data.revisions || 0),
    };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { services: serviceItem } },
      { new: true }
    ).exec();

    return doc?.services[doc.services.length - 1];
  }

  /**
   * Get all services by FreelancerId
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("services").exec();
    return doc?.services || [];
  }

  /**
   * Update service
   */
  static async update(id, updateData) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    for (const [key, value] of Object.entries(updateData)) {
      if (key === "startingPrice") updateObj[`services.$.${key}`] = parseFloat(value);
      else if (key === "deliveryDays" || key === "revisions") updateObj[`services.$.${key}`] = Number(value);
      else updateObj[`services.$.${key}`] = value;
    }

    return await Freelancer.findOneAndUpdate(
      { "services._id": id },
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Delete service
   */
  static async delete(id) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "services._id": id },
      { $pull: { services: { _id: id } } },
      { new: true }
    ).exec();
  }
}

module.exports = ServiceModel;
