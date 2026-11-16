"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Inbox, Plus, Trash2 } from "lucide-react";
import { Badge, Button, EmptyState, Field, formatMoney, IconButton, Input, Kbd, Modal, SearchInput, Segmented, Select, Skeleton, Stat, StatusDot, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

const COLORS: [string, string, string][] = [
  ["bg", "Фон", "bg-bg"],
  ["surface", "Поверхность", "bg-surface"],
  ["sunken", "Утопленная", "bg-sunken"],
  ["line", "Линия", "bg-line"],
  ["line-strong", "Линия сильная", "bg-line-strong"],
  ["ink", "Текст", "bg-ink"],
  ["ink-2", "Текст вторичный", "bg-ink-2"],
  ["ink-3", "Текст третичный", "bg-ink-3"],
  ["accent", "Акцент", "bg-accent"],
  ["accent-soft", "Акцент мягкий", "bg-accent-soft"],
  ["ok", "Успех", "bg-ok"],
  ["warn", "Внимание", "bg-warn"],
  ["bad", "Ошибка", "bg-bad"],
  ["info", "Справка", "bg-info"],
];

const TYPE: [string, string, string][] = [
  ["text-3xl", "56 / 60", "Касса"],
  ["text-2xl", "40 / 44", "248 650 ₸"],
  ["text-xl", "28 / 34", "Товары и склад"],
  ["text-lg", "20 / 28", "Заголовок раздела"],
  ["text-md", "16 / 24", "Крупный текст, кнопки кассы"],
  ["text-base", "14 / 20", "Основной текст интерфейса"],
  ["text-sm", "13 / 18", "Подписи и подсказки"],
  ["text-xs", "12 / 16", "Служебные надписи"],
];

function Block({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-line-strong py-8 lg:grid-cols-[220px_1fr]">
      <div>
        <h2 className="text-md font-semibold">{title}</h2>
        {note && <p className="mt-1 text-sm text-ink-2">{note}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function DesignPage() {
  const toast = useToast();
  const [modal, setModal] = useState(false);
  const [seg, setSeg] = useState<"a" | "b" | "c">("a");
  const [tab, setTab] = useState<"one" | "two" | "three">("one");

  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-24 sm:px-8">
      <header className="flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center gap-3 text-ink-2 hover:text-ink">
          <ArrowLeft size={18} />
          <Logo />
        </Link>
        <ThemeToggle />
      </header>

      <div className="py-10">
        <p className="text-sm text-ink-3">Дизайн-система · версия 0.1</p>
        <h1 className="mt-2 max-w-[18ch] text-2xl font-semibold tracking-tight sm:text-3xl">Спокойный инструмент</h1>
        <p className="mt-4 max-w-[60ch] text-md text-ink-2">
          Тёплая бумага, почти чёрный текст и один акцент. Линии в один пиксель вместо теней, скругления 6–10 px, сетка 8 px. Интерфейс не привлекает внимания к себе — только к цифрам и действиям.
        </p>
      </div>

      <Block title="Цвет" note="Один акцент — для главного действия на экране. Статусные цвета приглушены.">
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4 lg:grid-cols-7">
          {COLORS.map(([token, name, cls]) => (
            <div key={token}>
              <div className={`h-14 rounded-md border border-line ${cls}`} />
              <p className="mt-2 text-sm text-ink">{name}</p>
              <p className="code text-xs text-ink-3">{token}</p>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Типографика" note="Onest — интерфейс и суммы (цифры одной ширины), JetBrains Mono — артикулы, штрихкоды, номера чеков.">
        <div className="flex flex-col">
          {TYPE.map(([cls, size, sample]) => (
            <div key={cls} className="flex items-baseline gap-6 border-b border-line py-3 last:border-0">
              <span className="code w-20 shrink-0 text-xs text-ink-3">{size}</span>
              <span className={`${cls} min-w-0 truncate font-semibold tracking-tight`}>{sample}</span>
            </div>
          ))}
        </div>
        <p className="mt-6 text-md">Қазақша әріптер: Ә Ғ Қ Ң Ө Ұ Ү Һ І — ә ғ қ ң ө ұ ү һ і. Сәлеметсіз бе!</p>
        <p className="num mt-2 text-md">Суммы: 1 248 650,50 ₸ · 0123456789</p>
        <p className="code mt-2 text-md">Коды: A-1024 · 4870012345678 · ФП 2861450296</p>
      </Block>

      <Block title="Кнопки" note="Основная — одна на экран. Размер xl — для кассы и работы пальцем.">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">Сохранить</Button>
          <Button>Отмена</Button>
          <Button variant="ghost">Подробнее</Button>
          <Button variant="danger" icon={<Trash2 size={16} />}>
            Удалить
          </Button>
          <Button variant="primary" disabled>
            Недоступно
          </Button>
          <IconButton label="Добавить" variant="secondary">
            <Plus size={18} />
          </IconButton>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="sm">
            sm · 32
          </Button>
          <Button variant="primary" size="md">
            md · 40
          </Button>
          <Button variant="primary" size="lg">
            lg · 48
          </Button>
          <Button variant="primary" size="xl">
            xl · 56 <Kbd onAccent>F9</Kbd>
          </Button>
        </div>
      </Block>

      <Block title="Поля" note="Ошибка объясняет, что не так и как исправить.">
        <div className="grid max-w-[640px] gap-5 sm:grid-cols-2">
          <Field label="Название товара">
            <Input defaultValue="Молоко 3,2 % 1 л" />
          </Field>
          <Field label="Цена, ₸" hint="Розничная, с НДС">
            <Input numeric defaultValue="560" />
          </Field>
          <Field label="БИН / ИИН" error="В БИН должно быть 12 цифр — сейчас 10">
            <Input invalid defaultValue="9812400012" />
          </Field>
          <Field label="Категория" optional>
            <Select defaultValue="Молочное">
              <option>Молочное</option>
              <option>Напитки</option>
            </Select>
          </Field>
          <Field label="Поиск" className="sm:col-span-2">
            <SearchInput placeholder="Название, артикул или штрихкод" trailing={<Kbd>F2</Kbd>} />
          </Field>
          <Field label="Недоступное поле">
            <Input disabled defaultValue="Заполняется автоматически" />
          </Field>
        </div>
      </Block>

      <Block title="Бейджи и статусы">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Черновик</Badge>
          <Badge tone="ok" dot>
            Проведён
          </Badge>
          <Badge tone="warn">Ниже минимума</Badge>
          <Badge tone="bad">Нет в наличии</Badge>
          <Badge tone="info">Ждёт ОФД</Badge>
          <Badge tone="accent">Новый</Badge>
        </div>
        <div className="mt-4 flex flex-wrap gap-6">
          <StatusDot tone="ok">На связи с ОФД</StatusDot>
          <StatusDot tone="warn">Автономный режим</StatusDot>
          <StatusDot tone="bad">Нет соединения</StatusDot>
        </div>
      </Block>

      <Block title="Переключатели и вкладки">
        <Segmented
          value={seg}
          onChange={setSeg}
          options={[
            { value: "a", label: "Сегодня" },
            { value: "b", label: "Неделя" },
            { value: "c", label: "Месяц" },
          ]}
        />
        <Tabs
          className="mt-6"
          value={tab}
          onChange={setTab}
          items={[
            { value: "one", label: "Остатки" },
            { value: "two", label: "Приход", count: 12 },
            { value: "three", label: "Ревизия" },
          ]}
        />
      </Block>

      <Block title="Таблица" note="Числа — одной ширины и по правому краю. Без зебры и рамок ячеек.">
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Чек</Th>
                <Th>Кассир</Th>
                <Th>Статус</Th>
                <Th align="right">Сумма</Th>
              </tr>
            </thead>
            <tbody>
              {[
                ["000183", "Айгерим С.", "ok", "Пробит", 1245000],
                ["000182", "Данияр О.", "info", "Ждёт ОФД", 389050],
                ["000181", "Айгерим С.", "bad", "Возврат", -72000],
              ].map(([n, c, tone, st, sum]) => (
                <Tr key={n as string} interactive>
                  <Td className="code">{n}</Td>
                  <Td>{c}</Td>
                  <Td>
                    <Badge tone={tone as "ok"}>{st}</Badge>
                  </Td>
                  <Td num>{formatMoney(sum as number)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Block>

      <Block title="Показатели" note="Крупные цифры дашборда, разделены линиями.">
        <div className="grid grid-cols-2 border-y border-line py-5">
          <Stat label="Выручка" value={formatMoney(24865000)} delta="+8,2 %" deltaTone="ok" hint="к вчера" />
          <Stat label="Маржа" value="27,4 %" delta="−1,2 %" deltaTone="bad" hint="68 тыс. ₸" className="border-l border-line pl-6" />
        </div>
      </Block>

      <Block title="Модальное окно и тосты" note="На телефоне окно выезжает снизу. Тост исчезает сам через 4 секунды.">
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setModal(true)}>Открыть окно</Button>
          <Button onClick={() => toast({ title: "Товар сохранён" })}>Успех</Button>
          <Button onClick={() => toast({ tone: "warn", title: "Остаток уйдёт в минус", description: "На складе 2 шт, в чеке 3." })}>Предупреждение</Button>
          <Button onClick={() => toast({ tone: "bad", title: "Не удалось отправить чек в ОФД", description: "Чек сохранён и уйдёт автоматически, когда появится связь." })}>Ошибка</Button>
        </div>
      </Block>

      <Block title="Загрузка" note="Скелетон повторяет форму будущего содержимого.">
        <div className="flex max-w-[480px] flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between gap-6 border-b border-line pb-4">
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-1/4" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </Block>

      <Block title="Пустое состояние" note="Говорит, что здесь появится, и предлагает первое действие.">
        <EmptyState
          className="py-0"
          icon={<Inbox size={24} />}
          title="Приходов пока нет"
          action={
            <Button variant="primary" icon={<Plus size={16} />}>
              Оформить приход
            </Button>
          }
        >
          Оформите первый приход от поставщика — остатки и себестоимость посчитаются сами.
        </EmptyState>
      </Block>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title="Удалить товар?"
        description="Молоко 3,2 % «Айналайын» 1 л"
        size="sm"
        footer={
          <>
            <Button onClick={() => setModal(false)}>Оставить</Button>
            <Button variant="danger" onClick={() => setModal(false)}>
              Удалить
            </Button>
          </>
        }
      >
        <p className="text-base text-ink-2">Товар исчезнет из каталога и кассы. История продаж и остатки сохранятся, товар можно будет восстановить.</p>
      </Modal>
    </div>
  );
}
