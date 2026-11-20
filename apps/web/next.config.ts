import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,  // в dev можно открыть сайт с телефона в той же wifi по IP компа.
  // без этого next блокирует служебные запросы с чужих адресов и страница не оживает.
  // *.trycloudflare.com - временная ссылка туннеля cloudflared, чтобы скинуть ссылку людям
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*", "26.*.*.*", "*.trycloudflare.com"],
  transpilePackages: ["@kassa/ui"],
  // веб и api на одном домене: /api/* уходит на api, cookie остаётся same-origin
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://localhost:4000"}/:path*` }];
  },
};

export default config;
