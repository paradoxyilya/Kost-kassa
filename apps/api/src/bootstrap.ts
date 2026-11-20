import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { env } from "./config/env";

// деньги в BigInt (тиыны), в json отдаём обычным числом, до 2^53 норм
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
  return Number(this);
};

// общая настройка, чтобы сервер и e2e тесты были одинаковые
export function configure(app: INestApplication): void {
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env().WEB_URL.split(",").map((s) => s.trim()), credentials: true });
  app.enableShutdownHooks();
}
