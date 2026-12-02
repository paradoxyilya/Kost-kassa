// язык встроенных подписей ("необязательно", "Закрыть", "млн").
// приложение зовёт setUiLocale когда меняют язык, по умолчанию русский
export type UiLocale = "ru" | "kk" | "en";

const TEXT = {
  ru: { optional: "необязательно", close: "Закрыть", hide: "Скрыть", mln: "млн", thousand: "тыс.", cancel: "Отмена", delete: "Удалить", ok: "Да", sure: "Это действие нельзя отменить." },
  kk: { optional: "міндетті емес", close: "Жабу", hide: "Жасыру", mln: "млн", thousand: "мың", cancel: "Бас тарту", delete: "Жою", ok: "Иә", sure: "Бұл әрекетті қайтару мүмкін емес." },
  en: { optional: "optional", close: "Close", hide: "Dismiss", mln: "M", thousand: "K", cancel: "Cancel", delete: "Delete", ok: "Yes", sure: "This can't be undone." },
} satisfies Record<UiLocale, Record<string, string>>;

let current: UiLocale = "ru";

export function setUiLocale(locale: UiLocale) {
  current = locale;
}

export function uiText(key: keyof (typeof TEXT)["ru"]): string {
  return TEXT[current][key];
}
