import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { env } from "../config/env";
import { AuditService } from "../common/audit.service";
import { PlanLimitsService } from "../common/plan-limits.service";
import { CryptoService } from "./crypto.service";
import { MailService } from "./mail/mail.service";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  imports: [JwtModule.registerAsync({ useFactory: () => ({ secret: env().APP_SECRET, signOptions: { algorithm: "HS256" }, verifyOptions: { algorithms: ["HS256"] } }) })],
  providers: [PrismaService, CryptoService, MailService, AuditService, PlanLimitsService],
  exports: [PrismaService, CryptoService, MailService, AuditService, PlanLimitsService, JwtModule],
})
export class InfraModule {}
