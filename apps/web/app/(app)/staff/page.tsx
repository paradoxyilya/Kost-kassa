"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, Field, Input, Table, Th, Tr, Td, formatMoney, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { parseTenge } from "@/lib/pos";
import { actionLabel } from "@/lib/audit-labels";
import { useAccMsg } from "@/lib/messages/accounting";
export default function StaffPage() {
  const {can}=useSession();const {demo}=useDemo();const qc=useQueryClient();const toast=useToast();const {t,locale,dateLocale}=useAccMsg();const [month,setMonth]=useState(new Date().toISOString().slice(0,7));const [busy,setBusy]=useState(false);const [cursor,setCursor]=useState("");
  const staff=useQuery({queryKey:["staff"],queryFn:()=>api<{id:string;user:{fullName:string;email:string};baseSalary:number;salesPercentBp:number}[]>("/staff"),enabled:!demo&&can("staff.view")});
  const logs=useQuery({queryKey:["audit",cursor],queryFn:()=>api<{items:{id:string;action:string;actor:string;createdAt:string}[];nextCursor:string|null}>(`/audit-log${cursor?`?cursor=${cursor}`:""}`),enabled:!demo&&can("staff.audit.view")});
  const payroll=useQuery({queryKey:["payroll"],queryFn:()=>api<{id:string;periodStart:string;total:number;items:{id:string;baseAmount:number;salesBonus:number;total:number;membership:{user:{fullName:string;email:string}}}[]}[]>("/payroll"),enabled:!demo&&can("staff.payroll.manage")});
  const run=async(fn:()=>Promise<unknown>)=>{setBusy(true);try{await fn();await qc.invalidateQueries({queryKey:["payroll"]});await qc.invalidateQueries({queryKey:["staff"]});}catch(e){toast({tone:"bad",title:e instanceof Error?e.message:t("error")});}finally{setBusy(false);}};
  if(demo)return <><PageHeader title={t("staff.title")}/><EmptyState title={t("demo")}>{t("staff.demo")}</EmptyState></>;
  return <div className="space-y-6"><PageHeader title={t("staff.title")} actions={<Link href="/settings?tab=staff">{t("staff.invites")}</Link>}/>
    {staff.error&&<p role="alert">{staff.error.message}</p>}{staff.data?.map(m=><SalaryRow key={m.id} member={m} canEdit={can("staff.payroll.manage")} busy={busy} save={(base,pct)=>run(()=>api(`/payroll/staff/${m.id}`,{method:"PATCH",body:{baseSalary:parseTenge(base),salesPercentBp:Math.round(Number(pct.replace(",","."))*100)}}))}/>)}
    {can("staff.payroll.manage")&&<section className="space-y-3"><h2 className="text-lg font-semibold">{t("staff.payroll")}</h2><p>{t("staff.payrollText")}</p><Field label={t("staff.month")}><Input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></Field><Button disabled={busy} onClick={()=>run(()=>api("/payroll",{body:{month}}))}>{t("staff.calc")}</Button>{payroll.error&&<p role="alert">{payroll.error.message}</p>}{payroll.data?.map(p=><div key={p.id} className="rounded border border-line p-4"><h3>{p.periodStart.slice(0,7)} — {formatMoney(p.total)}</h3>{p.items.map(i=><p key={i.id}>{i.membership.user.fullName||i.membership.user.email}: {formatMoney(i.baseAmount)} + {formatMoney(i.salesBonus)} = {formatMoney(i.total)}</p>)}</div>)}</section>}
    {can("staff.audit.view")&&<section className="space-y-3"><h2 className="text-lg font-semibold">{t("staff.log")}</h2>{logs.error&&<p role="alert">{logs.error.message}</p>}<Table><thead><Tr><Th>{t("time")}</Th><Th>{t("staff.employee")}</Th><Th>{t("staff.action")}</Th></Tr></thead><tbody>{logs.data?.items.map(l=><Tr key={l.id}><Td>{new Date(l.createdAt).toLocaleString(dateLocale)}</Td><Td>{l.actor}</Td><Td title={l.action}>{actionLabel(l.action,locale)}</Td></Tr>)}</tbody></Table><Button disabled={!cursor} onClick={()=>setCursor("")}>{t("staff.toStart")}</Button> <Button disabled={!logs.data?.nextCursor} onClick={()=>setCursor(logs.data!.nextCursor!)}>{t("staff.earlier")}</Button></section>}
  </div>;
}
function SalaryRow({member:m,canEdit,busy,save}:{member:{id:string;user:{fullName:string;email:string};baseSalary:number;salesPercentBp:number};canEdit:boolean;busy:boolean;save:(base:string,pct:string)=>void}){const {t}=useAccMsg();const [base,setBase]=useState(String(m.baseSalary/100));const [pct,setPct]=useState(String(m.salesPercentBp/100));return <div className="flex flex-wrap items-end gap-3 rounded border border-line p-3"><p>{m.user.fullName||m.user.email}</p><Field label={t("staff.salary")}><Input disabled={!canEdit} value={base} onChange={e=>setBase(e.target.value)}/></Field><Field label={t("staff.percent")}><Input disabled={!canEdit} value={pct} onChange={e=>setPct(e.target.value)}/></Field>{canEdit&&<Button disabled={busy} onClick={()=>save(base,pct)}>{t("save")}</Button>}</div>;}
