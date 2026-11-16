import { Body, Controller, Get, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { env } from "../../config/env";
import { Auth, AuthContext, Public } from "../../common/auth-context";
import { PasswordLoginDto, RefreshDto, RequestCodeDto, SetPasswordDto, SwitchOrganizationDto, TotpCodeDto, TwoFactorLoginDto, VerifyCodeDto } from "../../common/dto";
import { unauthorized } from "../../common/errors";
import { AuthService, LoginResult } from "./auth.service";
import type { RequestMeta } from "./tokens.service";

const COOKIE = "kassa_rt";
const strict = { default: { limit: 10, ttl: 60_000 } };

const meta = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.headers["user-agent"] });

/** Веб хранит refresh-токен в httpOnly-cookie; мобильное приложение берёт его из тела ответа. */
function setCookie(res: Response, refreshToken: string) {
  res.cookie(COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: env().NODE_ENV === "production",
    path: "/auth",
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
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(strict)
  @Post("request-code")
  @HttpCode(200)
  @ApiOperation({ summary: "Отправить код входа на почту (регистрация и вход — один сценарий)" })
  requestCode(@Body() dto: RequestCodeDto) {
    return this.auth.requestCode(dto.email, dto.locale);
  }

  @Public()
  @Throttle(strict)
  @Post("verify-code")
  @HttpCode(200)
  @ApiOperation({ summary: "Проверить код и войти" })
  async verifyCode(@Body() dto: VerifyCodeDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.verifyCode(dto.email, dto.code, meta(req)));
  }

  @Public()
  @Throttle(strict)
  @Post("password")
  @HttpCode(200)
  @ApiOperation({ summary: "Войти по паролю (если он задан)" })
  async passwordLogin(@Body() dto: PasswordLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return withCookie(res, await this.auth.passwordLogin(dto.email, dto.password, meta(req)));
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
    res.clearCookie(COOKIE, { path: "/auth" });
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Текущий пользователь, компания, права и тариф" })
  me(@Auth() auth: AuthContext) {
    return this.auth.me(auth.userId, auth.orgId);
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
  setPassword(@Auth() auth: AuthContext, @Body() dto: SetPasswordDto) {
    return this.auth.setPassword(auth, dto.password);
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
