import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/api/**/*": ["./db/migrations/**/*"],
    "/admin/**/*": ["./db/migrations/**/*"],
  },
};

export default nextConfig;
