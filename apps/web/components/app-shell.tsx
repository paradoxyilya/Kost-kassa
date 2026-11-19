"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FileText, LogOut, LayoutDashboard, Menu, Package, Receipt, ScanLine, Settings, ShieldCheck, Truck, UserCog, Users, Wallet, Wrench } from "lucide-react";
import { useState } from "react";
import { Button, cn, IconButton, Modal, Switch } from "@kassa/ui";
import { AssistantWidget } from "./assistant-widget";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { LanguageSwitcher, usePlanName } from "@/lib/i18n";
import { useDemo } from "@/lib/demo";
import { useSession } from "@/lib/session";
import { useShellMsg, type ShellKey } from "@/lib/messages/shell";
import { useRoleName } from "@/lib/messages/permissions";

export const NAV: { group: "" | ShellKey; items: { href: string; label: ShellKey; icon: typeof Receipt }[] }[] = [
  { group: "group.work", items: [
    { href: "/dashboard", label: "nav.dashboard", icon: LayoutDashboard },
    { href: "/sales", label: "nav.sales", icon: Receipt },
    { href: "/stock", label: "nav.stock", icon: Package },
    { href: "/purchasing", label: "nav.purchasing", icon: Truck },
    { href: "/orders", label: "nav.orders", icon: Wrench },
    { href: "/customers", label: "nav.customers", icon: Users },
  ] },
  { group: "group.accounting", items: [
    { href: "/money", label: "nav.money", icon: Wallet },
    { href: "/documents", label: "nav.documents", icon: FileText },
    { href: "/staff", label: "nav.staff", icon: UserCog },
    { href: "/reports", label: "nav.reports", icon: BarChart3 },
  ] },
  { group: "", items: [{ href: "/settings", label: "nav.settings", icon: Settings }] },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { t } = useShellMsg();
  return (
    <nav className="flex flex-col gap-5">
      {NAV.map((g, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {g.group && <p className="mb-1 px-3 text-xs font-medium tracking-wide text-ink-3 uppercase">{t(g.group)}</p>}
          {g.items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-3 rounded-md px-3 text-base transition-colors duration-150",
                  active ? "bg-sunken font-medium text-ink" : "text-ink-2 hover:bg-sunken/60 hover:text-ink",
                )}
              >
                <item.icon size={18} className={active ? "text-accent-ink" : undefined} />
                {t(item.label)}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function PosLink({ className }: { className?: string }) {
  const { t } = useShellMsg();
  return (
    <Link href="/pos" className={cn("flex h-10 items-center justify-center gap-2 rounded-md bg-accent px-4 text-base font-medium text-on-accent transition-colors duration-150 hover:bg-accent-hover", className)}>
      <ScanLine size={18} />
      {t("openPos")}
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const { me, logout } = useSession();
  const { demo, setDemo } = useDemo();
  const { t } = useShellMsg();
  const roleName = useRoleName();
  const planName = usePlanName();
  const orgName = me?.organization?.name ?? "";
  const sub = me?.subscription;
  const planLine = !sub ? "" : sub.status === "TRIAL" ? t("trial", { n: sub.trialDaysLeft }) : t("plan", { name: planName(sub.plan, sub.planName) });
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-3 py-4 lg:flex">
        <Link href="/" className="px-3 py-1">
          <Logo />
        </Link>
        <Link href="/settings?tab=plan" className="mt-4 block rounded-md border border-line px-3 py-2 transition-colors duration-150 hover:bg-sunken/60">
          <span className="block truncate text-base font-medium text-ink">{orgName}</span>
          <span className="block truncate text-xs text-ink-3">{planLine}</span>
        </Link>
        <PosLink className="mt-3" />
        <div className="no-scrollbar mt-5 min-h-0 flex-1 overflow-y-auto">
          <NavList />
        </div>
        {me?.user.platformRole === "SUPERADMIN" && (
          <Link href="/admin" className="flex h-9 items-center gap-3 rounded-md px-3 text-sm text-ink-2 hover:bg-sunken/60 hover:text-ink">
            <ShieldCheck size={16} />
            {t("admin")}
          </Link>
        )}
        <div className="border-t border-line px-3 py-3">
          <Switch checked={demo} onChange={setDemo} label={t("demo")} hint={t("demoHint")} />
        </div>
        <div className="flex items-center justify-between border-t border-line pt-3 pl-3">
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-ink">{me?.user.fullName || me?.user.email}</span>
            <span className="block truncate text-xs text-ink-3">{roleName(me?.membership?.role.name)}</span>
          </span>
          <span className="flex shrink-0 items-center">
            <LanguageSwitcher className="h-9 px-1 text-xs" />
            <ThemeToggle />
            <IconButton label={t("logout")} onClick={() => void logout()}>
              <LogOut size={18} />
            </IconButton>
          </span>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg px-4 lg:hidden">
          <div className="flex items-center gap-2">
            <IconButton label={t("menu")} onClick={() => setMenu(true)} className="-ml-2">
              <Menu size={20} />
            </IconButton>
            <Logo />
          </div>
          <div className="flex items-center gap-1">
            <LanguageSwitcher className="h-9 px-1 text-xs" />
            <ThemeToggle />
            <Link href="/pos" className="flex h-9 items-center gap-2 rounded-md bg-accent px-3 text-sm font-medium text-on-accent">
              <ScanLine size={16} />
              {t("pos")}
            </Link>
          </div>
        </header>
        {me?.organization?.status === "BLOCKED" && (
          <div role="alert" className="border-b border-bad/40 bg-bad-soft px-4 py-2.5 text-base text-ink sm:px-8">
            <span className="font-medium text-bad">{t("blocked")}</span> {me.organization.statusReason ? t("blockedReason", { r: me.organization.statusReason }) : ""}{t("blockedText")}
          </div>
        )}
        {me?.announcement && (
          <div role="status" className="border-b border-info/40 bg-info-soft px-4 py-2.5 text-base text-ink sm:px-8">
            {me.announcement}
          </div>
        )}
        {demo && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-warn/40 bg-warn-soft px-4 py-2.5 sm:px-8">
            <p className="text-base text-ink">
              <span className="font-medium text-warn">{t("demoBanner")}</span> {t("demoBannerText")}
            </p>
            <Button size="sm" onClick={() => setDemo(false)}>
              {t("demoExit")}
            </Button>
          </div>
        )}
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>

      <AssistantWidget />

      <Modal open={menu} onClose={() => setMenu(false)} title={orgName} description={planLine}>
        <NavList onNavigate={() => setMenu(false)} />
        <div className="mt-5 border-t border-line pt-4">
          <Switch checked={demo} onChange={setDemo} label={t("demo")} hint={t("demoHint")} />
        </div>
      </Modal>
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {sub && <p className="mt-1 text-base text-ink-2">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Раздел страницы: тонкая линия сверху и заголовок. Не карточка. */
export function Section({ title, aside, children, className }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 border-t border-line-strong pt-4", className)}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {aside && <div className="text-sm text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}
