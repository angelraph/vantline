import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@vantline/model", "@vantline/config"],
  // Blink clients fetch /actions.json from the site root.
  async headers() {
    return [
      { source: "/actions.json", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/embed/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
    ];
  },
  // Anchor's browser build still references Node built-ins in code paths the app never calls.
  webpack(config, { isServer }) {
    if (!isServer) config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, os: false, crypto: false };
    return config;
  },
};

export default nextConfig;
