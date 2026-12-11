# Meridian English site and customer workspace

## Routes

| Route | Purpose | Data |
| --- | --- | --- |
| `/` | English product site, pricing, comparison and FAQ | Static, with a report calculated from synthetic records. No private API calls. |
| `/demo` | Interactive English report and a browser-only test CSV lab | Synthetic only. Applying a test replaces the displayed sample, not the server ledger. Reload discards it. |
| `/close-assistant` | Guided statement intake, a marked formatting error and the first payout review | Only the supplied synthetic statement; parsed and applied in browser memory, never uploaded. |
| `/command-center` | Interactive Money Recovery, Profit Guard, Cash Runway and Daily Command | Synthetic only, decisions and cash plans reset on reload. |
| `/workspace/command` | Decision desk, dated cash scenarios and saved follow-ups | Same invitation and session gate as `/workspace`; only that workspace’s evidence. |
| `/data-guide` | File schemas, blank templates and synthetic examples | Public and downloadable, no sign-in. |
| `/workspace` | English sign-in, invitation redemption, import review and reports | Disabled by default. A new customer sees a blank ledger after redeeming a valid invitation. |
| `/genel-bakis`, `/pazar-acilimi`, `/finans-defteri`, `/pilot`, other existing routes | Turkish dashboard / desks and the Turkish pilot | Original workflows. The old dashboard moved from `/` to `/genel-bakis`. |

The demo costs $0. Private-workspace subscription pricing, checkout, card payments, ongoing billing and live connectors are not configured. The close pilot retains its separate **₺10,000 + VAT** one-time proposal for one Trendyol store and three payouts, subject to agreed scope and safe intake. It is not an active subscription or a promise of production availability.

## Enable customer intake only after approval

1. Follow the [safe pilot data gate](pilot-guvenli-teslim.md). Use a separate approved HTTPS deployment, with restricted operator access and a dedicated PostgreSQL database. Agree on processing, retention, backups, deletion, support and the permitted dataset before taking real records. Test backups / rollback and tenant isolation with synthetic data first. No real files, credentials or customer identifiers in Arena, Git, chat, preview, or logs.
2. Run the build and deploy behind the real HTTPS origin. Start with `DATABASE_URL` (verified database TLS for remote connections), `MERIDIAN_ORIGIN=https://your-approved-host.example` (exact origin, no trailing slash or path), `MERIDIAN_ALLOW_SIGNUP=0`, and `MERIDIAN_CUSTOMER_UPLOADS=0`. Keep `MERIDIAN_PREVIEW_SITE` unset and run the [closed-mode preflight](pilot-devreye-alma.md). Only after the separate hosting, data and operating approvals, switch `MERIDIAN_CUSTOMER_UPLOADS` to `1`, restart, and verify `invite-only` on that deployment. Keep signup disabled for the existing Turkish route too. Never point preview or QA builds at customer state. Migrations 9, 10 and 11 add invitation metadata, the decision journal and per-account suspension respectively. Back up before upgrading. Stop old application instances before relying on the new account state.
3. From the operator's authorized terminal with the same environment variables exported, issue a code:

   ```sh
   npm run customer:invite -- issue seller@example.com "Seller workspace"
   ```

   The output is a **48-hour one-time secret**. Transfer it privately to the intended recipient, not in a URL, commit, message transcript or log. The database keeps the hash, not the code. Reissuing replaces an unused code. To revoke an unused invitation:

   ```sh
   npm run customer:invite -- revoke seller@example.com
   ```

   Revoking invitations does not revoke existing accounts/sessions. An email already held by an account, suspended or not, cannot be invited again. A code is bound to the email; it does not send email or prove mailbox ownership by itself. There is no self-service account recovery, MFA, team invitation, or billing in this release. Do not open collection until the required operational controls are in place.
4. At `/workspace`, select **Use an invitation**, enter the agreed email/code and set a password. A customer with an existing account can select **Sign in** instead. All customer report queries and writes use the authenticated workspace; the browser's workspace header is only a stale-session guard.

## First report

