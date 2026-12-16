const signed = application => !!(application?.signedByFreelancer && application?.termsAgreed && application?.freelancerSignature?.trim() && application?.signedAt && application?.clientSignature?.trim() && application?.clientSignedAt);
const plusDays = (anchor, days) => {
  const date = new Date(anchor);
  if (!Number.isSafeInteger(days) || days < 1 || days > 36500 || !Number.isFinite(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date;
};
function deadline(milestone, now = new Date()) {
  const due = milestone.dueDate && new Date(milestone.dueDate);
  if (!due || !Number.isFinite(due.getTime())) return { dueDate: null, daysRemaining: null, overdue: false, startsAfter: 'Agreement completion or preceding milestone release' };
  const remaining = due.getTime() - new Date(now).getTime();
  return { dueDate: due, daysRemaining: remaining < 0 ? -Math.ceil(Math.abs(remaining) / 86400000) : Math.ceil(remaining / 86400000), overdue: remaining < 0, startsAfter: null };
}
function payment(ctx) {
  const amount = Math.round(Number(ctx.milestone.amount || 0) * 100);
  const locked = Math.round(Number(ctx.project.escrowLocked || 0) * 100);
  const released = !!ctx.milestone.releasedAt || ctx.milestone.status === 'RELEASED';
  const prior = ctx.project.milestones.slice(0, ctx.project.milestones.findIndex(m => String(m._id) === String(ctx.milestone._id)))
    .filter(m => !['APPROVED','RELEASED','completed'].includes(m.status)).reduce((sum,m) => sum + Math.round(Number(m.amount || 0) * 100), 0);
  const allocated = released ? 0 : Math.min(amount, Math.max(0, locked - prior));
  return { status: released ? 'RELEASE_RECORDED' : ctx.milestone.status === 'APPROVED' ? 'APPROVAL_RECORDED' : allocated >= amount && amount > 0 ? 'FUNDED' : 'FUNDING_REQUIRED', currency: ctx.project.currency || 'INR', milestoneAmount: amount / 100, allocatedEscrow: allocated / 100, fundingRequired: released ? 0 : Math.max(0, amount - allocated) / 100, projectEscrowLocked: locked / 100, projectEscrowReleased: Number(ctx.project.escrowReleased || 0), releasedAt: ctx.milestone.releasedAt || null, bankPayoutStatus: 'NOT_VERIFIED', fundingAvailable: false };
}
module.exports = { signed, plusDays, deadline, payment };
