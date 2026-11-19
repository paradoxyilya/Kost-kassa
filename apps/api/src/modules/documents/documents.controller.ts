import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { DocumentDto } from "../../common/dto";
import { PrismaService } from "../../infra/prisma.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AuditService } from "../../common/audit.service";
import { forbidden, notFound } from "../../common/errors";
import { nextNumber } from "../pos/pos.service";
@Controller("documents")
export class DocumentsController {
  constructor(private readonly db:PrismaService,private readonly plans:PlanLimitsService,private readonly audit:AuditService){}
  private async check(a:OrgContext){await this.plans.assertFeature(a.orgId,"edo");if(!a.allBranches)throw forbidden("Документы компании доступны сотрудникам с доступом ко всем филиалам.");}
  @Get() @RequirePermission("edo.view")
  async list(@Auth() a:OrgContext){await this.check(a);return this.db.document.findMany({where:{organizationId:a.orgId,deletedAt:null},select:{id:true,type:true,status:true,number:true,date:true,total:true,customer:{select:{fullName:true}}},orderBy:{createdAt:"desc"},take:200});}
  @Get(":id") @RequirePermission("edo.view")
  async detail(@Auth() a:OrgContext,@Param("id",ParseUUIDPipe) id:string){await this.check(a);const d=await this.db.document.findFirst({where:{id,organizationId:a.orgId,deletedAt:null},include:{items:{orderBy:{position:"asc"}}}});if(!d)throw notFound("Документ");return d;}
  @Post() @RequirePermission("edo.manage")
  async create(@Auth() a:OrgContext,@Body() b:DocumentDto){await this.check(a);return this.db.$transaction(async tx=>{
    const customer=await tx.customer.findFirst({where:{id:b.customerId,organizationId:a.orgId,deletedAt:null},select:{fullName:true,bin:true,address:true}});if(!customer)throw notFound("Клиент");
    const org=await tx.organization.findUniqueOrThrow({where:{id:a.orgId},select:{name:true,legalName:true,bin:true,address:true,isVatPayer:true,vatRateBp:true}});
    const items=b.items.map((i,position)=>{const total=Math.round(i.quantity*i.price);const rate=org.isVatPayer?org.vatRateBp:0;return {...i,position,organizationId:a.orgId,price:BigInt(i.price),total:BigInt(total),vatRateBp:rate,vatAmount:BigInt(Math.round(total*rate/(10000+rate)))};});
    const total=items.reduce((s,i)=>s+i.total,0n),vatTotal=items.reduce((s,i)=>s+i.vatAmount,0n);
    const row=await tx.document.create({data:{organizationId:a.orgId,type:b.type,status:"DRAFT",number:String(await nextNumber(tx,a.orgId,`document:${b.type}`)).padStart(6,"0"),date:new Date(b.date),customerId:b.customerId,subtotal:total-vatTotal,total,vatTotal,createdById:a.membershipId,payload:{organization:org,customer,preparationOnly:b.type==="ESF"||b.type==="SNT",note:"Подготовка данных. Не отправлено в ИС ЭСФ."},items:{create:items}},include:{items:true}});
    await this.audit.log(a,"document.create",{type:"Document",id:row.id},{number:row.number,type:row.type},tx);return row;
  });}
}
