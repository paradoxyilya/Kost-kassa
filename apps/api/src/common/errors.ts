import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ThrottlerException } from "@nestjs/throttler";
import type { Response } from "express";
import { ZodError } from "zod";

/** Ошибка с кодом для клиента и текстом для человека. */
export class AppError extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly extra?: Record<string, unknown>,
  ) {
    super({ code, message, ...extra }, status);
  }
}

export const notFound = (what = "Запись") => new AppError("not_found", `${what} не найдена или у вас нет к ней доступа`, HttpStatus.NOT_FOUND);
export const forbidden = (message = "Для этого действия не хватает прав. Обратитесь к владельцу компании.") => new AppError("forbidden", message, HttpStatus.FORBIDDEN);
export const unauthorized = (message = "Сессия закончилась. Войдите заново.") => new AppError("unauthorized", message, HttpStatus.UNAUTHORIZED);

function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

/** Единый формат ответа об ошибке: { code, message, fields? }. Внутренности наружу не уходят. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof AppError) {
      return res.status(exception.getStatus()).json(exception.getResponse());
    }
    const zod = exception instanceof ZodError ? exception : ((exception as { getZodError?: () => unknown })?.getZodError?.() as ZodError | undefined);
    if (zod instanceof ZodError) {
      return res.status(400).json({ code: "validation", message: "Проверьте заполнение полей", fields: zodFields(zod) });
    }
    if (exception instanceof ThrottlerException) {
      return res.status(429).json({ code: "rate_limited", message: "Слишком много запросов. Подождите минуту и попробуйте снова." });
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2002") return res.status(409).json({ code: "conflict", message: "Такая запись уже существует" });
      if (exception.code === "P2025") return res.status(404).json({ code: "not_found", message: "Запись не найдена или у вас нет к ней доступа" });
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const message = status === 404 ? "Такого адреса нет" : status === 401 ? "Сессия закончилась. Войдите заново." : status === 413 ? "Слишком большой запрос" : "Запрос не выполнен";
      return res.status(status).json({ code: status === 404 ? "not_found" : status === 401 ? "unauthorized" : "bad_request", message });
    }
    // Ошибки разбора тела запроса (body-parser): слишком большой или битый JSON — это ошибка клиента, не 500.
    const status = (exception as { status?: number; statusCode?: number })?.status ?? (exception as { statusCode?: number })?.statusCode;
    if (typeof status === "number" && status >= 400 && status < 500 && (exception as { expose?: boolean }).expose) {
      if (status === 413) return res.status(413).json({ code: "payload_too_large", message: "Слишком большой запрос" });
      return res.status(status).json({ code: "bad_request", message: "Не получилось прочитать запрос. Проверьте формат данных." });
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    return res.status(500).json({ code: "internal", message: "Что-то пошло не так на нашей стороне. Попробуйте ещё раз через минуту." });
  }
}
