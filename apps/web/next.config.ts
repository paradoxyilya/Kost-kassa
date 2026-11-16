import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  transpilePackages: ["@kassa/ui"],
  // Веб и API на одном домене: /api/* уходит на сервер API. Cookie сессии остаётся same-origin.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://localhost:4000"}/:path*` }];
  },
};

export default config;
