# Background browser notifications

Both portals serve `/push-worker.js`. Signed-in users enable notifications with a click.
Subscriptions are stored per browser and account; Notification documents queue Web Push on creation.
Committed notifications send without a connected browser tab or socket. Transactional notifications
dispatch only after commit. The Node server runs a durable queue every five seconds; transient
failures retry, and expired endpoints (404/410) are removed. Successful device deliveries are recorded.
Existing historical notifications are not backfilled. Clicking a push opens `/notifications` in its portal.

## Configuration
Install dependencies, then configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT in the backend.
Local keys have been generated once in `.env`; never commit that file or rotate keys on each restart.
Use the same keys in production secrets. VAPID_SUBJECT must be an https URL or mailto contact.
Frontends require HTTPS in production (localhost is allowed for development).

`node server.js` runs the retry worker continuously, including while browsers are closed.
Vercel functions await initial delivery but do not run the Node retry timer. To retain durable retries
on a serverless deployment, run an always-on worker that loads this service and database and calls
`startPushWorker()`, or arrange a protected scheduled job to invoke `drainPushQueue()`.
No production deployment or scheduler has been changed by this patch.

## Verification on a device
Sign in, click Enable notifications, and accept the browser permission. If blocked, open site settings,
set Notifications to Allow and reload. Close the portal tab, create a new notification using a normal
application or milestone action from the other account, and check the OS notification. Click it to reopen.
Repeat on both origins (localhost:3000 and localhost:3001), as permissions are separate.
Fully terminating a browser, disabling its background apps, OS notification settings or device sleep
can delay or prevent delivery; Web Push cannot override these settings. Denied permission cannot
be overridden by JavaScript. Automated tests mock push transport; no real users are messaged by tests.

Standalone retry worker for a serverless API: `node scripts/push-worker.js`. Run it on an always-on Node host with the same MongoDB and VAPID configuration as the API.
