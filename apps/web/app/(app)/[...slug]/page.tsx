import Link from "next/link";
import { notFound } from "next/navigation";
import { Hammer } from "lucide-react";
import { EmptyState } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";

const SECTIONS: Record<string, { title: string; stage: number; text: string }> = {
  sales: { title: "Продажи", stage: 4, text: "Журнал чеков, возвраты и смены." },
  purchasing: { title: "Закупки", stage: 5, text: "Заявки, заказы поставщикам и взаиморасчёты." },
  orders: { title: "Заказы", stage: 6, text: "Заказы сервиса: статусы, исполнители, запчасти и предоплата." },
  customers: { title: "Клиенты", stage: 6, text: "База клиентов, бонусы, сегменты и рассылки." },
  money: { title: "Деньги", stage: 6, text: "Счета, приходы и расходы по статьям, отчёт ДДС." },
  documents: { title: "Документы", stage: 5, text: "Счета, накладные, акты, ЭСФ и СНТ." },
  staff: { title: "Сотрудники", stage: 6, text: "Роли, права, журнал действий и зарплата." },
  reports: { title: "Отчёты", stage: 7, text: "Продажи, ABC-анализ и экспорт в Excel и PDF." },
  settings: { title: "Настройки", stage: 3, text: "Реквизиты, НДС, филиалы, кассы и тариф." },
};

export function generateStaticParams() {
  return Object.keys(SECTIONS).map((s) => ({ slug: [s] }));
}

export default async function Placeholder({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const section = slug.length === 1 ? SECTIONS[slug[0]!] : undefined;
  if (!section) notFound();
  return (
    <>
      <PageHeader title={section.title} />
      <EmptyState
        className="mt-8 border-t border-line-strong"
        icon={<Hammer size={24} />}
        title={`Раздел появится на этапе ${section.stage}`}
        action={
          <Link href="/dashboard" className="text-base font-medium text-accent-ink underline-offset-4 hover:underline">
            Вернуться к обзору
          </Link>
        }
      >
        {section.text} Сейчас готовы макеты кассы, обзора и склада.
      </EmptyState>
    </>
  );
}
