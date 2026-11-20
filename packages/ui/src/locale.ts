// язык встроенных подписей ("необязательно", "Закрыть", "млн").
// приложение зовёт setUiLocale когда меняют язык, по умолчанию русский
export type UiLocale = "ru" | "kk" | "en";

const TEXT = {
  ru: { optional: "необязательно", close: "Закрыть", hide: "Скрыть", mln: "млн", thousand: "тыс." },
  kk: { optional: "міндетті емес", close: "Жабу", hide: "Жасыру", mln: "млн", thousand: "мың" },
  en: { optional: "optional", close: "Close", hide: "Dismiss", mln: "M", thousand: "K" },
} satisfies Record<UiLocale, Record<string, string>>;

let current: UiLocale = "ru";

export function setUiLocale(locale: UiLocale) {
  current = locale;
}

export function uiText(key: keyof (typeof TEXT)["ru"]): string {
  return TEXT[current][key];
}
