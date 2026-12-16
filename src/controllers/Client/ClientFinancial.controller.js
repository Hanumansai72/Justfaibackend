const mongoose=require('mongoose');
const Project=require('../../models/Client/Project.model');
const {paginate}=require('../../services/listPagination.service');
const money=value=>({$round:[{$multiply:[{$ifNull:[value,0]},100]},0]});
async function overview(req,res) {
  try {
    const participant=await require('../../services/workWorkflow.service').actor(req.user);
    if(participant.role!=='CLIENT')return res.status(403).json({success:false,message:'Client access required.'});
    const query={clientId:new mongoose.Types.ObjectId(participant.clientId),deletedAt:null};
    if(req.query.projectId && req.query.projectId!=='all') {
      if(!mongoose.Types.ObjectId.isValid(req.query.projectId))return res.status(400).json({success:false,message:'Invalid project ID.'});
      query._id=new mongoose.Types.ObjectId(req.query.projectId);
    }
    const currency=/^[A-Z]{3}$/.test(req.query.currency || '') ? req.query.currency : 'INR';
    const [currencies,page]=await Promise.all([
      Project.aggregate([{$match:query},{$group:{_id:{$ifNull:['$currency','INR']},activeCount:{$sum:1},
        capitalCents:{$sum:money('$Budget')},lockedCents:{$sum:money('$escrowLocked')},
        unknownLocked:{$sum:{$cond:[{$eq:[{$ifNull:['$escrowLocked',null]},null]},1,0]}},
        releasedCents: {$sum: {$cond: [
          {$ne:[{$ifNull:['$financePolicyVersion',null]},null]},
          money('$escrowReleased'),
          {$sum: {$map: {
            input: {$ifNull:['$milestones',[]]}, as:'m',
            in: {$cond: [{$or:[{$eq:['$$m.status','RELEASED']},{$ne:[{$ifNull:['$$m.releasedAt',null]},null]}]}, money('$$m.amount'), 0]}
          }}}
        ]}},
        pendingCents:{$sum:{$sum:{$map:{input:{$ifNull:['$milestones',[]]},as:'m',in:{$cond:[{$in:['$$m.status',['SUBMITTED','REVISION_REQUESTED','APPROVED']]},money('$$m.amount'),0]}}}}}
      }}]),
      paginate(Project.find({...query,$or:[{currency},...(currency==='INR' ? [{currency:{$exists:false}}] : [])]}).sort({updatedAt:-1,_id:-1}),req.query,()=>Project.countDocuments({...query,$or:[{currency},...(currency==='INR' ? [{currency:{$exists:false}}] : [])]}))
    ]);
    const totals=Object.fromEntries(currencies.map(row=>[row._id,{currency:row._id,activeCount:row.activeCount,totalCapital:row.capitalCents/100,lockedInEscrow:row.unknownLocked ? null : row.lockedCents/100,readyForDisbursement:row.releasedCents/100,pending:row.pendingCents/100}]));
    return res.json({success:true,currencyTotals:totals,summary:totals[currency] || {currency,activeCount:0,totalCapital:0,lockedInEscrow:0,readyForDisbursement:0,pending:0},projects:page.records,pagination:page.pagination});
  } catch(error) {return res.status(error.status || 500).json({success:false,message:error.status ? error.message : 'Unable to load payment totals. Please retry.'});}
}
module.exports={overview};
