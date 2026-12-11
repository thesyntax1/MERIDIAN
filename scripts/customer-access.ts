import { runCustomerAccess, type CustomerAccessAction } from "../server/customer-access";

const usage = "Usage: npm run -s customer:access -- inspect | suspend --confirm <selectionSha256>\nRequires approved pilot settings and exact MERIDIAN_ACCESS_WORKSPACE_ID and MERIDIAN_ACCESS_ACCOUNT_ID. Inspect is read-only. Suspend is operator-only; neither command migrates the database or deletes workspace data. See docs/customer-access.md.";

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") { console.log(usage); return; }
  let operation: CustomerAccessAction;
  if (args.length === 1 && args[0] === "inspect") operation = { action: "inspect" };
  else if (args.length === 3 && args[0] === "suspend" && args[1] === "--confirm" && args[2].length === 64 && /^[0-9a-f]{64}$/.test(args[2])) {
    operation = { action: "suspend", confirmation: args[2] };
  } else { console.error(usage); process.exitCode = 2; return; }
  const result = await runCustomerAccess(process.env, operation);
  console.log(JSON.stringify(result));
  if (result.status === "blocked") process.exitCode = 1;
}

main().catch(() => { console.error("Could not confirm the customer access operation. Inspect the authorized account again."); process.exitCode = 1; });
