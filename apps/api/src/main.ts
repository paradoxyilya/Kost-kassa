import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { cleanupOpenApiDoc } from "nestjs-zod";
import { AppModule } from "./app.module";
import { configure } from "./bootstrap";
import { env } from "./config/env";
import { MemoryLogger } from "./infra/memory-logger";

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: new MemoryLogger() });
  // не "1", иначе если ходить в api напрямую можно подсунуть свой X-Forwarded-For и обойти лимиты
  const trust = env().TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(trust) ? Number(trust) : trust === "true" ? true : trust === "false" ? false : trust.split(",").map((s) => s.trim()));
  if (env().DEV_MAILBOX === "true" && env().SMTP_URL) new Logger("Kassa").warn("DEV_MAILBOX включён вместе с SMTP: любой, кто откроет /dev/mail, увидит коды входа. Выключите его, когда почта настроена.");
  configure(app);

  const doc = new DocumentBuilder().setTitle("Kassa API").setDescription("REST API облачной ERP Kassa. Суммы — целые тиыны.").setVersion("1.0").addBearerAuth().addApiKey({ type: "apiKey", in: "header", name: "X-Api-Key", description: "Ключ из Настройки -> Интеграции (kassa_...)" }, "api-key").build();
  SwaggerModule.setup("docs", app, cleanupOpenApiDoc(SwaggerModule.createDocument(app, doc)), { jsonDocumentUrl: "docs/openapi.json" });

  await app.listen(env().PORT);
  new Logger("Kassa").log(`API: http://localhost:${env().PORT} · документация: /docs`);
}

void main();
