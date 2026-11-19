import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Auth, AuthContext, Roles } from "../../common/auth-context";
import {
  AdminAssistantListDto,
  AdminLogListDto,
  AdminMembershipRoleDto,
  AdminOrgListDto,
  AdminOrgPlanDto,
  AdminOrgStatusDto,
  AdminUserBlockDto,
  AdminUserListDto,
  AdminSupportListDto,
  AdminUserPlatformRoleDto,
  OkedDto,
  SupportMessageDto,
  SystemSettingsDto,
} from "../../common/dto";
import { SupportService } from "../assistant/support.service";
import { AdminAssistantService } from "./admin-assistant.service";
import { AdminOrganizationsService } from "./admin-organizations.service";
import { AdminSystemService } from "./admin-system.service";
import { AdminUsersService } from "./admin-users.service";

/**
 * Админ-панель платформы. Все маршруты — только для SUPERADMIN (проверка по базе на каждый запрос),
 * каждое изменение пишется в AdminAuditLog с IP и причиной.
 */
@ApiTags("Админ-панель платформы")
@ApiBearerAuth()
@Roles("SUPERADMIN")
@Controller("admin")
export class AdminController {
  constructor(
    private readonly orgs: AdminOrganizationsService,
    private readonly users: AdminUsersService,
    private readonly system: AdminSystemService,
    private readonly assistant: AdminAssistantService,
    private readonly support: SupportService,
  ) {}

  // ── Обзор и мониторинг ──

  @Get("overview")
  @ApiOperation({ summary: "Ключевые метрики: компании, кассы, чеки за день, ARR, регистрации за 30 дней, нагрузка сервера" })
  overview() {
    return this.system.overview();
  }

  @Get("health")
  @ApiOperation({ summary: "Состояние зависимостей: PostgreSQL, Redis, очереди BullMQ, SMTP, капча" })
  health() {
    return this.system.health();
  }

  // ── Компании ──

  @Get("organizations")
  @ApiOperation({ summary: "Компании: поиск по названию / БИН / ИИН, фильтр по статусу и тарифу, пагинация" })
  organizations(@Query() query: AdminOrgListDto) {
    return this.orgs.list(query);
  }

  @Get("organizations/:id")
  @ApiOperation({ summary: "Карточка компании: реквизиты, тариф, кассы, сотрудники, смены, чеки, журналы" })
  organization(@Param("id", ParseUUIDPipe) id: string) {
    return this.orgs.details(id);
  }

  @Patch("organizations/:id/status")
  @ApiOperation({ summary: "Блокировка / разблокировка / модерация компании" })
  setOrgStatus(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AdminOrgStatusDto) {
    return this.orgs.setStatus(auth, id, dto.status, dto.reason);
  }

  @Patch("organizations/:id/plan")
  @ApiOperation({ summary: "Смена тарифа: оплаченный период в месяцах или продление пробного периода" })
  setOrgPlan(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AdminOrgPlanDto) {
    return this.orgs.setPlan(auth, id, dto);
  }

  @Patch("memberships/:id/role")
  @ApiOperation({ summary: "Сменить роль сотрудника в компании (Администратор, Кассир, Бухгалтер…)" })
  setMemberRole(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AdminMembershipRoleDto) {
    return this.orgs.setMemberRole(auth, id, dto.roleId);
  }

  // ── Пользователи ──

  @Get("users")
  @ApiOperation({ summary: "Пользователи всей платформы с привязками к компаниям" })
  usersList(@Query() query: AdminUserListDto) {
    return this.users.list(query);
  }

  @Patch("users/:id/block")
  @ApiOperation({ summary: "Заблокировать / разблокировать пользователя; блокировка завершает все его сессии" })
  blockUser(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AdminUserBlockDto) {
    return this.users.setBlocked(auth, id, dto.blocked, dto.reason);
  }

  @Patch("users/:id/platform-role")
  @ApiOperation({ summary: "Выдать или снять роль администратора платформы" })
  platformRole(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: AdminUserPlatformRoleDto) {
    return this.users.setPlatformRole(auth, id, dto.platformRole);
  }

