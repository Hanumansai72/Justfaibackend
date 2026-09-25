const FreelancerModel = require("./Freelancer.model");

class PortfolioModel {
  /**
   * Create a Portfolio item for a Freelancer
   */
  static async create(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const portfolioItem = {
      title: data.title,
      description: data.description || null,
      projectUrl: data.liveUrl || data.projectUrl || null,
      githubUrl: data.githubUrl || null,
      completionDate: data.completionDate ? new Date(data.completionDate) : null,
      media: Array.isArray(data.media) ? data.media : [],
      tags: Array.isArray(data.tags) ? data.tags : [],
    };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { portfolio: portfolioItem } },
      { new: true }
    ).exec();

    return doc?.portfolio[doc.portfolio.length - 1];
  }

  /**
   * Add Media to Portfolio
   */
  static async addMedia(portfolioId, mediaData) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "portfolio._id": portfolioId },
      { $push: { "portfolio.$.media": mediaData } },
      { new: true }
    ).exec();
  }

  /**
   * Get all portfolio items for a freelancer
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("portfolio").exec();
    return doc?.portfolio || [];
  }

  /**
   * Update portfolio project
   */
  static async update(id, updateData) {
    const Freelancer = FreelancerModel.Schema;
    const updateObj = {};
    for (const [key, value] of Object.entries(updateData)) {
      updateObj[`portfolio.$.${key}`] = value;
    }

    return await Freelancer.findOneAndUpdate(
      { "portfolio._id": id },
      { $set: updateObj },
      { new: true }
    ).exec();
  }

  /**
   * Delete portfolio project
   */
  static async delete(id) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findOneAndUpdate(
      { "portfolio._id": id },
      { $pull: { portfolio: { _id: id } } },
      { new: true }
    ).exec();
  }
}

module.exports = PortfolioModel;
