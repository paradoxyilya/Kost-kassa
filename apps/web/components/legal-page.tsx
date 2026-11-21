import Link from "next/link";
import { Logo } from "@/components/logo";
import { LEGAL } from "@/lib/legal";

// общая рамка для юридических страниц: шапка с лого, текст по ширине чтения, внизу ссылки друг на друга
export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[860px] items-center justify-between px-4 py-4 sm:px-8">
          <Link href="/" aria-label="На главную">
            <Logo />
          </Link>
          <Link href="/login" className="text-sm text-ink-2 hover:text-ink">
            Войти
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[860px] px-4 py-10 sm:px-8 sm:py-14">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h1>
        <p className="mt-2 text-sm text-ink-3">Редакция от {LEGAL.updated}</p>
        <div className="legal mt-8 flex flex-col gap-4 text-base leading-relaxed text-ink-2 [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_a]:text-accent-ink [&_a]:underline [&_strong]:text-ink">
          {children}
        </div>
        <nav className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-6 text-sm text-ink-3">
          <Link href="/privacy" className="hover:text-ink">Политика конфиденциальности</Link>
          <Link href="/terms" className="hover:text-ink">Пользовательское соглашение</Link>
          <Link href="/" className="hover:text-ink">На главную</Link>
        </nav>
      </main>
    </div>
  );
}