  @Post("users/:id/reset-password")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Сброс пароля: письмо с кодом для смены пароля, все сессии пользователя завершаются" })
  resetPassword(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.users.resetPassword(auth, id);
  }

  // ── Журналы ──

  @Get("logs")
  @ApiOperation({ summary: "Журналы: действия администраторов, действия в компаниях, предупреждения и ошибки сервера" })
  logs(@Query() query: AdminLogListDto) {
    return this.system.logs(query);
  }

  // ── Настройки и справочники ──

  @Get("settings")
  settings() {
    return this.system.getSettings();
  }

  @Put("settings")
  @ApiOperation({ summary: "Глобальные настройки: регистрация, модерация, пробный период, объявление, тестовый ОФД, налоговые режимы" })
  saveSettings(@Auth() auth: AuthContext, @Body() dto: SystemSettingsDto) {
    return this.system.saveSettings(auth, dto);
  }

  @Get("oked")
  okedList(@Query("q") q?: string, @Query("page") page?: string) {
    return this.system.okedList(typeof q === "string" ? q.slice(0, 100) : undefined, Math.max(1, Math.min(10_000, Number(page) || 1)));
  }

  @Put("oked")
  @ApiOperation({ summary: "Добавить или изменить код ОКЭД" })
  okedSave(@Auth() auth: AuthContext, @Body() dto: OkedDto) {
    return this.system.okedSave(auth, dto);
  }

  @Delete("oked/:code")
  @HttpCode(204)
  async okedDelete(@Auth() auth: AuthContext, @Param("code") code: string) {
    await this.system.okedDelete(auth, String(code).slice(0, 6));
  }

  // ── ИИ-помощник ──

  @Get("assistant/stats")
  @ApiOperation({ summary: "Помощник: вопросы, активные диалоги, расход токенов и кэш, ошибки" })
  assistantStats() {
    return this.assistant.stats();
  }

  @Get("assistant/models")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Список моделей провайдера (запрос к самому сервису) и есть ли ключ" })
  assistantModels(@Query("provider") provider?: string, @Query("baseUrl") baseUrl?: string) {
    return this.assistant.models(String(provider ?? ""), typeof baseUrl === "string" ? baseUrl.slice(0, 300) : undefined);
  }

  @Get("assistant/conversations")
  @ApiOperation({ summary: "Диалоги пользователей с помощником: поиск по почте, теме и тексту" })
  assistantConversations(@Query() query: AdminAssistantListDto) {
    return this.assistant.conversations(query);
  }

  @Get("assistant/conversations/:id")
  assistantConversation(@Param("id", ParseUUIDPipe) id: string) {
    return this.assistant.conversation(id);
  }

  // ── Поддержка: чат с пользователями ──

  @Get("support")
  @ApiOperation({ summary: "Обращения в поддержку: ждут оператора, в работе, закрытые; поиск по почте, имени, теме" })
  supportList(@Query() query: AdminSupportListDto) {
    return this.support.list(query);
  }

  @Get("support/counts")
  @ApiOperation({ summary: "Сколько обращений ждут оператора и в скольких есть неотвеченные сообщения" })
  supportCounts() {
    return this.support.counts();
  }

  @Get("support/:id")
  @ApiOperation({ summary: "Переписка обращения целиком (включая ответы ИИ до вызова оператора); отмечает прочитанным" })
  supportConversation(@Param("id", ParseUUIDPipe) id: string) {
    return this.support.adminView(id);
  }

  @Post("support/:id/messages")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: "Ответить пользователю от имени поддержки" })
  supportReply(@Auth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: SupportMessageDto) {
    return this.support.reply(auth, id, dto.message);
  }

  @Post("support/:id/close")
  @HttpCode(200)
  @ApiOperation({ summary: "Закрыть обращение" })
  supportClose(@Param("id", ParseUUIDPipe) id: string) {
    return this.support.adminClose(id);
  }

  @Post("smtp/test")
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Отправить тестовое письмо на почту администратора" })
  testMail(@Auth() auth: AuthContext) {
    return this.system.testMail(auth);
  }
}
