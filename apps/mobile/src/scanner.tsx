import { useEffect, useRef, useState } from "react";
import { Linking, Modal, Platform, Pressable, Vibration, View } from "react-native";
import { usePrefs } from "./prefs";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMsg } from "./messages";
import { Btn, Empty, Ionicons, Screen, Txt } from "./ui";
import { acceptScan } from "./scanner-logic";

/**
 * Сканер на весь экран. Сканирует подряд: каждый принятый код передаётся в onScan,
 * который возвращает подпись («Молоко 1 л» или текст ошибки) для строки под рамкой.
 */
export function Scanner({ open, onClose, onScan }: { open: boolean; onClose: () => void; onScan: (code: string) => { ok: boolean; text: string } }) {
  const [permission, request] = useCameraPermissions();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string; n: number } | null>(null);
  const last = useRef<{ code: string; at: number } | null>(null);
  const insets = useSafeAreaInsets();
  const m = useMsg();
  const { prefs } = usePrefs();
  useEffect(() => {
    if (!open) {
      last.current = null;
      setFeedback(null);
    }
  }, [open]);
  return (
    // statusBarTranslucent + navigationBarTranslucent: на Android (edge-to-edge) окно без них
    // меняет отступы системных панелей, и после закрытия сканера касания на кассе «съезжали»
    // (нажатие по товару попадало в кнопку смены).
    <Modal visible={open} onRequestClose={onClose} animationType="slide" statusBarTranslucent navigationBarTranslucent>
      {!permission?.granted ? (
        <Screen title={m("scan.title")} right={<Btn title={m("scan.done")} kind="ghost" onPress={onClose} />}>
          <Empty
            icon="camera-outline"
            title={m("scan.allow")}
            action={
              <View style={{ gap: 8, alignSelf: "stretch", marginTop: 12 }}>
                <Btn title={m("scan.allowBtn")} icon="camera" onPress={() => void request()} />
                {permission && !permission.canAskAgain && Platform.OS !== "web" && <Btn title={m("scan.settings")} kind="secondary" onPress={() => void Linking.openSettings()} />}
              </View>
            }
          />
        </Screen>
      ) : (
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          {open && (
            <CameraView
              style={{ flex: 1 }}
              barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "qr"] }}
              onBarcodeScanned={({ data }) => {
                const now = Date.now();
                if (!acceptScan(last.current, data, now)) return;
                last.current = { code: data, at: now };
                const r = onScan(data);
                // Кассир смотрит на товар, а не на экран: вибрация подтверждает скан.
                if (prefs.scanVibrate && Platform.OS !== "web") Vibration.vibrate(r.ok ? 40 : [0, 60, 80, 60]);
                setFeedback((f) => ({ ...r, n: (f?.n ?? 0) + 1 }));
              }}
            />
          )}
          {/* Рамка прицела и подсказки поверх камеры */}
          <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: "78%", aspectRatio: 1.6, borderRadius: 20, borderWidth: 3, borderColor: feedback ? (feedback.ok ? "#6db894" : "#e0806f") : "rgba(255,255,255,0.9)" }} />
            <Txt color="#fff" weight="600" center style={{ marginTop: 16, paddingHorizontal: 24 }}>
              {m("scan.hint")}
            </Txt>
          </View>
          <View style={{ position: "absolute", top: insets.top + 8, right: 16 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={m("common.close")} onPress={onClose} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="close" size={26} color="#fff" />
            </Pressable>
          </View>
          <View style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 16, gap: 10 }}>
            {feedback && (
              <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.72)" }}>
                <Ionicons name={feedback.ok ? "checkmark-circle" : "alert-circle"} size={24} color={feedback.ok ? "#6db894" : "#e0806f"} />
                <Txt color="#fff" weight="600" style={{ flex: 1 }} numberOfLines={2}>
                  {feedback.text}
                </Txt>
              </View>
            )}
            <Btn title={m("scan.done")} big onPress={onClose} />
          </View>
        </View>
      )}
    </Modal>
  );
}