1. Download the appropriate template(s) at `/data-guide`. Begin with `sales.csv` in TRY. Enter one sales line per record; IDs and other reference values should not contain personal information. Optional `charges.csv`, `refunds.csv`, `allocations.csv`, `statement.csv`, `transfers.csv` use the same underlying event ledger as `/finans-defteri`. Do not upload raw marketplace exports, names, addresses, bank account details, full statements, or keys. See [Finance ledger](finance-ledger.md) for the exact underlying contracts.
2. Drop or choose a set of one to six templates. Meridian matches the exact ordered header, not the filename; there is no mapping or guessing of marketplace exports. The browser marks a blocked file, its logical CSV record (header = 1, blank records ignored), and the amount column for a malformed amount. Raw record values are not included in these errors. Replace the selected set with the corrected file(s). **Choose file slots manually** remains available when the drop selection is cleared.
3. Confirm authorization and TRY, then **Validate files**. No file is sent before this action. The server checks the complete package and saved ledger, including references, conflicts, posting dates and duplicates. The review shows new and duplicate counts, the resulting count and, when applicable, the first affected payout still needing review. Validation does not append ledger events. Private validation receives files over HTTPS; the app stores normalized events, filenames and receipts, not the original CSV bodies.
4. Select **Apply import**. The server rechecks file identity and version, and rejects stale reviews or conflicts. A successful new commit creates a version and, when the approved payout matches the committed receipt, **Open payout review** goes straight to that batch in Money Recovery at the exact saved version and date. The link does not grant access; it works only for the matching signed-in workspace. Newer data cannot change that review. Replays add no version or payout link; a new import with no affected payout needing review links to the report instead. A statement without independent bank evidence does not mark a payout as received.
5. Read the English summary, daily records, SKU rows and payout comparisons. A selected window ends on the latest recorded date in its channel/version (or today when no activity is recorded). Amounts are integer kuruş internally; UI renders TRY. Net sales are gross less seller discount and posted refunds. Recorded result subtracts eligible recorded expenses. Missing costs are flagged separately and must not be treated as true zero. Bank observations are a separate measure, not profit. A dash is unavailable evidence, not zero.
6. Select a recent ledger version to compare saved records. **Export visible report** exports the selected summary and shown rows (up to 8 SKUs and 6 payout batches) with scope and source mode, not a full ledger dump. Columns ending in `_minor` are in kuruş. **Open detailed ledger (Türkçe)** links to the same authenticated scope for full record evidence.

From your report, open **Daily Command** to work payout reviews, campaign checks, dated cash plans and operational follow-ups. Recheck a known payout across two versions without changing either report or its task state. New workspaces do not receive demo records or tasks. See the [Decision Desk guide](decision-desk.md) for sources, assumptions and limitations.

## Public rehearsal

At `/close-assistant`, use **Use sample with an error**, then **Replace with corrected sample** (or fix the downloaded practice file and select it again). The flagged `amount` is in CSV record 4. Confirm synthetic TRY data, select **Validate files**, then **Apply sample and open payout**. The practice review for `TY-1114-A` is built from the 16 statement records just applied and the prepared synthetic allocations and bank observations. The expected, statement and bank amounts are ₺813.25, ₺796.35 and ₺792.35. The −₺16.90 and −₺4.00 differences are independent comparisons, not a verified loss. The file-record proof and downloads come from this applied sample, not the separate `/command-center` demo. **Compare with sample v2** adds a simulated ₺4.00 bank observation to a comparison-only copy of that sample. The original review remains v1, and the statement gap and unresolved lines remain visible. Use **Preview comparison close sheet → Print / Save PDF** for the one-page handoff. Reload clears the rehearsal. The general `/demo#test-csv` lab still supports testing other synthetic rows locally, without a workspace or persistence.

## Verification

On the approved deployment, [run the read-only pilot preflight](pilot-devreye-alma.md) in `closed` mode before approving intake, and `invite-only` mode after the approved cutover. Neither result grants permission to handle seller data.

[Per-account suspension](customer-access.md) is an operator-only, explicitly confirmed action, not a browser setting or deletion workflow. It closes every session for the selected account and blocks fresh sign-in through both authentication routes. It does not undo already authorized requests, and restoring a backup taken before suspension requires reapplying the verified access decision before reopening.

Run [`npm run pilot:rehearse`](private-pilot-rehearsal.md) before scheduling an approved pilot. It exercises a production build over trusted loopback HTTPS with three synthetic workspaces. The pre- and post-suspension archives are restored into different fresh clusters. Recovery from the earlier cut refuses to start HTTPS until the exact suspension has been reapplied offline from a decision outside the archive. Both cuts preserve pinned financial evidence. A separate [post-removal recovery check](pilot-veri-yasam-dongusu.md#silmeden-sonra-arşivden-geri-dönüş) keeps a pre-removal restore offline even when the suspension marker survived. The rehearsal cannot point at a customer deployment or use existing data.

`npm run check`, `npm test`, `npm run build`. Run with a disposable `MERIDIAN_TEST_DATABASE_URL` to include native PostgreSQL tests. The customer tests cover opt-in policy, invite lifecycle, blank tenant, template matching, safe row diagnostics, invalid/stale imports, duplicate replay, pinned payout handoff, exact currency arithmetic and workspace isolation. [Cash Runway](cash-runway.md) additionally checks read-only forecasts, exact save retries, tracking conflicts and historical basis. A synthetic pass is not production seller acceptance. Keep one licensed/approved production deployment and operational sign-off separate from previews.
