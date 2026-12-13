import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { version } from "../package.json";
import { schemaVersion } from "../server/schema";
import { readBounded, sha256 } from "./pilot-io";
import { exerciseSource, verifyAfterRemoval, verifyRemovalRestore, verifyRestore } from "./private-pilot-checks";
import { expectBlock, PilotFailure, requirePilot } from "./private-pilot-guard";
import { returnByteLimit, verifyDeliveredReturn, type ReturnPermit } from "./private-pilot-return";
import { pilotTools, privatePilotRuntime } from "./private-pilot-runtime";

const rule = "MERIDIAN-PRIVATE-PILOT-1";
const say = (line: string) => console.error(`[private pilot] ${line}`);
async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: npm run pilot:rehearse\nSynthetic only. Requires Node.js 22+, OpenSSL, and native PostgreSQL server/client tools.\nSet MERIDIAN_PILOT_PG_BIN if pg_config --bindir does not locate them. See docs/private-pilot-rehearsal.md.");
    return;
  }
  requirePilot(args.length === 0, "This synthetic rehearsal takes no URL, credentials, files, or other arguments. Use --help.");
  const controller = new AbortController(), { signal } = controller;
  const interrupt = () => controller.abort();
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  try {
    say("Preflight: local tools only. Existing databases and preview endpoints are not used.");
    const tools = await pilotTools(signal);
    say(`Native rehearsal PostgreSQL: ${tools.postgres}.`);
    const work = await mkdtemp(join(tmpdir(), "meridian-private-pilot-"));
    const stops: (() => Promise<void>)[] = [];
    let step = "prepare the isolated build";
    let cleaned = true;
    const started = performance.now();
    let report;
    try {
      const run = await privatePilotRuntime(process.cwd(), work, tools, signal, (stop) => stops.push(stop));
      say("Build: production Next.js in a temporary directory, without project .env files.");
      await run.build();
      step = "source stack and API checks";
      say("Exercise: new PostgreSQL + loopback HTTPS; approval, pinned CSV, isolation and scoped account suspension.");
      const source = await run.cluster("source");
      // The independent recipient-side selection and seal are not read from the delivered packet.
      const returnPath = join(work, "synthetic-financial-return.json");
      let returnWitness: { permit: ReturnPermit; seal: string } | undefined;
      let app = await run.privateApp(source);
      const scenario = await exerciseSource(app, {
        restart: async (mode, afterSuspension) => {
          say(afterSuspension ? "Restart: the selected account must still be suspended; other sessions and evidence must still work." :
            mode === "closed" ? "Pause: restart on the same synthetic cluster and deny a reviewed import." :
            "Resume the synthetic stack only: check the same sessions, ledger and pinned evidence.");
          await app.stop();
          app = await run.privateApp(source, mode);
          return app;
        },
        keepFinancialReturn: async (permit, packet) => {
          say("Return: save the four approved synthetic CSVs with a separate delivery witness.");
          requirePilot(!returnWitness, "The financial return is delivered only once in the rehearsal.");
          await writeFile(returnPath, packet, { mode: 0o600, flag: "wx" });
          returnWitness = { permit, seal: sha256(packet) };
        },
        backupBeforeSuspension: async (csv) => {
          say("Back up before suspension: keep the returned report separately and archive without sessions or invitations.");
          await run.keepReturnedCsv(source, csv);
          await run.backup(source, "before");
        },
      });
      step = "post-suspension backup and restore";
      say("Back up after suspension: stop the source app, archive the newer cut, then stop source PostgreSQL.");
      await app.stop();
      await run.backup(source, "after");
      await source.stop();
      say("Restore the newer cut: verify the retained suspension and absent grants before starting loopback HTTPS.");
      const newer = await run.cluster("after");
      const backup = await run.restore(newer);
      step = "verify newer restored evidence";
      const newerApp = await run.privateApp(newer);
      const { evidence } = await verifyRestore(newerApp, scenario);
      await newerApp.stop();
      await newer.stop();

      step = "pre-suspension restore in quarantine";
      say("Restore the older cut into another fresh cluster. Neither app nor HTTPS may start until reconciliation.");
      const older = await run.cluster("before");
      const preSuspensionBackup = await run.restore(older);
      await expectBlock(() => run.privateApp(older), "quarantined");
      await expectBlock(() => run.reapplyOlderSuspension(older), "missing_decision");
      const crossedDecision = { ...scenario.decision, workspaceId: scenario.originalSessions[1].workspace };
      await expectBlock(() => run.reapplyOlderSuspension(older, crossedDecision), "decision_mismatch");
      await expectBlock(() => run.privateApp(older, "closed"), "quarantined");
      say("Reconcile offline: reject a missing or mismatched decision and the old source pin; inspect and verify the exact suspension on this target.");
      await run.reapplyOlderSuspension(older, scenario.decision);
      step = "verify older restored evidence after reconciliation";
      say("Verify over loopback HTTPS: both sign-in routes deny the suspended account and the other workspaces retain their pinned evidence.");
      const olderApp = await run.privateApp(older);
      const { evidence: olderEvidence, controlSessions } = await verifyRestore(olderApp, scenario);
      requirePilot(isDeepStrictEqual(olderEvidence, evidence), "The two recovered cuts must produce the same pinned financial evidence.");

      step = "offline synthetic lifecycle";
      say("Lifecycle: refuse a running stack and wrong scope, then exercise rollback and scoped removal in the disposable older copy.");
      await expectBlock(() => run.removeSyntheticWorkspace(older, scenario.decision), "lifecycle_app_running");
      await olderApp.stop();
      await expectBlock(() => run.removeSyntheticWorkspace(older, crossedDecision), "lifecycle_scope_mismatch");
      const removal = await run.removeSyntheticWorkspace(older, scenario.decision);
      step = "verify control reports after synthetic removal";
      say("Verify both unaffected workspaces with their existing control sessions, using the same pinned report and CSV comparisons.");
      const removedApp = await run.privateApp(older);
      await verifyAfterRemoval(removedApp, scenario, controlSessions);
      await removedApp.stop();
      await older.stop();

      step = "independent offline inspection of the retained older archive";
      say("Retention: inspect the unchanged older archive in a separate offline cluster and compare the previously returned CSV.");
      const retained = await run.cluster("retained");
      const { restoreMs } = await run.restore(retained);
      await expectBlock(() => run.privateApp(retained), "quarantined");
      const retainedArchive = await run.verifyRetainedCopy(retained);
      await retained.stop();

      step = "post-removal recovery in quarantine";
      say("Recover again: the newer archive contains the suspension, but must not reopen before the separate removal decision is verified.");
      const recovery = await run.cluster("recovery");
      const recoveryTiming = await run.restore(recovery);
      await expectBlock(() => run.privateApp(recovery), "quarantined");
      await expectBlock(() => run.inspectRemovalReplay(recovery, crossedDecision), "removal_record_mismatch");
      await expectBlock(() => run.replaySyntheticRemoval(recovery, scenario.decision, scenario.decision.sourceSelectionSha256), "removal_confirmation_mismatch");
      const targetPin = await run.inspectRemovalReplay(recovery, scenario.decision);
      await expectBlock(() => run.privateApp(recovery, "closed"), "quarantined");
      say("Reconcile removal offline: confirm this target and remove only the archived subject, without re-seeding dependency rows.");
      const replay = await run.replaySyntheticRemoval(recovery, scenario.decision, targetPin);

      step = "verify the reconciled recovery over HTTPS";
      say("Check both login surfaces, grants, reviewed import and pinned controls on the reconciled synthetic recovery.");
      const recoveredApp = await run.privateApp(recovery);
      await verifyRemovalRestore(recoveredApp, scenario);
      await recoveredApp.stop();
      const recoveryChecks = await run.verifyRecoveryAfterAccessChecks(recovery);
      await recovery.stop();

      step = "verify the delivered financial return offline";
      say("Return verification: read the saved bundle with every rehearsal application and database stopped.");
      requirePilot(returnWitness, "The separately retained return witness is missing.");
      const returned = await readBounded(returnPath, returnByteLimit, { regularOnly: true });
      const financialReturn = verifyDeliveredReturn(returned, returnWitness.permit, returnWitness.seal);

      report = { rule, status: "synthetic_pass", appVersion: version, schemaVersion, postgres: tools.postgres,
        checks: ["invite_and_sign_in", "approval_and_duplicate_replay", "fixed_cut_payout_and_csv", "same_reference_tenant_isolation",
          "closed_intake_denies_existing_session_and_approved_import", "fresh_cluster_restore_and_reauthentication", "restore_rejects_prebackup_sessions_and_invites",
          "selective_account_suspension_survives_restore", "pre_suspension_restore_blocks_unreconciled_start",
          "pre_suspension_restore_reapplies_exact_account_offline", "lifecycle_requires_exact_offline_scope",
          "lifecycle_rollback_and_selective_workspace_removal", "lifecycle_preserves_pinned_control_reports",
          "older_archive_and_returned_export_outlive_removal", "post_removal_restore_blocks_without_reconciliation",
          "post_removal_restore_requires_record_and_fresh_target_pin", "post_removal_restore_reapplies_exact_scope_offline",
          "post_removal_restore_preserves_other_workspaces_and_denies_old_grants", "finance_return_scope_is_approved_before_fetch",
          "finance_return_blocks_anonymous_and_cross_workspace_export", "finance_return_recomputes_two_observed_and_one_pending_payout",
          "finance_return_verifies_offline_against_a_separate_delivery_seal"],
        evidence, backup, preSuspensionBackup,
        lifecycle: { ...removal, unaffectedWorkspaces: controlSessions.length, pinnedReportsUnchanged: true, retainedArchive: { ...retainedArchive, restoreMs } },
        removalRecovery: { cut: "post-suspension-pre-removal", restoreMs: recoveryTiming.restoreMs, removedArchivedRows: replay.removedRows,
          remainingScopedRowsBeforeHttps: replay.remainingScopedRows, pinnedReportsUnchanged: true, ...recoveryChecks },
        financialReturn, elapsedMs: Math.round(performance.now() - started) };
    } catch (error) {
      throw new PilotFailure(`${step}: ${signal.aborted ? "Interrupted." : error instanceof PilotFailure ? error.message : "Unexpected error."}`);
    } finally {
      for (const stop of stops.reverse()) {
        try { await stop(); } catch { cleaned = false; }
      }
      if (cleaned) {
        try { await rm(work, { recursive: true, force: true, maxRetries: 3 }); } catch { cleaned = false; }
      }
      if (!cleaned) {
        say(`Cleanup incomplete. Stop only the rehearsal processes before removing its temporary directory: ${work}`);
        process.exitCode = 1;
      }
    }
    requirePilot(cleaned && !signal.aborted, "No successful rehearsal receipt: cleanup failed or the run was interrupted.");
    say("Done. All temporary stacks, both archives, the synthetic return files and the removal record were removed.");
    console.log(JSON.stringify(report, null, 2));
  } finally {
    process.off("SIGINT", interrupt); process.off("SIGTERM", interrupt);
  }
}

main().catch((error: unknown) => {
  say(error instanceof PilotFailure ? error.message : "Could not run the synthetic rehearsal.");
  process.exitCode = 1;
});
