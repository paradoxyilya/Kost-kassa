import { Injectable } from "@nestjs/common";
import { DEFAULT_SYSTEM_SETTINGS, systemSettingsSchema, type SystemSettings } from "@kassa/shared";
import { PrismaService } from "./prisma.service";

const KEY = "system";
const TTL = 10_000;

// настройки платформы, меняются в админке без перезапуска.
// одна запись SystemSetting, кэш 10 сек, при сохранении сбрасываю. чего нет - дополняю дефолтами
@Injectable()
export class SettingsService {
  private cache?: { at: number; value: SystemSettings };

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<SystemSettings> {
    if (this.cache && Date.now() - this.cache.at < TTL) return this.cache.value;
    const row = await this.prisma.systemSetting.findUnique({ where: { key: KEY } });
    const stored = ((row?.value as Record<string, any> | null) ?? {}) as Record<string, any>;
    // блок помощника дополняю отдельно, раньше там был только Claude
    const assistant = stored.assistant ? { ...DEFAULT_SYSTEM_SETTINGS.assistant, ...(stored.assistant.provider ? {} : { provider: "anthropic" }), ...stored.assistant } : DEFAULT_SYSTEM_SETTINGS.assistant;
    const merged = { ...DEFAULT_SYSTEM_SETTINGS, ...stored, assistant };
    const parsed = systemSettingsSchema.safeParse(merged);
    const value = parsed.success ? parsed.data : DEFAULT_SYSTEM_SETTINGS;
    this.cache = { at: Date.now(), value };
    return value;
  }

  async save(value: SystemSettings, updatedById: string): Promise<SystemSettings> {
    await this.prisma.systemSetting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedById }, update: { value, updatedById } });
    this.cache = { at: Date.now(), value };
    return value;
  }
}
