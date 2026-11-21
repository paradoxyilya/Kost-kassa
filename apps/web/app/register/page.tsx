"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { registerSchema, TAX_REGIMES } from "@kassa/shared";
import { Button, cn, Field, Input, Select } from "@kassa/ui";
import { Logo } from "@/components/logo";
import { Recaptcha, type RecaptchaHandle } from "@/components/recaptcha";
import { ThemeToggle } from "@/components/theme-toggle";
import { api, ApiError, type LoginResult } from "@/lib/api";
import { useSession } from "@/lib/session";

const EMPTY = {
  fullName: "",
  phone: "",
  email: "",
  password: "",
  passwordRepeat: "",
  companyName: "",
  bin: "",
  address: "",
  taxRegime: "",
  oked: "",
  vatSeries: "",
  vatNumber: "",
  vatRate: "16",
  website: "",
};
type Form = typeof EMPTY;
type Errors = Partial<Record<keyof Form | "captchaToken" | "_", string>>;

// подсказки к паролю, правила те же что на сервере
function PasswordHints({ value }: { value: string }) {
  const rules = [
    { ok: value.length >= 10, text: "не короче 10 символов" },
    { ok: /\p{L}/u.test(value) && /\d/.test(value), text: "буквы и цифры" },
    { ok: new Set(value.toLowerCase()).size >= 5, text: "не однообразный" },
  ];
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {rules.map((r) => (
        <li key={r.text} className={cn("flex items-center gap-1.5", r.ok ? "text-ok" : "text-ink-3")}>
          <span className={cn("size-1.5 rounded-full", r.ok ? "bg-ok" : "bg-line-strong")} />
          {r.text}
        </li>
      ))}
    </ul>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-10 border-t border-line-strong pt-6 text-lg font-semibold tracking-tight text-ink first:mt-0 first:border-0 first:pt-0">{children}</h2>;
}

