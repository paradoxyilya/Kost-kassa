import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { simpleParser, type ParsedMail } from "mailparser";
import { authenticator } from "otplib";
import { SMTPServer } from "smtp-server";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configure } from "../src/bootstrap";
import { PrismaService } from "../src/infra/prisma.service";

/**
 * Сквозной сценарий этапа 3: вход по коду из письма, создание компании,
 * роли и права, изоляция организаций, лимиты тарифа, 2FA.
 * Письма принимает локальный SMTP-сервер — проверяется настоящая отправка.
 */
describe("Авторизация, организации, роли и права", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let smtp: SMTPServer;
  const inbox: ParsedMail[] = [];

  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({
    get: (url: string) => http().get(url).set("Authorization", `Bearer ${token}`),
    post: (url: string, body?: object) => http().post(url).set("Authorization", `Bearer ${token}`).send(body),
    patch: (url: string, body?: object) => http().patch(url).set("Authorization", `Bearer ${token}`).send(body),
    delete: (url: string) => http().delete(url).set("Authorization", `Bearer ${token}`),
  });

  const lastMail = (to: string) => [...inbox].reverse().find((m) => (m.to as { text: string }).text.includes(to));
  const codeFrom = (mail: ParsedMail) => /\b(\d{6})\b/.exec(mail.text ?? "")![1];

  /** Сдвигает ранее выданные коды в прошлое, чтобы не ждать минуту между запросами. */
  const forgetCodes = (email: string) => prisma.otpCode.updateMany({ where: { destination: email }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });

  async function requestCode(email: string): Promise<string> {
    await forgetCodes(email);
    await http().post("/auth/request-code").send({ email }).expect(200);
    return codeFrom(lastMail(email)!);
  }

  async function login(email: string) {
    const code = await requestCode(email);
    const res = await http().post("/auth/verify-code").send({ email, code }).expect(200);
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

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
      const res = await http().post("/auth/request-code").send({ email: "  Owner@Dostyk.kz " }).expect(200);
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
      const res = await http().post("/auth/request-code").send({ email }).expect(429);
      expect(res.body.code).toBe("code_too_soon");
      expect(res.body.resendInSec).toBeGreaterThan(0);
    });

    it("объясняет ошибку в адресе почты", async () => {
      const res = await http().post("/auth/request-code").send({ email: "не-почта" }).expect(400);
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

    it("впускает по верному коду и не принимает его повторно", async () => {
      const code = await requestCode(email);
      const res = await http().post("/auth/verify-code").send({ email, code }).expect(200);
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
      expect(roles.body.map((r: any) => r.name)).toEqual(["Владелец", "Администратор", "Кассир", "Кладовщик", "Мастер"]);
      cashierRoleId = roles.body.find((r: any) => r.name === "Кассир").id;
      const orgId = owner.me.organization.id;
      expect(await prisma.unit.count({ where: { organizationId: orgId } })).toBe(6);
      expect(await prisma.moneyAccount.count({ where: { organizationId: orgId } })).toBe(3);
    });

    it("сохраняет реквизиты и проверяет БИН", async () => {
      const bad = await as(owner.token).patch("/organization", { bin: "12345" }).expect(400);
      expect(bad.body.fields.bin).toBe("В БИН / ИИН должно быть 12 цифр");
      const ok = await as(owner.token).patch("/organization", { bin: "981240001234", legalForm: "TOO", vatRateBp: 1600, isVatPayer: true }).expect(200);
      expect(ok.body).toMatchObject({ bin: "981240001234", legalForm: "TOO", isVatPayer: true });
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
      expect(log.body.items.find((i: any) => i.action === "organization.update")).toMatchObject({ actor: "Мадина Ахметова", changes: { before: { bin: null }, after: { bin: "981240001234" } } });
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

      // Чужие идентификаторы: роль, сотрудник и филиал компании «Достык».
      const foreignRole = cashierRoleId;
      const foreignBranch = (await as(owner.token).get("/branches")).body[0].id;
      const foreignMember = (await as(owner.token).get("/staff")).body[0].id;
      await as(other.token).patch(`/roles/${foreignRole}`, { name: "Кассир", permissions: [] }).expect(404);
      await as(other.token).patch(`/branches/${foreignBranch}`, { name: "Чужой" }).expect(404);
      await as(other.token).delete(`/staff/${foreignMember}`).expect(404);
      const invite = await as(other.token).post("/staff/invite", { email: "x@almaty-service.kz", fullName: "Икс Игрек", roleId: foreignRole }).expect(404);
      expect(invite.body.code).toBe("not_found");
      expect((await as(other.token).get("/audit-log")).body.items.every((i: any) => i.action !== "staff.invite")).toBe(true);

      // Токен привязан к своей организации: переключиться на чужую нельзя.
      await as(other.token).post("/auth/switch-organization", { organizationId: owner.me.organization.id }).expect(404);
    });
  });

  describe("сессии", () => {
    it("обновляет токены и отзывает всю цепочку при повторном использовании", async () => {
      const session = await login("sessions@dostyk.kz");
      const first = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(200);
      expect(first.body.refreshToken).not.toBe(session.refreshToken);
      await as(first.body.accessToken).get("/auth/me").expect(200);

      const reuse = await http().post("/auth/refresh").send({ refreshToken: session.refreshToken }).expect(401);
      expect(reuse.body.code).toBe("token_reused");
      await http().post("/auth/refresh").send({ refreshToken: first.body.refreshToken }).expect(401);
      await as(first.body.accessToken).get("/auth/me").expect(401);
    });

    it("принимает refresh-токен из httpOnly-cookie", async () => {
      const email = "cookie@dostyk.kz";
      const code = await requestCode(email);
      const res = await http().post("/auth/verify-code").send({ email, code }).expect(200);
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
      await as(session.accessToken).post("/auth/set-password", { password: "длинный-надёжный-пароль" }).expect(200);
      const user = await prisma.user.findUniqueOrThrow({ where: { email: "password@dostyk.kz" } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      await http().post("/auth/password").send({ email: "password@dostyk.kz", password: "неверный" }).expect(401);
      await http().post("/auth/password").send({ email: "password@dostyk.kz", password: "длинный-надёжный-пароль" }).expect(200);
    });
  });
});
