# SHOP staging candidate 2

Based on R3NiRN1/SHOP main ef5877086bf907a04a71c598595bf9580fa783d8.
The ZIP includes a standalone pilot and a patch against the original repository.
Keep the extracted ZIP outside the checkout. The patch includes the pilot.

## Changes and scope

- Default Next.js catalogue remains enquiry-only. Manual mode uses the existing
  published varieties and operator authentication. It includes search, basket,
  quantity limits, GBP subtotals, an email draft with a request code, and
  an authenticated order desk at /admin/orders. Nothing is sent automatically.
- The operator pastes the code, checks the request against the email, confirms
  availability, agrees delivery and payment separately and records fulfilment.
  A code is untrusted input, neither proof of purchase nor a payment token.
  Verify current names and prices before confirming. Customers must retain
  correspondence because the order record deliberately omits contact details.
- The standalone Node pilot uses SQLite and fictional records adapted from #110.
  It shares the basket, order logic and product validation with the web build.
  It never reads DATABASE_URL. Its local profile editor does not configure the
  Next.js deployment. The Next.js build has no test-data loader.
- Adapts #82's price snapshots, deduplication, transaction and reversal patterns.
  Optional Stripe sandbox exercises are described below.
  Order events include actor and stock changes. Direct catalogue edits do
  not provide a complete inventory ledger. Keep slugs stable and unpublish
  discontinued products. Do not repurpose a listing for a different product.
- For the repair branch, see the dependency and check settings in README.md. #91 overlaps main. #94,
  #108 and #109 remain separate from this candidate.

## Staging only

Use a clean isolated branch at the stated base. From the repository root run
`git apply --check /path/to/SHOP-staging.patch` and then
`git apply /path/to/SHOP-staging.patch`. Do not apply twice.
Use the repository's pinned Node and pnpm, README configuration, and a new
disposable PostgreSQL database. Do not point staging at real data.
Run `pnpm run setup`, then `pnpm -C apps/web exec prisma migrate deploy`
against that disposable database only. The additive migration creates
ManualRequest and RequestProduct. Regenerate Prisma after schema changes.
Set the existing valid auth, contact and database variables plus the following
in the web environment. Restart after changing them.

```dotenv
SHOP_MODE=manual
SHOP_NAME="SHOP"
SHOP_TITLE="Browse our collection"
SHOP_LABEL="Catalogue"
SHOP_INTRO="Choose items to request by email."
SHOP_POLICY="Contact us for availability and delivery details."
SHOP_THEME=forest
```

Theme options are forest, ocean and plum. Use distinct deployments, secrets
and databases per shop. A valid SHOP_CONTACT_EMAIL and a database-backed
catalogue are required to display the manual storefront. Set up one fictional
published item from /admin/varieties and verify the flow in START-HERE.txt,
using the copied basket code in Admin → Orders instead of a local transfer.
Use `pnpm dev` for local development. For rollback, stop new requests,
reconcile open orders and remove SHOP_MODE. Preserve the order tables and
stock history. Disabling the feature does not reverse fulfilled orders.

## Check the code before any deployment

This is a cumulative patch against the original base. If you already applied
the first patch, use a separate clean checkout. Do not reset a working branch.
The ZIP includes the source subset needed for local checks. It is not a full
clone. Only the patched Next.js app includes OIDC, private lots and sandbox
checkout. The Windows launcher always starts the isolated SQLite pilot.

In the extracted ZIP or the patched tree, run this with Node 24.

    node --test pilot/check.mjs pilot/acceptance.mjs pilot/readiness.mjs pilot/restore-check.mjs

For the complete application, use a fresh checkout with Node 24.20.0 and
pnpm 11.25.0. After applying the patch and before creating any environment
files, run the following manually with a local Docker engine and no real
database variables. The integration suite clears its test tables. Never run
it on an existing database. The helper generates a new random password and
starts PostgreSQL 17.6 on a random loopback port. It removes that container
on exit. It may download the official image.

    pnpm install --frozen-lockfile
    pnpm audit --audit-level low
    node pilot/postgres-check.mjs
    pnpm lint
    pnpm typecheck
    pnpm test

Check the deployment build and the repository's separate disposable browser
suite with the configuration in .github/workflows/ci.yml. Do not run destructive
tests against staging or live data. Do not suppress errors or merge on the
strength of local checks alone. Rehearse migration and restoration separately
with synthetic legacy data. No database schema downgrade is supplied.

After the default Chromium suite, stop the test server and run
`pnpm -C apps/web exec playwright test --config playwright.manual.config.ts`
in the same disposable browser test environment. It starts a fresh standalone
process for the manual order flow, with hosted payments off. The test uses
the repository's fictional browser fixtures and checks stock in PostgreSQL.

## Named staff and grower access in staging

Choose a trusted OpenID Connect issuer. Register the exact callback
https://YOUR-HOST/api/auth/callback/shop-staff. Require MFA in the provider
for every staff user. Confirm the provider issues signed ID tokens containing
an exact, documented MFA assurance class in acr, supports discovery, PKCE,
state and nonce and returns a stable sub. Requesting acr alone does not prove
MFA. Test a lower-assurance login and verify denial. Use an HTTPS origin
without a trailing slash for NEXTAUTH_URL. Set AUTH_SECRET to fresh random
secret material. Keep the following values in server-only configuration.

