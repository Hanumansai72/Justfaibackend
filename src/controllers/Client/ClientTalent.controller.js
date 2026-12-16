const {paginate}=require('../../services/listPagination.service');
const marketplace = require('../../services/marketplacePresentation.service');
const escapeSearch=value=>String(value).slice(0,200).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const mongoose = require("mongoose");
const {FreelancerModel}=require('../../models');

/**
 * Helper to resolve freelancer by MongoDB ID or slug/name
 */
async function resolveFreelancerDoc(freelancerId) {
  const Freelancer = FreelancerModel.Schema || FreelancerModel;
  let freelancer = null;

  if (mongoose.Types.ObjectId.isValid(freelancerId)) {
    freelancer = await Freelancer.findById(freelancerId).select(marketplace.talentProjection);
    if (!freelancer) {
      freelancer = await Freelancer.findOne({ userId: freelancerId }).select(marketplace.talentProjection);
    }
  } else {
    const cleanName = freelancerId.replace(/-/g, " ");
    freelancer = await Freelancer.findOne({
      $or: [
        { displayName: new RegExp(`^${escapeSearch(cleanName)}$`, "i") },
        { displayName: new RegExp(escapeSearch(cleanName), "i") },
      ],
    }).select(marketplace.talentProjection);
  }

  return freelancer;
}

/**
 * Find all freelancers with search & filtering
 */
async function find_all_freelancers(req, res) {
  try {
    const Freelancer = FreelancerModel.Schema || FreelancerModel;
    const { search, country, availability, minRate, maxRate, skill } = req.query;

    if([search,country,availability,skill].some(value=>value!==undefined && typeof value!=='string') || [minRate,maxRate].some(value=>value!==undefined && (!Number.isFinite(Number(value)) || Number(value)<0 || Number(value)>100000000)))return res.status(400).json({success:false,message:'Use valid talent search filters.'});
    const query = {};

    if (country) {
      query.country = new RegExp(escapeSearch(country), "i");
    }

    if (availability) {
      query.availability = availability;
    }

    if (minRate || maxRate) {
      query.hourlyRate = {};
      if (minRate) query.hourlyRate.$gte = parseFloat(minRate);
      if (maxRate) query.hourlyRate.$lte = parseFloat(maxRate);
    }

    if (skill && skill.trim()) {
      query["skills.name"] = new RegExp(escapeSearch(skill.trim()), "i");
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(escapeSearch(search.trim()), "i");
      query.$or = [
        { displayName: searchRegex },
        { headline: searchRegex },
        { bio: searchRegex },
        { "skills.name": searchRegex },
        { country: searchRegex },
      ];
    }

    const matchProject=req.query.projectId ? await require('../Matching.controller').ownedProject(req.user,req.query.projectId) : null;
    const {records:freelancers,pagination}=await paginate(Freelancer.find(query).select(marketplace.talentProjection).sort({createdAt:-1,_id:-1}),req.query,()=>Freelancer.countDocuments(query));

    const matches=matchProject ? await require('../../services/matching.service').forPairs(freelancers.map(freelancer=>({projectId:matchProject._id,freelancerId:freelancer._id}))) : [];
    return res.status(200).json({
      success: true,
      count: pagination.total,
      pagination,
      freelancers: freelancers.map((freelancer,index)=>({...marketplace.talent(freelancer),aiMatchScore:matches[index]?.score ?? null,match:matches[index] || null})),
    });
  } catch (err) {
    console.error("FIND ALL FREELANCERS ERROR:", err);
    return res.status(err.status || 500).json({
      success: false,
      message: "Failed to fetch freelancers",
    });
  }
}

/**
 * Find comprehensive Freelancer details by ID with all models included
 */
async function find_freelancer_by_id(req, res) {
  try {
    const { freelancerId } = req.params;
    if (!freelancerId) {
      return res.status(400).json({
        success: false,
        message: "Freelancer ID is required",
      });
    }

    const document = await resolveFreelancerDoc(freelancerId);
    const freelancer = document && marketplace.talent(document);
    if(freelancer){freelancer.aiMatchScore=null;if(req.query?.projectId){const project=await require('../Matching.controller').ownedProject(req.user,req.query.projectId);const [match]=await require('../../services/matching.service').forPairs([{projectId:project._id,freelancerId:document._id}]);freelancer.match=match;freelancer.aiMatchScore=match?.score ?? null;}}

    if (!freelancer) {
      return res.status(404).json({
        success: false,
        message: "Freelancer not found",
      });
    }

    return res.status(200).json({
      success: true,
      freelancer,
      educations: freelancer.educations || [],
      experiences: freelancer.experiences || [],
      skills: freelancer.skills || [],
      portfolio: freelancer.portfolio || [],
      languages: freelancer.languages || [],
      reviews: freelancer.reviews || [],
      services: freelancer.services || [],
      verification: freelancer.verification || {},
    });
  } catch (err) {
    console.error("FIND FREELANCER BY ID ERROR:", err);
    return res.status(err.status || 500).json({
      success: false,
      message: "Failed to fetch freelancer details",
    });
  }
}

module.exports={find_all_freelancers,find_freelancer_by_id};
