"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, ArrowLeftRight, Bell, Building2, Headset, LayoutDashboard, LogOut, Menu, ScrollText, Settings2, ShieldAlert, Sparkles, Users } from "lucide-react";
import { cn, IconButton, Modal, Skeleton } from "@kassa/ui";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

const NAV = [
  { href: "/admin", label: "Обзор", icon: LayoutDashboard, exact: true },
  { href: "/admin/organizations", label: "Компании", icon: Building2 },
  { href: "/admin/users", label: "Пользователи", icon: Users },
  { href: "/admin/support", label: "Поддержка", icon: Headset, badge: true },
  { href: "/admin/assistant", label: "ИИ-помощник", icon: Sparkles },
  { href: "/admin/logs", label: "Журналы", icon: ScrollText },
  { href: "/admin/system", label: "Система", icon: Activity },
  { href: "/admin/settings", label: "Настройки и справочники", icon: Settings2 },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  // Значок у «Поддержки»: сколько обращений ждут оператора или ответа.
  const support = useQuery({ queryKey: ["admin", "support-counts"], queryFn: () => api<{ waiting: number; unanswered: number }>("/admin/support/counts"), refetchInterval: 15_000 });
  const pending = (support.data?.waiting ?? 0) + (support.data?.unanswered ?? 0);
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.map((item) => {
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn("flex h-9 items-center gap-3 rounded-md px-3 text-base transition-colors duration-150", active ? "bg-sunken font-medium text-ink" : "text-ink-2 hover:bg-sunken/60 hover:text-ink")}
          >
            <item.icon size={18} className={active ? "text-accent-ink" : undefined} />
            {item.label}
            {"badge" in item && pending > 0 && (
              <span className="tnum ml-auto flex min-w-5 items-center justify-center rounded-full bg-bad px-1.5 text-xs font-semibold text-white" aria-label={`Ждут ответа: ${pending}`}>
                {pending > 99 ? "99+" : pending}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Уведомления администратора: компании, ждущие модерации. */
function Notifications() {
  const pending = useQuery({ queryKey: ["admin", "pending-count"], queryFn: () => api<{ total: number }>("/admin/organizations?status=PENDING&pageSize=1"), refetchInterval: 60_000 });
  const n = pending.data?.total ?? 0;
  return (
    <Link href="/admin/organizations?status=PENDING" aria-label={n ? `Компаний на модерации: ${n}` : "Нет новых уведомлений"} title={n ? `На модерации: ${n}` : "Нет новых уведомлений"} className="relative flex size-9 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
      <Bell size={18} />
      {n > 0 && <span className="tnum absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-warn px-1 text-[11px] font-semibold text-bg">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}

/** Пускает только администраторов платформы. Права всё равно проверяет сервер — здесь только навигация. */
export function RequireSuperadmin({ children }: { children: React.ReactNode }) {
  const { status, me } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === "guest") router.replace("/login");
  }, [status, router]);

  if (status !== "ready" || !me) {
    return (
      <div className="flex h-dvh items-center justify-center" aria-busy="true">
        <div className="flex w-64 flex-col gap-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    );
  }
  if (me.user.platformRole !== "SUPERADMIN") {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <ShieldAlert size={32} className="text-bad" />
        <h1 className="text-xl font-semibold text-ink">Нет доступа</h1>
        <p className="max-w-md text-base text-ink-2">Админ-панель платформы доступна только администраторам Kassa. Управление своей компанией — в разделе «Настройки».</p>
        <Link href={me.organization ? "/dashboard" : "/welcome"} className="text-base font-medium text-accent-ink hover:underline">
          Вернуться в кабинет
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const { me, logout } = useSession();
  const initials = (me?.user.fullName || me?.user.email || "?")
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-3 py-4 lg:flex">
        <Link href="/admin" className="flex items-center gap-2 px-3 py-1">
          <Logo />
          <span className="rounded bg-ink px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-bg uppercase">Admin</span>
        </Link>
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto">
          <NavList />
        </div>
        {me?.organization && (
          <Link href="/dashboard" className="flex h-9 items-center gap-3 rounded-md px-3 text-sm text-ink-2 hover:bg-sunken/60 hover:text-ink">
            <ArrowLeftRight size={16} />В кабинет компании
          </Link>
        )}
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-bg px-4 sm:px-8">
          <div className="flex items-center gap-2">
            <IconButton label="Меню" onClick={() => setMenu(true)} className="-ml-2 lg:hidden">
              <Menu size={20} />
            </IconButton>
            <span className="text-base font-medium text-ink lg:hidden">Kassa Admin</span>
            <span className="hidden text-sm text-ink-3 lg:inline">Администрирование платформы</span>
          </div>
          <div className="flex items-center gap-1">
            <Notifications />
            <ThemeToggle />
            <span className="mx-2 hidden h-6 w-px bg-line sm:block" />
            <span className="hidden items-center gap-2 sm:flex" title={me?.user.email}>
              <span className="flex size-8 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">{initials}</span>
              <span className="leading-tight">
                <span className="block max-w-40 truncate text-sm font-medium text-ink">{me?.user.fullName || me?.user.email}</span>
                <span className="block text-xs text-ink-3">{me?.user.twoFactorEnabled ? "Суперадмин · 2FA" : "Суперадмин · без 2FA"}</span>
              </span>
            </span>
            <IconButton label="Выйти" onClick={() => void logout()}>
              <LogOut size={18} />
            </IconButton>
          </div>
        </header>
        {me && !me.user.twoFactorEnabled && (
          <div className="border-b border-warn/40 bg-warn-soft px-4 py-2 text-sm text-ink sm:px-8">
            <span className="font-medium text-warn">Включите двухфакторную защиту.</span> У администратора платформы доступ ко всем компаниям — одного пароля мало.{" "}
            {me.organization && (
              <Link href="/settings?tab=security" className="font-medium underline-offset-4 hover:underline">
                Включить
              </Link>
            )}
          </div>
        )}
        <main className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>

      <Modal open={menu} onClose={() => setMenu(false)} title="Kassa Admin">
        <NavList onNavigate={() => setMenu(false)} />
      </Modal>
    </div>
  );
}
