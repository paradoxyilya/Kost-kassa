import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { PayrollDto, SalaryDto } from "../../common/dto";
import { PrismaService } from "../../infra/prisma.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AuditService } from "../../common/audit.service";
import { AppError, forbidden, notFound } from "../../common/errors";
import { tzOffsetMinutes } from "../reports/reports.service";
@Controller("payroll")
export class PayrollController {
  constructor(private readonly db: PrismaService, private readonly plans: PlanLimitsService, private readonly audit: AuditService) {}
  private async check(a: OrgContext) { await this.plans.assertFeature(a.orgId,"payroll"); if(!a.allBranches) throw forbidden("Расчёт зарплаты всей компании требует доступа ко всем филиалам."); }
  @Get() @RequirePermission("staff.payroll.manage")
  async list(@Auth() a: OrgContext) { await this.check(a); return this.db.payrollRun.findMany({where:{organizationId:a.orgId},include:{items:{include:{membership:{select:{user:{select:{fullName:true,email:true}}}}}}},orderBy:{periodStart:"desc"},take:120}); }
  @Patch("staff/:id") @RequirePermission("staff.payroll.manage")
  async salary(@Auth() a: OrgContext,@Param("id",ParseUUIDPipe) id:string,@Body() b:SalaryDto) { await this.check(a); if(!await this.db.membership.findFirst({where:{id,organizationId:a.orgId,deletedAt:null}}))throw notFound("Сотрудник"); return this.db.$transaction(async tx=>{await tx.membership.update({where:{id},data:{baseSalary:BigInt(b.baseSalary),salesPercentBp:b.salesPercentBp}});await this.audit.log(a,"payroll.salary",{type:"Membership",id},b,tx);return {saved:true};}); }
  @Post() @RequirePermission("staff.payroll.manage")
  async calculate(@Auth() a: OrgContext,@Body() b:PayrollDto) {
    await this.check(a);
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${a.orgId}::uuid FOR UPDATE`;
      const start=new Date(`${b.month}-01T00:00:00Z`);const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,1));
      if(await tx.payrollRun.findFirst({where:{organizationId:a.orgId,periodStart:start}}))throw new AppError("payroll_exists","За этот месяц расчёт уже сохранён.",409);
      const org=await tx.organization.findUniqueOrThrow({where:{id:a.orgId},select:{timezone:true}});
      const from=new Date(start.getTime()-tzOffsetMinutes(org.timezone,start)*60000);const to=new Date(end.getTime()-tzOffsetMinutes(org.timezone,end)*60000);
      const members=await tx.membership.findMany({where:{organizationId:a.orgId,deletedAt:null,status:"ACTIVE"}});
      const sales=await tx.sale.findMany({where:{organizationId:a.orgId,status:"COMPLETED",deletedAt:null,completedAt:{gte:from,lt:to}},select:{cashierId:true,total:true,type:true}});
      const items=members.map(m=>{const revenue=sales.filter(s=>s.cashierId===m.id).reduce((sum,s)=>sum+(s.type==="REFUND"?-s.total:s.total),0n);const bonus=(revenue>0n?revenue:0n)*BigInt(m.salesPercentBp);const rounded=(bonus+5000n)/10000n;return {organizationId:a.orgId,membershipId:m.id,baseAmount:m.baseSalary,salesBase:revenue,salesBonus:rounded,total:m.baseSalary+rounded};});
      const run=await tx.payrollRun.create({data:{organizationId:a.orgId,periodStart:start,periodEnd:new Date(end.getTime()-86400000),createdById:a.membershipId,total:items.reduce((s,i)=>s+i.total,0n),items:{create:items}},include:{items:true}});
      await this.audit.log(a,"payroll.calculate",{type:"PayrollRun",id:run.id},{month:b.month},tx);return run;
    });
  }
}
