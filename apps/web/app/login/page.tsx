"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { requestCodeSchema, resetPasswordSchema } from "@kassa/shared";
import { Button, cn, Field, Input, Segmented } from "@kassa/ui";
import { AuthFrame } from "@/components/auth-frame";
import { Recaptcha, type RecaptchaHandle } from "@/components/recaptcha";
import { api, ApiError, type LoginResult } from "@/lib/api";
import { useSession } from "@/lib/session";

type Step = "email" | "code" | "totp" | "forgot";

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

// забыли пароль: почта -> код -> новый пароль два раза. после смены
// все старые сессии закрываются, а юзер сразу входит (если есть 2FA - через неё)
function ResetPassword({ initialEmail, onBack, onDone }: { initialEmail: string; onBack: () => void; onDone: (r: LoginResult) => void }) {
  const [stage, setStage] = useState<"email" | "new">("email");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string; repeat?: string; _?: string }>({});
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const captchaRef = useRef<RecaptchaHandle>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function send() {
    const parsed = requestCodeSchema.safeParse({ email });
    if (!parsed.success) return setErrors({ email: parsed.error.issues[0]!.message });
    setBusy(true);
    setErrors({});
    const captchaToken = (await captchaRef.current?.getToken()) ?? "";
    if (!captchaToken) {
      setBusy(false);
      return setErrors({ _: "Подтвердите, что вы не робот: отметьте галочку или обновите страницу." });
    }
    try {
      const res = await api<{ resendInSec: number }>("/auth/password/forgot", { body: { email: parsed.data.email, captchaToken } });
      setEmail(parsed.data.email);
      setResendIn(res.resendInSec);
      setStage("new");
    } catch (e) {
      if (e instanceof ApiError && e.code === "code_too_soon") {
        setEmail(parsed.data.email);
        setResendIn(Number(e.extra.resendInSec) || 60);
        setStage("new");
      } else setErrors({ _: e instanceof ApiError ? (e.fields.email ?? e.message) : "Что-то пошло не так. Попробуйте ещё раз." });
    } finally {
      captchaRef.current?.reset();
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = resetPasswordSchema.safeParse({ email, code, password });
    const next: typeof errors = {};
    if (!parsed.success) for (const i of parsed.error.issues) next[String(i.path[0]) as keyof typeof errors] ??= i.message;
    if (password !== repeat) next.repeat = "Пароли не совпадают";
    if (Object.keys(next).length || !parsed.success) return setErrors(next);
    setBusy(true);
    setErrors({});
    try {
      onDone(await api<LoginResult>("/auth/password/reset", { body: parsed.data }));
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields.password ? { password: err.fields.password } : { code: err.message });
      else setErrors({ _: "Что-то пошло не так. Попробуйте ещё раз." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={stage === "new" ? () => setStage("email") : onBack} className="-ml-1 mb-6 flex items-center gap-2 text-base text-ink-2 transition-colors duration-150 hover:text-ink">
        <ArrowLeft size={16} />
        {stage === "new" ? "Другая почта" : "Ко входу"}
      </button>
      <h1 className="text-xl font-semibold tracking-tight text-ink">{stage === "email" ? "Восстановление пароля" : "Новый пароль"}</h1>

      {stage === "email" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          noValidate
        >
          <p className="mt-2 text-base text-ink-2">Укажите почту, с которой регистрировались, — пришлём код для смены пароля.</p>
          <Field label="Почта" error={errors.email} className="mt-8">
            <Input type="email" inputMode="email" autoComplete="email" autoFocus placeholder="you@company.kz" className="h-12 text-md" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!errors.email} />
          </Field>
          <div className="mt-4">
            <Recaptcha ref={captchaRef} action="reset" />
          </div>
          {errors._ && (
            <p role="alert" className="mt-3 text-sm text-bad">
              {errors._}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" block disabled={busy} className="mt-4">
            {busy ? "Отправляем…" : "Получить код"}
          </Button>
        </form>
      ) : (
        <form onSubmit={save} noValidate>
          <p className="mt-2 text-base text-ink-2">
            Если <span className="font-medium text-ink">{email}</span> зарегистрирована в Kassa, на неё пришёл код из шести цифр. Загляните и в «Спам».
          </p>
          <Field label="Код из письма" error={errors.code} className="mt-8">
            <Input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              className="code h-12 text-center !text-lg tracking-[0.4em]"
              value={code}
              invalid={!!errors.code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                setErrors((er) => ({ ...er, code: undefined }));
              }}
            />
          </Field>
          <Field label="Новый пароль" error={errors.password} className="mt-4">
            <div className="relative">
              <Input
                type={show ? "text" : "password"}
                autoComplete="new-password"
                className="h-12 pr-11 text-md"
                value={password}
                invalid={!!errors.password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((er) => ({ ...er, password: undefined }));
                }}
              />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Скрыть пароль" : "Показать пароль"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-3 hover:text-ink">
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <PasswordHints value={password} />
          </Field>
          <Field label="Повторите новый пароль" error={errors.repeat} className="mt-4">
            <Input
              type={show ? "text" : "password"}
              autoComplete="new-password"
              className="h-12 text-md"
              value={repeat}
              invalid={!!errors.repeat}
              onChange={(e) => {
                setRepeat(e.target.value);
                setErrors((er) => ({ ...er, repeat: undefined }));
              }}
            />
          </Field>
          {errors._ && (
            <p role="alert" className="mt-3 text-sm text-bad">
              {errors._}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" block disabled={busy} className="mt-6">
            {busy ? "Сохраняем…" : "Сменить пароль и войти"}
          </Button>
          <Button variant="ghost" block disabled={resendIn > 0 || busy} onClick={() => setStage("email")} className="mt-2">
            {resendIn > 0 ? `Отправить код снова через ${resendIn} сек` : "Отправить код снова"}
          </Button>
          <p className="mt-4 text-sm text-ink-3">После смены пароля мы выйдем из аккаунта на всех остальных устройствах.</p>
        </form>
      )}
    </div>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [mode, setMode] = useState<"code" | "password">("code");
  const [password, setPassword] = useState("");
  // код верный, но аккаунта на эту почту нет. держим код, создаём аккаунт только если человек сам нажал
  const [noAccountCode, setNoAccountCode] = useState("");
  const captchaRef = useRef<RecaptchaHandle>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // если уже вошёл - сразу в кабинет
  useEffect(() => {
    if (session.status === "ready" && session.me) router.replace(session.me.organization ? "/dashboard" : session.me.user.platformRole === "SUPERADMIN" ? "/admin" : "/welcome");
  }, [session.status, session.me, router]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (step !== "email") codeRef.current?.focus();
  }, [step]);

  const fail = (e: unknown) => setError(e instanceof ApiError ? (e.fields.email ?? e.fields.code ?? e.message) : "Что-то пошло не так. Попробуйте ещё раз.");

  async function passwordLogin() {
    const parsed = requestCodeSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    if (!password) return setError("Введите пароль");
    const captcha = (await captchaRef.current?.getToken()) ?? "";
    if (!captcha) return setError("Подтвердите, что вы не робот: отметьте галочку или обновите страницу. Так мы защищаем вход от перебора.");
    setBusy(true);
    setError("");
    try {
      finish(await api<LoginResult>("/auth/password", { body: { email: parsed.data.email, password, captchaToken: captcha } }));
    } catch (e) {
      fail(e);
      setPassword("");
    } finally {
      // токен капчи одноразовый: следующая попытка требует новую галочку
      captchaRef.current?.reset();
      setBusy(false);
    }
  }

  async function sendCode() {
    const parsed = requestCodeSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    setError("");
    setNoAccountCode("");
    const captcha = (await captchaRef.current?.getToken()) ?? "";
    if (!captcha) {
      setBusy(false);
      return setError("Подтвердите, что вы не робот: отметьте галочку или обновите страницу. Так мы защищаем почту от спама.");
    }
    try {
      const res = await api<{ resendInSec: number }>("/auth/request-code", { body: { email: parsed.data.email, captchaToken: captcha } });
      setEmail(parsed.data.email);
      setResendIn(res.resendInSec);
      setCode("");
      setStep("code");
    } catch (e) {
      // код уже недавно отправляли, просто показываем ввод
      if (e instanceof ApiError && e.code === "code_too_soon") {
        setEmail(parsed.data.email);
        setResendIn(Number(e.extra.resendInSec) || 60);
        setStep("code");
      } else fail(e);
    } finally {
      // токен капчи одноразовый, для следующей отправки нужна новая галочка
      captchaRef.current?.reset();
      setBusy(false);
    }
  }

  function finish(result: LoginResult) {
    if (result.twoFactorRequired) {
      setChallenge(result.challengeToken);
      setCode("");
      setError("");
      setStep("totp");
      return;
    }
    session.accept(result.accessToken, result.me);
    router.replace(result.me.organization ? "/dashboard" : result.me.user.platformRole === "SUPERADMIN" ? "/admin" : "/welcome");
  }

  const resendCode = () => {
    // повторная отправка это тоже письмо, так что опять через капчу
    setStep("email");
    setMode("code");
    setError("");
  };

  async function submitCode(value: string, createAccount = false) {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      finish(await api<LoginResult>(step === "totp" ? "/auth/two-factor" : "/auth/verify-code", { body: step === "totp" ? { challengeToken: challenge, code: value } : { email, code: value, createAccount } }));
      setNoAccountCode("");
    } catch (e) {
      // опечатался в почте - не создаём молча пустой аккаунт, а спрашиваем
      if (e instanceof ApiError && e.code === "account_not_found") {
        setNoAccountCode(value);
        return;
      }
      fail(e);
      setCode("");
      codeRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  const onCode = (raw: string) => {
    const value = raw.replace(/\D/g, "").slice(0, 6);
    setCode(value);
    if (value.length === 6) void submitCode(value);
  };

  if (step === "forgot") {
    return (
      <ResetPassword
        initialEmail={email}
        onBack={() => {
          setStep("email");
          setMode("password");
          setError("");
        }}
        onDone={finish}
      />
    );
  }

  if (step === "code" && noAccountCode) {
    const back = () => {
      setNoAccountCode("");
      setCode("");
      setError("");
      setStep("email");
    };
    return (
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">Аккаунт не найден</h1>
        <p className="mt-2 text-base text-ink-2">
          На адрес <span className="font-medium text-ink">{email}</span> ещё нет аккаунта в Kassa. Проверьте, нет ли в адресе опечатки.
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-bad">
            {error}
          </p>
        )}
        <Button variant="primary" size="lg" block className="mt-6" onClick={back} disabled={busy}>
          Исправить адрес
        </Button>
        <Button variant="ghost" block className="mt-3" onClick={() => void submitCode(noAccountCode, true)} disabled={busy}>
          {busy ? "Создаём…" : `Создать новый аккаунт на ${email}`}
        </Button>
        <p className="mt-3 text-sm text-ink-3">
          Создавая аккаунт, вы принимаете{" "}
          <a href="/terms" target="_blank" className="underline underline-offset-2 hover:text-ink">
            Пользовательское соглашение
          </a>{" "}
          и{" "}
          <a href="/privacy" target="_blank" className="underline underline-offset-2 hover:text-ink">
            Политику конфиденциальности
          </a>
          .
        </p>
      </div>
    );
  }

  if (step === "email") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void (mode === "code" ? sendCode() : passwordLogin());
        }}
        noValidate
      >
        <h1 className="text-xl font-semibold tracking-tight text-ink">Вход в Kassa</h1>
        <p className="mt-2 text-base text-ink-2">{mode === "code" ? "Введите почту — пришлём код из шести цифр." : "Войдите по почте и паролю, указанным при регистрации."}</p>
        <Segmented
          block
          className="mt-6"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError("");
          }}
          options={[
            { value: "code", label: "Код на почту" },
            { value: "password", label: "Пароль" },
          ]}
        />
        <Field label="Почта" className="mt-6">
          <Input type="email" inputMode="email" autoComplete="email" autoFocus placeholder="you@company.kz" className="h-12 text-md" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!error} />
        </Field>
        {mode === "password" ? (
          <div className="mt-4">
            <div className="mb-1.5 flex items-baseline justify-between">
              <label htmlFor="login-password" className="text-sm font-medium text-ink">
                Пароль
              </label>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStep("forgot");
                }}
                className="text-sm font-medium text-accent-ink underline-offset-4 hover:underline"
              >
                Забыли пароль?
              </button>
            </div>
            <Input id="login-password" type="password" autoComplete="current-password" className="h-12 text-md" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!error} />
          </div>
        ) : null}
        <div className="mt-4">
          <Recaptcha ref={captchaRef} action="login" />
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-bad">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" block disabled={busy} className="mt-4">
          {busy ? (mode === "code" ? "Отправляем…" : "Входим…") : mode === "code" ? "Получить код" : "Войти"}
        </Button>
        <p className="mt-6 text-center text-base text-ink-2">
          Нет аккаунта?{" "}
          <Link href="/register" className="font-medium text-accent-ink underline-offset-4 hover:underline">
            Зарегистрировать компанию
          </Link>
        </p>
      </form>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setStep("email");
          setError("");
        }}
        className="-ml-1 mb-6 flex items-center gap-2 text-base text-ink-2 transition-colors duration-150 hover:text-ink"
      >
        <ArrowLeft size={16} />
        Другая почта
      </button>
      <h1 className="text-xl font-semibold tracking-tight text-ink">{step === "totp" ? "Код из приложения" : "Введите код"}</h1>
      <p className="mt-2 text-base text-ink-2">
        {step === "totp" ? (
          "Откройте приложение-аутентификатор и введите шесть цифр для Kassa."
        ) : (
          <>
            Отправили шесть цифр на <span className="font-medium text-ink">{email}</span>. Если письма нет — загляните в «Спам».
          </>
        )}
      </p>
      <Field label="Код" error={error || undefined} className="mt-8">
        <Input
          ref={codeRef}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          aria-label="Шесть цифр кода"
          className="code h-14 text-center !text-xl tracking-[0.4em]"
          value={code}
          onChange={(e) => onCode(e.target.value)}
          invalid={!!error}
          disabled={busy}
        />
      </Field>
      {step === "code" && process.env.NEXT_PUBLIC_DEV_MAILBOX === "true" && (
        <p className="mt-4 border-l-2 border-line-strong py-1 pl-4 text-sm text-ink-2">
          Демо-режим: письма не уходят наружу.{" "}
          <a href="/dev/mail" target="_blank" className="font-medium text-accent-ink underline-offset-4 hover:underline">
            Открыть тестовый ящик
          </a>
        </p>
      )}
      {step === "code" && (
        <Button variant="ghost" block disabled={resendIn > 0 || busy} onClick={resendCode} className="mt-4">
          {resendIn > 0 ? `Отправить снова через ${resendIn} сек` : "Отправить код снова"}
        </Button>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthFrame>
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
