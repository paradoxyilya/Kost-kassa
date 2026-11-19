import { Injectable } from "@nestjs/common";
import { csvCell, type SalesReportInput } from "@kassa/shared";
import { PrismaService } from "../../infra/prisma.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { can, type OrgContext } from "../../common/auth-context";
import { forbidden } from "../../common/errors";
@Injectable()
export class SalesReportService {
  constructor(private readonly db: PrismaService, private readonly plans: PlanLimitsService) {}
  async report(a: OrgContext, q: SalesReportInput) {
    if (q.branchId && !a.allBranches && !a.branchIds.includes(q.branchId)) throw forbidden();
    if (q.group === "abc") await this.plans.assertFeature(a.orgId, "abc");
    const sales = await this.db.sale.findMany({ where: { organizationId: a.orgId, deletedAt: null, status: "COMPLETED", completedAt: { gte: new Date(q.from), lt: new Date(q.to) }, ...(q.branchId ? { branchId: q.branchId } : !a.allBranches ? { branchId: { in: a.branchIds } } : {}) },
      select: { id: true, type: true, total: true, costTotal: true, cashierId: true, cashier: { select: { user: { select: { fullName: true, email: true } } } }, payments: { select: { method: true, amount: true } }, items: { select: { variantId: true, name: true, quantity: true, total: true, costAmount: true, variant: { select: { product: { select: { category: { select: { id: true, name: true } } } } } } } } } });
    const rows = new Map<string, { id: string; name: string; quantity: number; revenue: number; cost: number; receipts: Set<string> }>();
    const add = (id: string, name: string, quantity: number, revenue: number, cost: number, saleId: string) => {
      const row = rows.get(id) ?? { id, name, quantity: 0, revenue: 0, cost: 0, receipts: new Set<string>() };
      row.quantity += quantity; row.revenue += revenue; row.cost += cost; row.receipts.add(saleId); rows.set(id, row);
    };
    for (const sale of sales) {
      const sign = sale.type === "REFUND" ? -1 : 1;
      if (q.group === "staff") add(sale.cashierId, sale.cashier.user.fullName || sale.cashier.user.email, sign, sign * Number(sale.total), sign * Number(sale.costTotal), sale.id);
      else if (q.group === "payments") for (const p of sale.payments) add(p.method, ({ CASH: "Наличные", CARD: "Карта", KASPI_QR: "Kaspi QR" } as Record<string, string>)[p.method] ?? p.method, sign, sign * Number(p.amount), 0, sale.id);
      else for (const item of sale.items) {
        const c = item.variant.product.category;
        add(q.group === "categories" ? c?.id ?? "none" : item.variantId, q.group === "categories" ? c?.name ?? "Без категории" : item.name, sign * Number(item.quantity), sign * Number(item.total), sign * Number(item.costAmount), sale.id);
      }
    }
    const sorted = [...rows.values()].sort((a,b) => b.revenue - a.revenue || a.id.localeCompare(b.id));
    const positive = sorted.reduce((s,r) => s + Math.max(r.revenue, 0), 0); let cumulative = 0;
    const finance = can(a, "reports.finance.view") && q.group !== "payments";
    return { from: q.from, to: q.to, group: q.group, rows: sorted.map(r => {
      const before = positive ? cumulative / positive : 1; cumulative += Math.max(r.revenue, 0);
      return { id: r.id, name: r.name, quantity: Math.round(r.quantity * 1000) / 1000, revenue: r.revenue, receipts: r.receipts.size, cost: finance ? r.cost : null, margin: finance ? r.revenue - r.cost : null, abc: q.group === "abc" ? (r.revenue <= 0 ? "C" : before < 0.8 ? "A" : before < 0.95 ? "B" : "C") : null, share: positive ? Math.max(r.revenue, 0) / positive : 0 };
    }) };
  }
  async csv(a: OrgContext, q: SalesReportInput) {
    const result = await this.report(a, q);
    return { filename: `sales-${q.group}.csv`, csv: '\uFEFF' + [["Название", "Количество", "Выручка, ₸", "Чеки (включая возвраты)", "Себестоимость, ₸", "Маржа, ₸", "ABC"], ...result.rows.map(r => [r.name, r.quantity, r.revenue / 100, r.receipts, r.cost == null ? null : r.cost / 100, r.margin == null ? null : r.margin / 100, r.abc])].map(row => row.map(csvCell).join(";")).join("\r\n") };
  }
}
