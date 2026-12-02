import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { EsfSendDto, EsfSessionDto, EsfSettingsDto, EsfTicketDto } from "../../common/dto";
import { EsfService } from "./esf.service";

// ИС ЭСФ: вход по ЭЦП (тикет -> подпись в NCALayer -> сессия), отправка счёта-фактуры и статус.
// ключ ЭЦП никогда не попадает на сервер - подписывает браузер через NCALayer на компьютере человека
@ApiTags("ЭСФ")
@ApiBearerAuth()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller("esf")
export class EsfController {
  constructor(private readonly esf: EsfService) {}

  @Get("settings")
  @RequirePermission("edo.view")
  settings(@Auth() a: OrgContext) {
    return this.esf.settings(a);
  }

  @Put("settings")
  @RequirePermission("settings.integration.manage")
  setMode(@Auth() a: OrgContext, @Body() b: EsfSettingsDto) {
    return this.esf.setMode(a, b.mode);
  }

  @Post("ticket")
  @RequirePermission("edo.manage")
  ticket(@Auth() a: OrgContext, @Body() b: EsfTicketDto) {
    return this.esf.ticket(a, b.iin);
  }

  @Post("session")
  @RequirePermission("edo.manage")
  open(@Auth() a: OrgContext, @Body() b: EsfSessionDto) {
    return this.esf.open(a, b.signedAuthTicket);
  }

  @Delete("session")
  @HttpCode(204)
  @RequirePermission("edo.manage")
  close(@Auth() a: OrgContext) {
    return this.esf.close(a);
  }

  @Post("documents/:id/xml")
  @RequirePermission("edo.manage")
  xml(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.esf.xml(a, id);
  }

  @Post("documents/:id/send")
  @RequirePermission("edo.manage")
  send(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: EsfSendDto) {
    return this.esf.send(a, id, b);
  }

  @Post("documents/:id/status")
  @RequirePermission("edo.view")
  status(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.esf.status(a, id);
  }

  @Get("samples")
  @RequirePermission("edo.manage")
  samples(@Auth() a: OrgContext, @Query("kind") kind?: string) {
    return this.esf.samples(a, kind === "snt" ? "snt" : "esf");
  }
}
