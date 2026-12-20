import { ServiceError } from "./auth";
import { isNonProductionVercelDeployment } from "./deployment-policy";

// The public demo deliberately has no working path to customer's private records.
export function customerEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  if (env.MERIDIAN_CUSTOMER_UPLOADS !== "1" || !env.DATABASE_URL || env.MERIDIAN_ALLOW_SIGNUP === "1" || env.MERIDIAN_PREVIEW_SITE === "1" || isNonProductionVercelDeployment(env)) return false;
  try {
    const url = new URL(env.MERIDIAN_ORIGIN ?? "");
    return url.protocol === "https:" && url.origin === env.MERIDIAN_ORIGIN
      && url.hostname !== "e2b.app" && !url.hostname.endsWith(".e2b.app");
  } catch { return false; }
}

export class CustomerError extends ServiceError {}
export function assertCustomerEnabled() {
  if (!customerEnabled()) throw new CustomerError(503, "Private customer access is off on this deployment. Use the synthetic demo instead.");
}
