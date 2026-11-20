import { ConsoleLogger } from "@nestjs/common";

export interface LogEntry {
  at: string;
  level: "error" | "warn";
  context: string;
  message: string;
}

const MAX = 500;

// логгер: пишет в консоль и держит в памяти последние 500 warn/error,
// их видно в админке "Журнал -> Сервер". для нормального прода надо слать в loki/elk, потом сделаю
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
