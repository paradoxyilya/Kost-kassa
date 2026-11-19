import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { env } from "../../config/env";
import { AppError } from "../../common/errors";

export interface CatalogItem {
  name: string;
  nameKk: string | null;
  gtin: string | null;
  ntin: string | null;
  unit: string | null;
  source: "nct.gov.kz" | "nationalcatalog.kz";
}

interface NctRow {
  name_ru?: string | null;
  name_kk?: string | null;
  gtin?: string | null;
  ntin_code?: string | null;
  measure?: { name?: string | null } | null;
  ntin_isdeactivated?: boolean;
}

const TTL = 3_600_000;

/**
 * Национальный каталог товаров РК (НКТ).
 *  • По умолчанию — открытый поиск nct.gov.kz (тот же, что используют ОФД), ключ не нужен.
 *  • Если задан NATIONAL_CATALOG_API_KEY — сначала портал nationalcatalog.kz (заголовок X-API-KEY).
 * Ответы кэшируются на час: штрихкод на кассе сканируют много раз, а каталог меняется редко.
 */
@Injectable()
export class CatalogService {
  private readonly logger = new Logger("NationalCatalog");
  private readonly cache = new Map<string, { at: number; items: CatalogItem[] }>();

  private async get(url: string, headers: Record<string, string> = {}): Promise<unknown> {
    const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Kassa/0.3", ...headers }, signal: AbortSignal.timeout(8000), redirect: "error" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  private mapNct(rows: NctRow[]): CatalogItem[] {
    const seen = new Set<string>();
    return rows
      .filter((r) => !r.ntin_isdeactivated && (r.name_ru || r.name_kk))
      .map((r) => ({ name: (r.name_ru || r.name_kk)!.trim(), nameKk: r.name_kk ?? null, gtin: r.gtin ?? null, ntin: r.ntin_code ?? null, unit: r.measure?.name ?? null, source: "nct.gov.kz" as const }))
      .filter((i) => (seen.has(i.name.toLowerCase()) ? false : (seen.add(i.name.toLowerCase()), true)));
  }

  private async cached(key: string, load: () => Promise<CatalogItem[]>): Promise<CatalogItem[]> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.items;
    try {
      const items = await load();
      if (this.cache.size > 5000) this.cache.clear();
      this.cache.set(key, { at: Date.now(), items });
      return items;
    } catch (e) {
      this.logger.warn(`Нацкаталог недоступен (${key}): ${e instanceof Error ? e.message : e}`);
      throw new AppError("catalog_unavailable", "Национальный каталог сейчас не отвечает. Заполните карточку вручную или попробуйте позже.", HttpStatus.BAD_GATEWAY);
    }
  }

  /** Поиск по штрихкоду (GTIN). Код уже проверен схемой: только 8–14 цифр — в URL не попадёт ничего лишнего. */
  byBarcode(gtin: string): Promise<CatalogItem[]> {
    return this.cached(`gtin:${gtin}`, async () => {
      const key = env().NATIONAL_CATALOG_API_KEY;
      if (key) {
        try {
          const card = (await this.get(`https://nationalcatalog.kz/gwp/portal/api/v1/products/${encodeURIComponent(gtin)}`, { "X-API-KEY": key })) as Record<string, any> | null;
          const name = card?.name_ru ?? card?.nameRu ?? card?.name;
          if (card && typeof name === "string") {
            return [{ name, nameKk: card.name_kk ?? card.nameKk ?? null, gtin, ntin: card.ntin ?? card.ntin_code ?? null, unit: null, source: "nationalcatalog.kz" }];
          }
        } catch (e) {
          this.logger.warn(`Портал nationalcatalog.kz: ${e instanceof Error ? e.message : e}; пробуем открытый поиск`);
        }
      }
      const data = await this.get(`${env().NATIONAL_CATALOG_URL}/api/integration/ofd/search_ofd/?tin=${encodeURIComponent(gtin)}`);
      const rows = (Array.isArray(data) ? data : ((data as { result?: NctRow[] } | null)?.result ?? [])) as NctRow[];
      return this.mapNct(rows.filter((r) => r.gtin === gtin || r.ntin_code === gtin));
    });
  }

  /** Поиск по названию — первые 10 карточек. */
  byName(q: string): Promise<CatalogItem[]> {
    const query = q.trim().slice(0, 100);
    if (query.length < 3) return Promise.resolve([]);
    return this.cached(`q:${query.toLowerCase()}`, async () => {
      const data = (await this.get(`${env().NATIONAL_CATALOG_URL}/api/integration/ofd/search_ofd/?q=${encodeURIComponent(query)}&limit=10`)) as { result?: NctRow[] } | null;
      return this.mapNct(data?.result ?? []);
    });
  }
}
