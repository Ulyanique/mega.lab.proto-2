import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Arena preview URLs vary per sandbox, but share the e2b.app suffix.
  allowedDevOrigins: ["*.e2b.app", "127.0.0.1", "localhost"],
};

export default nextConfig;
