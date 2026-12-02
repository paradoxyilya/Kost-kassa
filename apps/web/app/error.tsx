"use client";

import { ErrorScreen } from "@/components/status-screen";

// ловит падение любой страницы, чтобы вместо белого экрана была кнопка «попробовать снова»
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} />;
}
