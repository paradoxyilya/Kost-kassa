import { Controller, Get, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../../common/auth-context";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";

/** Публичные справочники, которые ведёт администратор платформы: налоговые режимы, ОКЭД, объявление. */
@ApiTags("Справочники")
@Controller("reference")
export class ReferenceController {
  constructor(
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Налоговые режимы для регистрации, признак открытой регистрации, объявление" })
  async reference() {
    const s = await this.settings.get();
    return { taxRegimes: s.taxRegimes.filter((r) => r.enabled).map(({ value, label }) => ({ value, label })), registrationOpen: s.registrationOpen, announcement: s.announcement || null };
  }

  @Public()
  @Get("oked")
  @ApiOperation({ summary: "Поиск по справочнику ОКЭД (код или название), до 20 записей" })
  oked(@Query("q") q?: string) {
    const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
    return this.prisma.okedCode.findMany({
      where: { isActive: true, ...(query ? { OR: [{ code: { startsWith: query } }, { name: { contains: query, mode: "insensitive" } }] } : {}) },
      orderBy: { code: "asc" },
      take: 20,
      select: { code: true, name: true },
    });
  }
}
