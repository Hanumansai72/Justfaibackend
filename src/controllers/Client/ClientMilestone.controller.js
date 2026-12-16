// Both portals read and mutate the same embedded milestone and versioned delivery records.
const work = require('../WorkWorkflow.controller');
module.exports = { getMilestoneDetails:work.milestoneDetail, updateMilestoneStatus:work.review };
