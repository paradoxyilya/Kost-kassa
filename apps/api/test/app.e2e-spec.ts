import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { simpleParser, type ParsedMail } from "mailparser";
import { authenticator } from "otplib";
import { SMTPServer } from "smtp-server";
import request from "supertest";
import Anthropic from "@anthropic-ai/sdk";
import { receiptText } from "@kassa/shared";
import { AppModule } from "../src/app.module";
import { AssistantLlm, type LlmStreamParams } from "../src/modules/assistant/assistant-llm";

// модель в тестах не дёргаем: фейковый поток отдаёт готовый ответ кусками как настоящий SDK
// и запоминает запрос, чтобы проверить system prompt и историю
const fakeLlm = {
  isConfigured: () => true,
  calls: [] as LlmStreamParams[],
  mode: "ok" as "ok" | "rate_limit",
  stream(_settings: unknown, params: LlmStreamParams) {
    fakeLlm.calls.push(params);
    const mode = fakeLlm.mode;
    const parts = ["Чтобы закрыть смену, ", "откройте «Открыть кассу»."];
    return {
      async *[Symbol.asyncIterator]() {
        if (mode === "rate_limit") throw Anthropic.APIError.generate(429, { type: "error", error: { type: "rate_limit_error", message: "rate limited" } }, "rate limited", new Headers());
        for (const text of parts) yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } as Anthropic.Beta.Messages.BetaRawMessageStreamEvent;
      },
      finalMessage: async () =>
        ({
          model: params.model,
          stop_reason: "end_turn",
          usage: { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 2500, cache_creation_input_tokens: 0 },
        }) as unknown as Anthropic.Beta.Messages.BetaMessage,
      abort: () => {},
    };
  },
};
import { configure } from "../src/bootstrap";
import { PrismaService } from "../src/infra/prisma.service";
import { SmsService } from "../src/modules/integrations/sms.service";

