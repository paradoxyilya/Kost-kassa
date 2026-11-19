import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PAYMENT_METHODS, type DashboardInput } from "@kassa/shared";
import { can, type OrgContext } from "../../common/auth-context";
import { forbidden } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";

const DAY = 86_400_000;
const n = (v: unknown) => Number(v ?? 0);

/** Смещение часового пояса в минутах (Asia/Almaty → 300) на заданный момент. */
/**
 * Дата для сырого SQL. Колонки Prisma DateTime — `timestamp` без пояса, в них лежит UTC. Параметр-Date
 * Postgres получает как timestamptz и при сравнении переводит в пояс сессии сервера БД: если сервер
 * не в UTC (Windows-установка в Алматы), граница дня съезжает на 5 часов и ночные продажи выпадают
 * из «сегодня». Явный перевод в UTC убирает зависимость от настроек сервера.
 */
export const utc = (d: Date) => Prisma.sql`(${d}::timestamptz AT TIME ZONE 'UTC')`;

export function tzOffsetMinutes(timeZone: string, at = new Date()): number {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(part);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  } catch {
    return 300;
  }
}

/**
 * Границы периода в местном времени компании. Сравнение — с таким же отрезком перед ним:
 * «сегодня до текущего часа» ↔ «вчера до того же часа», неделя ↔ прошлые 7 дней, месяц ↔ прошлые 30 дней.
 */
