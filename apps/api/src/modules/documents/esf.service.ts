import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { EsfSendInput } from "@kassa/shared";
import type { OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { PrismaService } from "../../infra/prisma.service";
import { buildEsfXml } from "./esf-xml";

// адреса ИС ЭСФ. тестовый контур - для отладки, там ничего не уходит в налоговую по-настоящему
const HOSTS = { test: "https://test3.esf.kgd.gov.kz:8443", prod: "https://esf.gov.kz:8443" } as const;
type Mode = keyof typeof HOSTS;
const SESSION_TTL_MS = 25 * 60_000;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
// вытащить значение тега из ответа (ответы маленькие, тащить xml-парсер ради этого не стал)
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? unesc(m[1]!) : null;
};
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "g"))].map((m) => m[1]!);

// pem в одну строку base64, как просит ИС ЭСФ
const pemBody = (pem: string) => pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");

// перевод частых ошибок ИС ЭСФ на человеческий
const FAULT_TEXT: Record<string, string> = {
  USER_HAS_NOT_REGISTERED: "Этот ИИН не зарегистрирован в ИС ЭСФ. Зарегистрируйтесь на портале ЭСФ с вашей ЭЦП.",
  CERTIFICATE_EXPIRED: "Срок действия ЭЦП истёк.",
  CERTIFICATE_REVOKED: "ЭЦП отозвана.",
  CERTIFICATE_IS_NOT_FOR_AUTH: "Этот ключ не подходит для входа - выберите ключ аутентификации (AUTH_...) или ГОСТ 2015.",
  CERTIFICATE_IS_NOT_FOR_SIGNING: "Этот ключ не подходит для подписи - выберите ключ подписи (RSA/GOST_...).",
  CERTIFICATE_IS_NOT_FOR_ENTERPRISE: "Ключ физлица - для компании нужен ключ юрлица или ИП.",
};

interface Session {
  sessionId: string;
  mode: Mode;
  tin: string;
  until: number;
}

