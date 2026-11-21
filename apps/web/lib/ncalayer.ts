// клиент NCALayer - программа НУЦ РК на компьютере пользователя, слушает wss://127.0.0.1:13579.
// подписывает ЭЦП прямо там, ключ и пароль в браузер и на наш сервер не попадают

const URL_ = "wss://127.0.0.1:13579/";

export class NcaError extends Error {
  constructor(
    message: string,
    readonly kind: "not_running" | "cancelled" | "failed",
  ) {
    super(message);
  }
}

// одно сообщение - один ответ. NCALayer при подключении может сначала прислать свою версию, её пропускаем
function call<T>(payload: object): Promise<T> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(URL_);
    } catch {
      return reject(new NcaError("NCALayer не запущен", "not_running"));
    }
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      fn();
      ws.close();
    };
    ws.onopen = () => ws.send(JSON.stringify(payload));
    ws.onerror = () => finish(() => reject(new NcaError("NCALayer не запущен", "not_running")));
    ws.onclose = () => finish(() => reject(new NcaError("NCALayer закрыл соединение", "failed")));
    ws.onmessage = (e) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if ((msg.result as { version?: string } | undefined)?.version && !("status" in msg) && !("code" in msg)) return;
      finish(() => {
        // новый модуль basics: { status, body: { result } } / старый commonUtils: { code: "200", responseObject }
        if (msg.status === true) return resolve((msg.body as { result: T }).result);
        if (msg.code === "200") return resolve(msg.responseObject as T);
        const text = String(msg.message ?? (msg.body as { message?: string } | undefined)?.message ?? "Ошибка NCALayer");
        reject(new NcaError(text, /cancel|отмен/i.test(text) || msg.code === "500" && /action\.canceled/i.test(text) ? "cancelled" : "failed"));
      });
    };
  });
}

// подписать xml (XMLDSig) - так подписывается тикет входа в ИС ЭСФ
export async function signXml(xml: string): Promise<string> {
  const r = await call<string | string[]>({
    module: "kz.gov.pki.knca.basics",
    method: "sign",
    args: { allowedStorages: null, format: "xml", data: xml, signingParams: {}, signerParams: { extKeyUsageOids: [], chain: [] }, locale: "ru" },
  });
  return Array.isArray(r) ? r[0]! : r;
}

// сертификат выбранного ключа (pem) - ИС ЭСФ проверяет по нему подпись счёта-фактуры
export async function keyCertificate(): Promise<string> {
  const r = await call<{ pem: string }>({ module: "kz.gov.pki.knca.commonUtils", method: "getKeyInfo", args: ["PKCS12"] });
  return r.pem;
}

// «сырая» подпись данных (base64) - этим подписывается тело ЭСФ
export function signPlain(base64: string): Promise<string> {
  return call<string>({ module: "kz.gov.pki.knca.commonUtils", method: "signPlainData", args: ["PKCS12", "SIGNATURE", base64] });
}
