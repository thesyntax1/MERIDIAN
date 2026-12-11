import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: ["*.e2b.app"],
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingExcludes: { "/*": ["./.local/**/*", "./.cache/**/*"] },
};

export default config;
