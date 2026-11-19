import { AssistantWidget } from "@/components/assistant-widget";
import { RequireSession } from "@/lib/session";

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireSession>
      {children}
      {/* На кассе корзина и оплата справа — кнопка помощника слева и выше нижней панели на телефоне. */}
      <AssistantWidget className="right-auto bottom-20 left-4 sm:right-auto sm:bottom-6 sm:left-6" />
    </RequireSession>
  );
}
