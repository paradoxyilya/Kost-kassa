"use client";

import { Moon, Sun } from "lucide-react";
import { IconButton } from "@kassa/ui";
import { useI18n } from "@/lib/i18n";

export function ThemeToggle({ className }: { className?: string }) {
  const { t } = useI18n();
  const toggle = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("kassa-theme", next);
    } catch {}
  };
  return (
    <IconButton label={t("common.theme")} onClick={toggle} className={className}>
      <Sun size={18} className="hidden dark:block" />
      <Moon size={18} className="dark:hidden" />
    </IconButton>
  );
}
