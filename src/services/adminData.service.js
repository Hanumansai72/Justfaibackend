const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const User = require("../models/User.model").Schema;
const Client = require("../models/Client/Client.model");
const Freelancer = require("../models/Freelancer/Freelancer.model").Schema;
const Project = require("../models/Client/Project.model");
const Application = require("../models/Client/application.model");
const Delivery = require("../models/Freelancer/freelancer_deliverable.model");
const {
  Dispute,
  Audit,
  Wallet,
  Allocation,
  Journal,
  Withdrawal,
} = require("../models/Finance.model");
const policy = require("./adminPolicy.service");
const id = (value) => String(value?._id || value || "");
const oid = (value) => {
  if (!/^[a-f\d]{24}$/i.test(String(value)))
    policy.fail(400, "Invalid resource reference.");
  return new mongoose.Types.ObjectId(value);
};
const escape = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const search = (value) =>
  value ? new RegExp(escape(String(value).slice(0, 100)), "i") : null;
function bounds(query) {
  const page = Math.max(1, Math.min(10000, parseInt(query.page, 10) || 1)),
    limit = Math.max(1, Math.min(50, parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}
function dates(query, field = "createdAt") {
  const range = {};
  for (const [key, op] of [
    ["from", "$gte"],
    ["to", "$lte"],
  ])
    if (query[key]) {
      const raw = String(query[key]);
      const value = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(raw)
          ? `${raw}T${key === "to" ? "23:59:59.999" : "00:00:00"}+05:30`
          : raw,
      );
      if (!Number.isFinite(value.getTime()))
        policy.fail(400, "Choose a valid date.");

      range[op] = value;
    }
  return Object.keys(range).length ? { [field]: range } : {};
}
function sort(query, allowed = ["createdAt"]) {
  return {
    [allowed.includes(query.sort) ? query.sort : allowed[0]]:
      query.direction === "asc" ? 1 : -1,
    _id: query.direction === "asc" ? 1 : -1,
  };
}
async function page(Model, filter, query, selection) {
  const b = bounds(query);
  const [records, total] = await Promise.all([
    Model.find(filter)
      .select(selection)
      .sort(sort(query, ["createdAt", "status"]))
      .skip(b.skip)
      .limit(b.limit)
      .lean(),
    Model.countDocuments(filter),
  ]);
  return {
    success: true,
    records,
    pagination: { ...b, total, hasMore: b.skip + records.length < total },
  };
}
async function aggregatePage(Model, pipeline, query, ordering) {
  const b = bounds(query),
    result = await Model.aggregate([
      ...pipeline,
      {
        $facet: {
          records: [
            { $sort: ordering || sort(query) },
            { $skip: b.skip },
            { $limit: b.limit },
          ],
          count: [{ $count: "total" }],
        },
      },
    ]);
  const { records, count } = result[0];
  return {
    success: true,
    records,
    pagination: {
      ...b,
      total: count[0]?.total || 0,
      hasMore: b.skip + records.length < (count[0]?.total || 0),
    },
  };
}
const caseMatch = (account) => policy.caseScope(account);
async function caseAccess(account, disputeId) {
  const d = await Dispute.findOne({
    _id: oid(disputeId),
    ...caseMatch(account),
  }).lean();
  if (!d) policy.fail(404, "Dispute unavailable.");
  return d;
}
async function contextualAccess(account, projectId) {
  if (account.role === "ADMIN") return;
  if (
    !(await Dispute.exists({
      projectId: oid(projectId),
      ...caseMatch(account),
    }))
  )
    policy.fail(404, "Project unavailable.");
}
async function dashboard(account) {
  const scope = caseMatch(account),
    now = new Date(),
    old = new Date(Date.now() - 86400000),
    today = new Date(
      new Date(now.getTime() + 19800000).toISOString().slice(0, 10) +
        "T00:00:00+05:30",
    );
  const [cases, queue, activity] = await Promise.all([
    Dispute.aggregate([
      { $match: scope },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Dispute.find({ ...scope, active: true })
      .select(
        "projectId milestoneId status amount currency openedAt assignedResolverId reason",
      )
      .sort({ openedAt: 1 })
      .limit(8)
      .lean(),
    account.role === "ADMIN"
      ? Audit.find().sort({ createdAt: -1 }).limit(8).lean()
      : Audit.find({
          projectId: { $in: await Dispute.distinct("projectId", scope) },
        })
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
  ]);
  const [aged, resolvedToday] = await Promise.all([
    Dispute.countDocuments({ ...scope, active: true, openedAt: { $lte: old } }),
    Dispute.countDocuments({
      ...scope,
      status: "RESOLVED",
      resolvedAt: { $gte: today },
    }),
  ]);
  const metrics = {
    openDisputes: cases
      .filter((c) => c._id !== "RESOLVED")
      .reduce((a, c) => a + c.count, 0),
    awaitingReview: cases.find((c) => c._id === "OPEN")?.count || 0,
    waiting: cases.find((c) => c._id === "AWAITING_RESPONSE")?.count || 0,
    olderThan24Hours: aged,
    resolvedToday,
  };
  if (account.role === "ADMIN") {
    const [clients, freelancers, projects, capital] = await Promise.all([
      Client.countDocuments(),
      Freelancer.countDocuments(),
      Project.aggregate([
        { $match: { deletedAt: null } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            activeMilestones: {
              $sum: {
                $size: {
                  $filter: {
                    input: "$milestones",
                    as: "m",
                    cond: {
                      $in: [
                        "$$m.status",
                        [
                          "FUNDED",
                          "SUBMITTED",
                          "REVISION_REQUESTED",
                          "in-progress",
                        ],
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      ]),
      Allocation.aggregate([
        {
          $match: {
            environment: "DEMO",
            currency: "INR",
            state: "PROVISION_HOLD",
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
    ]);
    Object.assign(metrics, {
      clients,
      freelancers,
      activeProjects: projects
        .filter((p) =>
          ["HIRED", "IN_PROGRESS", "Active", "Awaiting Review"].includes(p._id),
        )
        .reduce((a, p) => a + p.count, 0),
      completedProjects:
        projects.find((p) => p._id === "COMPLETED")?.count || 0,
      activeMilestones: projects.reduce((a, p) => a + p.activeMilestones, 0),
      pendingProvision: capital[0]?.total || 0,
    });
  }
  return { success: true, metrics, queue, activity };
}
async function users(kind, query) {
  const q = search(query.q),
    filter = { ...dates(query) };
  if (query.status) filter.status = query.status;
  if (kind === "clients") {
    if (q)
      filter.$or = [
        { fullName: q },
        { email: q },
        ...(/^[a-f\d]{24}$/i.test(query.q) ? [{ _id: oid(query.q) }] : []),
      ];
    return aggregatePage(
      Client,
      [
        { $match: filter },
        {
          $project: {
            fullName: 1,
            email: 1,
            companyName: 1,
            status: 1,
            createdAt: 1,
          },
        },
        {
          $lookup: {
            from: Project.collection.name,
            let: { owner: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$clientId", "$$owner"] },
                      { $eq: [{ $ifNull: ["$deletedAt", null] }, null] },
                    ],
                  },
                },
              },
              { $group: { _id: "$status", count: { $sum: 1 } } },
            ],
            as: "projectCounts",
          },
        },
      ],
      query,
      sort(query, ["createdAt", "fullName", "status"]),
    );
  }
  const pipeline = [
    {
      $lookup: {
        from: User.collection.name,
        localField: "userId",
        foreignField: "_id",
        pipeline: [{ $project: { email: 1, status: 1 } }],
        as: "account",
      },
    },
    { $unwind: "$account" },
  ];
  const match = { ...dates(query) };
  if (query.status) match["account.status"] = query.status;
  if (q)
    match.$or = [
      { displayName: q },
      { "account.email": q },
      { "skills.name": q },
    ];
  pipeline.push(
    { $match: match },
    {
      $project: {
        displayName: 1,
        userId: 1,
        skills: 1,
        hourlyRate: 1,
        currency: 1,
        createdAt: 1,
        email: "$account.email",
        status: "$account.status",
        reviews: 1,
      },
    },
    {
      $lookup: {
        from: Project.collection.name,
        let: { owner: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$hiredFreelancerId", "$$owner"] },
                  { $eq: [{ $ifNull: ["$deletedAt", null] }, null] },
                ],
              },
            },
          },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ],
        as: "projectCounts",
      },
    },
  );
  return aggregatePage(
    Freelancer,
    pipeline,
    query,
    sort(query, ["createdAt", "displayName", "status"]),
  );
}
async function projects(query) {
  const filter = { deletedAt: null, ...dates(query) };
  for (const key of ["status", "category"])
    if (query[key]) filter[key] = String(query[key]).slice(0, 100);
  for (const key of ["clientId", "hiredFreelancerId"])
    if (query[key]) filter[key] = oid(query[key]);
  const pipeline = [
    { $match: filter },
    {
      $lookup: {
        from: Client.collection.name,
        localField: "clientId",
        foreignField: "_id",
        pipeline: [{ $project: { fullName: 1 } }],
        as: "client",
      },
    },
    {
      $lookup: {
        from: Freelancer.collection.name,
        localField: "hiredFreelancerId",
        foreignField: "_id",
        pipeline: [{ $project: { displayName: 1 } }],
        as: "freelancer",
      },
    },
    {
      $lookup: {
        from: Dispute.collection.name,
        localField: "_id",
        foreignField: "projectId",
        pipeline: [{ $match: { active: true } }, { $project: { status: 1 } }],
        as: "disputes",
      },
    },
  ];
  const q = search(query.q);
  if (q)
    pipeline.push({
      $match: {
        $or: [
          { title: q },
          { "client.fullName": q },
          { "freelancer.displayName": q },
          ...(/^[a-f\d]{24}$/i.test(query.q) ? [{ _id: oid(query.q) }] : []),
        ],
      },
    });
  if (query.hasDispute === "true")
    pipeline.push({ $match: { "disputes.0": { $exists: true } } });
  pipeline.push({
    $project: {
      title: 1,
      status: 1,
      Budget: 1,
      currency: 1,
      category: 1,
      client: 1,
      freelancer: 1,
      createdAt: 1,
      disputeCount: { $size: "$disputes" },
      milestoneCount: { $size: "$milestones" },
    },
  });
  return aggregatePage(
    Project,
    pipeline,
    query,
    sort(query, ["createdAt", "title", "Budget", "status"]),
  );
}
async function disputes(account, query) {
  const filter = { ...caseMatch(account), ...dates(query) };
  for (const key of ["status", "openedRole", "reason"])
    if (query[key]) filter[key] = String(query[key]);
  if (query.mine === "true") filter.assignedResolverId = account._id;
  if (query.resolver) filter.assignedResolverId = oid(query.resolver);
  if (query.scope === "milestone") filter.milestoneId = { $ne: null };
  if (query.scope === "project") filter.milestoneId = null;
  const pipeline = [
    { $match: filter },
    {
      $lookup: {
        from: Project.collection.name,
        localField: "projectId",
        foreignField: "_id",
        pipeline: [{ $project: { title: 1 } }],
        as: "project",
      },
    },
  ];
  const q = search(query.q);
  if (q)
    pipeline.push({
      $match: {
        $or: [
          { description: q },
          { reason: q },
          { "project.title": q },
          ...(/^[a-f\d]{24}$/i.test(query.q)
            ? [{ _id: oid(query.q) }, { projectId: oid(query.q) }]
            : []),
        ],
      },
    });
  pipeline.push({
    $project: {
      projectId: 1,
      milestoneId: 1,
      clientId: 1,
      freelancerUserId: 1,
      openedBy: 1,
      openedRole: 1,
      reason: 1,
      currency: 1,
      amount: 1,
      status: 1,
      active: 1,
      assignedResolverId: 1,
      openedAt: 1,
      resolvedAt: 1,
      createdAt: 1,
      projectTitle: { $arrayElemAt: ["$project.title", 0] },
    },
  });
  return aggregatePage(
    Dispute,
    pipeline,
    query,
    sort(query, ["createdAt", "openedAt", "amount", "status"]),
  );
}
async function projectDetail(account, projectId) {
  await contextualAccess(account, projectId);
  const project = await Project.findById(oid(projectId))
    .populate("clientId", "fullName companyName")
    .populate("hiredFreelancerId", "displayName userId")
    .lean();
  if (!project) policy.fail(404, "Project unavailable.");
  const [applications, disputes, allocations, activity] = await Promise.all([
    Application.find({ projectId })
      .select(
        "freelancerId status coverletter bidamount currency signedAt clientSignedAt clientSignature freelancerSignature agreementSnapshot agreementText agreementCompletedAt",
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Dispute.find({ projectId, ...caseMatch(account) })
      .select(
        "projectId milestoneId clientId freelancerUserId openedBy openedRole reason description currency amount status active assignedResolverId openedAt resolvedAt resolutionType createdAt",
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Allocation.find({ projectId }).select("-lease -leaseUntil").lean(),
    Audit.find({ projectId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  return {
    success: true,
    project,
    applications,
    disputes,
    allocations,
    activity,
    relatedLimit: 20,
  };
}
async function milestoneDetail(account, projectId, milestoneId) {
  const data = await projectDetail(account, projectId);
  const milestone = data.project.milestones.find(
    (m) => id(m) === id(milestoneId),
  );
  if (!milestone) policy.fail(404, "Milestone unavailable.");
  if (
    account.role !== "ADMIN" &&
    !(await Dispute.exists({
      projectId,
      milestoneId: { $in: [null, oid(milestoneId)] },
      ...caseMatch(account),
    }))
  )
    policy.fail(404, "Milestone unavailable.");
  const submissions = await Delivery.find({
    Project_id: projectId,
    MilestoneId: milestoneId,
  })
    .select("-requestKey -requestHash -assets.publicId")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return { ...data, milestone, submissions };
}
async function userDetail(kind, userId) {
  const model = kind === "clients" ? Client : Freelancer;
  const profile = await model
    .findById(oid(userId))
    .select(
      kind === "clients"
        ? "fullName email companyName website industry phonenumber status createdAt"
        : "displayName userId headline bio country city hourlyRate currency skills portfolio reviews createdAt",
    )
    .lean();
  if (!profile) policy.fail(404, "User unavailable.");
  const owner = kind === "clients" ? profile._id : profile.userId,
    role = kind === "clients" ? "CLIENT" : "FREELANCER";
  if (role === "FREELANCER")
    profile.account = await User.findById(owner)
      .select("email phone status createdAt")
      .lean();
  const match =
    role === "CLIENT"
      ? { clientId: profile._id }
      : { hiredFreelancerId: profile._id };
  const [projects, applications, disputes, wallets, withdrawals, activity] =
    await Promise.all([
      Project.find({ ...match, deletedAt: null })
        .select("title status Budget currency createdAt")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Application.find(
        role === "CLIENT"
          ? { clientId: profile._id }
          : { freelancerId: profile._id },
      )
        .select("projectId status bidamount currency createdAt")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Dispute.find(
        role === "CLIENT" ? { clientId: owner } : { freelancerUserId: owner },
      )
        .select(
          "projectId milestoneId clientId freelancerUserId openedBy openedRole reason description currency amount status active assignedResolverId openedAt resolvedAt resolutionType createdAt",
        )
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Wallet.find({ ownerId: owner, role }).lean(),
      Withdrawal.find({ ownerId: owner })
        .select("-payoutMethodId -requestKey")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Audit.find({
        $or: [
          { actorId: owner },
          { projectId: { $in: await Project.distinct("_id", match) } },
        ],
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
    ]);
  const performance = await Project.aggregate([
    { $match: { ...match, deletedAt: null } },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
        completedMilestones: {
          $sum: {
            $size: {
              $filter: {
                input: "$milestones",
                as: "m",
                cond: {
                  $in: ["$$m.status", ["APPROVED", "RELEASED", "completed"]],
                },
              },
            },
          },
        },
      },
    },
  ]);
  const holds = await Allocation.aggregate([
    {
      $match: {
        environment: "DEMO",
        ...(role === "CLIENT"
          ? { clientId: owner }
          : { freelancerUserId: owner }),
      },
    },
    {
      $group: {
        _id: { currency: "$currency", state: "$state" },
        amount: { $sum: "$amount" },
      },
    },
  ]);
  return {
    success: true,
    performance,
    holds,
    profile,
    projects,
    applications,
    disputes,
    wallets,
    withdrawals,
    activity,
    relatedLimit: 20,
  };
}
async function disputeDetail(account, disputeId) {
  const dispute = await caseAccess(account, disputeId);
  const [data, client, freelancer, submissions, entries] = await Promise.all([
    projectDetail(account, id(dispute.projectId)),
    Client.findById(dispute.clientId)
      .select("fullName email companyName status")
      .lean(),
    User.findById(dispute.freelancerUserId).select("email status").lean(),
    Delivery.find({
      Project_id: dispute.projectId,
      ...(dispute.milestoneId ? { MilestoneId: dispute.milestoneId } : {}),
    })
      .select("-requestKey -requestHash -assets.publicId")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    Journal.find({
      projectId: dispute.projectId,
      ...(dispute.milestoneId ? { milestoneId: dispute.milestoneId } : {}),
    })
      .select("-requestHash")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);
  const linkedCases = await Dispute.find({
    projectId: dispute.projectId,
    active: true,
    _id: { $ne: dispute._id },
    allocationIds: { $in: dispute.allocationIds },
  })
    .select("_id amount currency assignedResolverId")
    .lean();
  return {
    ...data,
    dispute,
    client,
    freelancer,
    submissions,
    entries,
    linkedCases: linkedCases.filter(
      (c) =>
        account.role === "ADMIN" || id(c.assignedResolverId) === id(account),
    ),
    linkedCasesRequireAdmin: linkedCases.some(
      (c) =>
        account.role !== "ADMIN" && id(c.assignedResolverId) !== id(account),
    ),
  };
}
async function assign(account, claims, disputeId, body) {
  policy.requirePermission(account, "disputes.assign");
  oid(body.resolverId);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await policy.principal(claims, session);
      policy.requirePermission(current, "disputes.assign");
      const resolver = await User.findOne({
        _id: body.resolverId,
        role: "DISPUTE_RESOLVER",
        status: "ACTIVE",
      }).session(session);
      if (!resolver) policy.fail(400, "Select an active dispute resolver.");
      const d = await Dispute.findOneAndUpdate(
        { _id: oid(disputeId), active: true },
        {
          $set: {
            assignedResolverId: resolver._id,
            assignedAt: new Date(),
            assignedBy: current._id,
          },
        },
        { new: true, session },
      );
      if (!d) policy.fail(409, "Only active disputes can be assigned.");
      await Audit.create(
        [
          {
            eventKey: `assignment:${randomUUID()}`,
            projectId: d.projectId,
            disputeId: d._id,
            actorId: current._id,
            actorRole: current.role,
            type: "DISPUTE_ASSIGNED",
            details: `Assigned to ${resolver._id}`,
          },
        ],
        { session },
      );
    });
    return { success: true };
  } finally {
    await session.endSession();
  }
}
async function reviewStatus(account, claims, disputeId, body) {
  if (
    !["UNDER_REVIEW", "AWAITING_RESPONSE"].includes(body.status) ||
    typeof body.notes !== "string" ||
    !body.notes.trim() ||
    body.notes.length > 3000
  )
    policy.fail(400, "Choose a review state and provide a reason.");
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await policy.authorizeResolution(
        claims,
        disputeId,
        session,
      );
      const d = await Dispute.findOneAndUpdate(
        { _id: oid(disputeId), active: true, ...caseMatch(current) },
        { $set: { status: body.status } },
        { new: true, session },
      );
      if (!d) policy.fail(409, "This dispute is resolved or unavailable.");
      await Audit.create(
        [
          {
            eventKey: `dispute-review:${randomUUID()}`,
            projectId: d.projectId,
            disputeId: d._id,
            actorId: current._id,
            actorRole: current.role,
            type: `DISPUTE_${body.status}`,
            details: body.notes.trim(),
          },
        ],
        { session },
      );
    });
    return { success: true };
  } finally {
    await session.endSession();
  }
}
async function resolve(account, claims, disputeId, body) {
  if (
    !["CLIENT", "FREELANCER"].includes(body.decision) ||
    typeof body.notes !== "string" ||
    !body.notes.trim() ||
    body.notes.length > 10000
  )
    policy.fail(400, "Choose a decision and enter resolution notes.");
  const d = await caseAccess(account, disputeId);
  const requestKey = require("./financeRules.service").requestKey(
    body.requestKey,
  );
  const prior = await Journal.findOne({
    operationKey: `admin-resolution:${requestKey}`,
  }).lean();
  if (prior) {
    if (
      id(prior.actorId) !== id(account) ||
      id(prior.disputeId) !== id(d) ||
      d.resolutionType !== body.decision ||
      d.resolutionNotes !== body.notes.trim()
    )
      policy.fail(409, "Resolution key conflict.");
    return { success: true, replayed: true };
  }
  const allocations = await Allocation.find({
    _id: { $in: d.allocationIds },
  }).lean();
  const linkedCases = await Dispute.find({
    projectId: d.projectId,
    active: true,
    _id: { $ne: d._id },
    allocationIds: { $in: d.allocationIds },
  }).lean();
  for (const linked of linkedCases)
    await policy.authorizeResolution(claims, id(linked));
  return require("./finance.service").resolveDispute(
    {
      actorId: id(account),
      disputeId: id(d),
      requestKey: body.requestKey,
      notes: body.notes.trim(),
      relatedCaseIds: linkedCases.map((c) => id(c)),
      decision: body.decision,
      workOutcome: body.decision === "CLIENT" ? "CANCELLED" : "ACCEPTED",
      awards: allocations.map((a) => ({
        allocationId: id(a),
        client: body.decision === "CLIENT" ? a.amount : 0,
        freelancer: body.decision === "FREELANCER" ? a.amount : 0,
      })),
      issuedAt: Date.now(),
    },
    { adminClaims: claims },
  );
}
async function userStatus(account, claims, kind, userId, body) {
  if (
    !["ACTIVE", "SUSPENDED"].includes(body.status) ||
    typeof body.notes !== "string" ||
    !body.notes.trim() ||
    body.notes.length > 3000
  )
    policy.fail(400, "Provide an account status and reason.");
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await policy.principal(claims, session);
      policy.requirePermission(current, "users.manage");
      const profile = await (kind === "clients" ? Client : Freelancer)
        .findById(oid(userId))
        .session(session);
      if (!profile) policy.fail(404, "User unavailable.");
      const model = kind === "clients" ? Client : User;
      const target = await model.findOneAndUpdate(
        {
          _id: kind === "clients" ? profile._id : profile.userId,
          ...(kind === "clients" ? {} : { role: "FREELANCER" }),
        },
        { $set: { status: body.status }, $inc: { tokenVersion: 1 } },
        { new: true, session },
      );
      if (!target) policy.fail(404, "User unavailable.");
      await Audit.create(
        [
          {
            eventKey: `user-status:${randomUUID()}`,
            actorId: current._id,
            actorRole: current.role,
            entityType: kind,
            entityId: profile._id,
            type:
              body.status === "SUSPENDED"
                ? "USER_SUSPENDED"
                : "USER_REACTIVATED",
            details: body.notes.trim(),
          },
        ],
        { session },
      );
    });
    return { success: true };
  } finally {
    await session.endSession();
  }
}
async function audit(query) {
  const filter = { ...dates(query) };
  const q = search(query.q);
  if (q) filter.$or = [{ type: q }, { details: q }];
  for (const key of ["actorId", "projectId"])
    if (query[key]) filter[key] = oid(query[key]);
  if (query.type) filter.type = String(query.type).slice(0, 100);
  if (query.role) filter.actorRole = String(query.role);
  const result = await page(Audit, filter, query);
  result.records = result.records.map((row) => ({
    ...row,
    details: String(row.details || "").replace(
      /Bearer\s+\S+|(?:password|token|secret|apiKey)\s*[:=]\s*\S+/gi,
      "[redacted]",
    ),
  }));
  return result;
}
async function finance(query) {
  const code = query.currency || "INR";
  if (!["INR", "USD"].includes(code)) policy.fail(400, "Invalid currency.");
  const filter = { environment: "DEMO", currency: code, ...dates(query) };
  const q = search(query.q);
  if (q) filter.$or = [{ type: q }, { operationKey: q }, { details: q }];
  if (query.type) filter.type = query.type;
  if (query.projectId) filter.projectId = oid(query.projectId);
  if (query.ownerId) filter.ownerIds = oid(query.ownerId);
  const [result, wallets, allocations, withdrawals] = await Promise.all([
    page(Journal, filter, query, "-requestHash"),
    Wallet.find({ environment: "DEMO", currency: code })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Allocation.aggregate([
      { $match: { environment: "DEMO", currency: code } },
      {
        $group: {
          _id: "$state",
          amount: { $sum: "$amount" },
          count: { $sum: 1 },
        },
      },
    ]),
    Withdrawal.find({ environment: "DEMO", currency: code })
      .select("-requestKey -payoutMethodId")
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
  ]);
  return {
    ...result,
    environment: "DEMO",
    currency: code,
    wallets,
    allocations,
    withdrawals,
    relatedLimit: 20,
  };
}
module.exports = {
  dashboard,
  users,
  projects,
  disputes,
  projectDetail,
  milestoneDetail,
  userDetail,
  disputeDetail,
  assign,
  resolve,
  reviewStatus,
  userStatus,
  audit,
  finance,
  caseAccess,
  oid,
};
