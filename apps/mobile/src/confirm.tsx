import { useState } from "react";
import { View } from "react-native";
import { useSession } from "./session";
import { Btn, Notice, Sheet } from "./ui";

export interface Confirm {
  /** Что произойдёт — показывается перед кнопкой. */
  text: string;
  /** Надпись на красной кнопке. */
  action: string;
  run: () => Promise<void>;
}

/** Подтверждение необратимого действия: текст последствий, «Отмена» и красная кнопка. Ошибка — в onError. */
export function ConfirmSheet({ confirm, onClose, onError }: { confirm: Confirm | null; onClose: () => void; onError: (e: unknown) => void }) {
  const s = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={!!confirm}
      onClose={onClose}
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn title={s.t("common.cancel")} kind="secondary" style={{ flex: 1 }} onPress={onClose} />
          <Btn
            title={confirm?.action ?? ""}
            kind="danger"
            style={{ flex: 1 }}
            busy={busy}
            onPress={async () => {
              if (!confirm) return;
              setBusy(true);
              try {
                await confirm.run();
                onClose();
              } catch (e) {
                onClose();
                onError(e);
              } finally {
                setBusy(false);
              }
            }}
          />
        </View>
      }
    >
      <Notice tone="warn" icon="alert-circle">
        {confirm?.text ?? ""}
      </Notice>
    </Sheet>
  );
}
