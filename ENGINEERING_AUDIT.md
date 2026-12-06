# Engineering Audit

## Scope and verification

This review covered the PostgreSQL/Prisma application, its API route handlers, authentication and authorization, order/payment transitions, upload and delivery tracking, and the repository's deployment configuration. The review was read-only against the configured database; it did not apply migrations, alter production infrastructure, or contact payment, email, Cloudinary, or courier providers.

Verification performed:

- `npx tsc --noEmit` — passed after remediation.
- `npm run build` — passed after remediation.
- Targeted ESLint on all changed application files — no errors; one existing React Hook dependency warning remains in `CheckoutPage.tsx`.
- `git diff --check` — passed.
- Admin permission smoke checks — passed, including denial when the sub-role is absent.
- The full ESLint run during the initial audit reported 35 errors and 60 warnings across the existing codebase. Those unrelated findings were not changed as part of this remediation.
- No automated test suite is configured. The targeted checks above do not replace endpoint integration tests.

## Additional readiness verification (2026-12-06)

After the initial audit, the operator approved and applied `20261206111500_user_active_seconds` to the connected PostgreSQL database. `prisma migrate status` reports the schema is up to date. A production build passed TypeScript and static generation; a standalone `npx tsc --noEmit` also passed.

- A PostgreSQL check-constraint probe rejected an invalid location rating inside a transaction, and the original value remained unchanged after rollback.
- Production-build API smoke tests passed for login/session lookup, heartbeat, profile access and update, public-profile privacy, admin authorization, logout-cookie clearing, user listing, and transaction period summaries.
- A temporary test account was created directly for API checks and deleted afterward. The heartbeat test also updated activity telemetry on an existing admin account.
- Public storefront pages and feed, shops, locations, products, search, trending, delivery quote, and delivery booking endpoints returned expected responses. Delivery quote and booking correctly returned `503 DELIVERY_NOT_CONFIGURED`.
- The connected dataset contains one admin and seven locations, with no shops, products, orders, feed posts, or demand records. Marketplace transaction and ranking behavior therefore remains unverified against populated data.
- The latest full ESLint run reported 35 errors and 58 warnings. No automated test suite is configured. Docker is unavailable in the test environment, so the container image and deployment workflow were not exercised.
- Public API timings were sampled sequentially at low volume only; this was not a load test. Configured SMTP was not contacted during these tests.

## Findings and remediation

| Priority | Finding | Status and evidence |
|---|---|---|
| P1 | Anonymous profile lookups returned the full client user object, including contact details, exact coordinates, address, and admin metadata. | **Fixed.** Public profile responses now use a restricted DTO. Only the authenticated account owner receives the full client user object. Public shop responses omit the owner's account email and business registration number; authenticated owner/admin detail responses retain authorized fields. |
| P1 | An administrator with a missing sub-role could receive super-admin permissions by default. | **Fixed.** Server authorization and the Users page now fail closed when no explicit `adminRole` is present. The connected database check found zero administrator rows with a null sub-role at the time of review. |
| P1 | Airtel Money order creation had no server-side provider verification, while delivery completion and admin release could mark payment paid and release escrow. | **Mitigated fail-closed.** Checkout now defaults to cash pickup and disables Yango delivery; the order API rejects Yango/Airtel orders. Completion and admin release reject Airtel orders unless `paymentStatus` is already `Paid`; admin release also requires a delivered order and a releasable escrow state. Cash admin release requires an audit note. There is still no provider callback or trusted payment-verification integration. |
| P1 | Deployment does not apply Prisma migrations, and the runtime image does not include migration assets/configuration. | **Open.** The operator-approved activity migration has now been applied to the connected database and verified. The deployment workflow and runtime image still do not provide a repeatable migration process; future schema changes could leave production code and the database out of sync. Agree on a backward-compatible migration and rollback process before launch. |
| P1 | The production deployment workflow publishes the app on port 80, while the repository's Nginx TLS configuration is not used by that workflow. | **Unverified.** External TLS termination, ingress rules, and the live EC2 configuration were not accessible to this review. Confirm HTTPS enforcement and avoid exposing the container directly if TLS is expected from Nginx. |
| P2 | Uploads were unauthenticated and multipart parsing happened before the existing per-file size check. | **Partially fixed.** Upload now requires a valid session and rejects declared request bodies above 52 MiB before parsing. Existing per-file limits still apply. Add an ingress-level body limit and a persistent or account-based upload rate limit; requests without a `Content-Length` header still rely on platform-level limits. |
| P2 | Delivery tracking tokens remained usable after terminal order states. | **Partially fixed.** Token lookup now permits only approved or active-delivery orders, so delivered, completed, and cancelled orders no longer expose tracking details. Tokens do not yet have a time-based expiry while an order remains active. |
| P2 | Password changes did not invalidate earlier sessions. | **Fixed.** Session verification now checks JWT issue time against `passwordChangedAt`; newly issued tokens use a timestamp that allows same-second password changes to invalidate prior tokens. |
| P2 | The password reset page was not connected to a reset API flow. | **Open.** No password-reset endpoints were present in the reviewed API routes. |
| P2 | No visible rate limiting protects login or administrator login attempts. | **Open.** Email-verification resend has a local in-memory limiter, but equivalent controls were not found on the login routes. Confirm trusted proxy/IP handling before adding IP-based throttling. |
| P2 | Administrators can record refunds without an evidenced payment-provider refund operation. | **Open.** The current refund action updates application payment/escrow state but has no provider confirmation mechanism. Treat historical Airtel refunds as manual external operations until a provider workflow is specified; the application cannot attest that funds were returned. |

## Database and operational notes

- The Users dashboard issue was caused by querying `active_seconds` before its migration was deployed. The page now surfaces API failures instead of presenting them as an empty user list. The approved migration is now applied, and the authenticated Users API returned the expected user count.
- The admin transactions summary now includes the `periods` object expected by the page.
- The initial audit was read-only. Subsequent operator-approved readiness checks applied the activity migration, updated heartbeat activity telemetry, and created then deleted a temporary test account.
- No commit or push was made.

## Recommended next work

1. Select and implement a trusted Airtel Money payment/refund integration, including authenticated provider callbacks, idempotency, and reconciliation. Keep delivery checkout disabled until then.
2. Agree on and automate a backward-compatible production migration/rollback process for future schema changes.
3. Verify live HTTPS termination and EC2 ingress configuration.
4. Implement password reset and login abuse controls, then add endpoint-level regression tests for profile privacy, admin fail-closed behavior, upload authorization, tracking-token lifecycle, and payment/escrow transitions.
5. Address the existing full-lint baseline separately; the initial run reported 35 errors and 60 warnings.
