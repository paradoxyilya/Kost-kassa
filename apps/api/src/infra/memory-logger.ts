import { ConsoleLogger } from "@nestjs/common";

export interface LogEntry {
  at: string;
  level: "error" | "warn";
  context: string;
  message: string;
}

const MAX = 500;

/**
 * Логгер Nest, который кроме вывода в консоль хранит последние 500 предупреждений и ошибок в памяти —
 * их показывает раздел «Журнал → Сервер» админ-панели. Для нескольких экземпляров API и долгого
 * хранения логи нужно отправлять во внешнюю систему (Loki, ELK) — это этап деплоя.
 */
export class MemoryLogger extends ConsoleLogger {
  static readonly entries: LogEntry[] = [];

  private push(level: LogEntry["level"], message: unknown, rest: unknown[]) {
    const context = typeof rest[rest.length - 1] === "string" ? (rest[rest.length - 1] as string) : (this.context ?? "");
    const text = message instanceof Error ? (message.stack ?? message.message) : typeof message === "string" ? message : JSON.stringify(message);
    MemoryLogger.entries.unshift({ at: new Date().toISOString(), level, context, message: text.slice(0, 4000) });
    if (MemoryLogger.entries.length > MAX) MemoryLogger.entries.length = MAX;
  }

  override error(message: unknown, ...rest: unknown[]) {
    this.push("error", message, rest);
    super.error(message, ...(rest as []));
  }

  override warn(message: unknown, ...rest: unknown[]) {
    this.push("warn", message, rest);
    super.warn(message, ...(rest as []));
  }
}
