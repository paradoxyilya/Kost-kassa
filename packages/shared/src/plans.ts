/** Тарифы. Лимит null — без ограничений. Суммы — в тиынах. Проверяются на бэкенде. */
export type PlanCode = "FREE" | "STANDARD" | "UNLIMITED";

export type Feature = "edo" | "serviceOrders" | "purchasing" | "smsCampaigns" | "payroll" | "abc" | "publicApi" | "telephony";

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  priceMonthly: number;
  maxEmployees: number | null;
  maxRegisters: number | null;
  maxBranches: number | null;
  features: Feature[];
}

export const TRIAL_DAYS = 30;

export const PLANS: PlanDefinition[] = [
  { code: "FREE", name: "Бесплатный", priceMonthly: 0, maxEmployees: 2, maxRegisters: 2, maxBranches: 1, features: [] },
  {
    code: "STANDARD",
    name: "Стандарт",
    priceMonthly: 499_000,
    maxEmployees: 10,
    maxRegisters: 5,
    maxBranches: 3,
    features: ["edo", "serviceOrders", "purchasing", "smsCampaigns", "payroll", "abc"],
  },
  {
    code: "UNLIMITED",
    name: "Без ограничений",
    priceMonthly: 999_000,
    maxEmployees: null,
    maxRegisters: null,
    maxBranches: null,
    features: ["edo", "serviceOrders", "purchasing", "smsCampaigns", "payroll", "abc", "publicApi", "telephony"],
  },
];
