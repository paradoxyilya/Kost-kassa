"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { requestCodeSchema } from "@kassa/shared";
import { Button, Field, Input } from "@kassa/ui";
import { AuthFrame } from "@/components/auth-frame";
import { api, ApiError, type LoginResult } from "@/lib/api";
import { useSession } from "@/lib/session";

type Step = "email" | "code" | "totp";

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
  const codeRef = useRef<HTMLInputElement>(null);

  // Уже вошедшего пользователя сразу ведём в кабинет.
  useEffect(() => {
    if (session.status === "ready" && session.me) router.replace(session.me.organization ? "/dashboard" : "/welcome");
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

  async function sendCode() {
    const parsed = requestCodeSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    setError("");
    try {
      const res = await api<{ resendInSec: number }>("/auth/request-code", { body: { email: parsed.data.email } });
      setEmail(parsed.data.email);
      setResendIn(res.resendInSec);
      setCode("");
      setStep("code");
    } catch (e) {
      // Код уже отправлен недавно — просто показываем шаг ввода.
      if (e instanceof ApiError && e.code === "code_too_soon") {
        setEmail(parsed.data.email);
        setResendIn(Number(e.extra.resendInSec) || 60);
        setStep("code");
      } else fail(e);
    } finally {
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
    router.replace(result.me.organization ? "/dashboard" : "/welcome");
  }

  async function submitCode(value: string) {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      finish(await api<LoginResult>(step === "totp" ? "/auth/two-factor" : "/auth/verify-code", { body: step === "totp" ? { challengeToken: challenge, code: value } : { email, code: value } }));
    } catch (e) {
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

  if (step === "email") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendCode();
        }}
        noValidate
      >
        <h1 className="text-xl font-semibold tracking-tight text-ink">Вход в Kassa</h1>
        <p className="mt-2 text-base text-ink-2">Введите почту — пришлём код. Если аккаунта ещё нет, он создастся сам.</p>
        <Field label="Почта" error={error || undefined} className="mt-8">
          <Input type="email" inputMode="email" autoComplete="email" autoFocus placeholder="you@company.kz" className="h-12 text-md" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!error} />
        </Field>
        <Button type="submit" variant="primary" size="lg" block disabled={busy} className="mt-4">
          {busy ? "Отправляем…" : "Получить код"}
        </Button>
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
        <Button variant="ghost" block disabled={resendIn > 0 || busy} onClick={() => void sendCode()} className="mt-4">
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
