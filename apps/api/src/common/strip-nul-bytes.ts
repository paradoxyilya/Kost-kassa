import type { NextFunction, Request, Response } from "express";

// Express отдаёт query уже разобранным, но нулевой байт внутри значения доезжает до Prisma целым,
// и Postgres ругается "invalid byte sequence": ?q=%00test давал 500 на /reference/oked.
// чистим значения на входе, включая вложенные объекты - структуру запроса не трогаем
const NUL = /\0/g;

function clean(value: unknown): unknown {
  if (typeof value === "string") return value.replace(NUL, "");
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      (value as Record<string, unknown>)[key] = clean((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

// query и params в express - геттеры, поэтому пишем через defineProperty
function assign(req: Request, key: "query" | "params"): void {
  const cleaned = clean(req[key]);
  Object.defineProperty(req, key, { value: cleaned, writable: true, enumerable: true, configurable: true });
}

export function stripNulBytes(req: Request, _res: Response, next: NextFunction): void {
  if (req.url.includes("%00") || req.url.includes("%2500")) {
    assign(req, "query");
    assign(req, "params");
  }
  next();
}
