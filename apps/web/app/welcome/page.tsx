"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { createOrganizationSchema } from "@kassa/shared";
import { Button, Field, Input, useToast } from "@kassa/ui";
import { AuthFrame } from "@/components/auth-frame";
import { api, ApiError, type Me } from "@/lib/api";
import { useSession } from "@/lib/session";

const schema = createOrganizationSchema.required({ fullName: true });
type Form = z.infer<typeof schema>;

export default function WelcomePage() {
  const router = useRouter();
  const session = useSession();
  const toast = useToast();
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { fullName: "", name: "" } });
  const { errors, isSubmitting } = formState;

  useEffect(() => {
    if (session.status === "guest") router.replace("/login");
    else if (session.status === "ready" && session.me?.organization) router.replace("/dashboard");
  }, [session.status, session.me, router]);

  const submit = handleSubmit(async (values) => {
    try {
      const res = await api<{ accessToken: string; me: Me }>("/organizations", { body: values });
      session.accept(res.accessToken, res.me);
      router.replace("/dashboard");
    } catch (e) {
      toast({ tone: "bad", title: "Не получилось создать компанию", description: e instanceof ApiError ? e.message : undefined });
    }
  });

  return (
    <AuthFrame>
      <form onSubmit={submit} noValidate>
        <h1 className="text-xl font-semibold tracking-tight text-ink">Последний шаг</h1>
        <p className="mt-2 text-base text-ink-2">Как к вам обращаться и как называется ваш бизнес. Реквизиты заполните позже в настройках.</p>
        <div className="mt-8 flex flex-col gap-5">
          <Field label="Ваше имя" error={errors.fullName?.message}>
            <Input autoFocus autoComplete="name" placeholder="Мадина Ахметова" className="h-12 text-md" invalid={!!errors.fullName} {...register("fullName")} />
          </Field>
          <Field label="Название компании" hint="Так она будет называться в чеках и документах" error={errors.name?.message}>
            <Input autoComplete="organization" placeholder="Магазин «Достык»" className="h-12 text-md" invalid={!!errors.name} {...register("name")} />
          </Field>
        </div>
        <Button type="submit" variant="primary" size="lg" block disabled={isSubmitting} className="mt-6">
          {isSubmitting ? "Создаём…" : "Создать компанию"}
        </Button>
        <button type="button" onClick={() => void session.logout()} className="mt-4 w-full text-center text-sm text-ink-3 transition-colors duration-150 hover:text-ink">
          Выйти из {session.me?.user.email}
        </button>
      </form>
    </AuthFrame>
  );
}
