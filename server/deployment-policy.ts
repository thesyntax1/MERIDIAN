export type DeploymentEnvironment = Readonly<Record<string, string | undefined>>;

/** Vercel Preview/custom non-production deployments must never open real intake. */
export function isNonProductionVercelDeployment(env: DeploymentEnvironment = process.env) {
  return [env.VERCEL_ENV, env.VERCEL_TARGET_ENV].some((value) => value !== undefined && value !== "production");
}
