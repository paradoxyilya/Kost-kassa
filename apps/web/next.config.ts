import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,  // Режим разработки: открывать сайт с телефона в той же сети (Wi-Fi) по IP компьютера.
  // Без этого Next.js блокирует служебные запросы с чужих адресов и страница не оживает.
  // *.trycloudflare.com — временная публичная ссылка туннеля Cloudflare (cloudflared) для проверки с телефона.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*", "26.*.*.*", "*.trycloudflare.com"],
  transpilePackages: ["@kassa/ui"],
  // Веб и API на одном домене: /api/* уходит на сервер API. Cookie сессии остаётся same-origin.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://localhost:4000"}/:path*` }];
  },
};

export default config;
