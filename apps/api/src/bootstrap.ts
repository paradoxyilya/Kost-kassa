import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { env } from "./config/env";

// Деньги хранятся в BigInt (тиыны); в JSON уходят целым числом — безопасно до 2^53.
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
  return Number(this);
};

/** Общая настройка приложения — одинаковая для сервера и e2e-тестов. */
export function configure(app: INestApplication): void {
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env().WEB_URL.split(",").map((s) => s.trim()), credentials: true });
  app.enableShutdownHooks();
}
