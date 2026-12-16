const FreelancerModel = require("../../models/Freelancer/Freelancer.model");
const ApplicationTracker = require("../../models/Client/application.model");
const Project = require("../../models/Client/Project.model");

async function getFreelancerIdFromReq(req) {
  if (req.user?.freelancerId) return req.user.freelancerId;
  const userId = req.user?.id || req.user?._id;
  if (userId) {
    const freelancer = await FreelancerModel.findByUserId(userId);
    return freelancer?._id || null;
  }
  return null;
}

/**
 * GET /api/freelancers/earnings
 * Returns balance summary, milestone transactions, and stats for the freelancer.
 */
async function getFreelancerEarnings(req, res) {
  try {
    const freelancerId = await getFreelancerIdFromReq(req);
    if (!freelancerId) {
      return res.status(404).json({ success: false, message: "Freelancer profile not found" });
    }

    const mongoose=require('mongoose');
    const {page,limit,skip}=require('../../services/listPagination.service').pageOptions(req.query);
    const currency=/^[A-Z]{3}$/.test(req.query?.currency || '') ? req.query.currency : 'INR';
    const transactionFilter={currency,...(req.query.filter==='income' ? {status:'completed'} : req.query.filter==='pending' ? {status:'pending'} : {})};
    const weekStart=new Date();weekStart.setUTCDate(weekStart.getUTCDate()-6);weekStart.setUTCHours(0,0,0,0);
    const base=[
      {$match:{freelancerId:new mongoose.Types.ObjectId(freelancerId),status:'ACCEPTED'}},
      {$lookup:{from:Project.collection.name,localField:'projectId',foreignField:'_id',as:'project'}},
      {$unwind:'$project'},
      {$match:{'project.deletedAt':null,'project.hiredFreelancerId':new mongoose.Types.ObjectId(freelancerId)}},
      {$lookup:{from:'clients',localField:'clientId',foreignField:'_id',as:'client'}},
      {$set:{currency:{$ifNull:['$project.currency',{$ifNull:['$currency','INR']}]}}},
      {$sort:{createdAt:-1,_id:-1}},{$group:{_id:'$project._id',record:{$first:'$$ROOT'}}},{$replaceRoot:{newRoot:'$record'}}
    ];
    const rows=[
      {$set:{items:{$cond:[{$gt:[{$size:{$ifNull:['$project.milestones',[]]}},0]},'$project.milestones',[{_id:'$_id',title:null,amount:{$ifNull:['$bidamount','$project.Budget']},status:'PENDING'}]]}}},
      {$unwind:'$items'},
      {$lookup:{from:require('../../models/Finance.model').Allocation.collection.name,let:{p:'$project._id',m:'$items._id'},pipeline:[{$match:{$expr:{$and:[{$eq:['$projectId','$$p']},{$eq:['$milestoneId','$$m']}]}}}],as:'allocation'}},
      {$set:{allocation:{$arrayElemAt:['$allocation',0]}}},
      {$project:{_id:0,id:'$items._id',projectId:'$project._id',project:'$project.title',client:{$ifNull:[{$arrayElemAt:['$client.fullName',0]},'Client']},currency:1,
        amount:{$divide:[{$cond:[{$ne:[{$ifNull:['$allocation',null]},null]},{$cond:[{$eq:['$allocation.state','REFUNDED']},0,{$cond:[{$eq:['$allocation.state','SETTLED']},'$allocation.freelancerAward','$allocation.amount']}]},{$round:[{$multiply:[{$ifNull:['$items.amount',0]},100]},0]}]},100]},amountCents:{$cond:[{$ne:[{$ifNull:['$allocation',null]},null]},{$cond:[{$eq:['$allocation.state','REFUNDED']},0,{$cond:[{$eq:['$allocation.state','SETTLED']},'$allocation.freelancerAward','$allocation.amount']}]},{$round:[{$multiply:[{$ifNull:['$items.amount',0]},100]},0]}]},type:{$literal:'credit'},
        paymentState:'$allocation.state',
        status:{$cond:[{$or:[{$in:['$allocation.state',['AVAILABLE','SETTLED']]},{$eq:['$items.status','RELEASED']},{$ne:[{$ifNull:['$items.releasedAt',null]},null]}]},'completed','pending']},
        date:{$ifNull:['$items.releasedAt',{$ifNull:['$items.updatedAt','$project.updatedAt']}]},milestoneTitle:'$items.title'}}
    ];
    const [result]=await ApplicationTracker.aggregate([...base,{$facet:{
      currencies:[...rows,{$group:{_id:'$currency',earnedCents:{$sum:{$cond:[{$eq:['$status','completed']},'$amountCents',0]}},pendingCents:{$sum:{$cond:[{$eq:['$status','completed']},0,'$amountCents']}}}}],
      transactions:[...rows,{$match:transactionFilter},{$sort:{date:-1,id:-1}},{$skip:skip},{$limit:limit},{$project:{amountCents:0}}],
      transactionCount:[...rows,{$match:transactionFilter},{$count:'total'}],
      weekly:[...rows,{$match:{currency,status:'completed',date:{$gte:weekStart}}},{$group:{_id:{$dateToString:{date:'$date',format:'%Y-%m-%d',timezone:'UTC'}},cents:{$sum:'$amountCents'}}},{$sort:{_id:1}}],
      stats:[{$group:{_id:'$project._id',currency:{$first:'$currency'},status:{$first:'$project.status'},bid:{$first:'$bidamount'}}},{$group:{_id:null,totalProjects:{$sum:1},completedProjects:{$sum:{$cond:[{$in:['$status',['COMPLETED','CLOSED']]},1,0]}},avgProjectValue:{$avg:{$cond:[{$eq:['$currency',currency]},'$bid',null]}}}}]
    }}]);
    const currencyTotals=Object.fromEntries((result?.currencies || []).map(item=>[item._id,{currency:item._id,totalEarned:item.earnedCents/100,pendingAmount:item.pendingCents/100}]));
    const selected=currencyTotals[currency] || {currency,totalEarned:0,pendingAmount:0};
    const stats=result?.stats[0] || {totalProjects:0,completedProjects:0,avgProjectValue:0};
    const total=result?.transactionCount[0]?.total || 0;
    return res.json({success:true,weeklyEarnings:(result?.weekly || []).map(day=>({date:day._id,amount:day.cents/100})),currencyTotals,summary:{...selected,availableBalance:null,bankPayoutStatus:'NOT_VERIFIED',withdrawalsEnabled:false},
      stats:{totalProjects:stats.totalProjects,completedProjects:stats.completedProjects,avgProjectValue:stats.avgProjectValue || 0},
      transactions:result?.transactions || [],pagination:{page,limit,total,totalPages:Math.max(1,Math.ceil(total/limit)),hasMore:skip+(result?.transactions.length || 0)<total}});
  } catch (error) {
    console.error("Error in getFreelancerEarnings:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load earnings. Please try again.",
    });
  }
}

module.exports = { getFreelancerEarnings };
