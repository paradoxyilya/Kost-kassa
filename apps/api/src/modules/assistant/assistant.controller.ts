import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { Auth, AuthContext } from "../../common/auth-context";
import { AssistantChatDto, SupportMessageDto, SupportRequestDto } from "../../common/dto";
import { AssistantService } from "./assistant.service";
import { SupportService } from "./support.service";

/** ИИ-помощник для пользователей кабинета и кассы. Нужен вход; компания не обязательна. */
@ApiTags("ИИ-помощник")
@ApiBearerAuth()
@Controller("assistant")
export class AssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly support: SupportService,
  ) {}

  // ── Оператор поддержки ──

  @Post("support")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Позвать оператора: в текущем диалоге с ИИ или в новом, сразу с вопросом" })
  requestOperator(@Auth() auth: AuthContext, @Body() dto: SupportRequestDto) {
    return this.support.request(auth, dto);
  }

  @Post("support/:id/messages")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Написать оператору в открытом обращении" })
  supportMessage(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: SupportMessageDto) {
    return this.support.userMessage(auth, id, dto.message);
  }

  @Post("support/:id/close")
  @HttpCode(200)
  @ApiOperation({ summary: "Вопрос решён: закрыть обращение и вернуться к ИИ" })
  supportClose(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.support.userClose(auth, id);
  }

  @Get("status")
  @ApiOperation({ summary: "Включён ли помощник и сколько вопросов осталось на сегодня" })
  status(@Auth() auth: AuthContext) {
    return this.assistant.status(auth);
  }

  @Post("chat")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiProduces("text/event-stream")
  @ApiOperation({ summary: "Задать вопрос. Ответ — поток Server-Sent Events: meta, delta, done, error" })
  chat(@Auth() auth: AuthContext, @Body() dto: AssistantChatDto, @Req() req: Request, @Res() res: Response) {
    return this.assistant.chat(auth, dto, res, (cb) => res.on("close", () => !res.writableFinished && cb()));
  }

  @Get("conversations")
  conversations(@Auth() auth: AuthContext) {
    return this.assistant.conversations(auth);
  }

  @Get("conversations/:id")
  messages(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.assistant.messages(auth, id);
  }

  @Delete("conversations/:id")
  @HttpCode(204)
  async remove(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.assistant.remove(auth, id);
  }

  @Delete("conversations")
  @HttpCode(204)
  @ApiOperation({ summary: "Очистить всю историю диалогов пользователя" })
  async clear(@Auth() auth: AuthContext) {
    await this.assistant.remove(auth);
  }
}
