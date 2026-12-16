# Project fit matching and deliverable requirements

Implemented locally on 2026-10-09 across the existing backend, client portal, freelancer portal, and shared components. No production database records were changed and nothing was deployed.

## Deliverable requirements

In client project creation, the Milestones step now contains a separate **Freelancer delivery requirements** control. Clients choose files, links, both, or either, select accepted file extensions, and add instructions. These requirements apply to each milestone and are independent of the client's reference attachments. They are saved in drafts, included in the publish review, persisted as `Project.deliveryRequirements`, and editable before assignment/funding/delivery starts.

Supported extensions: PDF, ZIP, DOCX, XLSX, PNG, JPG/JPEG, WebP, TXT, Markdown, CSV, JSON. Source code or unsupported design formats can be submitted in ZIP files, or via a link if the selected delivery format permits it.

Project and milestone views display the requirements to both participants. Freelancer submission uses the corresponding file picker restrictions and validates empty submissions, missing links, and wrong extensions. The server validates again before file storage and within the submission transaction. Existing content/MIME checks, participant authorization, private storage, and upload limits remain in effect. Client requirements cannot bypass the supported upload allowlist.

Requirements are included in new agreement snapshots and the PDF. Previously signed agreements are not rewritten. Legacy projects default to unrestricted supported files/links; no migration is needed. This change only enforces the client's requested content formats; no funding, signature, deadline, start, or sequence restrictions were reintroduced for assigned freelancer submissions.

## Real data available

| Signal | Actual source and treatment |
| --- | --- |
| Project skills | Existing project skill labels, catalog IDs, optional required/preferred priority |
| Freelancer skills | Existing linked catalog IDs/name labels; self-reported, no unproven proficiency multiplier |
| Relevant experience | Completed platform projects in the same category or with overlapping canonical skills |
| Reviews | Project-linked ratings cross-checked against completed projects, assigned freelancer and owning client |
| Delivery reliability | Released milestones with valid due and submission dates, excluding revisions with ambiguous timing |
| Fixed-price compatibility | Existing proposal bid compared with project budget only for identical currencies |
| Portfolio | Optional existing linked portfolio entries with relevant skill tags; self-reported |
| Recency | Recent relevant platform work releases |
| Availability | Profile availability exists, but no reliable project hours/start requirement exists; not scored in V1 |

Legacy reviews lack a project reference and are excluded from verified reputation. A new completed-project review flow allows the owner to submit one rating from 1 to 5 and optional feedback. The API binds the review to the actual project, client and assigned freelancer, rejects self-reviews across portals, and prevents duplicate writes atomically. Freelancer profile updates cannot supply reviews or matching scores.

## Algorithm and formulas

One backend engine: `src/services/matchingAlgorithm.service.js`, with configuration in `src/config/matching.js`. Version: `project-fit-v1`.

| Factor | Base weight | Formula |
| --- | ---: | --- |
| Skills | 40 | Matched project skill weights / all project skill weights × 100; required = 2, preferred = 1 |
| Relevant experience | 15 | 1 completed relevant project = 45; 2–3 = 65; 4–6 = 85; 7+ = 100; no relevant work = omitted |
| Verified reviews | 15 | `(n × average + 5 × 3.5) / (n + 5) / 5 × 100` |
| Delivery reliability | 10 | `(onTime + 4 × 0.5) / (eligible + 4) × 100` |
| Fixed proposal budget | 8 | `min(1, projectBudget / bid) × 100`; absent/incompatible currency = omitted |
| Portfolio | 5 | Highest project skill coverage of one linked, tagged portfolio entry; absent = omitted |
| Availability | 4 | Omitted: no trustworthy project requirement to compare |
| Recency | 3 | Relevant release age: up to 90 days = 100; 180 = 80; 365 = 60; older = 40; absent = omitted |

The review prior of 3.5 is an explicit configured neutral prior, not an invented measured platform average. Duplicate review references are grouped by project. Reviews must match the completed project's owner and assigned freelancer. Deleted projects are excluded. On-time data excludes resubmissions to avoid treating revision timing as freelancer lateness.

Available weights are normalized to sum to 1. The engine rounds only the final weighted total and clamps it to 0–100. The API also rounds factor values for display; the final score uses their unrounded values. Skills always have the highest individual weight.

No usable project skill requirements gives `score: null` and “Match data limited”. Missing experience/portfolio/budget/recency is not scored as zero. No reviews gives a neutral 70 review factor; no eligible delivery history gives a neutral 50 reliability factor. New freelancers remain eligible, with limited confidence.

Confidence is high with at least 7 relevant completed projects, 10 verified reviews, and 10 eligible deliveries; medium with at least 2 relevant projects, 3 reviews, or 3 eligible deliveries; otherwise limited. Confidence is separate from the score.

Names, geography, age, gender, profile photos, account tenure, general login activity, bank data and other sensitive attributes are not scoring inputs. No automatic rejection is tied to a score. Proficiency levels and self-reported years are not promoted into verified experience without an evidence source.

## Skill normalization

Catalog IDs are used where records can be resolved. The catalog now supports optional normalized aliases; existing data does not require a migration. Small explicit spelling aliases cover React/React.js/ReactJS and Node/Node.js/NodeJS. Case and whitespace are normalized, and identical project/freelancer skills are deduplicated. Legacy labels use an exact normalized fallback when a catalog ID cannot be resolved. No speculative semantic relationship graph or partial credit between different technologies is implemented.

