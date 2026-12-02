"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";
import { Modal } from "./modal";
import { uiText } from "./locale";

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  // красная кнопка: удаление, отзыв ключа и прочее, что не вернуть
  danger?: boolean;
}

type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>;

// без провайдера падаем обратно на системный confirm, чтобы ничего не сломалось
const ConfirmContext = createContext<ConfirmFn>(async (o) => window.confirm(o.title));

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext);
}

// одно окно подтверждения на всё приложение вместо window.confirm
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback<ConfirmFn>((o) => {
    // если прошлый вопрос ещё висит - считаем его отменённым
    resolver.current?.(false);
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpts(null);
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Modal
        open={!!opts}
        onClose={() => finish(false)}
        size="sm"
        title={opts?.title ?? ""}
        footer={
          <>
            <Button onClick={() => finish(false)}>{opts?.cancelLabel ?? uiText("cancel")}</Button>
            <Button variant={opts?.danger ? "danger" : "primary"} autoFocus onClick={() => finish(true)}>
              {opts?.confirmLabel ?? (opts?.danger ? uiText("delete") : uiText("ok"))}
            </Button>
          </>
        }
      >
        {opts?.description ? <div className="text-base text-ink-2">{opts.description}</div> : <div className="text-base text-ink-2">{uiText("sure")}</div>}
      </Modal>
    </ConfirmContext.Provider>
  );
}
