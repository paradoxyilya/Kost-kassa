import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";
import { json, urlencoded } from "express";
import helmet from "helmet";
import { stripNulBytes } from "./common/strip-nul-bytes";
import { env } from "./config/env";

// деньги в BigInt (тиыны), в json отдаём обычным числом, до 2^53 норм
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
  return Number(this);
};

// Лимит применяется до валидации DTO.
const BODY_LIMIT = "256kb";

// общая настройка, чтобы сервер и e2e тесты были одинаковые
export function configure(app: INestApplication): void {
  const prod = env().NODE_ENV === "production";
  // заголовки версий наружу не отдаём: nginx чистит своё, но пусть и тут не светится
  const express = app.getHttpAdapter().getInstance() as { disable: (key: string) => void };
  express.disable("x-powered-by");

  app.use(
    helmet({
      // CSP для api: ответы почти всегда json, где CSP не действует. Но под SWAGGER=on
      // тот же сервер отдаёт страницу swagger-ui, а ей нужны свои скрипты и стили -
      // поэтому 'self' и inline, иначе документация открывается пустым листом
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          "default-src": ["'none'"],
          "script-src": ["'self'", "'unsafe-inline'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:"],
          "connect-src": ["'self'"],
          "frame-ancestors": ["'none'"],
          "base-uri": ["'none'"],
          "form-action": ["'none'"],
          ...(prod ? { "upgrade-insecure-requests": [] } : {}),
        },
      },
      // hsts включаем только в проде, иначе локальный http навсегда залипнет в https
      hsts: prod ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false,
      referrerPolicy: { policy: "no-referrer" },
      crossOriginResourcePolicy: { policy: "same-site" },
      crossOriginOpenerPolicy: { policy: "same-origin" },
      dnsPrefetchControl: { allow: false },
      frameguard: { action: "deny" },
      noSniff: true,
      xssFilter: true,
      hidePoweredBy: true,
    }),
  );
  app.use(cookieParser(env().APP_SECRET));
  app.use(stripNulBytes);
  // тело режем на входе, чтобы гигантский json не жрал память
  app.use(json({ limit: BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: BODY_LIMIT }));

  // Origin строго из списка. Креды (cookie) разрешены, поэтому никаких "*"
  app.enableCors({
    origin: env().WEB_URL.split(",").map((s) => s.trim()),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    maxAge: 600,
  });
  app.enableShutdownHooks();
}