Clients may mark each project skill as required or preferred in creation and editing. This priority changes skill coverage weight; it does not automatically reject candidates missing a skill.

## API and UI

- `GET /api/clients/get_applications`: each application includes a structured `match`, calculated for its own project and freelancer.
- `GET /api/clients/get_freelancers?projectId=<owned-project>`: returned talent page includes `match` and a compatibility `aiMatchScore` value calculated for that project. No selected project yields no global match score.
- `GET /api/clients/get_freelancer/:freelancerId?projectId=<owned-project>`: same project-specific breakdown with owner authorization.
- `GET /api/freelancers/projects/:projectId/match`: authenticated freelancer's own fit only, for an open visible project or their assigned project. Caller-supplied freelancer IDs are ignored.
- `POST /api/clients/projects/:projectId/review`: completed-project owner review, with `{rating, comment}`.

The matching result includes `score`, `label`, `confidence`, `algorithmVersion`, `factors`, normalized `weights`, deterministic `reasons`, matched/missing skills, evidence counts and a disclaimer. It contains no sensitive profile content or other clients' project identities.

Client application cards show compact scores and application details show an expandable breakdown. Talent pages use the selected project; the minimum score filter starts at 0, retaining low-ranked candidates. The directory's top cards compare loaded candidates, not a claimed global ranking. Freelancer job details and proposal pages use the same backend endpoint and explanation. The previous hardcoded 96%/99% proposal figures and fabricated Docker-certification warning are removed. Weighted fit is not represented as win probability.

The service batch-loads evidence for a maximum page of 50 pairs: five database queries for applications that already include proposal values; up to six when recommendation views need existing bids. Existing project and freelancer IDs scope queries; no per-applicant historical database loop is used. A regression verifies that the same pair yields identical results whether supplied by an application or recommendation view.

## Redis and database

Matching cache keys include project ID, freelancer ID, algorithm version and a SHA-256 fingerprint of every scoring input. TTL is five minutes. Any relevant project, profile, proposal, verified review or delivery change selects a new key on the next request; old keys expire. This avoids relying on incomplete write-event invalidation. Redis failures fall back to direct deterministic calculation.

Evidence is still batch-read to construct current revisions, so this cache saves scoring work rather than eliminating history reads. It is not presented as a full database performance optimization. Operational logs contain version, pair count, cache hits and latency only.

New fields are additive: project delivery requirements/skill priority, optional skill aliases, review project reference. No duplicate or speculative indexes were added. Existing `_id`, hired-freelancer project, and project/freelancer proposal indexes support the scoped queries. Production query plans and workload measurements must be reviewed before adding specialized indexes or maintaining statistics collections.

## Verification

- Backend: 103 regression tests passed; focused matching tests passed after the final cache/pair-consistency adjustment.
- Shared UI: 43 tests passed; two additional review-flow regressions verify failed draft retry and duplicate protection.
- Both client and freelancer production builds passed against the final source.
- Tests exercise actual matching formulas, real aggregation pipelines against fixtures, bounded batch query count, cache hits/input changes, hidden project and role restrictions, self/duplicate reviews, delivery format rules, workflow persistence and UI explanations.

## Limits and rollout

No production data was used for tests; no production deployment or migration was executed. Live MongoDB query plans, transaction-backed integration, real-account browser acceptance and load tests remain staging work. Scores and confidence thresholds are documented V1 defaults, not calibrated hiring probabilities. No ML, review-text sentiment, semantic skill graph, unsupported availability inference, or hourly-to-total-budget comparison is implemented. Existing private upload validation does not replace malware scanning; the previously documented production scanning requirement remains.

Restart the backend and reload both portals to use the new routes and UI. Create a project with delivery requirements, apply with a freelancer, and verify the requested format on that project's milestone page. New completed-project reviews become reputation evidence on subsequent matching requests.

## Matching integration follow-up (2026-10-09)

The existing engine is now also connected to the following previously missing consumers:

- Post-publish talent suggestions send the resolved owned project ID and show scores and explanations from `match`. The first 20 candidates form the bounded suggestion pool; the displayed six are ordered by fit within that pool, not claimed as a platform-wide top six. Opening a profile retains this project ID in the URL.
- Proposal comparison uses each application's `match`, including its bid, rather than the freelancer's old global score. Both compared candidates expose the same factor breakdown.
- `GET /api/freelancers/matched-projects` authenticates and validates the active freelancer session, returns the existing bounded open-project page, and calculates scores for that freelancer only. Caller-supplied freelancer IDs cannot select another account. The public project feed remains available without personalized scores.
- The freelancer job feed selects this authenticated endpoint when signed in and displays the breakdown on each loaded card. The application tracker receives the same score for its own proposal from the applications API.
- Durable job notifications now use the shared engine's canonical skill overlap. The worker scans 25 profiles per leased cursor page, emits only for nonempty matched skills, and retains deduplication and transaction behavior. It does not use a score threshold to reject cold-start candidates. The stored score/confidence/version is a notification-time snapshot; project details fetch the current score. This bounded scan should be measured under production fanout before introducing a canonical skill index or materialized retrieval layer.

Follow-up verification: the full backend run passed 104 of 105 tests in the restricted sandbox; the remaining existing localhost WebSocket integration test passed when run with local network access. All 105 tests therefore passed across these checks. Fourteen targeted controller/privacy/notification checks passed, including cursor advancement through unmatched profiles and authenticated pair scope. Both client and freelancer production builds passed after the integration changes.