// большой сквозной тест: вход по коду, компания, роли и права, что компании не видят друг друга,
// лимиты тарифа, 2FA и т.д. письма ловит локальный smtp, так что отправка настоящая
describe("Авторизация, организации, роли и права", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let smtp: SMTPServer;
  const inbox: ParsedMail[] = [];

  const http = () => request(app.getHttpServer());
  const CAPTCHA = "test-captcha-ok";
  const as = (token: string) => ({
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string, body?: object) => http().post(url).set("Authorization", `Bearer ${token}`).send(body),
    patch: (url: string, body?: object) => http().patch(url).set("Authorization", `Bearer ${token}`).send(body),
    put: (url: string, body?: object) => http().put(url).set("Authorization", `Bearer ${token}`).send(body),
    delete: (url: string) => http().delete(url).set("Authorization", `Bearer ${token}`),
  });

  const lastMail = (to: string) => [...inbox].reverse().find((m) => (m.to as { text: string }).text.includes(to));
  const codeFrom = (mail: ParsedMail) => /\b(\d{6})\b/.exec(mail.text ?? "")![1];

  // двигаем старые коды в прошлое, чтобы не ждать минуту между запросами
  const forgetCodes = (email: string) => prisma.otpCode.updateMany({ where: { destination: email }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });

  async function requestCode(email: string): Promise<string> {
    await forgetCodes(email);
    await http().post("/auth/request-code").send({ email, captchaToken: CAPTCHA }).expect(200);
    return codeFrom(lastMail(email)!);
  }

  async function login(email: string) {
    const code = await requestCode(email);
    const res = await http().post("/auth/verify-code").send({ email, code, createAccount: true }).expect(200);
    return res.body as { accessToken: string; refreshToken: string; twoFactorRequired: boolean; challengeToken?: string; me: any };
  }

  async function registerOwner(email: string, company: string) {
    const session = await login(email);
    const res = await as(session.accessToken).post("/organizations", { name: company, fullName: "Мадина Ахметова" }).expect(201);
    return { token: res.body.accessToken as string, me: res.body.me, refreshToken: session.refreshToken };
  }

  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      disabledCommands: ["STARTTLS"],
      onData(stream, _session, done) {
        simpleParser(stream).then((mail) => {
          inbox.push(mail);
          done();
        }, done);
      },
    });
    await new Promise<void>((resolve) => smtp.listen(2526, "127.0.0.1", resolve));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AssistantLlm).useValue(fakeLlm).compile();
    app = moduleRef.createNestApplication();
    configure(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => smtp.close(() => resolve()));
  });

  describe("вход по коду из письма", () => {
    const email = "owner@dostyk.kz";

    it("отправляет письмо с кодом", async () => {
      const res = await http().post("/auth/request-code").send({ email: "  Owner@Dostyk.kz ", captchaToken: CAPTCHA }).expect(200);
      expect(res.body).toEqual({ resendInSec: 60, expiresInMin: 10 });
      const mail = lastMail(email)!;
      expect(mail.subject).toMatch(/^\d{6} — код для входа в Kassa$/);
      expect(mail.html).toContain("Код для входа");
      expect((mail.from as { text: string }).text).toContain("no-reply@kassa.test");
    });

    it("не хранит код в открытом виде", async () => {
      const row = await prisma.otpCode.findFirstOrThrow({ where: { destination: email } });
      expect(row.codeHash).not.toContain(codeFrom(lastMail(email)!));
      expect(row.codeHash).toHaveLength(64);
    });

    it("не даёт запросить новый код раньше чем через минуту", async () => {
      const res = await http().post("/auth/request-code").send({ email, captchaToken: CAPTCHA }).expect(429);
      expect(res.body.code).toBe("code_too_soon");
      expect(res.body.resendInSec).toBeGreaterThan(0);
    });

    it("объясняет ошибку в адресе почты", async () => {
      const res = await http().post("/auth/request-code").send({ email: "не-почта", captchaToken: CAPTCHA }).expect(400);
      expect(res.body).toMatchObject({ code: "validation", fields: { email: "Похоже, в адресе почты опечатка" } });
    });

    it("считает неверные попытки и блокирует код после пятой", async () => {
      const right = codeFrom(lastMail(email)!);
      const wrong = right === "000000" ? "111111" : "000000";
      for (let left = 4; left >= 0; left--) {
        const res = await http().post("/auth/verify-code").send({ email, code: wrong }).expect(400);
        expect(res.body).toMatchObject({ code: "code_invalid", attemptsLeft: left });
      }
      const res = await http().post("/auth/verify-code").send({ email, code: right }).expect(400);
      expect(res.body.code).toBe("code_exhausted");
    });

    it("не создаёт аккаунт на незнакомую почту без явного согласия", async () => {
      const code = await requestCode(email);
      // неверный код на незнакомый адрес - обычная ошибка, по ответу не понять есть аккаунт или нет
      const wrong = code === "000000" ? "111111" : "000000";
      expect((await http().post("/auth/verify-code").send({ email, code: wrong }).expect(400)).body.code).toBe("code_invalid");
      // верный код - "аккаунта нет", код не сгорел, юзер не создался
      expect((await http().post("/auth/verify-code").send({ email, code }).expect(404)).body.code).toBe("account_not_found");
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
      const row = await prisma.otpCode.findFirstOrThrow({ where: { destination: email }, orderBy: { createdAt: "desc" } });
      expect(row.consumedAt).toBeNull();
    });

    it("впускает по верному коду и не принимает его повторно", async () => {
      const code = codeFrom(lastMail(email)!);
      const res = await http().post("/auth/verify-code").send({ email, code, createAccount: true }).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.me).toMatchObject({ needsOnboarding: true, organization: null, user: { email } });
      expect(res.headers["set-cookie"][0]).toMatch(/^kassa_rt=.+HttpOnly/);
      await http().post("/auth/verify-code").send({ email, code }).expect(400);
    });

    it("закрывает API без токена", async () => {
      await http().get("/auth/me").expect(401);
      await http().get("/staff").expect(401);
    });
  });

  describe("компания и права", () => {
    let owner: Awaited<ReturnType<typeof registerOwner>>;
    let cashierRoleId: string;
    let cashierToken: string;
    let cashierMembershipId: string;

    beforeAll(async () => {
      owner = await registerOwner("madina@dostyk.kz", "Магазин «Достык»");
    });

    it("создаёт компанию со всем нужным для первого чека", async () => {
      expect(owner.me).toMatchObject({
        needsOnboarding: false,
        organization: { name: "Магазин «Достык»" },
        membership: { isOwner: true, role: { name: "Владелец" } },
        subscription: { plan: "UNLIMITED", status: "TRIAL", trialDaysLeft: 30 },
        user: { fullName: "Мадина Ахметова" },
      });
      const sub = await as(owner.token).get("/subscription").expect(200);
      expect(sub.body.usage).toEqual({ employees: 1, registers: 1, branches: 1 });
      const roles = await as(owner.token).get("/roles").expect(200);
      expect(roles.body.map((r: any) => r.name)).toEqual(["Владелец", "Администратор", "Кассир", "Кладовщик", "Мастер", "Бухгалтер"]);
      cashierRoleId = roles.body.find((r: any) => r.name === "Кассир").id;
      const orgId = owner.me.organization.id;
      expect(await prisma.unit.count({ where: { organizationId: orgId } })).toBe(6);
      expect(await prisma.moneyAccount.count({ where: { organizationId: orgId } })).toBe(3);
    });

    it("сохраняет реквизиты и проверяет БИН", async () => {
      const bad = await as(owner.token).patch("/organization", { bin: "12345" }).expect(400);
      expect(bad.body.fields.bin).toBe("В БИН / ИИН должно быть 12 цифр");
      const ok = await as(owner.token).patch("/organization", { bin: "981240001238", legalForm: "TOO", vatRateBp: 1600, isVatPayer: true }).expect(200);
      expect(ok.body).toMatchObject({ bin: "981240001238", legalForm: "TOO", isVatPayer: true });
    });

    it("приглашает сотрудника письмом; первый вход активирует приглашение", async () => {
      const res = await as(owner.token).post("/staff/invite", { email: "aigerim@dostyk.kz", fullName: "Айгерим Сейтказы", roleId: cashierRoleId }).expect(201);
      expect(res.body).toMatchObject({ status: "INVITED", inviteSent: true, role: { name: "Кассир" } });
      cashierMembershipId = res.body.id;
      const mail = lastMail("aigerim@dostyk.kz")!;
      expect(mail.subject).toBe("Вас пригласили в «Магазин «Достык»» в Kassa");
      expect(mail.text).toContain("/login?email=aigerim%40dostyk.kz");

      const session = await login("aigerim@dostyk.kz");
      cashierToken = session.accessToken;
      expect(session.me).toMatchObject({ needsOnboarding: false, organization: { name: "Магазин «Достык»" }, membership: { isOwner: false, role: { name: "Кассир" } } });
      expect(session.me.membership.permissions).toContain("pos.sale.create");
    });

    it("не пускает кассира туда, куда у роли нет прав", async () => {
      const staff = await as(cashierToken).get("/staff").expect(403);
      expect(staff.body.code).toBe("forbidden");
      await as(cashierToken).patch("/organization", { name: "Взлом" }).expect(403);
      await as(cashierToken).post("/roles", { name: "Супер", permissions: [] }).expect(403);
      await as(cashierToken).get("/audit-log").expect(403);
      await as(cashierToken).get("/organization").expect(200);
    });

    it("показывает сотруднику только его филиалы", async () => {
      expect((await as(owner.token).get("/branches").expect(200)).body).toHaveLength(1);
      expect((await as(cashierToken).get("/branches").expect(200)).body).toHaveLength(0);
      const branchId = (await as(owner.token).get("/branches")).body[0].id;
      await as(owner.token).patch(`/staff/${cashierMembershipId}`, { branchIds: [branchId] }).expect(200);
      expect((await as(cashierToken).get("/branches").expect(200)).body).toHaveLength(1);
    });

    it("применяет изменение прав роли сразу, без повторного входа", async () => {
      const role = (await as(owner.token).get("/roles")).body.find((r: any) => r.id === cashierRoleId);
      await as(owner.token).patch(`/roles/${cashierRoleId}`, { name: role.name, permissions: [...role.permissions, "staff.view"] }).expect(200);
      await as(cashierToken).get("/staff").expect(200);
    });

    it("защищает роль владельца и системные роли", async () => {
      const roles = (await as(owner.token).get("/roles")).body;
      const ownerRole = roles.find((r: any) => r.isOwnerRole);
      expect((await as(owner.token).patch(`/roles/${ownerRole.id}`, { name: "Владелец", permissions: [] }).expect(400)).body.code).toBe("owner_role_locked");
      expect((await as(owner.token).delete(`/roles/${cashierRoleId}`).expect(400)).body.code).toBe("system_role");
      expect((await as(owner.token).post("/roles", { name: "Стажёр", permissions: ["pos.sale.create", "root.everything"] }).expect(400)).body.fields.permissions).toContain("root.everything");
      const custom = await as(owner.token).post("/roles", { name: "Стажёр", permissions: ["pos.sale.create"] }).expect(201);
      await as(owner.token).delete(`/roles/${custom.body.id}`).expect(204);
      await as(owner.token).post("/roles", { name: "Стажёр", permissions: [] }).expect(201);
    });

    it("сразу закрывает доступ уволенному сотруднику", async () => {
      await as(owner.token).delete(`/staff/${cashierMembershipId}`).expect(204);
      const res = await as(cashierToken).get("/organization").expect(401);
      expect(res.body.code).toBe("membership_revoked");
    });

    it("пишет действия в журнал", async () => {
      const log = await as(owner.token).get("/audit-log").expect(200);
      const actions = log.body.items.map((i: any) => i.action);
      expect(actions).toEqual(expect.arrayContaining(["organization.create", "organization.update", "staff.invite", "role.update", "staff.remove"]));
      expect(log.body.items.find((i: any) => i.action === "organization.update")).toMatchObject({ actor: "Мадина Ахметова", changes: { before: { bin: null }, after: { bin: "981240001238" } } });
    });

    it("ограничивает сотрудников и филиалы по тарифу после пробного периода", async () => {
      const orgId = owner.me.organization.id;
      await as(owner.token).post("/branches", { name: "Сейфуллина, 410" }).expect(201);
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
      const sub = await as(owner.token).get("/subscription").expect(200);
      expect(sub.body).toMatchObject({ plan: "FREE", status: "TRIAL_ENDED", limits: { employees: 2, registers: 2, branches: 1 } });

      const branch = await as(owner.token).post("/branches", { name: "Третий" }).expect(402);
      expect(branch.body).toMatchObject({ code: "plan_limit", resource: "branches", limit: 1 });

      const admin = (await as(owner.token).get("/roles")).body.find((r: any) => r.name === "Администратор").id;
      await as(owner.token).post("/staff/invite", { email: "daniyar@dostyk.kz", fullName: "Данияр Омаров", roleId: admin }).expect(201);
      const third = await as(owner.token).post("/staff/invite", { email: "erzhan@dostyk.kz", fullName: "Ержан Нурланов", roleId: admin }).expect(402);
      expect(third.body.message).toBe("На тарифе «Бесплатный» можно добавить до 2 сотрудников. Перейдите на тариф выше, чтобы пригласить ещё.");
    });

    it("изолирует данные организаций друг от друга", async () => {
      const other = await registerOwner("boss@almaty-service.kz", "Almaty Service");
      const staff = await as(other.token).get("/staff").expect(200);
      expect(staff.body.map((s: any) => s.user.email)).toEqual(["boss@almaty-service.kz"]);

      // чужие id: роль, сотрудник и филиал компании "Достык"
      const foreignRole = cashierRoleId;
      const foreignBranch = (await as(owner.token).get("/branches")).body[0].id;
      const foreignMember = (await as(owner.token).get("/staff")).body[0].id;
      await as(other.token).patch(`/roles/${foreignRole}`, { name: "Кассир", permissions: [] }).expect(404);
      await as(other.token).patch(`/branches/${foreignBranch}`, { name: "Чужой" }).expect(404);
      await as(other.token).delete(`/staff/${foreignMember}`).expect(404);
      const invite = await as(other.token).post("/staff/invite", { email: "x@almaty-service.kz", fullName: "Икс Игрек", roleId: foreignRole }).expect(404);
      expect(invite.body.code).toBe("not_found");
      expect((await as(other.token).get("/audit-log")).body.items.every((i: any) => i.action !== "staff.invite")).toBe(true);

      // токен привязан к своей компании, на чужую не переключиться
      await as(other.token).post("/auth/switch-organization", { organizationId: owner.me.organization.id }).expect(404);
    });
  });

  describe("сессии", () => {
    it("обновляет токены и отзывает всю цепочку при повторном использовании", async () => {
      const session = await login("sessions@dostyk.kz");
      const first = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200);
      expect(first.body.refreshToken).not.toBe(session.refreshToken);
      await as(first.body.accessToken).get("/auth/me").expect(200);

      // старый токен через минуту после замены - похоже на кражу, рубим всю цепочку
      await prisma.session.updateMany({ where: { rotatedAt: { not: null } }, data: { rotatedAt: new Date(Date.now() - 120_000) } });
      const reuse = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(401);
      expect(reuse.body.code).toBe("token_reused");
      await http().post("/auth/refresh").send({ refreshToken: first.body.refreshToken }).expect(401);
      await as(first.body.accessToken).get("/auth/me").expect(401);
    });

    it("быстрый F5: старый токен сразу после замены не выкидывает из аккаунта", async () => {
      const session = await login("f5@dostyk.kz");
      // браузер отправил refresh, сервер заменил токен, но ответ до браузера не дошёл (страницу обновили)
      const lost = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200);
      // следующая загрузка снова шлёт старый токен - получаем новый, а не выход
      const again = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200);
      await as(again.body.accessToken).get("/auth/me").expect(200);
      // и так несколько раз подряд (каждый раз браузер не успел сохранить новый)
      for (let i = 0; i < 5; i++) await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200);
      const last = (await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200)).body;
      await as(last.accessToken).get("/auth/me").expect(200);
      // а после выхода старый токен уже не воскресить
      await as(last.accessToken).post("/auth/logout").expect(204);
      expect((await http().post("/auth/refresh").send({ refreshToken: lost.body.refreshToken }).expect(401)).body.code).toBe("token_reused");
    });

    it("принимает refresh-токен из httpOnly-cookie", async () => {
      const email = "cookie@dostyk.kz";
      const code = await requestCode(email);
      const res = await http().post("/auth/verify-code").send({ email, code, createAccount: true }).expect(200);
      const cookie = res.headers["set-cookie"][0].split(";")[0];
      const refreshed = await http().post("/auth/refresh").set("Cookie", cookie).send({}).expect(200);
      expect(refreshed.body.accessToken).toEqual(expect.any(String));
    });

    it("завершает сессию при выходе", async () => {
      const session = await login("logout@dostyk.kz");
      await as(session.accessToken).post("/auth/logout").expect(204);
      await as(session.accessToken).get("/auth/me").expect(401);
      await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(401);
    });
  });

  describe("регистрация компании с паролем", () => {
    const form = {
      fullName: "Ерлан Касымов",
      phone: "8 (701) 555-12-34",
      email: "erlan@market.kz",
      password: "Kassa-Market-2026",
      companyName: "ТОО «Маркет»",
      bin: "050140005677",
      address: "г. Алматы, ул. Абая, 52",
      taxRegime: "SIMPLIFIED",
      oked: "47111 — Розничная торговля продуктами",
      vatSeries: "60001",
      vatNumber: "1234567",
      vatRateBp: 1600,
      captchaToken: "test-captcha-ok",
    };

    it("не принимает форму без капчи или с поддельным токеном", async () => {
      expect((await http().post("/auth/register").send({ ...form, captchaToken: undefined }).expect(400)).body.fields.captchaToken).toBe("Подтвердите, что вы не робот");
      expect((await http().post("/auth/register").send({ ...form, captchaToken: "forged" }).expect(400)).body.code).toBe("captcha_failed");
      expect((await http().post("/auth/request-code").send({ email: "x@market.kz" }).expect(400)).body.code).toBe("captcha_failed");
    });

    it("проверяет пароль, ИИН/БИН и телефон", async () => {
      const res = await http().post("/auth/register").send({ ...form, password: "qwerty12345", bin: "050140005670", phone: "12345" }).expect(400);
      expect(res.body.fields).toMatchObject({ password: "Этот пароль слишком легко подобрать", bin: "ИИН / БИН с ошибкой: не сходится контрольная цифра", phone: "Телефон в формате +7 700 000 00 00" });
      expect((await http().post("/auth/register").send({ ...form, password: "erlan-pass-2026" }).expect(400)).body.fields.password).toBe("Пароль не должен содержать вашу почту");
      expect((await http().post("/auth/register").send({ ...form, password: "onlyletterspassword" }).expect(400)).body.fields.password).toBe("Нужны и буквы, и цифры");
    });

    it("отвечает 413, а не 500, на слишком большой запрос", async () => {
      const res = await http().post("/auth/password").set("Content-Type", "application/json").send(`{"email":"${"a".repeat(300_000)}@x.kz","password":"x"}`).expect(413);
      expect(res.body.code).toBe("payload_too_large");
    });

    it("молча отбрасывает ботов, заполнивших скрытое поле", async () => {
      await http().post("/auth/register").send({ ...form, email: "bot@market.kz", website: "http://spam" }).expect(200);
      expect(lastMail("bot@market.kz")).toBeUndefined();
      expect(await prisma.otpCode.count({ where: { destination: "bot@market.kz" } })).toBe(0);
    });

    it("до подтверждения почты ничего не создаёт и не хранит данные открыто", async () => {
      await http().post("/auth/register").send(form).expect(200);
      expect(await prisma.user.findUnique({ where: { email: form.email } })).toBeNull();
      const row = await prisma.otpCode.findFirstOrThrow({ where: { destination: form.email, purpose: "REGISTER" } });
      expect(row.payload).not.toContain(form.password);
      expect(row.payload).not.toContain("Ерлан");
      expect(lastMail(form.email)!.subject).toMatch(/^\d{6} — код подтверждения регистрации в Kassa$/);
    });

    it("создаёт пользователя и компанию с реквизитами по коду и сразу входит", async () => {
      const code = codeFrom(lastMail(form.email)!);
      const res = await http().post("/auth/register/confirm").send({ email: form.email, code }).expect(200);
      expect(res.body.me).toMatchObject({ needsOnboarding: false, organization: { name: "ТОО «Маркет»" }, membership: { isOwner: true }, user: { fullName: "Ерлан Касымов", hasPassword: true } });
      const org = await prisma.organization.findFirstOrThrow({ where: { name: "ТОО «Маркет»" } });
      expect(org).toMatchObject({ bin: "050140005677", legalForm: "TOO", taxRegime: "SIMPLIFIED", vatSeries: "60001", vatNumber: "1234567", isVatPayer: true, phone: "+77015551234" });
      const user = await prisma.user.findUniqueOrThrow({ where: { email: form.email } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.emailVerifiedAt).not.toBeNull();
      await http().post("/auth/register/confirm").send({ email: form.email, code }).expect(400);
      await http().post("/auth/password").send({ email: form.email, password: form.password }).expect(200);
    });

    it("на занятый адрес отвечает так же, но шлёт письмо «вы уже зарегистрированы»", async () => {
      await forgetCodes(form.email);
      const res = await http().post("/auth/register").send(form).expect(200);
      expect(res.body).toEqual({ resendInSec: 60, expiresInMin: 10 });
      expect(lastMail(form.email)!.subject).toBe("Вы уже зарегистрированы в Kassa");
      expect((await http().post("/auth/register/confirm").send({ email: form.email, code: "123456" }).expect(400)).body.code).toBe("code_expired");
    });

    it("блокирует подбор пароля одинаково для существующих и выдуманных адресов", async () => {
      for (const email of [form.email, "nobody@market.kz"]) {
        for (let i = 0; i < 8; i++) await http().post("/auth/password").send({ email, password: "wrong-pass-1" }).expect(401);
        const locked = await http().post("/auth/password").send({ email, password: form.password }).expect(429);
        expect(locked.body.code).toBe("login_locked");
      }
    });

    describe("забыли пароль", () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const newPassword = "Novyi-Parol-2027";

      it("требует капчу", async () => {
        expect((await http().post("/auth/password/forgot").send({ email: form.email }).expect(400)).body.fields.captchaToken).toBe("Подтвердите, что вы не робот");
      });

      it("на несуществующий адрес отвечает так же и ничего не отправляет", async () => {
        const res = await http().post("/auth/password/forgot").send({ email: "ghost@market.kz", captchaToken: "test-captcha-ok" }).expect(200);
        expect(res.body).toEqual({ resendInSec: 60, expiresInMin: 10 });
        await sleep(300);
        expect(lastMail("ghost@market.kz")).toBeUndefined();
      });

      it("меняет пароль по коду, закрывает старые сессии и сразу входит", async () => {
        const old = await http().post("/auth/password").send({ email: form.email, password: form.password });
        // пароль мог залочить тест на перебор, сброс пароля лок снимает
        const oldToken = old.status === 200 ? (old.body.accessToken as string) : null;

        await http().post("/auth/password/forgot").send({ email: form.email, captchaToken: "test-captcha-ok" }).expect(200);
        await sleep(500);
        const mail = lastMail(form.email)!;
        expect(mail.subject).toMatch(/^\d{6} — код для смены пароля в Kassa$/);
        const code = codeFrom(mail);

        expect((await http().post("/auth/password/reset").send({ email: form.email, code, password: "короткий" }).expect(400)).body.fields.password).toBe("Пароль — не короче 10 символов");
        expect((await http().post("/auth/password/reset").send({ email: form.email, code: code === "000000" ? "111111" : "000000", password: newPassword }).expect(400)).body.code).toBe("code_invalid");

        const res = await http().post("/auth/password/reset").send({ email: form.email, code, password: newPassword }).expect(200);
        expect(res.body.me.user).toMatchObject({ email: form.email, hasPassword: true });
        expect(res.headers["set-cookie"][0]).toMatch(/^kassa_rt=/);

        if (oldToken) await as(oldToken).get("/auth/me").expect(401);
        await http().post("/auth/password/reset").send({ email: form.email, code, password: newPassword }).expect(400);
        await http().post("/auth/password").send({ email: form.email, password: form.password }).expect(401);
        await http().post("/auth/password").send({ email: form.email, password: newPassword }).expect(200);
      });
    });

    describe("товары", () => {
      let token: string;

      beforeAll(async () => {
        const owner = await registerOwner("shop@market.kz", "Магазин у дома");
        token = owner.token;
      });

      it("у новой компании нет ни товаров, ни остатков", async () => {
        expect((await as(token).get("/products").expect(200)).body).toEqual([]);
      });

      it("добавляет образцы один раз, с остатками и штрихкодами", async () => {
        const first = await as(token).post("/products/samples").expect(201);
        expect(first.body.added).toBe(20);
        expect((await as(token).post("/products/samples").expect(201)).body.added).toBe(0);
        const list = (await as(token).get("/products").expect(200)).body;
        expect(list).toHaveLength(20);
        const water = list.find((p: any) => p.name === "Вода питьевая негазированная 1 л");
        expect(water).toMatchObject({ price: 29000, cost: 18500, stock: 48, unit: "шт", category: "Напитки" });
        expect(water.barcode).toMatch(/^200\d{10}$/);
      });

      it("создаёт товар и не даёт завести штрихкод дважды", async () => {
        await as(token).post("/products", { name: "Coca-Cola 0,33 ж/б", barcode: "5449000000996", ntin: "0200091498582", price: 45000, purchasePrice: 30000, quantity: 24 }).expect(201);
        const dup = await as(token).post("/products", { name: "Кола", barcode: "5449000000996", price: 1 }).expect(409);
        expect(dup.body.code).toBe("barcode_taken");
        expect((await as(token).get("/products?q=5449000000996").expect(200)).body[0]).toMatchObject({ name: "Coca-Cola 0,33 ж/б", stock: 24, ntin: "0200091498582" });
      });

      it("проверяет штрихкод перед запросом в Нацкаталог", async () => {
        await as(token).get("/catalog/barcode/abc").expect(400);
        await as(token).get("/catalog/barcode/..%2F..%2Fadmin").expect(400);
      });
    });
  });

  describe("редактирование и удаление товара", () => {
    let token: string;
    let orgId: string;
    let water: any;
    let soda: any;

    beforeAll(async () => {
      const owner = await registerOwner("edit@tovar.kz", "Правка товаров");
      token = owner.token;
      orgId = owner.me.organization.id;
      await as(token).post("/products/samples").expect(201);
      const list = (await as(token).get("/products")).body;
      water = list.find((p: any) => p.name === "Вода питьевая негазированная 1 л");
      soda = list.find((p: any) => p.name === "Вода питьевая газированная 0,5 л");
    });

    it("меняет название, цену, категорию, штрихкод и мин. остаток; пишет журнал", async () => {
      const res = (await as(token).patch(`/products/${water.id}`, { name: "Вода «Тассай» 1 л", price: 31000, category: "Вода", barcode: "4870001234567", minStock: 12 }).expect(200)).body;
      expect(res.changed.sort()).toEqual(["barcode", "category", "minStock", "name", "price"]);
      const p = (await as(token).get(`/products?q=4870001234567`)).body[0];
      expect(p).toMatchObject({ id: water.id, name: "Вода «Тассай» 1 л", price: 31000, category: "Вода", min: 12, stock: 48 });
      // старый штрихкод больше не находит товар
      expect((await as(token).get(`/products?q=${water.barcode}`)).body).toEqual([]);
      const log = (await as(token).get("/audit-log")).body.items.find((i: any) => i.action === "product.update");
      expect(log.changes).toMatchObject({ before: { price: 29000 }, after: { price: 31000 } });
    });

    it("не даёт занять чужой штрихкод и проверяет поля", async () => {
      expect((await as(token).patch(`/products/${water.id}`, { barcode: soda.barcode }).expect(409)).body.code).toBe("barcode_taken");
      await as(token).patch(`/products/${water.id}`, {}).expect(400);
      await as(token).patch(`/products/${water.id}`, { price: -1 }).expect(400);
      await as(token).patch(`/products/${water.id}`, { unit: "ведро" }).expect(400);
      await as(token).patch("/products/00000000-0000-4000-8000-000000000000", { name: "Нет" }).expect(404);
    });

    it("цену меняет только сотрудник с правом «Менять цены»", async () => {
      const storekeeper = (await as(token).get("/roles")).body.find((r: any) => r.name === "Кладовщик").id;
      await as(token).post("/staff/invite", { email: "sklad@tovar.kz", fullName: "Кладовщик Тест", roleId: storekeeper }).expect(201);
      const s = await login("sklad@tovar.kz");
      expect((await as(s.accessToken).patch(`/products/${water.id}`, { price: 1 }).expect(403)).body.message).toContain("Менять цены");
      await as(s.accessToken).patch(`/products/${water.id}`, { minStock: 10 }).expect(200);
    });

    it("удаляет только товар без остатка; история продаж остаётся", async () => {
      const res = await as(token).delete(`/products/${soda.id}`).expect(409);
      expect(res.body.code).toBe("has_stock");
      await as(token).post("/stock/write-offs", { reason: "Перед удалением", items: [{ variantId: soda.id, quantity: 48 }] }).expect(201);
      await as(token).delete(`/products/${soda.id}`).expect(204);
      expect((await as(token).get("/products")).body.find((p: any) => p.id === soda.id)).toBeUndefined();
      await as(token).patch(`/products/${soda.id}`, { name: "Воскрешение" }).expect(404);
      // штрихкод освободился, можно завести новый товар с ним
      await as(token).post("/products", { name: "Газировка новая", barcode: soda.barcode, price: 25000 }).expect(201);
      expect(await prisma.stockMovement.count({ where: { organizationId: orgId, variantId: soda.id } })).toBe(2);
    });

    it("чужая компания не может менять и удалять товары", async () => {
      const other = await registerOwner("vor@tovar.kz", "Чужие товары");
      await as(other.token).patch(`/products/${water.id}`, { price: 1 }).expect(404);
      await as(other.token).delete(`/products/${water.id}`).expect(404);
    });
  });

  describe("язык интерфейса", () => {
    it("сохраняет язык в профиле; неизвестный язык не принимает", async () => {
      const owner = await registerOwner("til@kassa.kz", "Тіл");
      expect((await as(owner.token).patch("/auth/me/locale", { locale: "kk" }).expect(200)).body).toEqual({ locale: "kk" });
      expect((await as(owner.token).get("/auth/me").expect(200)).body.user.locale).toBe("kk");
      await as(owner.token).patch("/auth/me/locale", { locale: "de" }).expect(400);
      await http().patch("/auth/me/locale").send({ locale: "en" }).expect(401);
    });

    it("печатает чек на казахском и английском", () => {
      const r = { number: "000001", type: "SALE", completedAt: null, organization: { name: "Дүкен", legalName: null, bin: null, address: null, timezone: "Asia/Almaty" }, register: "Касса 1", registrationNumber: null, serialNumber: null, cashier: "Айгуль", total: 29000, vat: 0, discount: 0, change: 0, bonusSpent: 0, items: [{ name: "Су", quantity: 1, unitName: "шт", price: 29000, total: 29000, vatRateBp: 0 }], payments: [{ method: "CASH", amount: 29000 }], fiscal: { provider: "MOCK", status: "SENT", fiscalSign: "123", qrUrl: null } };
      expect(receiptText(r, "kk")).toContain("БАРЛЫҒЫ: 290,00 ₸");
      expect(receiptText(r, "kk")).toContain("Қолма-қол");
      expect(receiptText(r, "en")).toContain("TOTAL: 290,00 ₸");
      expect(receiptText(r)).toContain("ИТОГО: 290,00 ₸");
    });
  });

  describe("документы", () => {
    it("создаёт счёт клиенту, показывает в списке и по id; чужая компания не видит", async () => {
      const owner = await registerOwner("docs@hujat.kz", "Құжат");
      const customer = (await as(owner.token).post("/customers", { fullName: "ТОО Покупатель", type: "COMPANY" }).expect(201)).body;
      expect((await as(owner.token).get("/documents").expect(200)).body).toEqual([]);
      const doc = (await as(owner.token).post("/documents", { type: "INVOICE", date: "2026-11-18", customerId: customer.id, items: [{ name: "Молоко", unitName: "шт", quantity: 2, price: 56000 }] }).expect(201)).body;
      expect(doc).toMatchObject({ type: "INVOICE", number: "000001", status: "DRAFT" });
      expect((await as(owner.token).get("/documents").expect(200)).body).toHaveLength(1);
      await as(owner.token).get(`/documents/${doc.id}`).expect(200);
      const other = await registerOwner("docs-spy@hujat.kz", "Чужие документы");
      await as(other.token).get(`/documents/${doc.id}`).expect(404);
    });
    it("ЭСФ: собирает xml v2 для подписи, без сессии ИС ЭСФ отправить нельзя", async () => {
      const owner = await registerOwner("esf@hujat.kz", "ЭСФ тест");
      await as(owner.token).patch("/organization", { bin: "870101300128", address: "г. Костанай, пр. Абая, 26" }).expect(200);
      const customer = (await as(owner.token).post("/customers", { fullName: "ТОО Покупатель & Ко", type: "COMPANY", bin: "120140001233" }).expect(201)).body;
      const doc = (await as(owner.token).post("/documents", { type: "ESF", date: "2026-11-22", customerId: customer.id, items: [{ name: "Ремонт <ноутбука>", unitName: "усл", quantity: 1, price: 1500000 }] }).expect(201)).body;
      const r = (await as(owner.token).post(`/esf/documents/${doc.id}/xml`).expect(201)).body;
      expect(r.xml).toContain('<v2:invoice xmlns:a="abstractInvoice.esf" xmlns:v2="v2.esf">');
      expect(r.xml).toContain("<date>22.11.2026</date>");
      expect(r.xml).toContain("<totalPriceWithTax>15000.00</totalPriceWithTax>");
      expect(r.xml).toContain("ТОО Покупатель &amp; Ко");
      expect(r.xml).toContain("Ремонт &lt;ноутбука&gt;");
      expect(Buffer.from(r.base64, "base64").toString("utf8")).toBe(r.xml);
      const send = await as(owner.token).post(`/esf/documents/${doc.id}/send`, { signature: "x".repeat(40), certificate: "y".repeat(200) }).expect(401);
      expect(send.body.code).toBe("esf_session");
      // счёт-фактура в ЭСФ только для типа ESF
      const inv = (await as(owner.token).post("/documents", { type: "INVOICE", date: "2026-11-22", customerId: customer.id, items: [{ name: "Х", unitName: "шт", quantity: 1, price: 100 }] }).expect(201)).body;
      expect((await as(owner.token).post(`/esf/documents/${inv.id}/xml`).expect(400)).body.code).toBe("not_esf");
      expect((await as(owner.token).get("/esf/settings").expect(200)).body).toMatchObject({ mode: "test", session: null });
    });
    it("СНТ: без кода ТН ВЭД не создаётся, без БИН получателя xml не собирается, xml SntV1 для подписи", async () => {
      const owner = await registerOwner("snt@hujat.kz", "СНТ тест");
      await as(owner.token).patch("/organization", { bin: "870101300128", address: "г. Костанай, пр. Абая, 26" }).expect(200);
      const company = (await as(owner.token).post("/customers", { fullName: "ТОО Получатель & Ко", type: "COMPANY", bin: "120140001233" }).expect(201)).body;
      const person = (await as(owner.token).post("/customers", { fullName: "Без БИН" }).expect(201)).body;
      const noCode = await as(owner.token).post("/documents", { type: "SNT", date: "2026-11-22", customerId: company.id, items: [{ name: "Айран", unitName: "шт", quantity: 1, price: 52000 }] }).expect(400);
      expect(noCode.body.fields["items.0.tnvedCode"]).toContain("ТН ВЭД");
      const items = [{ name: "Айран <1 л>", unitName: "шт", quantity: 10, price: 52000, tnvedCode: "0403909100" }, { name: "Хлеб", unitName: "кг", quantity: 2.5, price: 40000, tnvedCode: "1905" }];
      const bad = (await as(owner.token).post("/documents", { type: "SNT", date: "2026-11-22", customerId: person.id, items }).expect(201)).body;
      expect((await as(owner.token).post(`/esf/documents/${bad.id}/xml`).expect(400)).body.code).toBe("snt_customer_bin");
      const doc = (await as(owner.token).post("/documents", { type: "SNT", date: "2026-11-22", customerId: company.id, items }).expect(201)).body;
      const r = (await as(owner.token).post(`/esf/documents/${doc.id}/xml`).expect(201)).body;
      expect(r.xml).toContain('<v1:snt xmlns:v1="v1.snt">');
      expect(r.xml).toContain("<shippingDate>22.11.2026</shippingDate>");
      expect(r.xml).toContain("<tin>870101300128</tin>");
      expect(r.xml).toContain("<tin>120140001233</tin>");
      expect(r.xml).toContain("<tnvedCode>0403909100</tnvedCode>");
      expect(r.xml).toContain("<measureUnitCode>166</measureUnitCode>");
      expect(r.xml).toContain("Айран &lt;1 л&gt;");
      expect(r.xml).toContain("<totalSumWithTax>6200.00</totalSumWithTax>");
      expect(Buffer.from(r.base64, "base64").toString("utf8")).toBe(r.xml);
      const send = await as(owner.token).post(`/esf/documents/${doc.id}/send`, { signature: "x".repeat(40), certificate: "y".repeat(200) }).expect(401);
      expect(send.body.code).toBe("esf_session");
    });
  });

  describe("клиенты и бонусы", () => {
    let token: string;
    let registerId: string;
    let water: any;
    let customerId: string;
    const uuid = () => crypto.randomUUID();
    const sell = (body: object) => as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 10 }], payments: [{ method: "CARD", amount: 1 }], ...body });

    beforeAll(async () => {
      token = (await registerOwner("bonus@dukan.kz", "Дүкен бонус")).token;
      await as(token).post("/products/samples").expect(201);
      water = (await as(token).get("/products")).body.find((p: any) => p.name === "Вода питьевая негазированная 1 л"); // 290 ₸
      registerId = (await as(token).get("/pos/registers")).body[0].id;
      await as(token).post("/pos/shifts", { registerId, openingCash: 0 }).expect(201);
    });

    it("заводит клиента: телефон нормализуется, дубли телефона и карты не проходят", async () => {
      const c = (await as(token).post("/customers", { fullName: "Айгуль Серикова", phone: "8 (707) 123-45-67", cardNumber: "CARD-0001", discountBp: 500, birthday: "1990-05-12" }).expect(201)).body;
      expect(c).toMatchObject({ fullName: "Айгуль Серикова", phone: "+77071234567", discountBp: 500, bonusBalance: 0, birthday: "1990-05-12" });
      customerId = c.id;
      expect((await as(token).post("/customers", { fullName: "Двойник", phone: "+7 707 123 45 67" }).expect(409)).body.code).toBe("phone_taken");
      expect((await as(token).post("/customers", { fullName: "Двойник", cardNumber: "CARD-0001" }).expect(409)).body.code).toBe("card_taken");
      // поиск: по последним цифрам телефона, по имени без учёта регистра, по карте
      expect((await as(token).get("/customers?q=1234567").expect(200)).body.items[0].id).toBe(customerId);
      expect((await as(token).get(`/customers?q=${encodeURIComponent("айгуль")}`)).body.total).toBe(1);
      expect((await as(token).get("/customers?q=card-0001")).body.total).toBe(1);
    });

    it("настраивает бонусную программу; без права — нельзя", async () => {
      expect((await as(token).put("/customers/bonus-settings", { bonusEarnBp: 500, bonusMaxSpendBp: 10000 }).expect(400)).body.fields.bonusMaxSpendBp).toBeDefined();
      expect((await as(token).put("/customers/bonus-settings", { bonusEarnBp: 500, bonusMaxSpendBp: 5000 }).expect(200)).body).toEqual({ bonusEarnBp: 500, bonusMaxSpendBp: 5000 });
    });

    it("начисляет бонусы за покупку и обновляет статистику клиента", async () => {
      const s = (await sell({ customerId }).expect(201)).body;
      // 10 × 290 = 2 900 ₸ → 5 % = 145 бонусов
      expect(s).toMatchObject({ total: 290000, bonusEarned: 14500, bonusSpent: 0, customer: { id: customerId, bonusBalance: 14500 } });
      const c = (await as(token).get(`/customers/${customerId}`)).body;
      expect(c).toMatchObject({ bonusBalance: 14500, totalSpent: 290000, purchasesCount: 1 });
      expect(c.bonuses[0]).toMatchObject({ type: "EARN", amount: 14500, sale: s.number });
    });

    it("списывает бонусы в чеке: не больше баланса и доли чека, остальное — деньгами", async () => {
      await sell({ bonusSpend: 10000 }).expect(400); // без покупателя
      expect((await sell({ customerId, bonusSpend: 20000 }).expect(422)).body).toMatchObject({ code: "bonus_too_much", maxBonus: 14500 });
      await sell({ customerId, bonusSpend: 14550 }).expect(400); // не целые тенге
      const s = (await sell({ customerId, bonusSpend: 14500 }).expect(201)).body;
      // к оплате 2 900 − 145 = 2 755 ₸ → начислено 5 % = 137 бонусов (вниз до целого)
      expect(s).toMatchObject({ total: 290000, bonusSpent: 14500, bonusEarned: 13700, payments: [{ method: "CARD", amount: 275500 }], customer: { bonusBalance: 13700 } });
      // смешанная оплата должна сойтись с суммой к оплате, а не с итогом
      expect((await sell({ customerId, bonusSpend: 10000, payments: [{ method: "CASH", amount: 100000 }, { method: "CARD", amount: 190000 }] }).expect(422)).body.code).toBe("payment_mismatch");
    });

    it("персональная скидка клиента не требует права «скидка вручную»", async () => {
      const cashierRole = (await as(token).get("/roles")).body.find((r: any) => r.name === "Кассир").id;
      const branchId = (await as(token).get("/branches")).body[0].id;
      const inv = (await as(token).post("/staff/invite", { email: "kassa@dukan.kz", fullName: "Кассир Дукен", roleId: cashierRole }).expect(201)).body;
      await as(token).patch(`/staff/${inv.id}`, { branchIds: [branchId] }).expect(200);
      const c = (await login("kassa@dukan.kz")).accessToken;
      const other = (await as(token).post("/customers", { fullName: "Скидка 25", discountBp: 2500 }).expect(201)).body;
      const body = (customer?: string) => ({ id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], discountPct: 25, payments: [{ method: "CARD", amount: 1 }], ...(customer ? { customerId: customer } : {}) });
      await as(c).post("/pos/sales", body()).expect(403);
      await as(c).post("/pos/sales", body(other.id)).expect(201);
      // кассир не может дарить бонусы вручную
      await as(c).post(`/customers/${customerId}/bonus`, { amount: 100000, comment: "Подарок себе" }).expect(403);
    });

    it("возврат возвращает бонусы, которыми платили, и забирает начисленные", async () => {
      const last = (await as(token).get("/pos/sales?type=SALE")).body.items.find((s: any) => s.total === 290000 && s.number === "000002");
      const sale = (await as(token).get(`/pos/sales/${last.id}`)).body;
      expect(sale.bonusSpent).toBe(14500);
      const r = (await as(token).post(`/pos/sales/${sale.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: sale.items[0].id, quantity: 10 }], method: "CARD" }).expect(201)).body;
      // деньгами возвращаем только то что платили деньгами, бонусы бонусами
      expect(r).toMatchObject({ total: 290000, bonusSpent: 14500, bonusEarned: 13700, payments: [{ method: "CARD", amount: 275500 }] });
      expect((await as(token).get(`/customers/${customerId}`)).body).toMatchObject({ bonusBalance: 14500, totalSpent: 290000 });
    });

    it("ручная корректировка бонусов с причиной; в минус нельзя", async () => {
      expect((await as(token).post(`/customers/${customerId}/bonus`, { amount: -100000, comment: "Ошибка" }).expect(422)).body.code).toBe("bonus_negative");
      await as(token).post(`/customers/${customerId}/bonus`, { amount: 5000, comment: "" }).expect(400);
      const c = (await as(token).post(`/customers/${customerId}/bonus`, { amount: 5000, comment: "С днём рождения" }).expect(201)).body;
      expect(c.bonusBalance).toBe(19500);
      expect(c.bonuses[0]).toMatchObject({ type: "ADJUST", amount: 5000, comment: "С днём рождения" });
    });

    it("удаляет клиента: телефон освобождается, история продаж остаётся; чужая компания не видит", async () => {
      const stranger = await registerOwner("chuzhoi@dukan.kz", "Чужой дукен");
      await as(stranger.token).get(`/customers/${customerId}`).expect(404);
      await as(stranger.token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], payments: [{ method: "CARD", amount: 1 }], customerId }).expect(404);
      await as(token).delete(`/customers/${customerId}`).expect(204);
      await as(token).post("/customers", { fullName: "Новый владелец номера", phone: "+77071234567" }).expect(201);
      expect(await prisma.sale.count({ where: { customerId } })).toBeGreaterThan(0);
    });
  });

  describe("закупки: поставщики, заказы, приёмка, оплата", () => {
    let token: string;
    let supplierId: string;
    let orderId: string;
    let milk: any;
    let rice: any;
    let cashAccount: string;
    const stockOf = async (id: string) => (await as(token).get("/products")).body.find((p: any) => p.id === id).stock;

    beforeAll(async () => {
      token = (await registerOwner("zakup@bazar.kz", "Закупки Базар")).token;
      await as(token).post("/products/samples").expect(201);
      const list = (await as(token).get("/products")).body;
      milk = list.find((p: any) => p.name === "Молоко 3,2 % 1 л"); // 20 шт
      rice = list.find((p: any) => p.name === "Рис 1 кг"); // 30 шт
      cashAccount = (await as(token).get("/purchasing/accounts").expect(200)).body.find((a: any) => a.type === "BANK").id;
    });

    it("заводит поставщика и проверяет реквизиты", async () => {
      expect((await as(token).post("/purchasing/suppliers", { name: "ТОО Сүт", bin: "123456789012" }).expect(400)).body.fields.bin).toContain("контрольной");
      expect((await as(token).post("/purchasing/suppliers", { name: "ТОО Сүт", iban: "KZ12 3456" }).expect(400)).body.fields.iban).toContain("IBAN");
      const s = (await as(token).post("/purchasing/suppliers", { name: "ТОО «Сүт»", bin: "981240001238", phone: "+7 701 000 00 00", iban: "kz86 125k zt50 0410 0100" }).expect(201)).body;
      expect(s).toMatchObject({ name: "ТОО «Сүт»", bin: "981240001238", iban: "KZ86125KZT5004100100", balance: 0 });
      supplierId = s.id;
      expect((await as(token).post("/purchasing/suppliers", { name: "тоо «сүт»" }).expect(409)).body.code).toBe("supplier_exists");
      await as(token).patch(`/purchasing/suppliers/${supplierId}`, { contactName: "Ерлан" }).expect(200);
    });

    it("создаёт заказ (черновик), меняет и отправляет его", async () => {
      const o = (await as(token).post("/purchasing/orders", { supplierId, expectedAt: "2026-11-20", items: [{ variantId: milk.id, quantity: 10, unitCost: 45000 }] }).expect(201)).body;
      expect(o).toMatchObject({ number: "00001", status: "DRAFT", total: 450000, supplier: { name: "ТОО «Сүт»" } });
      orderId = o.id;
      const upd = (await as(token).put(`/purchasing/orders/${orderId}`, { supplierId, items: [{ variantId: milk.id, quantity: 10, unitCost: 45000 }, { variantId: rice.id, quantity: 5, unitCost: 60000 }] }).expect(200)).body;
      expect(upd.total).toBe(450000 + 300000);
      expect((await as(token).post(`/purchasing/orders/${orderId}/send`).expect(201)).body.status).toBe("SENT");
      expect((await as(token).post(`/purchasing/orders/${orderId}/send`).expect(409)).body.code).toBe("order_locked");
      expect((await as(token).get("/purchasing/orders?status=OPEN").expect(200)).body.total).toBe(1);
    });

    it("принимает частично, затем остаток; долг перед поставщиком растёт на сумму прихода", async () => {
      const o = (await as(token).get(`/purchasing/orders/${orderId}`)).body;
      const milkLine = o.items.find((i: any) => i.variantId === milk.id);
      const riceLine = o.items.find((i: any) => i.variantId === rice.id);
      const tooMuch = await as(token).post(`/purchasing/orders/${orderId}/receive`, { items: [{ orderItemId: milkLine.id, quantity: 11 }] }).expect(422);
      expect(tooMuch.body.code).toBe("receive_too_much");

      const p1 = (await as(token).post(`/purchasing/orders/${orderId}/receive`, { items: [{ orderItemId: milkLine.id, quantity: 6 }] }).expect(201)).body;
      expect(p1).toMatchObject({ status: "PARTIALLY_RECEIVED", receivedAmount: 6 * 45000, receipts: [{ number: "00001" }] });
      expect(await stockOf(milk.id)).toBe(26);
      // заказ с принятым товаром менять и отменять нельзя
      await as(token).put(`/purchasing/orders/${orderId}`, { supplierId, items: [{ variantId: milk.id, quantity: 1, unitCost: 1 }] }).expect(409);
      await as(token).post(`/purchasing/orders/${orderId}/cancel`).expect(409);

      // рис пришёл дороже, у приёмки своя себестоимость
      const p2 = (await as(token).post(`/purchasing/orders/${orderId}/receive`, { items: [{ orderItemId: milkLine.id, quantity: 4 }, { orderItemId: riceLine.id, quantity: 5, unitCost: 62000 }] }).expect(201)).body;
      expect(p2).toMatchObject({ status: "RECEIVED", receivedAmount: 450000 + 5 * 62000 });
      expect(await stockOf(rice.id)).toBe(35);
      await as(token).post(`/purchasing/orders/${orderId}/receive`, { items: [{ orderItemId: milkLine.id, quantity: 1 }] }).expect(409);

      const s = (await as(token).get(`/purchasing/suppliers/${supplierId}`)).body;
      expect(s.balance).toBe(450000 + 310000);
      expect(s.receipts).toHaveLength(2);
      expect((await as(token).get("/stock/documents?type=RECEIPT")).body.items[0].supplier).toBe("ТОО «Сүт»");
    });

    it("оплата уменьшает долг, деньги на счёте и пишет расход; переплатить заказ нельзя", async () => {
      const over = await as(token).post(`/purchasing/suppliers/${supplierId}/payments`, { amount: 760000 + 1, accountId: cashAccount, orderId }).expect(422);
      expect(over.body.code).toBe("overpay");
      const s = (await as(token).post(`/purchasing/suppliers/${supplierId}/payments`, { amount: 500000, accountId: cashAccount, orderId, comment: "Счёт 77" }).expect(201)).body;
      expect(s.balance).toBe(260000);
      expect(s.payments[0]).toMatchObject({ amount: 500000, comment: "Счёт 77" });
      expect((await as(token).get(`/purchasing/orders/${orderId}`)).body.paidAmount).toBe(500000);
      const acc = (await as(token).get("/purchasing/accounts")).body.find((a: any) => a.id === cashAccount);
      expect(acc.balance).toBe(-500000);
      // аванс без заказа, долг уходит в минус
      expect((await as(token).post(`/purchasing/suppliers/${supplierId}/payments`, { amount: 300000, accountId: cashAccount }).expect(201)).body.balance).toBe(-40000);
      expect((await as(token).delete(`/purchasing/suppliers/${supplierId}`).expect(409)).body.code).toBe("supplier_has_balance");
    });

    it("отменяет пустой заказ, закрывает частичный; удаляет поставщика без долга", async () => {
      const other = (await as(token).post("/purchasing/suppliers", { name: "ИП Нан" }).expect(201)).body;
      const draft = (await as(token).post("/purchasing/orders", { supplierId: other.id, items: [{ variantId: rice.id, quantity: 2, unitCost: 50000 }] }).expect(201)).body;
      expect((await as(token).post(`/purchasing/orders/${draft.id}/cancel`).expect(201)).body.status).toBe("CANCELLED");
      const part = (await as(token).post("/purchasing/orders", { supplierId: other.id, items: [{ variantId: rice.id, quantity: 4, unitCost: 50000 }] }).expect(201)).body;
      await as(token).post(`/purchasing/orders/${part.id}/receive`, { items: [{ orderItemId: part.items[0].id, quantity: 1 }] }).expect(201);
      expect((await as(token).post(`/purchasing/orders/${part.id}/close`).expect(201)).body.status).toBe("RECEIVED");
      await as(token).post(`/purchasing/suppliers/${other.id}/payments`, { amount: 50000, accountId: cashAccount }).expect(201);
      await as(token).delete(`/purchasing/suppliers/${other.id}`).expect(204);
      expect((await as(token).get("/purchasing/suppliers")).body.map((s: any) => s.name)).toEqual(["ТОО «Сүт»"]);
    });

    it("права и изоляция: кассир не видит закупки, чужая компания — заказы", async () => {
      const cashierRole = (await as(token).get("/roles")).body.find((r: any) => r.name === "Кассир").id;
      await as(token).post("/staff/invite", { email: "kassir@bazar.kz", fullName: "Кассир Базар", roleId: cashierRole }).expect(201);
      const c = await login("kassir@bazar.kz");
      await as(c.accessToken).get("/purchasing/orders").expect(403);
      const stranger = await registerOwner("stranger@bazar.kz", "Чужой базар");
      await as(stranger.token).get(`/purchasing/orders/${orderId}`).expect(404);
      await as(stranger.token).post(`/purchasing/suppliers/${supplierId}/payments`, { amount: 1, accountId: cashAccount }).expect(404);
    });
  });

  describe("склад: приход, списание, ревизия", () => {
    let token: string;
    let milk: any;
    let rice: any;
    const stockOf = async (id: string) => (await as(token).get("/products")).body.find((p: any) => p.id === id);

    beforeAll(async () => {
      token = (await registerOwner("sklad@ombar.kz", "Омбар")).token;
      await as(token).post("/products/samples").expect(201);
      const list = (await as(token).get("/products")).body;
      milk = list.find((p: any) => p.name === "Молоко 3,2 % 1 л"); // 20 шт по 430
      rice = list.find((p: any) => p.name === "Рис 1 кг"); // 30 шт по 560
    });

    it("приход увеличивает остаток и пересчитывает среднюю себестоимость", async () => {
      const doc = (await as(token).post("/stock/receipts", { supplier: "ТОО «Молочный двор»", comment: "Накладная 15", items: [{ variantId: milk.id, quantity: 10, unitCost: 46000 }, { variantId: rice.id, quantity: 5, unitCost: 56000 }] }).expect(201)).body;
      expect(doc).toMatchObject({ type: "RECEIPT", number: "00001", supplier: "ТОО «Молочный двор»", totalCost: 10 * 46000 + 5 * 56000, status: "POSTED" });
      expect(doc.items).toHaveLength(2);
      const m = await stockOf(milk.id);
      // (20 × 430 + 10 × 460) / 30 = 440 ₸ средняя, а закупочная = последняя
      expect(m).toMatchObject({ stock: 30, cost: 46000 });
      const bal = await prisma.stockBalance.findFirstOrThrow({ where: { variantId: milk.id } });
      expect(Number(bal.avgCost)).toBe(44000);
      // поставщик заводится один раз
      await as(token).post("/stock/receipts", { supplier: "тоо «молочный двор»", items: [{ variantId: milk.id, quantity: 1, unitCost: 44000 }] }).expect(201);
      expect(await prisma.supplier.count({ where: { name: { contains: "молочный", mode: "insensitive" } } })).toBe(1);
    });

    it("проверяет документ: дробные штуки, дубли, чужие товары", async () => {
      await as(token).post("/stock/receipts", { items: [{ variantId: milk.id, quantity: 1.5, unitCost: 1 }] }).expect(400);
      expect((await as(token).post("/stock/receipts", { items: [{ variantId: milk.id, quantity: 1, unitCost: 1 }, { variantId: milk.id, quantity: 2, unitCost: 1 }] }).expect(400)).body.fields.items).toContain("дважды");
      await as(token).post("/stock/receipts", { items: [{ variantId: "00000000-0000-4000-8000-000000000000", quantity: 1, unitCost: 1 }] }).expect(422);
    });

    it("списание уменьшает остаток; больше, чем есть, нельзя; причина обязательна", async () => {
      await as(token).post("/stock/write-offs", { items: [{ variantId: milk.id, quantity: 1 }] }).expect(400);
      const tooMuch = await as(token).post("/stock/write-offs", { reason: "Порча", items: [{ variantId: milk.id, quantity: 999 }] }).expect(422);
      expect(tooMuch.body.code).toBe("not_enough_stock");
      const doc = (await as(token).post("/stock/write-offs", { reason: "Истёк срок", items: [{ variantId: milk.id, quantity: 2 }] }).expect(201)).body;
      expect(doc).toMatchObject({ type: "WRITE_OFF", number: "00001", reason: "Истёк срок", totalCost: 2 * 44000 });
      expect((await stockOf(milk.id)).stock).toBe(29);
    });

    it("ревизия ставит посчитанный остаток и пишет излишек и недостачу", async () => {
      const doc = (await as(token).post("/stock/inventories", { comment: "Молочка и крупы", items: [{ variantId: milk.id, countedQty: 27 }, { variantId: rice.id, countedQty: 36 }] }).expect(201)).body;
      expect(doc.type).toBe("INVENTORY");
      expect(doc.items.find((i: any) => i.variantId === milk.id)).toMatchObject({ expectedQty: 29, countedQty: 27, quantity: -2 });
      expect(doc.items.find((i: any) => i.variantId === rice.id)).toMatchObject({ expectedQty: 35, countedQty: 36, quantity: 1 });
      expect(doc.totalCost).toBe(-2 * 44000 + 56000);
      expect((await stockOf(milk.id)).stock).toBe(27);
      expect((await stockOf(rice.id)).stock).toBe(36);
      const moves = await prisma.stockMovement.findMany({ where: { sourceId: doc.id }, select: { type: true, quantity: true } });
      expect(moves.map((m) => m.type).sort()).toEqual(["INVENTORY_SHORTAGE", "INVENTORY_SURPLUS"]);
    });

    it("журнал документов и права", async () => {
      const all = (await as(token).get("/stock/documents").expect(200)).body;
      expect(all.total).toBe(4);
      expect(all.items[0]).toMatchObject({ type: "INVENTORY", typeLabel: "Ревизия", positions: 2, author: "Мадина Ахметова" });
      expect((await as(token).get("/stock/documents?type=WRITE_OFF").expect(200)).body.total).toBe(1);
      const other = await registerOwner("chuzhoy@sklad.kz", "Чужой склад");
      await as(other.token).get(`/stock/documents/${all.items[0].id}`).expect(404);
      await as(other.token).post("/stock/receipts", { items: [{ variantId: milk.id, quantity: 1, unitCost: 1 }] }).expect(422);
    });
  });

  describe("касса: смена, чеки и обзор", () => {
    let token: string;
    let orgId: string;
    let registerId: string;
    let shiftId: string;
    let water: any;
    let bread: any;
    const uuid = () => crypto.randomUUID();

    beforeAll(async () => {
      const owner = await registerOwner("kassir@korzina.kz", "Корзина");
      token = owner.token;
      orgId = owner.me.organization.id;
      await as(token).post("/products/samples").expect(201);
      const list = (await as(token).get("/products")).body;
      water = list.find((p: any) => p.name === "Вода питьевая негазированная 1 л");
      bread = list.find((p: any) => p.name === "Хлеб пшеничный");
    });

    it("до открытия смены продавать нельзя, обзор пустой", async () => {
      const regs = (await as(token).get("/pos/registers").expect(200)).body;
      expect(regs).toHaveLength(1);
      expect(regs[0]).toMatchObject({ name: "Касса 1", shift: null });
      registerId = regs[0].id;
      const res = await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], payments: [{ method: "CASH", amount: 29000 }] }).expect(409);
      expect(res.body.code).toBe("shift_closed");
      const dash = (await as(token).get("/reports/dashboard?period=today").expect(200)).body;
      expect(dash.kpis).toMatchObject({ revenue: { value: 0 }, receipts: { value: 0 } });
    });

    it("открывает смену один раз", async () => {
      const shift = (await as(token).post("/pos/shifts", { registerId, openingCash: 1000000 }).expect(201)).body;
      expect(shift).toMatchObject({ number: 1, status: "OPEN", totals: { receipts: 0, openingCash: 1000000, expectedCash: 1000000 } });
      shiftId = shift.id;
      expect((await as(token).post("/pos/shifts", { registerId }).expect(409)).body.code).toBe("shift_already_open");
    });

    it("пробивает чек: сохраняет, списывает остаток, считает сдачу и шлёт в ОФД", async () => {
      const id = uuid();
      const body = { id, registerId, items: [{ variantId: water.id, quantity: 2 }, { variantId: bread.id, quantity: 3 }], payments: [{ method: "CASH", amount: 1 }], cashReceived: 200000 };
      const sale = (await as(token).post("/pos/sales", body).expect(201)).body;
      // 2 × 290 + 3 × 180 = 1 120 ₸; что прислал клиент не важно, сервер считает сам
      expect(sale).toMatchObject({ number: "000001", total: 112000, change: 88000, payments: [{ method: "CASH", amount: 112000 }], fiscal: { status: "SENT" } });
      expect(sale.fiscal.fiscalSign).toMatch(/^\d{10}$/);
      // тот же чек повторно (связь отвалилась) - второй не создаётся
      expect((await as(token).post("/pos/sales", body).expect(201)).body.number).toBe("000001");
      expect(await prisma.sale.count({ where: { organizationId: orgId } })).toBe(1);

      const list = (await as(token).get("/products")).body;
      expect(list.find((p: any) => p.id === water.id).stock).toBe(46);
      expect(list.find((p: any) => p.id === bread.id).stock).toBe(22);
    });

    it("отправляет сохранённый чек через SMTP и проверяет адрес", async () => {
      const sale = (await as(token).get("/pos/sales").expect(200)).body.items[0];
      await as(token).post(`/pos/sales/${sale.id}/email`, { email: "bad" }).expect(400);
      await as(token).post(`/pos/sales/${sale.id}/email`, { email: "receipt@buyer.kz" }).expect(201);
      const mail = lastMail("receipt@buyer.kz")!;
      expect(mail.subject).toContain(sale.number);
      expect(mail.text).toContain("НЕ ФИСКАЛЬНЫЙ");
      expect(mail.text).toContain("НДС");
      expect(mail.text).toContain("ФП:");
      expect(mail.text).toContain(water.name);
      const detail = (await as(token).get(`/pos/sales/${sale.id}`)).body;
      expect(detail.organization.name).toBe("Корзина");
      expect(detail.fiscal.provider).toBe("MOCK");
    });

    it("не отправляет чек другой компании и закрывает почту для роли без кассовых прав", async () => {
      const sale = (await as(token).get("/pos/sales")).body.items[0];
      const other = await registerOwner("receipt-other@test.kz", "Другая компания");
      const count = inbox.length;
      await as(other.token).post(`/pos/sales/${sale.id}/email`, { email: "receipt@buyer.kz" }).expect(404);
      expect(inbox).toHaveLength(count);
      const roles = (await as(token).get("/roles")).body;
      await as(token).post("/staff/invite", { email: "receipt-stock@test.kz", fullName: "Кладовщик", roleId: roles.find((r: any) => r.name === "Кладовщик").id }).expect(201);
      const worker = await login("receipt-stock@test.kz");
      await as(worker.accessToken).post(`/pos/sales/${sale.id}/email`, { email: "receipt@buyer.kz" }).expect(403);
    });

    it("смешанная оплата должна сойтись с итогом; большая скидка — только с правом", async () => {
      const bad = await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], payments: [{ method: "CASH", amount: 10000 }, { method: "CARD", amount: 10000 }] }).expect(422);
      expect(bad.body).toMatchObject({ code: "payment_mismatch", total: 29000 });
      const ok = (await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], discountPct: 10, payments: [{ method: "CASH", amount: 10000 }, { method: "CARD", amount: 16100 }] }).expect(201)).body;
      expect(ok).toMatchObject({ number: "000002", subtotal: 29000, discount: 2900, total: 26100 });
      await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: "00000000-0000-4000-8000-000000000000", quantity: 1 }], payments: [{ method: "CARD", amount: 1 }] }).expect(422);
      await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: bread.id, quantity: 1.5 }], payments: [{ method: "CARD", amount: 1 }] }).expect(400);
    });

    it("внесение и изъятие меняют наличные в ящике; изъять больше, чем есть, нельзя", async () => {
      await as(token).post(`/pos/shifts/${shiftId}/cash`, { type: "CASH_IN", amount: 50000, reason: "Размен" }).expect(201);
      const tooMuch = await as(token).post(`/pos/shifts/${shiftId}/cash`, { type: "CASH_OUT", amount: 999999999 }).expect(400);
      expect(tooMuch.body.code).toBe("not_enough_cash");
      const x = (await as(token).post(`/pos/shifts/${shiftId}/cash`, { type: "CASH_OUT", amount: 20000 }).expect(201)).body;
      // 10 000 + 1 120 + 100 (наличная часть смешанного) + 500 − 200
      expect(x.totals).toMatchObject({ receipts: 2, revenue: 138100, byMethod: { CASH: 122000, CARD: 16100, KASPI_QR: 0 }, cashIn: 50000, cashOut: 20000, expectedCash: 1152000 });
    });

    it("обзор показывает выручку, чеки, маржу и топ товаров", async () => {
      const dash = (await as(token).get("/reports/dashboard?period=today").expect(200)).body;
      expect(dash.kpis.revenue.value).toBe(138100);
      expect(dash.kpis.receipts.value).toBe(2);
      expect(dash.kpis.avg.value).toBe(69050);
      // себестоимость: 3 × 185 + 3 × 120 = 915 ₸
      expect(dash.kpis.margin).toMatchObject({ value: 138100 - 91500 });
      expect(dash.top[0]).toMatchObject({ name: "Вода питьевая негазированная 1 л", qty: 3 });
      expect(dash.payments.map((p: any) => p.method).sort()).toEqual(["CARD", "CASH"]);
      expect(dash.staff[0]).toMatchObject({ name: "Мадина Ахметова", receipts: 2 });
      expect(dash.recent).toHaveLength(2);
      expect(dash.series).toHaveLength(24);
      // карта считает чеки за 28 дней, независимо от периода: здесь те же 2 чека
      expect(dash.heatmap.days).toBe(28);
      expect(dash.heatmap.cells.reduce((sum: number, c: any) => sum + c.receipts, 0)).toBe(2);
      expect((await as(token).get("/reports/dashboard?period=month").expect(200)).body.series).toHaveLength(30);
    });

    it("журнал чеков: фильтры, поиск по номеру и товару", async () => {
      const all = (await as(token).get("/pos/sales?period=today").expect(200)).body;
      expect(all).toMatchObject({ total: 2, summary: { sales: 138100, salesCount: 2, refunds: 0 } });
      expect(all.items[0]).toMatchObject({ number: "000002", type: "SALE", methods: expect.arrayContaining(["CASH", "CARD"]), positions: 1 });
      expect((await as(token).get("/pos/sales?q=1").expect(200)).body.items.map((s: any) => s.number)).toEqual(["000001"]);
      expect((await as(token).get(`/pos/sales?q=${encodeURIComponent("хлеб")}`).expect(200)).body.total).toBe(1);
      // регистр русских букв тоже не важен (база с LC_CTYPE=C, см. миграцию cyrillic_search)
      expect((await as(token).get(`/products?q=${encodeURIComponent("ХЛЕБ")}`).expect(200)).body.map((p: any) => p.name)).toEqual(["Хлеб пшеничный"]);
      expect((await as(token).get("/pos/sales?type=REFUND").expect(200)).body.total).toBe(0);
    });

    it("возврат: частичный, затем остаток; больше проданного вернуть нельзя", async () => {
      const first = (await as(token).get("/pos/sales?q=1").expect(200)).body.items[0];
      const sale = (await as(token).get(`/pos/sales/${first.id}`).expect(200)).body;
      const waterLine = sale.items.find((i: any) => i.name === water.name);
      const breadLine = sale.items.find((i: any) => i.name === bread.name);
      expect(waterLine).toMatchObject({ quantity: 2, refunded: 0 });

      const body = { id: uuid(), registerId, items: [{ saleItemId: waterLine.id, quantity: 1 }], method: "CASH", reason: "Брак" };
      const r1 = (await as(token).post(`/pos/sales/${first.id}/refund`, body).expect(201)).body;
      expect(r1).toMatchObject({ type: "REFUND", number: "000003", total: 29000, refundOf: { number: "000001" }, comment: "Брак", payments: [{ method: "CASH", amount: 29000 }], fiscal: { status: "SENT" } });
      // повтор того же возврата не задваивает
      expect((await as(token).post(`/pos/sales/${first.id}/refund`, body).expect(201)).body.number).toBe("000003");

      const tooMuch = await as(token).post(`/pos/sales/${first.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: waterLine.id, quantity: 2 }], method: "CASH" }).expect(422);
      expect(tooMuch.body.code).toBe("refund_too_much");
      await as(token).post(`/pos/sales/${first.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: breadLine.id, quantity: 0.5 }], method: "CASH" }).expect(400);

      await as(token).post(`/pos/sales/${first.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: waterLine.id, quantity: 1 }, { saleItemId: breadLine.id, quantity: 3 }], method: "CARD" }).expect(201);
      const after = (await as(token).get(`/pos/sales/${first.id}`).expect(200)).body;
      expect(after.items.every((i: any) => i.refunded === i.quantity)).toBe(true);
      expect(after.refunds.map((r: any) => r.total)).toEqual([29000, 29000 + 54000]);
      expect((await as(token).post(`/pos/sales/${first.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: breadLine.id, quantity: 1 }], method: "CASH" }).expect(422)).body.message).toContain("уже полностью возвращён");

      // возврат по возврату нельзя
      await as(token).post(`/pos/sales/${r1.id}/refund`, { id: uuid(), registerId, items: [{ saleItemId: waterLine.id, quantity: 1 }], method: "CASH" }).expect(404);

      // товар вернулся на склад
      const list = (await as(token).get("/products")).body;
      expect(list.find((p: any) => p.id === water.id).stock).toBe(47);
      expect(list.find((p: any) => p.id === bread.id).stock).toBe(25);
    });

    it("возвраты вычитаются из смены и обзора", async () => {
      const x = (await as(token).get(`/pos/shifts/${shiftId}`).expect(200)).body.totals;
      expect(x).toMatchObject({ receipts: 2, sales: 138100, refunds: 2, refundTotal: 112000, revenue: 26100, refundByMethod: { CASH: 29000, CARD: 83000 }, expectedCash: 1152000 - 29000 });
      const dash = (await as(token).get("/reports/dashboard?period=today").expect(200)).body;
      expect(dash.kpis).toMatchObject({ revenue: { value: 26100 }, receipts: { value: 2 }, avg: { value: 69050 }, refunds: { value: 112000, count: 2 } });
      expect(dash.top).toEqual([expect.objectContaining({ name: water.name, qty: 1, revenue: 26100 })]);
      expect(dash.recent[0].type).toBe("REFUND");
      expect((await as(token).get("/pos/sales?type=REFUND").expect(200)).body).toMatchObject({ total: 2, summary: { refunds: 112000, refundsCount: 2 } });
    });

    it("закрывает смену Z-отчётом и после этого не продаёт", async () => {
      const z = (await as(token).post(`/pos/shifts/${shiftId}/close`, { actualCash: 1123000 }).expect(201)).body;
      expect(z).toMatchObject({ status: "CLOSED", actualCash: 1123000, totals: { expectedCash: 1123000, receipts: 2 } });
      await as(token).post(`/pos/shifts/${shiftId}/close`, {}).expect(409);
      expect((await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], payments: [{ method: "CARD", amount: 1 }] }).expect(409)).body.code).toBe("shift_closed");
      expect(await prisma.fiscalReceipt.count({ where: { shiftId, kind: "Z_REPORT" } })).toBe(1);
      const next = (await as(token).post("/pos/shifts", { registerId }).expect(201)).body;
      expect(next.number).toBe(2);
    });

    it("чужая компания не видит кассу, смену и чеки", async () => {
      const other = await registerOwner("spy@other.kz", "Чужая");
      await as(other.token).post(`/pos/shifts/${shiftId}/close`, {}).expect(404);
      await as(other.token).post("/pos/shifts", { registerId }).expect(404);
      expect((await as(other.token).get("/reports/dashboard").expect(200)).body.kpis.revenue.value).toBe(0);
    });
  });

  describe("зарплата", () => {
    it("рассчитывает оклад и процент, не создаёт второй расчёт и проверяет тариф", async () => {
      const owner = await registerOwner("payroll@test.kz", "Зарплата"); const token = owner.token;
      const member = await prisma.membership.findFirstOrThrow({ where: { organizationId: owner.me.organization.id, isOwner: true } });
      await as(token).patch(`/payroll/staff/${member.id}`, { baseSalary: 10000000, salesPercentBp: 500 }).expect(200);
      await as(token).post("/products/samples").expect(201);
      const product = (await as(token).get("/products")).body[0]; const reg = (await as(token).get("/pos/registers")).body[0];
      await as(token).post("/pos/shifts", { registerId: reg.id }).expect(201);
      const sale = (await as(token).post("/pos/sales", { id: crypto.randomUUID(), registerId: reg.id, items: [{ variantId: product.id, quantity: 2 }], payments: [{ method: "CARD", amount: 1 }] }).expect(201)).body;
      const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Almaty", year: "numeric", month: "2-digit" }).format(new Date()).slice(0,7);
      const run = (await as(token).post("/payroll", { month }).expect(201)).body;
      expect(run.total).toBe(10000000 + Math.round(sale.total * 0.05));
      await as(token).post("/payroll", { month }).expect(409);
      const other = await registerOwner("payroll-other@test.kz", "Чужая зарплата");
      expect((await as(other.token).get("/payroll").expect(200)).body).toEqual([]);
      await as(other.token).patch(`/payroll/staff/${member.id}`, { baseSalary: 1, salesPercentBp: 0 }).expect(404);
      const role = (await as(token).get("/roles")).body.find((r: any) => r.name === "Кассир");
      await as(token).post("/staff/invite", { email: "payroll-reader@test.kz", fullName: "Кассир", roleId: role.id }).expect(201);
      const worker = await login("payroll-reader@test.kz"); await as(worker.accessToken).get("/payroll").expect(403);
      const free = await prisma.plan.findUniqueOrThrow({ where: { code: "FREE" } });
      await prisma.subscription.update({ where: { organizationId: owner.me.organization.id }, data: { planId: free.id, status: "ACTIVE", currentPeriodEnd: null } });
      await as(token).get("/payroll").expect(402);
    });
  });

  describe("заказы и сервис", () => {
    let token: string; let orgId: string; let orderId: string; let regId: string; let variantId: string; let bankId: string; let total: number;
    beforeAll(async () => {
      const owner = await registerOwner("orders@test.kz", "Мастерская"); token = owner.token; orgId = owner.me.organization.id;
      await as(token).post("/products/samples").expect(201);
      const product = (await as(token).get("/products")).body[0]; variantId = product.id;
      const customer = (await as(token).post("/customers", { fullName: "Клиент ремонта" }).expect(201)).body;
      const warehouse = (await as(token).get("/stock/warehouses")).body[0];
      regId = (await as(token).get("/pos/registers")).body[0].id;
      bankId = (await as(token).get("/money/accounts")).body.find((a: any) => a.type === "BANK").id;
      const order = (await as(token).post("/orders", { customerId: customer.id, warehouseId: warehouse.id, itemName: "Ремонт", items: [{ variantId, quantity: 2 }] }).expect(201)).body;
      orderId = order.id; total = order.total;
    });
    it("учитывает предоплату один раз и не выдаёт без готовности/смены", async () => {
      const b = { id: crypto.randomUUID(), accountId: bankId, amount: 100 };
      await as(token).post(`/orders/${orderId}/prepay`, b).expect(201);
      await as(token).post(`/orders/${orderId}/prepay`, b).expect(201);
      expect((await as(token).get(`/orders/${orderId}`)).body.prepaidAmount).toBe(100);
      await as(token).post(`/orders/${orderId}/issue`, { id: crypto.randomUUID(), registerId: regId, method: "CARD" }).expect(409);
      await as(token).patch(`/orders/${orderId}/status`, { status: "READY" }).expect(200);
      await as(token).post(`/orders/${orderId}/issue`, { id: crypto.randomUUID(), registerId: regId, method: "CARD" }).expect(409);
      expect((await as(token).get(`/orders/${orderId}`)).body.status).toBe("READY");
    });
    it("выдаёт с чеком и списанием, не удваивая предоплату и повторный запрос", async () => {
      await as(token).post("/pos/shifts", { registerId: regId }).expect(201);
      const before = (await as(token).get("/products")).body.find((p: any) => p.id === variantId).stock;
      const b = { id: crypto.randomUUID(), registerId: regId, method: "CARD" };
      const sale = (await as(token).post(`/orders/${orderId}/issue`, b).expect(201)).body;
      expect(sale.total).toBe(total);
      expect(sale.payments.reduce((s: number, p: any) => s + p.amount, 0)).toBe(total);
      await as(token).post(`/orders/${orderId}/issue`, b).expect(201);
      expect((await as(token).get("/products")).body.find((p: any) => p.id === variantId).stock).toBe(before - 2);
      expect((await as(token).get("/money/accounts")).body.find((a: any) => a.id === bankId).balance).toBe(total);
      expect((await as(token).get(`/orders/${orderId}`)).body.status).toBe("ISSUED");
      await as(token).patch(`/orders/${orderId}/status`, { status: "NEW" }).expect(409);
    });
    it("проверяет организацию, права и тариф", async () => {
      const other = await registerOwner("orders-other@test.kz", "Другой сервис");
      await as(other.token).get(`/orders/${orderId}`).expect(404);
      const roles = (await as(token).get("/roles")).body;
      await as(token).post("/staff/invite", { email: "orders-cashier@test.kz", fullName: "Кассир", roleId: roles.find((r: any) => r.name === "Кассир").id }).expect(201);
      const worker = await login("orders-cashier@test.kz"); await as(worker.accessToken).get("/orders").expect(403);
      const free = await prisma.plan.findUniqueOrThrow({ where: { code: "FREE" } });
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { planId: free.id, status: "ACTIVE", currentPeriodEnd: null } });
      await as(token).get("/orders").expect(402);
    });
  });

  describe("отчёты", () => {
    let token: string; let orgId: string;
    const range = "from=2020-01-01T00:00:00.000Z&to=2030-01-01T00:00:00.000Z";
    beforeAll(async () => {
      const owner = await registerOwner("reports-new@test.kz", "Отчёты"); token = owner.token; orgId = owner.me.organization.id;
      await as(token).post("/products/samples").expect(201);
      const product = (await as(token).get("/products")).body[0];
      const reg = (await as(token).get("/pos/registers")).body[0];
      await as(token).post("/pos/shifts", { registerId: reg.id }).expect(201);
      const sale = (await as(token).post("/pos/sales", { id: crypto.randomUUID(), registerId: reg.id, items: [{ variantId: product.id, quantity: 3 }], payments: [{ method: "CARD", amount: 1 }] }).expect(201)).body;
      await as(token).post(`/pos/sales/${sale.id}/refund`, { id: crypto.randomUUID(), registerId: reg.id, items: [{ saleItemId: sale.items[0].id, quantity: 1 }], method: "CARD" }).expect(201);
    });
    it("вычитает возвраты во всех группировках и экспортирует CSV", async () => {
      const totals = [];
      for (const group of ["products", "categories", "staff", "payments", "abc"]) {
        const r = (await as(token).get(`/reports/sales?${range}&group=${group}`).expect(200)).body;
        expect(r.rows).toHaveLength(1); totals.push(r.rows[0].revenue);
        if (group === "products") expect(r.rows[0].quantity).toBe(2);
        if (group === "abc") expect(r.rows[0].abc).toBe("A");
      }
      expect(new Set(totals).size).toBe(1);
      const csv = (await as(token).get(`/reports/sales/export?${range}`).expect(200)).body;
      expect(csv.csv).toContain("Выручка"); expect(csv.filename).toBe("sales-products.csv");
      await as(token).get("/reports/sales?from=2030-01-01T00:00:00.000Z&to=2020-01-01T00:00:00.000Z").expect(400);
    });
    it("проверяет тариф, право экспорта, маржу и изоляцию компаний", async () => {
      const role = (await as(token).post("/roles", { name: "Только продажи", permissions: ["reports.sales.view"] }).expect(201)).body;
      await as(token).post("/staff/invite", { email: "reports-reader@test.kz", fullName: "Аналитик", roleId: role.id, allBranches: true }).expect(201);
      const worker = await login("reports-reader@test.kz");
      const report = (await as(worker.accessToken).get(`/reports/sales?${range}`).expect(200)).body;
      expect(report.rows[0].margin).toBeNull(); expect(report.rows[0].cost).toBeNull();
      await as(worker.accessToken).get(`/reports/sales/export?${range}`).expect(403);
      const other = await registerOwner("reports-other@test.kz", "Другие отчёты");
      expect((await as(other.token).get(`/reports/sales?${range}`).expect(200)).body.rows).toEqual([]);
      const free = await prisma.plan.findUniqueOrThrow({ where: { code: "FREE" } });
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { planId: free.id, status: "ACTIVE", currentPeriodEnd: null } });
      await as(token).get(`/reports/sales?${range}&group=abc`).expect(402);
    });
  });

  describe("склады, кассы и перемещения", () => {
    let token: string; let orgId: string; let branchId: string; let source: string; let target: string; let variantId: string;
    beforeAll(async () => {
      const owner = await registerOwner("locations@test.kz", "Склады"); token = owner.token; orgId = owner.me.organization.id;
      await as(token).post("/products/samples").expect(201);
      branchId = (await as(token).get("/branches")).body[0].id;
      source = (await as(token).get("/locations").expect(200)).body.warehouses[0].id;
      target = (await as(token).post("/locations/warehouses", { branchId, name: "Резерв" }).expect(201)).body.id;
      variantId = (await as(token).get("/products")).body[0].id;
    });
    it("перемещает остаток и себестоимость один раз, откатывает недостаточный остаток", async () => {
      const before = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_variantId: { warehouseId: source, variantId } } });
      const body = { id: crypto.randomUUID(), warehouseId: source, targetWarehouseId: target, items: [{ variantId, quantity: 2 }] };
      await as(token).post("/stock/transfers", body).expect(201);
      await as(token).post("/stock/transfers", body).expect(201);
      const balance = await prisma.stockBalance.findUniqueOrThrow({ where: { warehouseId_variantId: { warehouseId: target, variantId } } });
      expect(Number(balance.quantity)).toBe(2); expect(balance.avgCost).toBe(before.avgCost);
      expect(await prisma.stockMovement.count({ where: { sourceId: body.id } })).toBe(2);
      await as(token).post("/stock/transfers", { ...body, id: crypto.randomUUID(), items: [{ variantId, quantity: 99999 }] }).expect(422);
      expect((await as(token).get("/stock/documents?type=TRANSFER").expect(200)).body.total).toBe(1);
      await as(token).delete(`/locations/warehouses/${target}`).expect(409);
    });
    it("CRUD касс соблюдает лимиты тарифа и открытые смены", async () => {
      const free = await prisma.plan.findUniqueOrThrow({ where: { code: "FREE" } });
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { planId: free.id, status: "ACTIVE", currentPeriodEnd: null } });
      const body = { branchId, warehouseId: target, name: "Касса 2" };
      const second = (await as(token).post("/locations/registers", body).expect(201)).body;
      await as(token).post("/locations/registers", body).expect(402);
      const shift = (await as(token).post("/pos/shifts", { registerId: second.id }).expect(201)).body;
      await as(token).patch(`/locations/registers/${second.id}`, { ...body, name: "Другое имя" }).expect(409);
      await as(token).delete(`/locations/registers/${second.id}`).expect(409);
      await as(token).post(`/pos/shifts/${shift.id}/close`, {}).expect(201);
      await as(token).patch(`/locations/registers/${second.id}`, { ...body, name: "Обновлено" }).expect(200);
      await as(token).delete(`/locations/registers/${second.id}`).expect(200);
      const wh = (await as(token).post("/locations/warehouses", { branchId, name: "Пустой" }).expect(201)).body;
      await as(token).patch(`/locations/warehouses/${wh.id}`, { branchId, name: "Пустой 2" }).expect(200);
      await as(token).delete(`/locations/warehouses/${wh.id}`).expect(200);
    });
    it("запрещает чужие склады и кассы", async () => {
      const other = await registerOwner("other-locations@test.kz", "Другая сеть");
      await as(other.token).post("/locations/warehouses", { branchId, name: "Чужой" }).expect(404);
      await as(other.token).post("/stock/transfers", { id: crypto.randomUUID(), warehouseId: source, targetWarehouseId: target, items: [{ variantId, quantity: 1 }] }).expect(404);
      await as(other.token).delete(`/locations/warehouses/${target}`).expect(404);
    });
    it("удаляет филиал вместе с кассами и складами, но не с открытой сменой и не с остатками", async () => {
      const unlimited = await prisma.plan.findUniqueOrThrow({ where: { code: "UNLIMITED" } });
      await prisma.subscription.update({ where: { organizationId: orgId }, data: { planId: unlimited.id, status: "ACTIVE", currentPeriodEnd: null } });
      const branch = (await as(token).post("/branches", { name: "Временный" }).expect(201)).body;
      const wh = (await as(token).get("/locations")).body.warehouses.find((w: any) => w.branchId === branch.id);
      const reg = (await as(token).post("/locations/registers", { branchId: branch.id, warehouseId: wh.id, name: "Касса Временного" }).expect(201)).body;

      const shift = (await as(token).post("/pos/shifts", { registerId: reg.id }).expect(201)).body;
      expect((await as(token).delete(`/branches/${branch.id}`).expect(409)).body.code).toBe("shift_open");
      await as(token).post(`/pos/shifts/${shift.id}/close`, {}).expect(201);

      const move = (from: string, to: string) => ({ id: crypto.randomUUID(), warehouseId: from, targetWarehouseId: to, items: [{ variantId, quantity: 1 }] });
      await as(token).post("/stock/transfers", move(source, wh.id)).expect(201);
      expect((await as(token).delete(`/branches/${branch.id}`).expect(409)).body.code).toBe("branch_has_stock");
      await as(token).post("/stock/transfers", move(wh.id, source)).expect(201);

      await as(token).delete(`/branches/${branch.id}`).expect(204);
      expect((await as(token).get("/pos/registers").expect(200)).body.map((r: any) => r.id)).not.toContain(reg.id);
      const after = (await as(token).get("/locations")).body;
      expect(after.registers.map((r: any) => r.id)).not.toContain(reg.id);
      expect(after.warehouses.map((w: any) => w.id)).not.toContain(wh.id);
    });
  });

  describe("деньги", () => {
    let token: string; let orgId: string; let account: string; let target: string; let income: string; let expense: string;
    const operation = (extra: object = {}) => ({ id: crypto.randomUUID(), occurredAt: "2026-11-17T10:00:00.000Z", type: "INCOME", accountId: account, categoryId: income, amount: 10000, ...extra });
    beforeAll(async () => {
      const owner = await registerOwner("money@test.kz", "Деньги"); token = owner.token; orgId = owner.me.organization.id;
      account = (await as(token).get("/money/accounts").expect(200)).body[0].id;
      target = (await as(token).post("/money/accounts", { name: "Банк 2", type: "BANK" }).expect(201)).body.id;
      income = (await as(token).post("/money/categories", { name: "Прочие доходы", direction: "INCOME" }).expect(201)).body.id;
      expense = (await as(token).post("/money/categories", { name: "Аренда", direction: "EXPENSE" }).expect(201)).body.id;
    });
    it("учитывает приход один раз при одновременном повторе", async () => {
      const body = operation();
      const results = await Promise.all([as(token).post("/money/transactions", body), as(token).post("/money/transactions", body)]);
      expect(results.map(r => r.status)).toEqual([201, 201]);
      expect((await as(token).get("/money/accounts")).body.find((a: any) => a.id === account).balance).toBe(10000);
      await as(token).post("/money/transactions", { ...body, amount: 20000 }).expect(409);
    });
    it("переводит атомарно, проверяет остаток и направление статьи", async () => {
      await as(token).post("/money/transactions", operation({ type: "TRANSFER", toAccountId: target, amount: 4000 })).expect(201);
      await as(token).post("/money/transactions", operation({ type: "EXPENSE", categoryId: expense, amount: 2000 })).expect(201);
      await as(token).post("/money/transactions", operation({ type: "EXPENSE", amount: 1000 })).expect(404);
      await as(token).post("/money/transactions", operation({ type: "TRANSFER", toAccountId: target, amount: 9000 })).expect(409);
      const accounts = (await as(token).get("/money/accounts")).body;
      expect(accounts.find((a: any) => a.id === account).balance).toBe(4000);
      expect(accounts.find((a: any) => a.id === target).balance).toBe(4000);
      expect((await as(token).get("/money/cashflow").expect(200)).body).toEqual([{ month: "2026-11", income: 10000, expense: 2000, net: 8000 }]);
      expect((await as(token).get(`/money/transactions?type=TRANSFER&accountId=${target}`).expect(200)).body.total).toBe(1);
    });
    it("не допускает конкурентного перерасхода", async () => {
      const results = await Promise.all([as(token).post("/money/transactions", operation({ type: "EXPENSE", categoryId: expense, amount: 3000 })), as(token).post("/money/transactions", operation({ type: "EXPENSE", categoryId: expense, amount: 3000 }))]);
      expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    });
    it("изолирует компании, филиалы и права", async () => {
      const other = await registerOwner("other-money@test.kz", "Другие деньги");
      await as(other.token).get(`/money/transactions?accountId=${account}`).expect(404);
      await as(other.token).post("/money/transactions", operation()).expect(404);
      const roles = (await as(token).get("/roles")).body;
      const role = (await as(token).post("/roles", { name: "Финансы филиала", permissions: ["money.view", "money.manage"] }).expect(201)).body;
      const branch = await prisma.branch.findFirstOrThrow({ where: { organizationId: orgId } });
      await as(token).post("/staff/invite", { email: "money-branch@test.kz", fullName: "Финансист", roleId: role.id, allBranches: false, branchIds: [branch.id] }).expect(201);
      const worker = await login("money-branch@test.kz");
      const visible = (await as(worker.accessToken).get("/money/accounts").expect(200)).body;
      expect(visible.map((a: any) => a.id)).toContain(account);
      expect(visible.map((a: any) => a.id)).not.toContain(target);
      await as(worker.accessToken).post("/money/transactions", operation({ type: "TRANSFER", toAccountId: target, amount: 1 })).expect(404);
      await as(token).post("/staff/invite", { email: "money-denied@test.kz", fullName: "Кассир", roleId: roles.find((r: any) => r.name === "Кассир").id }).expect(201);
      const cashier = await login("money-denied@test.kz");
      await as(cashier.accessToken).post("/money/transactions", operation()).expect(403);
    });
  });

  describe("админ-панель платформы", () => {
    let admin: string;
    let shop: Awaited<ReturnType<typeof registerOwner>>;
    let shopId: string;

    beforeAll(async () => {
      shop = await registerOwner("owner@admin-test.kz", "Магазин «Админ-тест»");
      shopId = shop.me.organization.id;
      await as(shop.token).patch("/organization", { bin: "860301301230" }).expect(200);
      const session = await login("root@kassa.kz");
      await prisma.user.update({ where: { email: "root@kassa.kz" }, data: { platformRole: "SUPERADMIN" } });
      admin = session.accessToken;
    });

    afterAll(() => prisma.systemSetting.deleteMany({}));

    it("закрыта для всех, кроме SUPERADMIN, — даже для владельца компании", async () => {
      expect((await as(shop.token).get("/admin/overview").expect(403)).body.code).toBe("forbidden");
      await http().get("/admin/overview").expect(401);
    });

    it("показывает метрики и состояние системы", async () => {
      const o = (await as(admin).get("/admin/overview").expect(200)).body;
      expect(o.organizations.total).toBeGreaterThan(0);
      expect(o.registrations).toHaveLength(30);
      expect(o.server.memory.rss).toBeGreaterThan(0);
      const h = (await as(admin).get("/admin/health").expect(200)).body;
      expect(h.db.ok).toBe(true);
      expect(h.queues).toEqual([]);
    });

    it("ищет компании по БИН и названию", async () => {
      const byBin = (await as(admin).get("/admin/organizations?q=8603013").expect(200)).body;
      expect(byBin.items.map((o: any) => o.id)).toEqual([shopId]);
      expect(byBin.items[0]).toMatchObject({ owner: { email: "owner@admin-test.kz" }, employees: 1, registers: 1, status: "ACTIVE" });
      expect((await as(admin).get("/admin/organizations?q=Админ-тест&status=BLOCKED").expect(200)).body.total).toBe(0);
      await as(admin).get("/admin/organizations?pageSize=1000").expect(400);
    });

    it("блокирует компанию: сотрудники сразу теряют доступ к её данным, но могут войти", async () => {
      expect((await as(admin).patch(`/admin/organizations/${shopId}/status`, { status: "BLOCKED" }).expect(400)).body.fields.reason).toBe("Укажите причину блокировки");
      await as(admin).patch(`/admin/organizations/${shopId}/status`, { status: "BLOCKED", reason: "Жалоба покупателя" }).expect(200);
      const denied = await as(shop.token).get("/products").expect(403);
      expect(denied.body).toMatchObject({ code: "organization_blocked", message: expect.stringContaining("Жалоба покупателя") });
      const me = (await as(shop.token).get("/auth/me").expect(200)).body;
      expect(me.organization).toMatchObject({ status: "BLOCKED", statusReason: "Жалоба покупателя" });
      await as(admin).patch(`/admin/organizations/${shopId}/status`, { status: "ACTIVE" }).expect(200);
      await as(shop.token).get("/products").expect(200);
    });

    it("меняет тариф и считает ARR по оплаченным подпискам", async () => {
      const before = (await as(admin).get("/admin/overview")).body.revenue.arr;
      expect((await as(admin).patch(`/admin/organizations/${shopId}/plan`, { plan: "STANDARD" }).expect(400)).body.fields.months).toBeDefined();
      await as(admin).patch(`/admin/organizations/${shopId}/plan`, { plan: "STANDARD", months: 12, reason: "Оплата по счёту № 15" }).expect(200);
      const details = (await as(admin).get(`/admin/organizations/${shopId}`).expect(200)).body;
      expect(details.effectivePlan).toMatchObject({ code: "STANDARD", status: "ACTIVE" });
      expect((await as(admin).get("/admin/overview")).body.revenue.arr - before).toBe(499_000 * 12);
    });

    it("меняет роль сотрудника, но не трогает владельца", async () => {
      await as(shop.token).post("/staff/invite", { email: "buh@admin-test.kz", fullName: "Гульмира Бухгалтер", roleId: (await as(shop.token).get("/roles")).body.find((r: any) => r.name === "Кассир").id }).expect(201);
      const details = (await as(admin).get(`/admin/organizations/${shopId}`)).body;
      const accountant = details.roles.find((r: any) => r.name === "Бухгалтер");
      const member = details.members.find((m: any) => m.user.email === "buh@admin-test.kz");
      const owner = details.members.find((m: any) => m.isOwner);
      await as(admin).patch(`/admin/memberships/${member.id}/role`, { roleId: accountant.id }).expect(200);
      expect((await as(admin).patch(`/admin/memberships/${owner.id}/role`, { roleId: accountant.id }).expect(400)).body.code).toBe("owner_role_locked");
      const updated = (await as(admin).get(`/admin/organizations/${shopId}`)).body.members.find((m: any) => m.id === member.id);
      expect(updated.role.name).toBe("Бухгалтер");
    });

    it("блокирует пользователя: токены перестают работать, вход запрещён", async () => {
      const victim = await login("blocked@admin-test.kz");
      const user = await prisma.user.findUniqueOrThrow({ where: { email: "blocked@admin-test.kz" } });
      await as(admin).patch(`/admin/users/${user.id}/block`, { blocked: true, reason: "Спам" }).expect(200);
      expect((await as(victim.accessToken).get("/auth/me").expect(401)).body.code).toBe("user_blocked");
      await http().post("/auth/refresh").send({ refreshToken: victim.refreshToken }).expect(401);
      const code = await requestCode("blocked@admin-test.kz");
      expect((await http().post("/auth/verify-code").send({ email: "blocked@admin-test.kz", code }).expect(403)).body.code).toBe("user_blocked");
      await as(admin).patch(`/admin/users/${user.id}/block`, { blocked: false }).expect(200);
      const admins = (await as(admin).get("/admin/users?filter=superadmin").expect(200)).body;
      expect(admins.items.map((u: any) => u.email)).toEqual(["root@kassa.kz"]);
      const self = admins.items[0].id;
      expect((await as(admin).patch(`/admin/users/${self}/block`, { blocked: true, reason: "тест" }).expect(400)).body.code).toBe("self_action");
      expect((await as(admin).patch(`/admin/users/${self}/platform-role`, { platformRole: null }).expect(400)).body.code).toBe("self_action");
    });

    it("сбрасывает пароль письмом и завершает сессии пользователя", async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: "owner@admin-test.kz" } });
      await as(admin).post(`/admin/users/${user.id}/reset-password`).expect(200);
      expect(lastMail("owner@admin-test.kz")!.subject).toMatch(/код для смены пароля/);
      await as(shop.token).get("/auth/me").expect(401);
    });

    it("меняет глобальные настройки на лету: закрытая регистрация и модерация новых компаний", async () => {
      const settings = (await as(admin).get("/admin/settings").expect(200)).body;
      await as(admin).put("/admin/settings", { ...settings, registrationOpen: false, announcement: "Плановые работы в 23:00" }).expect(200);
      const closed = await http().post("/auth/register").send({ fullName: "Тест Тестов", phone: "+77010000000", email: "late@admin-test.kz", password: "Opozdal-Na-Chas-2026", companyName: "Опоздал", bin: "050140005677", address: "г. Астана, ул. Кенесары, 1", taxRegime: "GENERAL", captchaToken: "test-captcha-ok" }).expect(503);
      expect(closed.body.code).toBe("registration_closed");
      expect((await http().get("/reference").expect(200)).body).toMatchObject({ registrationOpen: false, announcement: "Плановые работы в 23:00" });

      await as(admin).put("/admin/settings", { ...settings, moderateNewOrganizations: true, trialDays: 14 }).expect(200);
      const fresh = await registerOwner("moderated@admin-test.kz", "На модерации");
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: fresh.me.organization.id }, include: { subscription: true } });
      expect(org.status).toBe("PENDING");
      expect(Math.round((org.subscription!.trialEndsAt!.getTime() - Date.now()) / 86_400_000)).toBe(14);
      await as(admin).put("/admin/settings", { ...settings, trialDays: -1 }).expect(400);
    });

    it("ведёт справочник ОКЭД и отдаёт его публично", async () => {
      await as(admin).put("/admin/oked", { code: "47781", name: "Розничная торговля сувенирами" }).expect(200);
      expect((await http().get("/reference/oked?q=4778").expect(200)).body).toEqual([{ code: "47781", name: "Розничная торговля сувенирами" }]);
      await as(admin).put("/admin/oked", { code: "4778", name: "Плохой код" }).expect(400);
    });

    it("пишет все действия администратора в журнал", async () => {
      const log = (await as(admin).get("/admin/logs?source=admin&pageSize=100").expect(200)).body;
      expect(log.items.map((i: any) => i.action)).toEqual(
        expect.arrayContaining(["organization.block", "organization.unblock", "subscription.change", "membership.role.change", "user.block", "user.unblock", "user.password.reset", "settings.update", "oked.create"]),
      );
      expect(log.items.find((i: any) => i.action === "organization.block")).toMatchObject({ reason: "Жалоба покупателя", admin: { email: "root@kassa.kz" } });
      expect((await as(admin).get("/admin/logs?source=organizations").expect(200)).body.total).toBeGreaterThan(0);
      await as(admin).get("/admin/logs?source=server").expect(200);
    });
  });

  describe("ИИ-помощник", () => {
    let user: Awaited<ReturnType<typeof registerOwner>>;
    let other: string;
    const sse = (text: string) =>
      text
        .split("\n\n")
        .filter(Boolean)
        .map((block) => ({ event: /^event: (.+)$/m.exec(block)?.[1], data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? "null") }));
    const ask = (token: string, body: object) => http().post("/assistant/chat").set("Authorization", `Bearer ${token}`).send(body).buffer(true).parse((res, cb) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (data += c));
      res.on("end", () => cb(null, data));
    });

    beforeAll(async () => {
      user = await registerOwner("cashier-help@shop.kz", "Магазин с помощником");
      other = (await login("stranger@shop.kz")).accessToken;
      fakeLlm.calls = [];
    });

    it("отвечает потоком, учитывает роль и раздел, сохраняет диалог", async () => {
      const res = await ask(user.token, { message: "Как закрыть смену?", page: "/pos" }).expect(200);
      expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
      const events = sse(res.body as string);
      expect(events.map((e) => e.event)).toEqual(["meta", "delta", "delta", "done"]);
      expect(events.filter((e) => e.event === "delta").map((e) => e.data.text).join("")).toBe("Чтобы закрыть смену, откройте «Открыть кассу».");

      const call = fakeLlm.calls[0]!;
      // по умолчанию бесплатный Gemini, параметры только для Claude ему не шлём
      expect(call.model).toBe("gemini-flash-lite-latest");
      expect(call.output_config).toBeUndefined();
      expect((call as { fallbacks?: unknown }).fallbacks).toBeUndefined();
      const system = call.system as { text: string; cache_control?: unknown }[];
      expect(system[0]!.cache_control).toEqual({ type: "ephemeral" });
      expect(system[0]!.text).toContain("Горячие клавиши");
      expect(system[1]!.text).toContain("Роль: Владелец");
      expect(system[1]!.text).toContain("«Касса»");
      expect(system[1]!.cache_control).toBeUndefined();

      const list = (await as(user.token).get("/assistant/conversations").expect(200)).body;
      expect(list).toEqual([expect.objectContaining({ title: "Как закрыть смену?", messageCount: 2 })]);
    });

    it("продолжает диалог с историей и не пускает в чужой", async () => {
      const convId = (await as(user.token).get("/assistant/conversations")).body[0].id;
      await ask(user.token, { conversationId: convId, message: "А если касса без интернета?" }).expect(200);
      expect(fakeLlm.calls.at(-1)!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
      await as(other).get(`/assistant/conversations/${convId}`).expect(404);
      await ask(other, { conversationId: convId, message: "Покажи чужое" }).expect(404);
    });

    it("переводит ошибки API в понятный текст и сохраняет их для поддержки", async () => {
      fakeLlm.mode = "rate_limit";
      const res = await ask(user.token, { message: "Ещё вопрос" }).expect(200);
      fakeLlm.mode = "ok";
      const error = sse(res.body as string).find((e) => e.event === "error");
      expect(error?.data.message).toBe("Помощнику сейчас пишут слишком многие (или исчерпан бесплатный лимит). Попробуйте через минуту.");
    });

    it("проверяет длину вопроса и соблюдает дневной лимит", async () => {
      await as(user.token).post("/assistant/chat", { message: "" }).expect(400);
      await as(user.token).post("/assistant/chat", { message: "а".repeat(4001) }).expect(400);
      const settings = (await prisma.systemSetting.findUnique({ where: { key: "system" } }))?.value as object | undefined;
      const s = { ...(settings ?? {}), assistant: { enabled: true, provider: "anthropic", model: "claude-sonnet-5-5", fallbackModel: "", baseUrl: "", effort: "medium", maxTokens: 1000, dailyLimitPerUser: 3, instructions: "Отвечай очень коротко." } };
      await prisma.systemSetting.upsert({ where: { key: "system" }, create: { key: "system", value: s }, update: { value: s } });
      await new Promise((r) => setTimeout(r, 10_100)); // кэш настроек 10 сек
      const status = (await as(user.token).get("/assistant/status").expect(200)).body;
      expect(status).toMatchObject({ enabled: true, remainingToday: 0, dailyLimit: 3 });
      expect((await as(user.token).post("/assistant/chat", { message: "Четвёртый" }).expect(429)).body.code).toBe("assistant_daily_limit");

      await ask(other, { message: "Привет" }).expect(200);
      const call = fakeLlm.calls.at(-1)!;
      expect(call.model).toBe("claude-sonnet-5-5");
      expect(call.output_config).toEqual({ effort: "medium" });
      expect((call as { fallbacks?: unknown }).fallbacks).toBe("default");
      expect((call.system as { text: string }[])[0]!.text).toContain("Отвечай очень коротко.");
      expect((call.system as { text: string }[])[1]!.text).toContain("Компании у пользователя пока нет");
      await prisma.systemSetting.deleteMany({});
    }, 30_000);

    it("очищает историю у пользователя, но оставляет её поддержке", async () => {
      await as(user.token).delete("/assistant/conversations").expect(204);
      expect((await as(user.token).get("/assistant/conversations")).body).toEqual([]);
      await prisma.user.update({ where: { email: "cashier-help@shop.kz" }, data: { platformRole: "SUPERADMIN" } });
      const admin = (await login("cashier-help@shop.kz")).accessToken;
      const list = (await as(admin).get("/admin/assistant/conversations?q=смену").expect(200)).body;
      expect(list.items[0]).toMatchObject({ title: "Как закрыть смену?", user: { email: "cashier-help@shop.kz" } });
      expect(list.items[0].deletedAt).not.toBeNull();
      const conv = (await as(admin).get(`/admin/assistant/conversations/${list.items[0].id}`).expect(200)).body;
      expect(conv.messages.map((m: any) => m.role)).toEqual(["USER", "ASSISTANT", "USER", "ASSISTANT"]);
      const failed = (await as(admin).get("/admin/assistant/conversations?q=Ещё вопрос").expect(200)).body.items[0];
      expect(failed.errors).toBe(1);
      const stats = (await as(admin).get("/admin/assistant/stats").expect(200)).body;
      // 3 вопроса владельца + 1 чужого, попытку залезть в чужой диалог отбили до сохранения
      expect(stats).toMatchObject({ configured: true, questionsToday: 4, usersToday: 2 });
      expect(stats.tokensToday.cacheRead).toBeGreaterThan(0);
      await as(user.token).get("/admin/assistant/stats").expect(200); // токен выдан до снятия роли, но роль смотрим в базе
      await prisma.user.update({ where: { email: "cashier-help@shop.kz" }, data: { platformRole: null } });
      await as(admin).get("/admin/assistant/stats").expect(403);
    });
  });

  describe("чат с оператором поддержки", () => {
    let user: Awaited<ReturnType<typeof registerOwner>>;
    let operator: string;
    let stranger: string;
    let convId: string;

    beforeAll(async () => {
      user = await registerOwner("needs-help@shop.kz", "Магазин с вопросом");
      stranger = (await login("nosy@shop.kz")).accessToken;
      await login("operator@kassa.kz");
      await prisma.user.update({ where: { email: "operator@kassa.kz" }, data: { platformRole: "SUPERADMIN", fullName: "Айгерим Сапарова" } });
      operator = (await login("operator@kassa.kz")).accessToken;
    });

    it("из диалога с ИИ пользователь зовёт оператора — обращение встаёт в очередь", async () => {
      await as(user.token).post("/assistant/chat", { message: "Не печатается чек" }).expect(200);
      convId = (await as(user.token).get("/assistant/conversations")).body[0].id;
      const view = (await as(user.token).post("/assistant/support", { conversationId: convId, message: "ИИ не помог, принтер молчит" }).expect(200)).body;
      expect(view).toMatchObject({ id: convId, supportStatus: "WAITING", operatorName: null });
      expect(view.messages.map((m: any) => [m.role, m.support])).toEqual([["USER", false], ["ASSISTANT", false], ["USER", true]]);
      expect((await as(user.token).get("/assistant/status")).body.support).toEqual({ conversationId: convId, status: "WAITING", unread: 0 });
      // пока отвечает оператор, бот в диалог не лезет
      expect((await as(user.token).post("/assistant/chat", { conversationId: convId, message: "Ещё" }).expect(409)).body.code).toBe("support_active");
    });

    it("обращения видит только поддержка; чужое не открыть", async () => {
      await as(user.token).get("/admin/support").expect(403);
      await as(stranger).post(`/assistant/support/${convId}/messages`, { message: "Влезу" }).expect(404);
      const counts = (await as(operator).get("/admin/support/counts").expect(200)).body;
      expect(counts.waiting).toBeGreaterThanOrEqual(1);
      const list = (await as(operator).get("/admin/support?q=needs-help").expect(200)).body;
      expect(list.items[0]).toMatchObject({ id: convId, supportStatus: "WAITING", unread: 1, organization: { name: "Магазин с вопросом" }, lastMessage: { role: "USER", content: "ИИ не помог, принтер молчит" } });
      // оператор видит и переписку с ботом
      const details = (await as(operator).get(`/admin/support/${convId}`).expect(200)).body;
      expect(details.messages.map((m: any) => m.role)).toEqual(["USER", "ASSISTANT", "USER"]);
      expect((await as(operator).get("/admin/support?q=needs-help")).body.items[0].unread).toBe(0);
    });

    it("оператор отвечает — пользователь видит ответ с именем и значок непрочитанного", async () => {
      const after = (await as(operator).post(`/admin/support/${convId}/messages`, { message: "Проверьте, включён ли принтер в настройках кассы" }).expect(200)).body;
      expect(after.supportStatus).toBe("OPEN");
      expect(after.messages.at(-1)).toMatchObject({ role: "OPERATOR", support: true, authorName: "Айгерим" });
      expect((await as(user.token).get("/assistant/status")).body.support).toEqual({ conversationId: convId, status: "OPEN", unread: 1 });
      const view = (await as(user.token).get(`/assistant/conversations/${convId}`).expect(200)).body;
      expect(view).toMatchObject({ supportStatus: "OPEN", operatorName: "Айгерим" });
      expect((await as(user.token).get("/assistant/status")).body.support.unread).toBe(0);
      // ответ юзера идёт без бота и лимит не тратит
      const before = (await as(user.token).get("/assistant/status")).body.remainingToday;
      await as(user.token).post(`/assistant/support/${convId}/messages`, { message: "Заработало, спасибо!" }).expect(200);
      expect((await as(user.token).get("/assistant/status")).body.remainingToday).toBe(before);
      await as(user.token).post(`/assistant/support/${convId}/messages`, { message: "" }).expect(400);
    });

    it("закрытие: писать нельзя, пока не позвать оператора снова", async () => {
      expect((await as(user.token).post(`/assistant/support/${convId}/close`).expect(200)).body.supportStatus).toBe("CLOSED");
      expect((await as(user.token).get("/assistant/status")).body.support).toBeNull();
      expect((await as(user.token).post(`/assistant/support/${convId}/messages`, { message: "Ещё вопрос" }).expect(409)).body.code).toBe("support_closed");
      expect((await as(operator).get("/admin/support?status=CLOSED&q=needs-help")).body.items[0].id).toBe(convId);
      // позвал ещё раз - то же обращение открылось заново
      expect((await as(user.token).post("/assistant/support", { conversationId: convId }).expect(200)).body.supportStatus).toBe("WAITING");
      expect((await as(operator).post(`/admin/support/${convId}/close`).expect(200)).body.supportStatus).toBe("CLOSED");
      // новый вопрос сразу оператору, без бота, это отдельное обращение
      const fresh = (await as(stranger).post("/assistant/support", { message: "Как сменить тариф?" }).expect(200)).body;
      expect(fresh).toMatchObject({ title: "Как сменить тариф?", supportStatus: "WAITING" });
      expect((await as(operator).get(`/admin/support/${fresh.id}`).expect(200)).body.messages.map((m: any) => m.role)).toEqual(["USER"]);
    });
  });

  describe("интеграции: api, вебхуки, смс, телефония", () => {
    let token: string;
    let registerId: string;
    let water: any;
    const uuid = () => crypto.randomUUID();

    beforeAll(async () => {
      token = (await registerOwner("integr@dukan.kz", "Дүкен интеграции")).token;
      await as(token).post("/products/samples").expect(201);
      water = (await as(token).get("/products")).body.find((p: any) => p.name === "Вода питьевая негазированная 1 л");
      registerId = (await as(token).get("/pos/registers")).body[0].id;
      await as(token).post("/pos/shifts", { registerId, openingCash: 0 }).expect(201);
    });

    it("api-ключ: работает только со своими правами, после отзыва - нет", async () => {
      const created = (await as(token).post("/integrations/api-keys", { name: "Интернет-магазин", scopes: ["products:read"] }).expect(201)).body;
      expect(created.key).toMatch(/^kassa_/);
      const products = (await http().get("/v1/products?limit=5").set("X-Api-Key", created.key).expect(200)).body;
      expect(products.items).toHaveLength(5);
      expect(products.nextCursor).toBeTruthy();
      const next = (await http().get(`/v1/products?limit=5&cursor=${products.nextCursor}`).set("Authorization", `Bearer ${created.key}`).expect(200)).body;
      expect(next.items[0].id).not.toBe(products.items[0].id);
      expect((await http().get("/v1/sales").set("X-Api-Key", created.key).expect(403)).body.code).toBe("forbidden");
      await http().get("/v1/products").expect(401);
      await http().get("/v1/products").set("X-Api-Key", "kassa_wrong").expect(401);
      // в списке ключ целиком не светится
      const list = (await as(token).get("/integrations/api-keys").expect(200)).body;
      expect(JSON.stringify(list)).not.toContain(created.key);
      await as(token).delete(`/integrations/api-keys/${created.id}`).expect(204);
      await http().get("/v1/products").set("X-Api-Key", created.key).expect(401);
    });

    it("api: клиента можно добавить, повтор по телефону не задваивает", async () => {
      const key = (await as(token).post("/integrations/api-keys", { name: "Сайт", scopes: ["customers:read", "customers:write"] }).expect(201)).body.key;
      const a = (await http().post("/v1/customers").set("X-Api-Key", key).send({ fullName: "Ербол", phone: "8 701 555 44 33" }).expect(201)).body;
      expect(a).toMatchObject({ created: true, phone: "+77015554433" });
      const b = (await http().post("/v1/customers").set("X-Api-Key", key).send({ fullName: "Ербол 2", phone: "+77015554433" }).expect(201)).body;
      expect(b).toMatchObject({ created: false, id: a.id });
    });

    it("вебхуки: только https и не во внутреннюю сеть, продажа ставит событие в очередь", async () => {
      expect((await as(token).post("/integrations/webhooks", { url: "http://shop.kz/hook", events: ["sale.completed"] }).expect(400)).body.fields.url).toBeDefined();
      const hook = (await as(token).post("/integrations/webhooks", { url: "https://127.0.0.1/hook", events: ["sale.completed", "stock.low"] }).expect(201)).body;
      expect(hook.secret).toMatch(/^whsec_/);
      const test = (await as(token).post(`/integrations/webhooks/${hook.id}/test`).expect(201)).body;
      expect(test).toMatchObject({ ok: false });
      expect(test.error).toContain("внутреннюю сеть");
      await as(token).post("/pos/sales", { id: uuid(), registerId, items: [{ variantId: water.id, quantity: 1 }], payments: [{ method: "CARD", amount: 29000 }] }).expect(201);
      const deliveries = (await as(token).get(`/integrations/webhooks/${hook.id}/deliveries`).expect(200)).body;
      expect(deliveries.map((d: any) => d.event)).toContain("sale.completed");
      expect(deliveries[0].status).toBe("PENDING");
    });

    it("смс: только клиенты с согласием, тестовый провайдер отправляет", async () => {
      await as(token).post("/sms/campaigns", { name: "Без провайдера", text: "Скидка 10%" }).expect(201);
      const draft = (await as(token).get("/sms/campaigns").expect(200)).body[0];
      expect((await as(token).post(`/sms/campaigns/${draft.id}/send`).expect(400)).body.code).toBe("sms_not_configured");
      expect((await as(token).put("/sms/settings", { provider: "mobizon" }).expect(400)).body.fields.apiKey).toBeDefined();
      await as(token).put("/sms/settings", { provider: "test", sender: "Dukan" }).expect(200);
      await as(token).post("/customers", { fullName: "Согласен", phone: "+77010000001", marketingConsent: true }).expect(201);
      await as(token).post("/customers", { fullName: "Не согласен", phone: "+77010000002" }).expect(201);
      const preview = (await as(token).post("/sms/preview", { audience: {} }).expect(201)).body;
      expect(preview.recipients).toBe(1);
      const c = (await as(token).post("/sms/campaigns", { name: "Акция", text: "Скидка 10% до воскресенья" }).expect(201)).body;
      expect((await as(token).post(`/sms/campaigns/${c.id}/send`).expect(201)).body.queued).toBe(1);
      await as(token).post(`/sms/campaigns/${c.id}/send`).expect(409);
      await app.get(SmsService).flush();
      const after = (await as(token).get("/sms/campaigns").expect(200)).body.find((x: any) => x.id === c.id);
      expect(after.status).toBe("SENT");
      expect(after.stats.SENT).toBe(1);
    });

    it("телефония: звонок по ссылке с токеном привязывается к клиенту", async () => {
      const { url } = (await as(token).post("/telephony/settings").expect(201)).body;
      const path = new URL(url).pathname.replace(/^\/api/, "");
      const event = { externalId: "call-1", direction: "INBOUND", from: "8 701 000 00 01", to: "+77172000000", status: "answered", durationSec: 42 };
      const r = (await http().post(path).send(event).expect(200)).body;
      expect(r.customerId).toBeTruthy();
      await http().post(path).send({ ...event, durationSec: 50 }).expect(200);
      await http().post("/telephony/hook/wrong-token").send(event).expect(401);
      const calls = (await as(token).get("/telephony/calls").expect(200)).body;
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ durationSec: 50, customer: { fullName: "Согласен" } });
    });
  });
  describe("двухфакторная защита и пароль", () => {
    const email = "secure@dostyk.kz";

    it("включает 2FA и требует второй шаг при входе", async () => {
      const session = await login(email);
      const setup = await as(session.accessToken).post("/auth/2fa/setup").expect(200);
      expect(setup.body.otpauthUrl).toContain("otpauth://totp/Kassa:secure%40dostyk.kz");
      const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.totpSecret).not.toContain(setup.body.secret);

      expect((await as(session.accessToken).post("/auth/2fa/enable", { code: "000000" }).expect(400)).body.code).toBe("totp_invalid");
      await as(session.accessToken).post("/auth/2fa/enable", { code: authenticator.generate(setup.body.secret) }).expect(200);

      const second = await login(email);
      expect(second.twoFactorRequired).toBe(true);
      expect(second.accessToken).toBeUndefined();
      await http().post("/auth/two-factor").send({ challengeToken: second.challengeToken, code: "000000" }).expect(400);
      const done = await http().post("/auth/two-factor").send({ challengeToken: second.challengeToken, code: authenticator.generate(setup.body.secret) }).expect(200);
      expect(done.body.me.user.twoFactorEnabled).toBe(true);
    });

    it("хэширует пароль argon2id и впускает по нему", async () => {
      const session = await login("password@dostyk.kz");
      expect((await as(session.accessToken).post("/auth/set-password", { password: "коротко" }).expect(400)).body.fields.password).toBe("Пароль — не короче 10 символов");
      await as(session.accessToken).post("/auth/set-password", { password: "длинный-надёжный-пароль-2026" }).expect(200);
      const user = await prisma.user.findUniqueOrThrow({ where: { email: "password@dostyk.kz" } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      await http().post("/auth/password").send({ email: "password@dostyk.kz", password: "неверный" }).expect(401);
      await http().post("/auth/password").send({ email: "password@dostyk.kz", password: "длинный-надёжный-пароль-2026" }).expect(200);
    });

    it("сменить пароль можно только с текущим; другие сессии после смены закрываются", async () => {
      const email = "password@dostyk.kz";
      const here = await http().post("/auth/password").send({ email, password: "длинный-надёжный-пароль-2026" }).expect(200);
      const other = await http().post("/auth/password").send({ email, password: "длинный-надёжный-пароль-2026" }).expect(200);
      const missing = await as(here.body.accessToken).post("/auth/set-password", { password: "новый-надёжный-пароль-2027" }).expect(400);
      expect(missing.body.code).toBe("current_password_required");
      expect(missing.body.fields.currentPassword).toBeTruthy();
      const wrong = await as(here.body.accessToken).post("/auth/set-password", { password: "новый-надёжный-пароль-2027", currentPassword: "не-тот-пароль" }).expect(400);
      expect(wrong.body.code).toBe("current_password_invalid");
      await as(here.body.accessToken).post("/auth/set-password", { password: "новый-надёжный-пароль-2027", currentPassword: "длинный-надёжный-пароль-2026" }).expect(200);
      // эта сессия живая, другая закрыта
      await http().post("/auth/refresh").send({ refreshToken: here.body.refreshToken }).expect(200);
      await http().post("/auth/refresh").send({ refreshToken: other.body.refreshToken }).expect(401);
      await http().post("/auth/password").send({ email, password: "длинный-надёжный-пароль-2026" }).expect(401);
      await http().post("/auth/password").send({ email, password: "новый-надёжный-пароль-2027" }).expect(200);
    });

    it("«выйти на других устройствах» оставляет только текущую сессию", async () => {
      const email = "devices@dostyk.kz";
      const phone = await login(email);
      const laptop = await login(email);
      const res = await as(phone.accessToken).post("/auth/logout-others").expect(200);
      expect(res.body.revoked).toBeGreaterThanOrEqual(1);
      await http().post("/auth/refresh").send({ refreshToken: laptop.refreshToken }).expect(401);
      await http().post("/auth/refresh").send({ refreshToken: phone.refreshToken }).expect(200);
    });

    it("меняет имя и телефон в профиле; занятый телефон — понятная ошибка", async () => {
      const a = await login("profile-a@dostyk.kz");
      const b = await login("profile-b@dostyk.kz");
      const res = await as(a.accessToken).patch("/auth/me", { fullName: "  Айгерим Сапарова ", phone: "+7 (707) 900-41-17" }).expect(200);
      expect(res.body.user.fullName).toBe("Айгерим Сапарова");
      expect(res.body.user.phone).toBe("+77079004117");
      expect((await as(a.accessToken).patch("/auth/me", { fullName: "А" }).expect(400)).body.fields.fullName).toBeTruthy();
      const taken = await as(b.accessToken).patch("/auth/me", { phone: "+77079004117" }).expect(409);
      expect(taken.body.code).toBe("phone_taken");
      expect((await as(a.accessToken).patch("/auth/me", { phone: null }).expect(200)).body.user.phone).toBeNull();
    });
  });
});