- SHOP_AUTH=oidc selects the staff provider and removes password login.
- SHOP_ISSUER is the exact HTTPS issuer URL without a trailing slash.
- SHOP_CLIENT_ID and SHOP_CLIENT_SECRET belong to this application.
- SHOP_MFA_ACR is the required exact assurance class.
- SHOP_STAFF is a JSON array. Replace all placeholders with verified values.
  Map a grower only to a reviewed existing Grower.id in this database.

    [{"sub":"ADMIN_SUB","alias":"owner","role":"ADMIN","version":"v1"},{"sub":"GROWER_SUB","alias":"grower_a","role":"GROWER","growerId":"EXISTING_GROWER_ID","version":"v1"}]

Maintain at least one named admin. Use unique aliases and subjects. Unset
legacy ADMIN_EMAIL and ADMIN_PASSWORD for this mode, and rotate AUTH_SECRET
when switching modes. Never assign by email alone. Provisioning, recovery
and MFA enrolment belong to the identity provider. The app has no invitation
console. Remove a grant or bump its version and restart every instance to
invalidate its previous sessions. Use a fresh version when restoring a grant.
IdP suspension alone will not immediately invalidate an existing local JWT.
For emergency global revocation rotate AUTH_SECRET on all instances.

Sign in via /admin. A grower goes to /grower and may add and edit their own
private lot notes, pack formats and provenance. Granting access implies no
ownership of genetic material. The records do not publish to listings or
drive stock. The order ledger still counts Variety units. Editors, public
grower stories and linked per-lot stock are outstanding.

## Hosted checkout exercise

Leave SHOP_PAYMENTS unset for manual orders. Use a dedicated Stripe sandbox,
an isolated HTTPS staging origin and fictional orders only. Never use a live
key. Set SHOP_PAYMENTS=stripe-test, STRIPE_TEST_KEY to the sandbox secret key
and STRIPE_TEST_WEBHOOK_SECRET to the signing secret for this endpoint.
Configure the sandbox to send checkout.session.completed and
checkout.session.expired to /api/payments/webhook. Use a single Stripe
account and one store per environment. No subscriptions or connected accounts.

1. Import a pending request for at least £1. Choose Reserve for Stripe test
   instead of Confirm. This holds stock and issues a hosted card checkout.
   The admin opens the link for testing. No automatic customer email is sent.
2. In the sandbox, test success and refusal. Closing the browser or returning
   to the shop never proves payment. Only provider reconciliation can mark a
   test order paid. Refresh the desk after delivery. Replay the webhook and
   verify exactly one deduction. Attempt fulfilment before payment.
3. Leave another session unpaid. The requested expiry is one hour. The
   verified expiry event or Check test payment releases the reservation.
   There is no scheduled poller. A missed event requires manual reconciliation.
4. Test a partial and full refund from the sandbox dashboard. Choose Check
   test payment after each. Neither returns physical stock automatically.
   A dispute, unverified charge or mismatched amount requires manual review.
5. If a creation response was lost, retry the same order using Check test
   payment. Never create another order to clear a hold. If the request remains
   stuck or has passed its expiry without a linked session, stop new checkouts,
   inspect the provider dashboard by reference and reconcile before releasing
   anything. There is no automatic recovery for unlinked sessions.
6. Before removing test configuration, reconcile all open sessions. Disable
   new checkouts, rotate sandbox credentials if exposed and retain redacted
   audit evidence. Do not promote these settings to production.

Provider references
- https://next-auth.js.org/configuration/providers/oauth
- https://docs.stripe.com/api/checkout/sessions/create
- https://docs.stripe.com/api/checkout/sessions/object
- https://docs.stripe.com/webhooks/signature

## Original pilot verification record, before the GitHub checks on 17 December 2026

| Check | Result |
| --- | --- |
| Local Node 24.24 tests | 19 passed. Includes HTTP and SQLite, an isolated file restore, mocked identity/session and database boundaries, simulated Stripe and signed test payloads. |
| WebKitGTK 2.54.3 | Passed local pilot flow. Width checks at 1280, 375 and 320 px. Flow at 320 px used scripted confirmation. |
| Source patch | Applied to the matching retrieved GitHub baseline files. |
| Next.js, Prisma and real PostgreSQL | Unverified. Dependency installation blocked and PostgreSQL and Docker unavailable on this runner. |
| Identity provider, hosted sandbox and public webhooks | Unverified. No external accounts connected or transactions made. |
| Release approval | Withheld. No deployment, live processing, merge or scheduled task. |

The WebKit check uses Python 3, libwebkit2gtk-4.1 and a graphical display.
Run python pilot/webkit-check.py on a Linux test desktop. Chromium requires
Playwright and a browser installation. The optional check is
node pilot/browser-check.cjs. Windows, Android, screen reader and keyboard
acceptance are still required. Confirm PostgreSQL backup restoration,
rate limits across instances, HTTPS and proxy settings, independent security
review, provider fees and merchant eligibility, privacy, returns, tax, shipping,
seed marketing review and owner approval before any real transaction.