export function periodRange(period: DashboardInput["period"], offsetMin: number, now = new Date()) {
  const local = now.getTime() + offsetMin * 60_000;
  const midnight = Math.floor(local / DAY) * DAY - offsetMin * 60_000; // полночь сегодня по местному, в UTC
  const days = period === "today" ? 1 : period === "week" ? 7 : 30;
  const from = new Date(midnight - (days - 1) * DAY);
  const to = now;
  const span = days * DAY;
  return { from, to, prevFrom: new Date(from.getTime() - span), prevTo: new Date(to.getTime() - span), days };
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(auth: OrgContext, input: DashboardInput) {
    if (input.branchId && !auth.allBranches && !auth.branchIds.includes(input.branchId)) throw forbidden("Нет доступа к этому филиалу.");
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { timezone: true } });
    const offset = tzOffsetMinutes(org.timezone);
    const r = periodRange(input.period, offset);
    const showMargin = can(auth, "reports.finance.view") || can(auth, "stock.cost.view");

    const branches = input.branchId ? [input.branchId] : auth.allBranches ? null : auth.branchIds;
    const where = (from: Date, to: Date) =>
      Prisma.sql`s."organizationId" = ${auth.orgId}::uuid AND s.status = 'COMPLETED' AND s."deletedAt" IS NULL
        AND s."completedAt" >= ${utc(from)} AND s."completedAt" < ${utc(to)}
        ${branches ? (branches.length ? Prisma.sql`AND s."branchId" IN (${Prisma.join(branches.map((b) => Prisma.sql`${b}::uuid`))})` : Prisma.sql`AND false`) : Prisma.empty}`;
    const cur = where(r.from, r.to);
    const prev = where(r.prevFrom, r.prevTo);
    const local = Prisma.sql`(s."completedAt" + make_interval(mins => ${offset}::int))`;

    // Возвраты вычитаются из выручки, себестоимости, количества товара и оплат; чеками считаются только продажи.
    const sg = Prisma.sql`(CASE WHEN s.type = 'REFUND' THEN -1 ELSE 1 END)`;
    const kpi = (w: Prisma.Sql) =>
      this.prisma.$queryRaw<{ revenue: bigint | null; receipts: bigint; cost: bigint | null; discount: bigint | null; refunds: bigint | null; refundCount: bigint }[]>`
        SELECT SUM(${sg} * s.total) AS revenue, COUNT(*) FILTER (WHERE s.type = 'SALE') AS receipts, SUM(${sg} * s."costTotal") AS cost,
          SUM(s."discountTotal") FILTER (WHERE s.type = 'SALE') AS discount,
          SUM(s.total) FILTER (WHERE s.type = 'REFUND') AS refunds, COUNT(*) FILTER (WHERE s.type = 'REFUND') AS "refundCount"
        FROM "Sale" s WHERE ${w}`;

    const bucket = input.period === "today" ? Prisma.sql`EXTRACT(HOUR FROM ${local})::int` : Prisma.sql`(${local})::date`;
    const series = (w: Prisma.Sql) => this.prisma.$queryRaw<{ k: number | Date; revenue: bigint }[]>`SELECT ${bucket} AS k, SUM(${sg} * s.total) AS revenue FROM "Sale" s WHERE ${w} GROUP BY 1`;

    const [[k], [p], curSeries, prevSeries, hours, top, payments, staff, byBranch, recent] = await Promise.all([
      kpi(cur),
      kpi(prev),
      series(cur),
      series(prev),
      this.prisma.$queryRaw<{ hour: number; receipts: bigint }[]>`SELECT EXTRACT(HOUR FROM ${local})::int AS hour, COUNT(*) AS receipts FROM "Sale" s WHERE ${cur} AND s.type = 'SALE' GROUP BY 1`,
      this.prisma.$queryRaw<{ name: string; qty: Prisma.Decimal; revenue: bigint; cost: bigint }[]>`
        SELECT MIN(i.name) AS name, SUM(${sg} * i.quantity) AS qty, SUM(${sg} * i.total) AS revenue, SUM(${sg} * i."costAmount") AS cost
        FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" WHERE ${cur}
        GROUP BY i."variantId" HAVING SUM(${sg} * i.quantity) > 0 ORDER BY revenue DESC LIMIT 10`,
      this.prisma.$queryRaw<{ method: string; amount: bigint }[]>`
        SELECT pm.method::text AS method, SUM(${sg} * pm.amount) AS amount FROM "Payment" pm JOIN "Sale" s ON s.id = pm."saleId" WHERE ${cur} GROUP BY 1`,
      this.prisma.$queryRaw<{ name: string; revenue: bigint; receipts: bigint }[]>`
        SELECT COALESCE(NULLIF(u."fullName", ''), u.email) AS name, SUM(${sg} * s.total) AS revenue, COUNT(*) FILTER (WHERE s.type = 'SALE') AS receipts
        FROM "Sale" s JOIN "Membership" m ON m.id = s."cashierId" JOIN "User" u ON u.id = m."userId" WHERE ${cur}
        GROUP BY 1 ORDER BY revenue DESC LIMIT 10`,
      this.prisma.$queryRaw<{ name: string; revenue: bigint }[]>`
        SELECT b.name, SUM(${sg} * s.total) AS revenue FROM "Sale" s JOIN "Branch" b ON b.id = s."branchId" WHERE ${cur} GROUP BY b.id, b.name ORDER BY revenue DESC`,
      this.prisma.$queryRaw<{ id: string; number: string; type: string; completedAt: Date; total: bigint; cashier: string; methods: string[]; fiscal: string | null }[]>`
        SELECT s.id, s.number, s.type::text AS type, s."completedAt", s.total, COALESCE(NULLIF(u."fullName", ''), u.email) AS cashier,
          ARRAY(SELECT DISTINCT pm.method::text FROM "Payment" pm WHERE pm."saleId" = s.id) AS methods,
          (SELECT f.status::text FROM "FiscalReceipt" f WHERE f."saleId" = s.id) AS fiscal
        FROM "Sale" s JOIN "Membership" m ON m.id = s."cashierId" JOIN "User" u ON u.id = m."userId"
        WHERE ${cur} ORDER BY s."completedAt" DESC LIMIT 10`,
    ]);

    const revenue = n(k?.revenue);
    const receipts = n(k?.receipts);
    const prevRevenue = n(p?.revenue);
    const prevReceipts = n(p?.receipts);
    const margin = revenue - n(k?.cost);
    const prevMargin = prevRevenue - n(p?.cost);

    // Подписи и сопоставление точек «сейчас» и «до этого».
    const fmtDay = (d: Date) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
    const dayKey = (v: number | Date) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));
    const curMap = new Map(curSeries.map((x) => [dayKey(x.k), n(x.revenue)]));
    const prevMap = new Map(prevSeries.map((x) => [dayKey(x.k), n(x.revenue)]));
    const nowHour = new Date(r.to.getTime() + offset * 60_000).getUTCHours();
    const points =
      input.period === "today"
        ? Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, "0")}:00`, current: h <= nowHour ? (curMap.get(String(h)) ?? 0) : null, previous: prevMap.get(String(h)) ?? 0 }))
        : Array.from({ length: r.days }, (_, i) => {
            const day = new Date(r.from.getTime() + offset * 60_000 + i * DAY);
            const prevDay = new Date(day.getTime() - r.days * DAY);
            return { label: fmtDay(day), date: dayKey(day).slice(0, 10), current: curMap.get(dayKey(day).slice(0, 10)) ?? 0, previous: prevMap.get(dayKey(prevDay).slice(0, 10)) ?? 0 };
          });

    const methodLabel = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<string, string>;

    return {
      period: input.period,
      from: r.from,
      to: r.to,
      kpis: {
        revenue: { value: revenue, previous: prevRevenue },
        receipts: { value: receipts, previous: prevReceipts },
        // Средний чек — по продажам, без учёта возвратов.
        avg: { value: receipts ? Math.round((revenue + n(k?.refunds)) / receipts) : 0, previous: prevReceipts ? Math.round((prevRevenue + n(p?.refunds)) / prevReceipts) : 0 },
        discount: n(k?.discount),
        refunds: { value: n(k?.refunds), count: n(k?.refundCount) },
        margin: showMargin ? { value: margin, ratio: revenue ? margin / revenue : 0, previousRatio: prevRevenue ? prevMargin / prevRevenue : 0 } : null,
      },
      series: points,
      hours: Array.from({ length: 24 }, (_, h) => ({ hour: String(h).padStart(2, "0"), receipts: n(hours.find((x) => x.hour === h)?.receipts) })),
      top: top.map((t) => ({ name: t.name, qty: n(t.qty), revenue: n(t.revenue), margin: showMargin && n(t.revenue) ? (n(t.revenue) - n(t.cost)) / n(t.revenue) : null })),
      payments: payments.filter((x) => n(x.amount) > 0).map((x) => ({ method: x.method, label: methodLabel[x.method] ?? x.method, amount: n(x.amount) })).sort((a, b) => b.amount - a.amount),
      staff: staff.map((x) => ({ name: x.name, revenue: n(x.revenue), receipts: n(x.receipts) })),
      branches: byBranch.map((x) => ({ name: x.name, revenue: n(x.revenue) })),
      recent: recent.map((x) => ({ id: x.id, number: x.number, type: x.type, completedAt: x.completedAt, total: n(x.total), cashier: x.cashier, methods: x.methods, fiscal: x.fiscal })),
    };
  }
}
