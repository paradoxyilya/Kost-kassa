"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ScrollText } from "lucide-react";
import { Badge, Button, EmptyState, SearchInput, Select, Skeleton, Tabs } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { errorText, fmtDate, Pagination, type Paged } from "@/lib/admin";
import { api } from "@/lib/api";

type Source = "admin" | "organizations" | "server";

interface AdminEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  orgRef: string | null;
  changes: unknown;
  reason: string | null;
  ip: string | null;
  createdAt: string;
  admin: { email: string; fullName: string };
}
interface OrgEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  changes: unknown;
  ip: string | null;
  createdAt: string;
  organization: { id: string; name: string };
}
interface ServerEntry {
  at: string;
  level: "error" | "warn";
  context: string;
  message: string;
}

function Changes({ value }: { value: unknown }) {
  if (!value) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-ink-3 hover:text-ink">изменения</summary>
      <pre className="code mt-1 max-h-48 overflow-auto rounded bg-sunken p-2 text-xs whitespace-pre-wrap text-ink-2">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

export default function AdminLogsPage() {
  const [source, setSource] = useState<Source>("admin");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [search, source, level]);

  const query = new URLSearchParams({ source, page: String(page), pageSize: "30", ...(search ? { q: search } : {}), ...(source === "server" && level ? { level } : {}) });
  const list = useQuery({
    queryKey: ["admin", "logs", query.toString()],
    queryFn: () => api<Paged<AdminEntry | OrgEntry | ServerEntry>>(`/admin/logs?${query}`),
    placeholderData: keepPreviousData,
    refetchInterval: source === "server" ? 10_000 : false,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Журналы" sub="Все изменения записываются с автором, временем и IP" />
      <Tabs
        value={source}
        onChange={setSource}
        items={[
          { value: "admin", label: "Действия администраторов" },
          { value: "organizations", label: "Действия в компаниях" },
          { value: "server", label: "Ошибки сервера" },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={source === "server" ? "Текст или модуль" : source === "admin" ? "Действие, почта админа, причина" : "Действие, компания, IP"} className="w-full sm:w-80" />
        {source === "server" && (
          <Select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Уровень" className="w-full sm:w-40">
            <option value="">Все уровни</option>
            <option value="error">Ошибки</option>
            <option value="warn">Предупреждения</option>
          </Select>
        )}
      </div>

      {list.isError ? (
        <EmptyState title="Не получилось загрузить" action={<Button onClick={() => void list.refetch()}>Повторить</Button>}>
          {errorText(list.error)}
        </EmptyState>
      ) : !list.data ? (
        <Skeleton className="h-64" />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<ScrollText size={24} />} title="Записей нет">
          {source === "server" ? "С момента запуска сервера ошибок и предупреждений не было. Хранятся последние 500 записей." : "По запросу ничего не нашлось."}
        </EmptyState>
      ) : (
        <div>
          <ul className="flex flex-col">
            {source === "admin" &&
              (list.data.items as AdminEntry[]).map((e) => (
                <li key={e.id} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[170px_1fr]">
                  <span className="tnum text-sm text-ink-3">{fmtDate(e.createdAt, true)}</span>
                  <span className="min-w-0">
                    <span className="code text-sm text-ink">{e.action}</span>{" "}
                    <span className="text-sm text-ink-2">
                      · {e.admin.email}
                      {e.orgRef && (
                        <>
                          {" "}
                          ·{" "}
                          <Link href={`/admin/organizations/${e.orgRef}`} className="text-accent-ink hover:underline">
                            компания
                          </Link>
                        </>
                      )}
                      {e.ip ? ` · ${e.ip}` : ""}
                    </span>
                    {e.reason && <span className="block text-sm text-ink">Причина: {e.reason}</span>}
                    <Changes value={e.changes} />
                  </span>
                </li>
              ))}
            {source === "organizations" &&
              (list.data.items as OrgEntry[]).map((e) => (
                <li key={e.id} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[170px_1fr]">
                  <span className="tnum text-sm text-ink-3">{fmtDate(e.createdAt, true)}</span>
                  <span className="min-w-0">
                    <Link href={`/admin/organizations/${e.organization.id}`} className="text-sm font-medium text-ink hover:underline">
                      {e.organization.name}
                    </Link>{" "}
                    <span className="code text-sm text-ink-2">{e.action}</span>
                    <span className="text-sm text-ink-3">{e.ip ? ` · ${e.ip}` : ""}</span>
                    <Changes value={e.changes} />
                  </span>
                </li>
              ))}
            {source === "server" &&
              (list.data.items as ServerEntry[]).map((e, i) => (
                <li key={`${e.at}-${i}`} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[170px_1fr]">
                  <span className="tnum text-sm text-ink-3">{fmtDate(e.at, true)}</span>
                  <span className="min-w-0">
                    <Badge tone={e.level === "error" ? "bad" : "warn"}>{e.level === "error" ? "Ошибка" : "Предупреждение"}</Badge> <span className="text-sm text-ink-2">{e.context}</span>
                    <pre className="code mt-1 max-h-40 overflow-auto text-xs whitespace-pre-wrap text-ink">{e.message}</pre>
                  </span>
                </li>
              ))}
          </ul>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
