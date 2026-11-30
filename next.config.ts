import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Bundle the Self and Altana SDKs instead of require()-ing them at runtime:
  // @selfxyz/agent-sdk is CommonJS but require()s the ESM-only @noble/ed25519,
  // which crashes on some Node runtimes (ERR_REQUIRE_ESM on Vercel).
  transpilePackages: ["@selfxyz/agent-sdk", "@altananetwork/sdk"],
};

export default nextConfig;
