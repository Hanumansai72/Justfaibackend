const mongoose = require("mongoose");
const FreelancerModel = require("./Freelancer.model");

const skillSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    aliases: [{type:String,trim:true,lowercase:true}],
    category: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

const Skill = mongoose.models.Skill || mongoose.model("Skill", skillSchema);

class SkillModel {
  /**
   * Find or create a catalog Skill
   */
  static async upsertSkill(name, category = null) {
    const trimmed = name.trim();
    return await Skill.findOneAndUpdate(
      { name: trimmed },
      { $setOnInsert: { name: trimmed, category } },
      { upsert: true, new: true }
    ).exec();
  }

  static async upsertSkills(names) {
    try {
      await Skill.bulkWrite(names.map(name=>({
        updateOne:{filter:{name},update:{$setOnInsert:{name}},upsert:true},
      })),{ordered:false});
    } catch(error) {
      // Concurrent catalog inserts are harmless if all requested skills exist.
      if(error.code!==11000 || error.writeErrors?.some(write=>write.code!==11000))throw error;
    }
    const rows=await Skill.find({name:{$in:names}}).exec();
    const byName=new Map(rows.map(skill=>[skill.name,skill]));
    if(names.some(name=>!byName.has(name)))throw new Error('Skill catalog write incomplete.');
    return names.map(name=>byName.get(name));
  }

  /**
   * Find skill by name
   */
  static async findByName(name) {
    return await Skill.findOne({ name: name.trim() }).exec();
  }

  /**
   * Link a skill to a freelancer
   */
  static async addSkillToFreelancer(freelancerId, { skillId, years = 0, level = "INTERMEDIATE", verified = false }) {
    const skill = await Skill.findById(skillId);
    const Freelancer = FreelancerModel.Schema;

    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      {
        $pull: { skills: { skillId } }, // Remove if already exists
      },
      { new: true }
    ).then(async () => {
      return await Freelancer.findByIdAndUpdate(
        freelancerId,
        {
          $push: {
            skills: {
              skillId,
              name: skill?.name || "",
              years,
              level,
              verified,
            },
          },
        },
        { new: true }
      ).exec();
    });
  }

  /**
   * Remove a skill from a freelancer
   */
  static async removeSkillFromFreelancer(freelancerId, skillId) {
    const Freelancer = FreelancerModel.Schema;
    return await Freelancer.findByIdAndUpdate(
      freelancerId,
      { $pull: { skills: { skillId } } },
      { new: true }
    ).exec();
  }

  /**
   * Get all skills for a freelancer
   */
  static async getFreelancerSkills(freelancerId) {
    const Freelancer = FreelancerModel.Schema;
    const doc = await Freelancer.findById(freelancerId).select("skills").exec();
    return doc?.skills || [];
  }

  /**
   * Get all available skills in catalog
   */
  static async getAllCatalogSkills() {
    return await Skill.find().sort({ name: 1 }).exec();
  }
}

SkillModel.Schema = Skill;
module.exports = SkillModel;
