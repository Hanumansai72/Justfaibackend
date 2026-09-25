const FreelancerModel = require("./Freelancer.model");

class ReviewModel {
  /**
   * Create a review for a freelancer
   */
  static async create(freelancerId, data) {
    const Freelancer = FreelancerModel.Schema;
    const reviewItem = {
      clientId: data.clientId || null,
      rating: parseFloat(data.rating),
      communication: data.communication ? parseFloat(data.communication) : null,
      quality: data.quality ? parseFloat(data.quality) : null,
      deadline: data.deadline ? parseFloat(data.deadline) : null,
      comment: data.comment || null,
      createdAt: new Date(),
    };

    const doc = await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $push: { reviews: reviewItem } },
      { new: true }
    ).exec();

    return doc?.reviews[doc.reviews.length - 1];
  }

  /**
   * Get reviews by freelancerId
   */
  static async getByFreelancerId(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("reviews").exec();
    return doc?.reviews || [];
  }

  /**
   * Calculate average rating for freelancer
   */
  static async getAverageRating(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("reviews").exec();
    const reviews = doc?.reviews || [];

    if (reviews.length === 0) {
      return {
        averageRating: 0,
        avgCommunication: 0,
        avgQuality: 0,
        avgDeadline: 0,
        totalReviews: 0,
      };
    }

    const sumRating = reviews.reduce((acc, r) => acc + (r.rating || 0), 0);
    const sumComm = reviews.reduce((acc, r) => acc + (r.communication || 0), 0);
    const sumQual = reviews.reduce((acc, r) => acc + (r.quality || 0), 0);
    const sumDead = reviews.reduce((acc, r) => acc + (r.deadline || 0), 0);

    return {
      averageRating: sumRating / reviews.length,
      avgCommunication: sumComm / reviews.length,
      avgQuality: sumQual / reviews.length,
      avgDeadline: sumDead / reviews.length,
      totalReviews: reviews.length,
    };
  }
}

module.exports = ReviewModel;
