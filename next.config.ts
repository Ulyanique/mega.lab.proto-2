import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Arena preview URLs vary per sandbox, but share the e2b.app suffix.
  allowedDevOrigins: ["*.e2b.app", "127.0.0.1", "localhost"],
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://*.e2b.app" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=()" },
      ],
    }];
  },
};

export default nextConfig;
