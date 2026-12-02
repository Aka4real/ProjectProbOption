import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@prob-option/math", "@prob-option/sdk"],
};

export default nextConfig;
