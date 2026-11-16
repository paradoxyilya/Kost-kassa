import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { cleanupOpenApiDoc } from "nestjs-zod";
import { AppModule } from "./app.module";
import { configure } from "./bootstrap";
import { env } from "./config/env";

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set("trust proxy", 1);
  configure(app);

  const doc = new DocumentBuilder().setTitle("Kassa API").setDescription("REST API облачной ERP Kassa. Суммы — целые тиыны.").setVersion("0.3").addBearerAuth().build();
  SwaggerModule.setup("docs", app, cleanupOpenApiDoc(SwaggerModule.createDocument(app, doc)), { jsonDocumentUrl: "docs/openapi.json" });

  await app.listen(env().PORT);
  new Logger("Kassa").log(`API: http://localhost:${env().PORT} · документация: /docs`);
}

void main();
