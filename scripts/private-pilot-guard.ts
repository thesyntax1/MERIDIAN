export class PilotFailure extends Error {}
export function requirePilot(pass: unknown, message: string): asserts pass {
  if (!pass) throw new PilotFailure(message);
}

export class PilotBlocked extends PilotFailure {
  constructor(readonly code: "quarantined" | "missing_decision" | "decision_mismatch" | "lifecycle_app_running" | "lifecycle_scope_mismatch" |
    "missing_removal_record" | "removal_record_mismatch" | "removal_confirmation_mismatch" |
    "return_scope_mismatch" | "return_packet_mismatch" | "return_control_mismatch", message: string) { super(message); }
}

export async function expectBlock(work: () => Promise<unknown>, code: PilotBlocked["code"]) {
  try { await work(); }
  catch (error) {
    if (error instanceof PilotBlocked && error.code === code) return;
    throw error;
  }
  throw new PilotFailure(`The synthetic operation should have blocked: ${code}.`);
}
