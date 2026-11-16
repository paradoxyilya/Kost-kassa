import { Injectable } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

@Injectable()
export class CryptoService {
  private readonly key = createHash("sha256").update(env().APP_SECRET + ":enc").digest();

  /** Хэш с секретом — для одноразовых кодов и токенов. */
  hmac(value: string): string {
    return createHmac("sha256", env().APP_SECRET).update(value).digest("hex");
  }

  safeEqual(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString("base64url");
  }

  otp(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, "0");
  }

  /** AES-256-GCM: секреты TOTP и ключи интеграций не лежат в базе открытым текстом. */
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
  }

  decrypt(payload: string): string {
    const [iv, tag, data] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  }
}
