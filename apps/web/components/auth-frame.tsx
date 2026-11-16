import Link from "next/link";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";

/** Рамка экранов входа: форма слева, спокойная редакционная колонка справа. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-4 sm:px-8">
        <header className="flex h-16 items-center justify-between">
          <Link href="/">
            <Logo />
          </Link>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[380px]">{children}</div>
        </main>
        <footer className="py-6 text-sm text-ink-3">Вход по коду из письма. Пароль придумывать не нужно.</footer>
      </div>
      <aside className="hidden flex-col justify-between border-l border-line bg-surface p-12 lg:flex xl:p-16">
        <p className="code text-base text-ink-3">Kassa · 2026</p>
        <div>
          <p className="max-w-[14ch] text-2xl font-semibold tracking-tight text-ink xl:text-3xl">Первый чек — через пять минут.</p>
          <dl className="mt-10 max-w-[440px]">
            {[
              ["Сразу после входа", "Касса, склад и счета уже созданы. Добавьте товар — и продавайте."],
              ["30 дней", "Открыты все функции. Потом — бесплатный тариф или тот, что выберете."],
              ["Ваши данные", "Изолированы от других компаний. Каждый сотрудник видит только своё."],
            ].map(([t, d]) => (
              <div key={t} className="grid grid-cols-[140px_1fr] gap-6 border-t border-line py-4">
                <dt className="text-base font-medium text-ink">{t}</dt>
                <dd className="text-base text-ink-2">{d}</dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
    </div>
  );
}
