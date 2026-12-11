import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Arena preview URLs vary per sandbox, but share the e2b.app suffix.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
