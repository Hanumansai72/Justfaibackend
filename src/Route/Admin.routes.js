const router = require("express").Router();
const auth = require("../services/adminAuth.service");
const data = require("../services/adminData.service");
const policy = require("../services/adminPolicy.service");
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error.status)
      return res
        .status(error.status)
        .json({ success: false, message: error.message });
    next(error);
  }
};
const permission = (name) => (req, res, next) => {
  try {
    policy.requirePermission(req.admin, name);
    next();
  } catch (error) {
    res.status(error.status).json({ success: false, message: error.message });
  }
};
router.post(
  "/login",
  require("../middlewares/authRate.middleware"),
  wrap(auth.login),
);
router.use(auth.authenticate);
router.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = (value) =>
    json(require("../services/adminRedaction.service").redact(value));
  next();
});
router.get(
  "/session",
  wrap(async (req, res) =>
    res.json({ success: true, user: auth.publicUser(req.admin) }),
  ),
);
router.post("/logout", wrap(auth.logout));
router.get(
  "/dashboard",
  permission("dashboard"),
  wrap(async (req, res) => res.json(await data.dashboard(req.admin))),
);
for (const kind of ["clients", "freelancers"]) {
  router.get(
    `/${kind}`,
    permission("users.read"),
    wrap(async (req, res) => res.json(await data.users(kind, req.query))),
  );
  router.get(
    `/${kind}/:id`,
    permission("users.read"),
    wrap(async (req, res) =>
      res.json(await data.userDetail(kind, req.params.id)),
    ),
  );
  router.post(
    `/${kind}/:id/status`,
    permission("users.manage"),
    wrap(async (req, res) =>
      res.json(
        await data.userStatus(
          req.admin,
          req.adminClaims,
          kind,
          req.params.id,
          req.body,
        ),
      ),
    ),
  );
}
router.get(
  "/projects",
  permission("projects.read"),
  wrap(async (req, res) => res.json(await data.projects(req.query))),
);
// Resolvers can open contextual project/milestone URLs; service-level case scope is mandatory.
router.get(
  "/projects/:id",
  wrap(async (req, res) =>
    res.json(await data.projectDetail(req.admin, req.params.id)),
  ),
);
router.get(
  "/projects/:id/milestones/:milestoneId",
  wrap(async (req, res) =>
    res.json(
      await data.milestoneDetail(
        req.admin,
        req.params.id,
        req.params.milestoneId,
      ),
    ),
  ),
);
router.get(
  "/projects/:id/submissions/:submissionId/files/:fileId",
  wrap(async (req, res) => {
    const Delivery = require("../models/Freelancer/freelancer_deliverable.model");
    const submission = await Delivery.findOne({
      _id: data.oid(req.params.submissionId),
      Project_id: data.oid(req.params.id),
    }).select("+assets.publicId");
    if (!submission) policy.fail(404, "Submission unavailable.");
    await data.milestoneDetail(
      req.admin,
      req.params.id,
      String(submission.MilestoneId),
    );
    const asset = submission.assets.id(req.params.fileId);
    if (!asset?.publicId) policy.fail(404, "File unavailable.");
    res.json({
      success: true,
      url: require("../services/deliveryFiles.service").downloadUrl(asset),
    });
  }),
);
router.get(
  "/projects/:id/documents/:fileId",
  wrap(async (req, res) => {
    await data.projectDetail(req.admin, req.params.id);
    const p = await require("../models/Client/Project.model")
      .findById(req.params.id)
      .select("+pdrDocument.publicId +referenceFiles.publicId");
    const file = [p.pdrDocument, ...p.referenceFiles].find(
      (f) => String(f?._id) === req.params.fileId,
    );
    if (!file?.publicId) policy.fail(404, "File unavailable.");
    res.json({
      success: true,
      url: require("../services/deliveryFiles.service").downloadUrl(file),
    });
  }),
);
router.get(
  "/disputes",
  permission("disputes.read"),
  wrap(async (req, res) => res.json(await data.disputes(req.admin, req.query))),
);
router.get(
  "/disputes/:id",
  permission("disputes.read"),
  wrap(async (req, res) =>
    res.json(await data.disputeDetail(req.admin, req.params.id)),
  ),
);
router.post(
  "/disputes/:id/assign",
  permission("disputes.assign"),
  wrap(async (req, res) =>
    res.json(
      await data.assign(req.admin, req.adminClaims, req.params.id, req.body),
    ),
  ),
);
router.post(
  "/disputes/:id/resolve",
  permission("disputes.resolve"),
  wrap(async (req, res) =>
    res.json(
      await data.resolve(req.admin, req.adminClaims, req.params.id, req.body),
    ),
  ),
);
router.get(
  "/resolvers",
  permission("disputes.assign"),
  wrap(async (req, res) =>
    res.json({
      success: true,
      records: await require("../models/User.model")
        .Schema.find({ role: "DISPUTE_RESOLVER", status: "ACTIVE" })
        .select("adminUsername email role")
        .limit(100)
        .lean(),
    }),
  ),
);
router.post(
  "/disputes/:id/status",
  permission("disputes.resolve"),
  wrap(async (req, res) =>
    res.json(
      await data.reviewStatus(
        req.admin,
        req.adminClaims,
        req.params.id,
        req.body,
      ),
    ),
  ),
);
router.get(
  "/disputes/:id/evidence/:fileId",
  permission("disputes.read"),
  wrap(async (req, res) => {
    await data.caseAccess(req.admin, req.params.id);
    const d = await require("../models/Finance.model")
      .Dispute.findById(req.params.id)
      .select("+evidence.publicId");
    const file = d.evidence.id(req.params.fileId);
    if (!file?.publicId) policy.fail(404, "Evidence unavailable.");
    res.json({
      success: true,
      url: require("../services/deliveryFiles.service").downloadUrl(file),
    });
  }),
);
router.get(
  "/audit",
  permission("audit.read"),
  wrap(async (req, res) => res.json(await data.audit(req.query))),
);
router.get(
  "/finance",
  permission("finance.read"),
  wrap(async (req, res) => res.json(await data.finance(req.query))),
);
module.exports = router;
