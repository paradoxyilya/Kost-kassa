import { uiText } from "./locale";
const NBSP = "\u00A0";
const THIN = "\u202F"; // узкий неразрывный пробел между разрядами

function group(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
}

/** Сумма в тиынах (целое) → «12 450 ₸». Тиыны показываются, только если они есть. */
export function formatMoney(tiyn: number, opts: { currency?: boolean } = {}): string {
  const { currency = true } = opts;
  const abs = Math.abs(Math.round(tiyn));
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  const body = group(whole) + (frac ? "," + String(frac).padStart(2, "0") : "");
  return (tiyn < 0 ? "−" : "") + body + (currency ? NBSP + "₸" : "");
}

/** Крупные суммы для дашборда: «1,84 млн ₸». */
export function formatMoneyShort(tiyn: number): string {
  const t = tiyn / 100;
  if (Math.abs(t) >= 1_000_000) return (t / 1_000_000).toFixed(2).replace(".", ",") + NBSP + uiText("mln") + NBSP + "₸";
  if (Math.abs(t) >= 10_000) return Math.round(t / 1000) + NBSP + uiText("thousand") + NBSP + "₸";
  return formatMoney(tiyn);
}

export function formatNumber(n: number, digits = 0): string {
  const [w, f] = Math.abs(n).toFixed(digits).split(".");
  return (n < 0 ? "−" : "") + group(Number(w)) + (f ? "," + f : "");
}

export function formatPercent(ratio: number, digits = 1): string {
  return (ratio * 100).toFixed(digits).replace(".", ",") + NBSP + "%";
}