export default function RegisterPage() {
  const router = useRouter();
  const session = useSession();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"form" | "code">("form");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const captchaRef = useRef<RecaptchaHandle>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (session.status === "ready" && session.me?.organization) router.replace("/dashboard");
  }, [session.status, session.me, router]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  // налоговые режимы и закрыта ли регистрация - это из админки. если api не ответил - дефолтный список
  const reference = useQuery({ queryKey: ["reference"], queryFn: () => api<{ taxRegimes: { value: string; label: string }[]; registrationOpen: boolean }>("/reference"), staleTime: 60_000 });
  const taxRegimes = reference.data?.taxRegimes ?? TAX_REGIMES;
  const okedQuery = form.oked.trim();
  const oked = useQuery({ queryKey: ["reference", "oked", okedQuery], queryFn: () => api<{ code: string; name: string }[]>(`/reference/oked?q=${encodeURIComponent(okedQuery)}`), enabled: okedQuery.length >= 2, staleTime: 60_000 });

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined, _: undefined }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const captcha = (await captchaRef.current?.getToken()) ?? "";
    const rate = form.vatRate.trim() === "" ? undefined : Math.round(Number(form.vatRate.replace(",", ".")) * 100);
    const parsed = registerSchema.safeParse({
      ...form,
      oked: form.oked || undefined,
      vatSeries: form.vatSeries || undefined,
      vatNumber: form.vatNumber || undefined,
      vatRateBp: rate,
      taxRegime: form.taxRegime || undefined,
      website: form.website || undefined,
      captchaToken: captcha || undefined,
    });
    const next: Errors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const k = (issue.path[0] === "vatRateBp" ? "vatRate" : String(issue.path[0] ?? "_")) as keyof Errors;
        next[k] ??= issue.message;
      }
    }
    if (form.password !== form.passwordRepeat) next.passwordRepeat = "Пароли не совпадают";
    if (Object.keys(next).length || !parsed.success) {
      setErrors(next);
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await api("/auth/register", { body: parsed.data });
      setEmail(parsed.data.email);
      setStep("code");
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...(err.fields as Errors), _: Object.keys(err.fields).length ? undefined : err.message });
      else setErrors({ _: "Что-то пошло не так. Попробуйте ещё раз." });
    } finally {
      captchaRef.current?.reset();
      setBusy(false);
    }
  }

  async function confirm(value: string) {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setErrors({});
    try {
      const res = await api<LoginResult>("/auth/register/confirm", { body: { email, code: value } });
      if (res.twoFactorRequired) return router.replace("/login");
      session.accept(res.accessToken, res.me);
      router.replace("/start");
    } catch (err) {
      setErrors({ _: err instanceof ApiError ? err.message : "Что-то пошло не так. Попробуйте ещё раз." });
      setCode("");
      codeRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof Form, label: string, input: React.InputHTMLAttributes<HTMLInputElement>, opts: { hint?: string; optional?: boolean; className?: string } = {}) => (
    <Field label={label} hint={opts.hint} optional={opts.optional} error={errors[k]} className={opts.className}>
      <Input className="h-11" value={form[k]} onChange={set(k)} invalid={!!errors[k]} aria-invalid={!!errors[k]} {...input} />
    </Field>
  );

  return (
    <div className="min-h-dvh bg-bg">
      <header className="mx-auto flex h-16 max-w-[720px] items-center justify-between px-4 sm:px-8">
        <Link href="/login">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-[720px] px-4 pb-16 sm:px-8">
        {step === "code" ? (
          <div className="mx-auto max-w-[380px] py-10">
            <button type="button" onClick={() => setStep("form")} className="-ml-1 mb-6 flex items-center gap-2 text-base text-ink-2 transition-colors duration-150 hover:text-ink">
              <ArrowLeft size={16} />
              Назад к форме
            </button>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Подтвердите почту</h1>
            <p className="mt-2 text-base text-ink-2">
              Отправили шесть цифр на <span className="font-medium text-ink">{email}</span>. Если письма нет — загляните в «Спам».
            </p>
            <Field label="Код из письма" error={errors._} className="mt-8">
              <Input
                ref={codeRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                className="code h-14 text-center !text-xl tracking-[0.4em]"
                value={code}
                disabled={busy}
                invalid={!!errors._}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(v);
                  if (v.length === 6) void confirm(v);
                }}
              />
            </Field>
            <p className="mt-4 text-sm text-ink-3">Компания будет создана сразу после подтверждения.</p>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="py-6">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Регистрация компании</h1>
            {reference.data && !reference.data.registrationOpen && (
              <p role="alert" className="mt-3 border-l-2 border-warn pl-3 text-base text-ink">
                Регистрация новых компаний временно закрыта. Если у вас уже есть аккаунт — войдите.
              </p>
            )}
            <p className="mt-2 text-base text-ink-2">
              Уже есть аккаунт?{" "}
              <Link href="/login" className="font-medium text-accent-ink underline-offset-4 hover:underline">
                Войти
              </Link>
            </p>

            <div className="mt-8 flex flex-col gap-5">
              <SectionTitle>Информация о пользователе</SectionTitle>
              {field("fullName", "ФИО", { autoComplete: "name", placeholder: "Введите ваше имя" })}
              {field("phone", "Телефон", { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "+7 700 000 00 00" }, { hint: "Для связи с вами" })}
              {field("email", "Email", { type: "email", inputMode: "email", autoComplete: "email", placeholder: "you@company.kz" }, { hint: "Будет логином для входа. Пришлём на него код подтверждения" })}
              <Field label="Пароль" error={errors.password}>
                <div className="relative">
                  <Input
                    className="h-11 pr-11"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Придумайте надёжный пароль"
                    value={form.password}
                    onChange={set("password")}
                    invalid={!!errors.password}
                    aria-invalid={!!errors.password}
                  />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-3 hover:text-ink">
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <PasswordHints value={form.password} />
              </Field>
              {field("passwordRepeat", "Повторите пароль", { type: showPassword ? "text" : "password", autoComplete: "new-password", placeholder: "Повторите ранее введённый пароль" })}

              <SectionTitle>Информация о компании</SectionTitle>
              {field("companyName", "Наименование компании", { autoComplete: "organization", placeholder: "ТОО «Достык» или ИП Ахметова" })}
              {field("bin", "ИИН / БИН", { inputMode: "numeric", maxLength: 12, placeholder: "12 цифр" }, { hint: "Проверим контрольную цифру" })}
              {field("address", "Юридический адрес", { autoComplete: "street-address", placeholder: "г. Алматы, ул. Абая, 52" })}
              <Field label="Налоговый режим" error={errors.taxRegime}>
                <Select className="h-11" value={form.taxRegime} onChange={set("taxRegime")} invalid={!!errors.taxRegime} aria-invalid={!!errors.taxRegime}>
                  <option value="">— Выберите режим налогообложения —</option>
                  {taxRegimes.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {field("oked", "Вид экономической деятельности", { placeholder: "Код по ОКЭД или название", list: "oked-options", autoComplete: "off" }, { optional: true })}
              <datalist id="oked-options">
                {(oked.data ?? []).map((o) => (
                  <option key={o.code} value={`${o.code} — ${o.name}`} />
                ))}
              </datalist>
              <div>
                <p className="mb-1.5 text-sm font-medium text-ink">
                  НДС <span className="font-normal text-ink-3">— если вы плательщик НДС</span>
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <Input className="h-11" inputMode="numeric" maxLength={5} placeholder="Серия" aria-label="Серия свидетельства НДС" value={form.vatSeries} onChange={set("vatSeries")} invalid={!!errors.vatSeries} />
                  <Input className="h-11" inputMode="numeric" maxLength={7} placeholder="Номер" aria-label="Номер свидетельства НДС" value={form.vatNumber} onChange={set("vatNumber")} invalid={!!errors.vatNumber} />
                  <Input className="h-11" inputMode="decimal" placeholder="Ставка %" aria-label="Ставка НДС, %" value={form.vatRate} onChange={set("vatRate")} invalid={!!errors.vatRate} />
                </div>
                {(errors.vatSeries || errors.vatNumber || errors.vatRate) && <p className="mt-1.5 text-sm text-bad">{errors.vatSeries ?? errors.vatNumber ?? errors.vatRate}</p>}
              </div>

              {/* ловушка для ботов, человек это поле не видит */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label>
                  Сайт
                  <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
                </label>
              </div>

              <Recaptcha ref={captchaRef} action="register" error={errors.captchaToken} />

              {errors._ && (
                <p role="alert" className="text-base text-bad">
                  {errors._}
                </p>
              )}
              <Button type="submit" variant="primary" size="lg" block disabled={busy}>
                {busy ? "Отправляем код…" : "Зарегистрироваться"}
              </Button>
              <p className="text-sm text-ink-3">
                Нажимая кнопку, вы принимаете{" "}
                <Link href="/terms" target="_blank" className="underline underline-offset-2 hover:text-ink">
                  Пользовательское соглашение
                </Link>{" "}
                и даёте согласие на обработку персональных данных по{" "}
                <Link href="/privacy" target="_blank" className="underline underline-offset-2 hover:text-ink">
                  Политике конфиденциальности
                </Link>
                .
              </p>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
