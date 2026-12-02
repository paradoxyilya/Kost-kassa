import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// recaptcha грузится с google, поэтому его домены в script-src/frame-src.
// 'unsafe-inline' нужен из-за встроенного скрипта темы в <head> (next без nonce),
// 'unsafe-eval' - только в dev, его просит react-refresh
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://www.google.com/recaptcha/ wss://127.0.0.1:13579",
  "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const config: NextConfig = {
  // наружу версию фреймворка не отдаём
  poweredByHeader: false,
  devIndicators: false,  // в dev можно открыть сайт с телефона в той же wifi по IP компа.
  // без этого next блокирует служебные запросы с чужих адресов и страница не оживает.
  // *.trycloudflare.com - временная ссылка туннеля cloudflared, чтобы скинуть ссылку людям
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*", "26.*.*.*", "*.trycloudflare.com"],
  transpilePackages: ["@kassa/ui"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          // hsts только в проде: на localhost по http он залипает
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" }]),
        ],
      },
      {
        // чеки и apk кэшируются долго, остальное - не превращаем в вечные копии
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
  // веб и api на одном домене: /api/* уходит на api, cookie остаётся same-origin
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://localhost:4000"}/:path*` }];
  },
};

export default config;
