import { RequireSession } from "@/lib/session";

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return <RequireSession>{children}</RequireSession>;
}
