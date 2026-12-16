# Backend deployment

Run `npm start` on an always-on Node 22 host for the full API, Socket.IO and push worker. Point both portals' REACT_APP_API_URL at this host. Use HTTPS and configure exact CORS_ORIGINS, a long random JWT_SECRET, MongoDB replica-set transactions, Cloudinary private storage and REDIS_HOST/REDIS_URL with TLS. Redis is required for production chat and authentication throttling; /api/ready returns 503 until MongoDB and Redis are usable. /api/health is liveness only.

The existing Vercel app.js entry serves HTTP only. It cannot host persistent Socket.IO or an interval worker. Prefer the persistent host as the single API origin; alternatively deploy HTTP on Vercel and an explicit persistent realtime host. Do not claim realtime deployment is complete until that host is configured and smoke-tested. The standalone push worker starts with `node scripts/push-worker.js` when needed; the main Node server already runs one. Multiple workers use a MongoDB lease; delivery is at least once and a crash after transport success may cause a duplicate.

Logout revokes all sessions of that account in the selected portal. Password changes revoke client sessions. Existing accounts and tokens use tokenVersion 0 until their first revocation; no bulk migration is needed. Index rollout and duplicate-proposal review are separate database operations; never run syncIndexes against production without reviewing existing data.

Resume import supports PDF and UTF-8 TXT, up to 5 MB. Parsing is local by default. External AI extraction requires ENABLE_RESUME_AI=true and explicit aiConsent=true on the request. Retain provider privacy disclosures if enabling this option. Production uploads still require the chosen malware scanning/quarantine infrastructure; private storage and content validation do not replace a scanner.

Financial values are recorded project/escrow values, not proof of a bank payout. Real withdrawals remain disabled. Server ledger withdrawals are explicitly DEMO simulations; there is no payout provider. Different currencies must not be added together.

Deploy behind the expected single trusted proxy or configure trust proxy for the actual topology. Use readiness probes, monitor dependency failures and push retries, and send SIGTERM for graceful shutdown.

## Database rollout

The Android APK opens the existing web portals on the production API origin at `/mobile/client/` and `/mobile/freelancer/login`. Their compiled CRA assets are included in Vercel's function bundle under `mobile-web/`. To refresh these assets, build each portal with `PUBLIC_URL` set to its respective prefix, `REACT_APP_API_URL=https://justfaibackend.vercel.app`, `GENERATE_SOURCEMAP=false`, and `BUILD_PATH` pointing at its corresponding `mobile-web/client` or `mobile-web/freelancer` directory. Commit the refreshed build output and verify both entry URLs and login endpoints after deployment.
Production disables automatic index builds. Run `node scripts/prepare-indexes.js` against the intended database to inspect duplicates and index changes. Back up and resolve duplicate proposal groups manually, then run `node scripts/prepare-indexes.js --apply` during a planned rollout. The script never deletes records. Existing schema indexes also need to be reviewed/provisioned by the database administrator. Proposal submission now uses MongoDB transactions: configure a replica set (Atlas supports this), including local integration environments.

Job-match fanout is queued on newly posted projects and processed in batches of 25 with transactional progress and stable notification keys. Both inbox fanout and Web Push need the persistent server or `node scripts/push-worker.js`. API mutations return after durable notification storage; they do not wait for push providers. Browser push remains disabled without VAPID keys. Roll out the job-match unique index before enabling multiple workers.

## Demo finance rollout
See FINANCE_WORKFLOW.md for contracts, routes and operator resolution format. Enable DEMO_FINANCE_ENABLED=true explicitly in production. Run node scripts/finance-ops.cjs indexes against the intended database before traffic. This creates indexes; it does not drop indexes or seed records. MongoDB must support replica-set transactions. New financial collections are isolated from existing historical payment records.

The always-on server drains persisted provision deadlines every 15 seconds in bounded batches of 20. Multiple instances claim a 60-second MongoDB lease and use transactional, unique journal entries. Restarting the server does not lose deadlines. HTTP-only/serverless deployments must invoke node scripts/finance-ops.cjs settle from a persistent scheduler at least every minute; use the same database. Monitor due allocation count, old leases, blocked/admin-held records and ledger-to-wallet reconciliation. Never use browser clocks to release funds.

No history is converted into spendable demo balance automatically. Legacy signed projects retain their original work/release behavior and are blocked from new ledger funding until a separately audited, jointly agreed policy migration is authorized. Existing browser preview balances are not imported. Start the server wallet at zero and explicitly simulate a top-up.
