import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { env } from "../../config/env";
import { Auth, AuthContext, Public } from "../../common/auth-context";
import { PrismaService } from "../../infra/prisma.service";
import { ForgotPasswordDto, LocaleDto, PasswordLoginDto, RefreshDto, ResetPasswordDto, RegisterConfirmDto, RegisterDto, RequestCodeDto, SetPasswordDto, SwitchOrganizationDto, TotpCodeDto, TwoFactorLoginDto, UpdateProfileDto, VerifyCodeDto } from "../../common/dto";
import { unauthorized } from "../../common/errors";
import { CaptchaService } from "../../infra/captcha.service";
import { AuthService, LoginResult } from "./auth.service";
import type { RequestMeta } from "./tokens.service";

// имя cookie: __Host- требует secure и path=/, браузер не даст навесить её с другого домена.
// Локальный HTTP использует обычное имя cookie.
const COOKIE = env().NODE_ENV === "production" ? "__Host-kassa_rt" : "kassa_rt";
const strict = { default: { limit: 10, ttl: 60_000 } };
// всё что шлёт письма - построже, 5 в минуту с IP
const mailing = { default: { limit: 5, ttl: 60_000 } };

const meta = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.headers["user-agent"] });

// веб держит refresh в httpOnly cookie, мобилка берёт из ответа
function setCookie(res: Response, refreshToken: string) {
  res.cookie(COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: env().NODE_ENV === "production",
    path: "/",
    maxAge: env().REFRESH_TTL_DAYS * 86_400_000,
  });
}

function withCookie(res: Response, result: LoginResult): LoginResult {
  if (!result.twoFactorRequired) setCookie(res, result.refreshToken);
  return result;
}

