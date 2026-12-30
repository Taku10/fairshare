# FairShare v1.0.0 readiness

The current release is a prerelease. Public launch requires two unrelated households to use production independently without data leakage or known critical security issues.

## Repeatable local checks

Run with Node 22 and Docker from the repository root.

```sh
(cd server && npm ci && npm audit && npm test)
(cd client && npm ci && npm audit && npm run lint && npm run build && npm run test:e2e)
docker build -t fairshare-api:runtime-test server
scripts/smoke-runtime.sh
```

The smoke test uses a private Docker network and disposable MongoDB volume. It checks readiness, anonymous access denial, database interruption, recovery and clean SIGTERM exit. It does not exercise live Firebase credentials. The client overrides transitive gRPC until the Firebase Firestore dependency accepts a patched version. Recheck this override when upgrading Firebase.

## Staging rollout

1. Record the current application image digests and deployment revision. Verify a restorable backup and [migration status](MIGRATION.md). Check production authentication settings and confirm the unprivileged API user can read mounted credentials.
2. Stage the API image first. Verify [both probes](API.md#internal-probes) directly on port 5000 before adding checks to the platform manifests. Keep the termination grace period at least 30 seconds for the 25-second shutdown deadline.
3. Start with these [Kubernetes probe settings](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/) and tune against staging measurements.

| Probe | Path | Period | Timeout | Consecutive failures |
| --- | --- | --- | --- | --- |
| Startup | /healthz | 2s | 2s | 30 |
| Liveness | /healthz | 10s | 2s | 3 |
| Readiness | /readyz | 5s | 2s | 2 |

4. Probe the client separately on port 80 at `/index.html`. Measure CPU and memory under load, then set requests and limits for both workloads. Verify an interrupted database removes the API from traffic without a restart loop. Confirm recovery and [graceful termination](https://expressjs.com/en/advanced/healthcheck-graceful-shutdown.html).
5. Rehearse rollback in staging. Restore the prior deployment revision and matching images together, including removal of probes unsupported by older images. Verify login, household isolation and chat. Record revision, timestamps and outcome.

## Remaining launch checks

- [ ] Coordinate Socket.IO rooms and revocation across replicas. Connect on replica A, remove membership on B and verify no further messages reach the removed user. Test delivery to remaining members on both replicas.
- [ ] Review per-process rate limits and proxy IP handling under load. Verify authentication, invitation limits and access denial with two real accounts in separate households.
- [ ] Complete CodeQL, image and secret scans. Review application, ingress and error logs for credentials, invitation codes and personal data.
- [ ] Apply staging probes and resource settings, exercise rollback and restore a backup into an isolated database. Verify record counts and membership boundaries before recording success.
- [ ] Set up dashboards, centralized logs, deployment visibility and alerts for errors and restarts. Assign incident ownership and test notification delivery.
- [ ] Verify deletion, removal and ownership transfer. Publish retention, privacy, support and applicable usage information.
- [ ] Record accessibility, responsive browser and production smoke results, including independent household use, before marking v1 stable.

## Incident response

Pause promotion and record the affected revision and time. For suspected data exposure, restrict affected access immediately and preserve sanitized evidence. Notify the incident owner, identify affected households and document follow-up. For deployment regressions, use the rehearsed rollback above. Verify recovery with independent accounts and record the incident timeline, impact and corrective actions.
