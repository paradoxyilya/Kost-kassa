import type { Metadata } from "next";
import { AdminShell, RequireSuperadmin } from "@/components/admin-shell";

export const metadata: Metadata = { title: "Kassa Admin", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireSuperadmin>
      <AdminShell>{children}</AdminShell>
    </RequireSuperadmin>
  );
}