@ApiTags("Авторизация")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly captcha: CaptchaService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get("captcha")
  @ApiOperation({ summary: "Ключ сайта reCAPTCHA для формы (публичный, не секрет)" })
  captchaConfig() {
    return { provider: "recaptcha", version: this.captcha.version, siteKey: this.captcha.siteKey, testMode: this.captcha.isTestKey };
  }

  @Public()
  @Throttle(mailing)
  @Post("request-code")
  @HttpCode(200)
  @ApiOperation({ summary: "Отправить код входа на почту. Нужен captchaToken" })
  requestCode(@Body() dto: RequestCodeDto, @Req() req: Request) {
    return this.auth.requestCode(dto.email, dto.locale, dto.captchaToken, meta(req));
  }

  @Public()
  @Throttle(mailing)
  @Post("register")
  @HttpCode(200)
  @ApiOperation({ summary: "Регистрация компании: данные владельца, пароль, реквизиты, капча. Отправляет код подтверждения" })
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.auth.register(dto, meta(req));
  }

  @Public()
  @Throttle(strict)
  @Post("register/confirm")
  @HttpCode(200)
  @ApiOperation({ summary: "Подтвердить почту кодом: создаёт пользователя и компанию и входит" })
  async registerConfirm(@Body() dto: RegisterConfirmDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.registerConfirm(dto.email, dto.code, meta(req)));
  }

  @Public()
  @Throttle(strict)
  @Post("verify-code")
  @HttpCode(200)
  @ApiOperation({ summary: "Проверить код и войти" })
  async verifyCode(@Body() dto: VerifyCodeDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.verifyCode(dto.email, dto.code, meta(req), dto.createAccount ?? false));
  }

  @Public()
  @Throttle(mailing)
  @Post("password/forgot")
  @HttpCode(200)
  @ApiOperation({ summary: "Забыли пароль: отправить код на почту. Нужен captchaToken" })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    return this.auth.forgotPassword(dto.email, dto.locale, dto.captchaToken, meta(req));
  }

  @Public()
  @Throttle(strict)
  @Post("password/reset")
  @HttpCode(200)
  @ApiOperation({ summary: "Задать новый пароль по коду из письма; закрывает все прежние сессии и входит" })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.resetPassword(dto.email, dto.code, dto.password, meta(req)));
  }

  @Public()
  @Throttle(strict)
  @Post("password")
  @HttpCode(200)
  @ApiOperation({ summary: "Войти по паролю (если он задан)" })
  async passwordLogin(@Body() dto: PasswordLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.passwordLogin(dto.email, dto.password, dto.captchaToken, meta(req)));
  }

  @Public()
  @Throttle(strict)
  @Post("two-factor")
  @HttpCode(200)
  @ApiOperation({ summary: "Второй шаг входа: код из приложения-аутентификатора" })
  async twoFactor(@Body() dto: TwoFactorLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.twoFactorLogin(dto.challengeToken, dto.code, meta(req)));
  }

  @Public()
  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({ summary: "Обновить пару токенов" })
  async refresh(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = dto.refreshToken ?? (req.cookies?.[COOKIE] as string | undefined);
    if (!token) throw unauthorized("Войдите, чтобы продолжить.");
    const pair = await this.auth.refresh(token, meta(req));
    setCookie(res, pair.refreshToken);
    return pair;
  }

  @ApiBearerAuth()
  @Post("logout")
  @HttpCode(204)
  async logout(@Auth() auth: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth);
    res.clearCookie(COOKIE, { path: "/", httpOnly: true, sameSite: "strict", secure: env().NODE_ENV === "production" });
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Текущий пользователь, компания, права и тариф" })
  me(@Auth() auth: AuthContext) {
    return this.auth.me(auth.userId, auth.orgId);
  }

  @ApiBearerAuth()
  @Patch("me/locale")
  @ApiOperation({ summary: "Язык интерфейса пользователя: kk, ru или en. По нему же — язык писем и чеков на почту" })
  async setLocale(@Auth() auth: AuthContext, @Body() dto: LocaleDto) {
    await this.prisma.user.update({ where: { id: auth.userId }, data: { locale: dto.locale } });
    return { locale: dto.locale };
  }

  @ApiBearerAuth()
  @Post("switch-organization")
  @HttpCode(200)
  switchOrganization(@Auth() auth: AuthContext, @Body() dto: SwitchOrganizationDto) {
    return this.auth.switchOrganization(auth, dto.organizationId);
  }

  @ApiBearerAuth()
  @Post("set-password")
  @HttpCode(200)
  @ApiOperation({ summary: "Задать пароль; если он уже есть — нужен текущий. Остальные сессии закрываются" })
  setPassword(@Auth() auth: AuthContext, @Body() dto: SetPasswordDto) {
    return this.auth.setPassword(auth, dto.password, dto.currentPassword);
  }

  @ApiBearerAuth()
  @Patch("me")
  @ApiOperation({ summary: "Изменить имя и телефон в профиле" })
  updateProfile(@Auth() auth: AuthContext, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(auth, dto);
  }

  @ApiBearerAuth()
  @Post("logout-others")
  @HttpCode(200)
  @ApiOperation({ summary: "Выйти на всех устройствах, кроме текущего" })
  logoutOthers(@Auth() auth: AuthContext) {
    return this.auth.logoutOthers(auth);
  }

  @ApiBearerAuth()
  @Post("2fa/setup")
  @HttpCode(200)
  @ApiOperation({ summary: "Начать подключение 2FA: секрет и ссылка для QR-кода" })
  twoFactorSetup(@Auth() auth: AuthContext) {
    return this.auth.twoFactorSetup(auth.userId);
  }

  @ApiBearerAuth()
  @Post("2fa/enable")
  @HttpCode(200)
  twoFactorEnable(@Auth() auth: AuthContext, @Body() dto: TotpCodeDto) {
    return this.auth.twoFactorEnable(auth.userId, dto.code);
  }

  @ApiBearerAuth()
  @Post("2fa/disable")
  @HttpCode(200)
  twoFactorDisable(@Auth() auth: AuthContext, @Body() dto: TotpCodeDto) {
    return this.auth.twoFactorDisable(auth.userId, dto.code);
  }
}
