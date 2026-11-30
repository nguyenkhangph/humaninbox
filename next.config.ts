import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These SDKs ship CJS + node built-ins; keep them out of the server bundle.
  serverExternalPackages: ["@selfxyz/agent-sdk", "@altananetwork/sdk"],
};

export default nextConfig;
