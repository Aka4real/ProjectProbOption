import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@prob-option/math", "@prob-option/sdk"],
  turbopack: {
    resolveAlias: {
      fs: { browser: "./src/lib/empty-node-stub.ts" },
      path: { browser: "./src/lib/empty-node-stub.ts" },
      os: { browser: "./src/lib/empty-node-stub.ts" },
    },
  },
};

export default nextConfig;