@Injectable()
export class EsfService {
  private readonly log = new Logger("ESF");
  // сессии ИС ЭСФ по сотруднику. живут ~25 мин, после перезапуска сервера надо войти заново
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly db: PrismaService,
    private readonly plans: PlanLimitsService,
    private readonly audit: AuditService,
  ) {}

  private async soap(mode: Mode, service: string, body: string): Promise<string> {
    const envelope = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:esf="esf"><soapenv:Header/><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;
    let res: Response;
    try {
      res = await fetch(`${HOSTS[mode]}/esf-web/ws/api1/${service}`, { method: "POST", headers: { "content-type": "text/xml; charset=utf-8", soapaction: '""' }, body: envelope, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new AppError("esf_unavailable", "ИС ЭСФ не отвечает. Попробуйте позже.", HttpStatus.BAD_GATEWAY);
    }
    const text = await res.text();
    if (text.includes("Fault>")) {
      const code = tag(text, "errorCode") ?? "";
      const message = FAULT_TEXT[code] ?? tag(text, "description") ?? tag(text, "faultstring") ?? "ИС ЭСФ вернула ошибку";
      this.log.warn(`${service}: ${code} ${message}`);
      if (/session/i.test(message) || text.includes("sessionClosedException")) throw new AppError("esf_session", "Сессия ИС ЭСФ закончилась. Войдите заново с ЭЦП.", HttpStatus.UNAUTHORIZED);
      throw new AppError("esf_fault", message, HttpStatus.BAD_REQUEST, { esfCode: code || null });
    }
    if (!res.ok) throw new AppError("esf_unavailable", `ИС ЭСФ ответила ${res.status}`, HttpStatus.BAD_GATEWAY);
    return text;
  }

  async mode(orgId: string): Promise<Mode> {
    const row = await this.db.integration.findFirst({ where: { organizationId: orgId, kind: "ESF", isActive: true } });
    return ((row?.config as { mode?: Mode } | null)?.mode ?? "test") as Mode;
  }

  async settings(a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "edo");
    const s = this.sessions.get(a.membershipId);
    const org = await this.db.organization.findUniqueOrThrow({ where: { id: a.orgId }, select: { bin: true } });
    return { mode: await this.mode(a.orgId), tin: org.bin, session: s && s.until > Date.now() ? { mode: s.mode, until: new Date(s.until) } : null };
  }

  async setMode(a: OrgContext, mode: Mode) {
    await this.plans.assertFeature(a.orgId, "edo");
    await this.db.integration.upsert({ where: { organizationId_kind_provider: { organizationId: a.orgId, kind: "ESF", provider: "kgd" } }, create: { organizationId: a.orgId, kind: "ESF", provider: "kgd", config: { mode } }, update: { config: { mode }, isActive: true } });
    this.sessions.delete(a.membershipId);
    await this.audit.log(a, "esf.mode", { type: "Integration" }, { mode });
    return this.settings(a);
  }

  // шаг 1 входа: ИС ЭСФ выдаёт тикет, его надо подписать ЭЦП в NCALayer
  async ticket(a: OrgContext, iin: string) {
    await this.plans.assertFeature(a.orgId, "edo");
    const xml = await this.soap(await this.mode(a.orgId), "AuthService", `<esf:createAuthTicketRequest><iin>${iin}</iin><ttlInMinutes>10</ttlInMinutes></esf:createAuthTicketRequest>`);
    const ticket = tag(xml, "authTicketXml");
    if (!ticket) throw new AppError("esf_fault", "ИС ЭСФ не выдала тикет", HttpStatus.BAD_GATEWAY);
    return { authTicketXml: ticket };
  }

  // шаг 2: подписанный тикет -> сессия от имени компании (БИН/ИИН из реквизитов)
  async open(a: OrgContext, signedAuthTicket: string) {
    await this.plans.assertFeature(a.orgId, "edo");
    const org = await this.db.organization.findUniqueOrThrow({ where: { id: a.orgId }, select: { bin: true } });
    if (!org.bin) throw new AppError("no_bin", "Укажите БИН/ИИН компании в Настройки -> Компания", HttpStatus.BAD_REQUEST);
    const mode = await this.mode(a.orgId);
    const xml = await this.soap(mode, "SessionService", `<esf:createSessionSignedRequest><tin>${org.bin}</tin><signedAuthTicket>${esc(signedAuthTicket)}</signedAuthTicket><sourceType>OTHER</sourceType></esf:createSessionSignedRequest>`);
    const sessionId = tag(xml, "sessionId");
    if (!sessionId) throw new AppError("esf_fault", "ИС ЭСФ не открыла сессию", HttpStatus.BAD_GATEWAY);
    this.sessions.set(a.membershipId, { sessionId, mode, tin: org.bin, until: Date.now() + SESSION_TTL_MS });
    await this.audit.log(a, "esf.session", { type: "Integration" }, { mode });
    return this.settings(a);
  }

  async close(a: OrgContext) {
    const s = this.sessions.get(a.membershipId);
    this.sessions.delete(a.membershipId);
    if (s) await this.soap(s.mode, "SessionService", `<esf:closeSessionRequest><sessionId>${s.sessionId}</sessionId></esf:closeSessionRequest>`).catch(() => undefined);
  }

  private session(a: OrgContext) {
    const s = this.sessions.get(a.membershipId);
    if (!s || s.until < Date.now()) throw new AppError("esf_session", "Войдите в ИС ЭСФ с ЭЦП", HttpStatus.UNAUTHORIZED);
    return s;
  }

  private async doc(a: OrgContext, id: string) {
    const d = await this.db.document.findFirst({ where: { id, organizationId: a.orgId, deletedAt: null }, include: { items: { orderBy: { position: "asc" } }, customer: { select: { fullName: true, bin: true, address: true } } } });
    if (!d) throw notFound("Документ");
    if (d.type !== "ESF") throw new AppError("not_esf", "В ИС ЭСФ отправляется только документ типа «ЭСФ»", HttpStatus.BAD_REQUEST);
    return d;
  }

  // xml счёта-фактуры для подписи. сохраняем ровно ту строку, которую подписали - иначе подпись не сойдётся
  async xml(a: OrgContext, id: string) {
    await this.plans.assertFeature(a.orgId, "edo");
    const d = await this.doc(a, id);
    if (d.status === "SENT" || d.status === "ACCEPTED") throw new AppError("esf_sent", "ЭСФ уже отправлен", HttpStatus.CONFLICT);
    const [org, me] = await Promise.all([
      this.db.organization.findUniqueOrThrow({ where: { id: a.orgId }, select: { name: true, legalName: true, bin: true, address: true, isVatPayer: true, vatSeries: true, vatNumber: true } }),
      this.db.membership.findUniqueOrThrow({ where: { id: a.membershipId }, select: { user: { select: { fullName: true, email: true } } } }),
    ]);
    if (!d.customer) throw new AppError("esf_customer", "В ЭСФ нужен покупатель", HttpStatus.BAD_REQUEST);
    const body = buildEsfXml({
      num: d.number,
      date: d.date,
      operatorFullname: me.user.fullName || me.user.email,
      seller: { name: org.legalName || org.name, tin: org.bin, address: org.address, isVatPayer: org.isVatPayer, vatSeries: org.vatSeries, vatNumber: org.vatNumber },
      customer: { name: d.customer.fullName, tin: d.customer.bin, address: d.customer.address },
      lines: d.items.map((i) => ({ name: i.name, unitName: i.unitName, quantity: Number(i.quantity), price: Number(i.price), total: Number(i.total), vatRateBp: i.vatRateBp, vatAmount: Number(i.vatAmount) })),
    });
    await this.db.document.update({ where: { id }, data: { payload: { ...((d.payload as Prisma.JsonObject | null) ?? {}), esfBody: body } } });
    return { xml: body, base64: Buffer.from(body, "utf8").toString("base64") };
  }

  async send(a: OrgContext, id: string, b: EsfSendInput) {
    const s = this.session(a);
    const d = await this.doc(a, id);
    const body = (d.payload as { esfBody?: string } | null)?.esfBody;
    if (!body) throw new AppError("esf_xml", "Сначала сформируйте ЭСФ для подписи", HttpStatus.BAD_REQUEST);
    const xml = await this.soap(
      s.mode,
      "UploadInvoiceService",
      `<esf:syncInvoiceRequest><sessionId>${s.sessionId}</sessionId><invoiceUploadInfoList><invoiceUploadInfo><invoiceBody>${esc(body)}</invoiceBody><version>InvoiceV2</version><signature>${esc(b.signature)}</signature><signatureType>${b.signatureType}</signatureType></invoiceUploadInfo></invoiceUploadInfoList><x509Certificate>${pemBody(b.certificate)}</x509Certificate></esf:syncInvoiceRequest>`,
    );
    const accepted = tag(xml, "acceptedSet") ?? "";
    const declined = tag(xml, "declinedSet") ?? "";
    const esfId = tag(accepted, "id");
    const errors = tags(declined, "error").map((e) => [tag(e, "property"), tag(e, "text") ?? tag(e, "errorCode")].filter(Boolean).join(": "));
    const ok = !!esfId;
    await this.db.document.update({
      where: { id },
      data: ok ? { status: "SENT", externalId: esfId, externalStatus: "IN_QUEUE", error: null, payload: { ...((d.payload as Prisma.JsonObject) ?? {}), esfMode: s.mode } } : { status: "REJECTED", error: errors.join("\n").slice(0, 4000) || "ИС ЭСФ отклонила ЭСФ" },
    });
    await this.audit.log(a, ok ? "esf.sent" : "esf.declined", { type: "Document", id }, { mode: s.mode, esfId, errors: errors.slice(0, 10) });
    return { ok, esfId, errors };
  }

  // статус из ИС ЭСФ: в очереди -> создан -> доставлен (или ошибка/аннулирован)
  async status(a: OrgContext, id: string) {
    const s = this.session(a);
    const d = await this.doc(a, id);
    if (!d.externalId) throw new AppError("esf_not_sent", "ЭСФ ещё не отправлен", HttpStatus.BAD_REQUEST);
    const xml = await this.soap(s.mode, "InvoiceService", `<esf:queryInvoiceByIdRequest><sessionId>${s.sessionId}</sessionId><idList><id>${d.externalId}</id></idList></esf:queryInvoiceByIdRequest>`);
    const status = tag(xml, "invoiceStatus");
    const reg = tag(xml, "registrationNumber");
    const reason = tag(xml, "cancelReason");
    const finalStatus = status === "DELIVERED" ? "ACCEPTED" : status === "FAILED" || status === "DECLINED" ? "REJECTED" : status?.startsWith("CANCELED") || status === "REVOKED" ? "CANCELLED" : "SENT";
    await this.db.document.update({ where: { id }, data: { externalStatus: status, status: finalStatus, ...(reason ? { error: reason } : {}), payload: { ...((d.payload as Prisma.JsonObject) ?? {}), esfRegistrationNumber: reg } } });
    return { status, registrationNumber: reg, cancelReason: reason };
  }

  // последние исходящие ЭСФ из ИС ЭСФ как есть - чтобы сверить формат с созданными на портале
  async samples(a: OrgContext) {
    const s = this.session(a);
    const from = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const xml = await this.soap(s.mode, "InvoiceService", `<esf:queryInvoiceRequest><sessionId>${s.sessionId}</sessionId><criteria><direction>OUTBOUND</direction><dateFrom>${from}</dateFrom><dateTo>${new Date().toISOString()}</dateTo><asc>false</asc></criteria></esf:queryInvoiceRequest>`);
    return tags(xml, "invoiceInfo").slice(0, 5).map((info) => ({ id: tag(info, "invoiceId"), status: tag(info, "invoiceStatus"), registrationNumber: tag(info, "registrationNumber"), body: tag(info, "invoiceBody") }));
  }
}
