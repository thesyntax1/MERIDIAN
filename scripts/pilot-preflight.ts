import { pilotPreflight, type PilotPreflightOptions } from "../server/pilot-preflight";

const usage = "Usage: npm run -s pilot:preflight -- [--expect closed|invite-only] [--verify-deployment]\nWithout --verify-deployment this only checks exported configuration; it does not connect.\nRun probes only against an approved deployment and its PostgreSQL. No writes, invitations or uploads.";

function options(args: string[]): PilotPreflightOptions | null {
  const out: PilotPreflightOptions = { expect: "closed", verifyDeployment: false };
  let sawMode = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--verify-deployment" && !out.verifyDeployment) out.verifyDeployment = true;
    else if (args[i] === "--expect" && !sawMode) {
      const mode = args[++i];
      if (mode !== "closed" && mode !== "invite-only") return null;
      out.expect = mode; sawMode = true;
    } else return null;
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") { console.log(usage); return; }
  const pick = options(args);
  if (!pick) { console.error(usage); process.exitCode = 2; return; }
  const result = await pilotPreflight(process.env, pick);
  console.log(JSON.stringify(result));
  if (result.status === "blocked") process.exitCode = 1;
  if (result.status === "configuration_only") process.exitCode = 2;
}

main().catch(() => { console.error("Pilot preflight failed before a report could be produced."); process.exitCode = 1; });
