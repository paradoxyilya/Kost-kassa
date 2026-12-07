import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { cleanupOpenApiDoc } from "nestjs-zod";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import { configure } from "./bootstrap";
import { env } from "./config/env";
import { MemoryLogger } from "./infra/memory-logger";

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: new MemoryLogger() });
  // в проде за nginx стоит "1" - верим ровно одному хопу, тогда X-Forwarded-For от клиента не подделать
  const trust = env().TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(trust) ? Number(trust) : trust === "true" ? true : trust === "false" ? false : trust.split(",").map((s) => s.trim()));
  if (env().DEV_MAILBOX === "true" && env().SMTP_URL) new Logger("Kassa").warn("DEV_MAILBOX включён вместе с SMTP: любой, кто откроет /dev/mail, увидит коды входа. Выключите его, когда почта настроена.");
  configure(app);

  // документация api: локально всегда, в проде - по SWAGGER=on, и то под basic-auth
  // светить весь список из 150 ручек наружу незачем
  const { NODE_ENV, SWAGGER, SWAGGER_USER, SWAGGER_PASSWORD } = env();
  const requested = (SWAGGER ?? (NODE_ENV === "production" ? "off" : "on")) === "on";
  const hasCredentials = Boolean(SWAGGER_USER && SWAGGER_PASSWORD);
  const swaggerOn = requested && (NODE_ENV !== "production" || hasCredentials);
  if (requested && !swaggerOn) {
    new Logger("Kassa").warn("Swagger отключён: в production нужны SWAGGER_USER и SWAGGER_PASSWORD.");
  }
  if (swaggerOn) {
    if (hasCredentials) {
      app.use("/docs", (req: Request, res: Response, next: NextFunction) => {
        const header = req.headers.authorization ?? "";
        const decoded = header.startsWith("Basic ") ? Buffer.from(header.slice(6), "base64").toString("utf8") : "";
        if (decoded === `${SWAGGER_USER}:${SWAGGER_PASSWORD}`) return next();
        res.setHeader("WWW-Authenticate", 'Basic realm="Kassa API docs", charset="UTF-8"');
        res.status(401).send("Нужна авторизация документации");
      });
    }
    const doc = new DocumentBuilder().setTitle("Kassa API").setDescription("REST API облачной ERP Kassa. Суммы — целые тиыны.").setVersion("1.0").addBearerAuth().addApiKey({ type: "apiKey", in: "header", name: "X-Api-Key", description: "Ключ из Настройки -> Интеграции (kassa_...)" }, "api-key").build();
    SwaggerModule.setup("docs", app, cleanupOpenApiDoc(SwaggerModule.createDocument(app, doc)), {
      jsonDocumentUrl: "docs/openapi.json",
      yamlDocumentUrl: "docs/openapi.yaml",
    });
  }

  const { PORT, API_BIND_ADDRESS } = env();
  if (API_BIND_ADDRESS) {
    await app.listen(PORT, API_BIND_ADDRESS);
  } else {
    await app.listen(PORT);
  }
  new Logger("Kassa").log(`API: http://localhost:${PORT}${swaggerOn ? " · документация: /docs" : ""}`);
}

void main();
