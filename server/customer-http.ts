import { describeLedgerIssue } from "../lib/customer-errors";
import { LedgerError } from "../lib/ledger/model";
import { ServiceError } from "./auth";
import { CustomerError } from "./customer-policy";
import { json } from "./http";

export function customerFailure(error: unknown, context: "auth" | "ledger" | "command" | "runway") {
  if (error instanceof CustomerError) return json({ error: error.message }, error.status);
  if (error instanceof LedgerError) return json(describeLedgerIssue(error), error.code === "conflict" || error.code === "limit" ? 409 : 422);
  if (error instanceof ServiceError) {
    const messages: Record<number, string> = {
      400: context === "auth" ? "Check your email and password. New passwords must have at least 12 characters and fit within 256 bytes." : context === "runway" ? "This cash plan request isn't valid." : context === "command" ? "This decision desk request isn't valid." : "The request is not valid. Validate the same files again before importing.",
      401: context === "auth" ? "We couldn't sign you in with those details." : "Your session or workspace changed. Sign in again before retrying.",
      403: "This request isn't authorized from this address.", 413: context === "command" ? "The decision exceeds the request size limit." : "The request exceeds the upload size limit.", 415: "This endpoint accepts JSON requests only.",
      429: "Too many attempts. Try again later.",
      409: context === "auth" ? "An account could not be created. If you already have an account, sign in." : "The files or ledger version changed. Validate the current files again.",
    };
    return json({ error: messages[error.status] ?? "The private request could not be completed." }, error.status);
  }
  // Never log file bodies, identities, or invitation codes.
  console.error(`MERIDIAN: customer ${context} request failed (${error instanceof Error ? error.name : typeof error})`);
  return json({ error: "This service couldn't complete your request. Please try again." }, 500);
}
