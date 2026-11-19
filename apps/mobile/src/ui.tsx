/**
 * Дизайн мобильного приложения: светлый фон, белые карточки со скруглением, крупные суммы,
 * одна главная кнопка внизу экрана. Цвета — токены Kassa (packages/tokens/theme.css).
 */
import React from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text as NativeText,
  TextInput,
  View,
  useColorScheme,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from "./session";
import { usePrefs } from "./prefs";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

const light = {
  bg: "#f2f1ee",
  surface: "#ffffff",
  sunken: "#ebe9e4",
  line: "#e4e1da",
  lineStrong: "#cdc9bf",
  ink: "#1a1a18",
  ink2: "#55534d",
  ink3: "#8b887f",
  accent: "#1f5e4b",
  accentSoft: "#e3ede8",
  accentInk: "#1f5e4b",
  onAccent: "#ffffff",
  ok: "#2e6b50",
  okSoft: "#e2eee7",
  warn: "#8f6410",
  warnSoft: "#f5ebd3",
  bad: "#a33b2d",
  badSoft: "#f5e0db",
  overlay: "rgba(26,26,24,0.42)",
};
const dark: typeof light = {
  bg: "#131312",
  surface: "#1d1d1b",
  sunken: "#262624",
  line: "#2d2d29",
  lineStrong: "#44433d",
  ink: "#eceae4",
  ink2: "#a8a59c",
  ink3: "#77746c",
  accent: "#2b7860",
  accentSoft: "#1b2e27",
  accentInk: "#74c0a4",
  onAccent: "#ffffff",
  ok: "#6db894",
  okSoft: "#1b2c24",
  warn: "#d3a54a",
  warnSoft: "#30281a",
  bad: "#e0806f",
  badSoft: "#33201c",
  overlay: "rgba(0,0,0,0.62)",
};
export type Colors = typeof light;
/** Тёмная ли тема: выбор в настройках приложения или, по умолчанию, системная. */
export function useIsDark() {
  const system = useColorScheme();
  const { theme } = usePrefs().prefs;
  return theme === "system" ? system === "dark" : theme === "dark";
}
export function useColors(): Colors {
  return useIsDark() ? dark : light;
}

export const radius = { s: 10, m: 14, l: 20 };

/** Сумма в тиынах → «1 250 ₸» (копейки — только если есть). */
export const money = (amount: number) =>
  (amount / 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }).replace(/ /g, " ") + " ₸";
/** Количество: до трёх знаков, без лишних нулей. */
export const qty = (n: number) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: 3 }).replace(/ /g, " ");

// ───────────── Текст ─────────────

type TxtProps = TextProps & { muted?: boolean; faint?: boolean; size?: number; weight?: TextStyle["fontWeight"]; color?: string; center?: boolean };
export function Txt({ muted, faint, size = 16, weight, color, center, style, ...props }: TxtProps) {
  const c = useColors();
  return (
    <NativeText
      maxFontSizeMultiplier={1.6}
      {...props}
      style={[
        {
          color: color ?? (faint ? c.ink3 : muted ? c.ink2 : c.ink),
          fontSize: size,
          lineHeight: Math.round(size * 1.4),
          fontWeight: weight,
          textAlign: center ? "center" : undefined,
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    />
  );
}
export function Title({ children, size = 26 }: { children: React.ReactNode; size?: number }) {
  return (
    <Txt accessibilityRole="header" size={size} weight="700" style={{ letterSpacing: -0.3 }}>
      {children}
    </Txt>
  );
}
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Txt faint size={13} weight="600" style={{ textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 }}>
      {children}
    </Txt>
  );
}

// ───────────── Экран ─────────────

/**
 * Экран с заголовком. scroll=false — когда внутри свой список; footer — закреплённая снизу панель
 * (главная кнопка), над ней не перекрывается содержимое.
 */
export function Screen({
  children,
  title,
  subtitle,
  right,
  left,
  scroll = true,
  footer,
  padded = true,
}: {
  children?: React.ReactNode;
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  left?: React.ReactNode;
  scroll?: boolean;
  footer?: React.ReactNode;
  padded?: boolean;
}) {
  const c = useColors();
  const header = (title || right || left) && (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, minHeight: 56 }}>
      {left}
      <View style={{ flex: 1 }}>
        {!!title && <Title size={left ? 20 : 26}>{title}</Title>}
        {!!subtitle && (
          <Txt muted size={14} numberOfLines={1}>
            {subtitle}
          </Txt>
        )}
      </View>
      {right}
    </View>
  );
  const pad = padded ? { padding: 16, paddingTop: 4, gap: 12 } : {};
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {header}
        {scroll ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[pad, { paddingBottom: footer ? 16 : 40 }]}>
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, pad]}>{children}</View>
        )}
        {footer && (
          <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.line, gap: 8 }}>
            {footer}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress, tone }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; tone?: "warn" | "bad" | "ok" | "accent" }) {
  const c = useColors();
  const bg = tone === "warn" ? c.warnSoft : tone === "bad" ? c.badSoft : tone === "ok" ? c.okSoft : tone === "accent" ? c.accentSoft : c.surface;
  const body = (pressed = false) => [{ padding: 16, gap: 10, borderRadius: radius.l, backgroundColor: bg, opacity: pressed ? 0.75 : 1 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => body(pressed)}>
        {children}
      </Pressable>
    );
  return <View style={body()}>{children}</View>;
}

// ───────────── Кнопки ─────────────

type BtnKind = "primary" | "secondary" | "ghost" | "danger";
export function Btn({
  title,
  onPress,
  disabled = false,
  secondary = false,
  kind,
  icon,
  big = false,
  busy = false,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  /** Устаревший синоним kind="secondary". */
  secondary?: boolean;
  kind?: BtnKind;
  icon?: IconName;
  big?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const k: BtnKind = kind ?? (secondary ? "secondary" : "primary");
  const bg = k === "primary" ? c.accent : k === "danger" ? c.badSoft : k === "secondary" ? c.surface : "transparent";
  const fg = k === "primary" ? c.onAccent : k === "danger" ? c.bad : k === "secondary" ? c.ink : c.accentInk;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: big ? 60 : 50,
          paddingHorizontal: 18,
          borderRadius: radius.m,
          backgroundColor: bg,
          borderWidth: k === "secondary" ? 1 : 0,
          borderColor: c.line,
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={big ? 22 : 20} color={fg} /> : null}
      <NativeText maxFontSizeMultiplier={1.4} style={{ fontSize: big ? 18 : 16, fontWeight: "700", color: fg, textAlign: "center", fontVariant: ["tabular-nums"] }}>
        {title}
      </NativeText>
    </Pressable>
  );
}

/** Круглая кнопка-иконка (48×48 — удобно попадать пальцем). */
export function IconBtn({ icon, label, onPress, tone = "plain", size = 48, disabled }: { icon: IconName; label: string; onPress: () => void; tone?: "plain" | "accent" | "soft"; size?: number; disabled?: boolean }) {
  const c = useColors();
  const bg = tone === "accent" ? c.accent : tone === "soft" ? c.accentSoft : c.surface;
  const fg = tone === "accent" ? c.onAccent : tone === "soft" ? c.accentInk : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}
    >
      <Ionicons name={icon} size={Math.round(size * 0.46)} color={fg} />
    </Pressable>
  );
}

/** Строка списка: иконка, текст, справа значение и стрелка. */
export function Row({
  icon,
  iconTone = "plain",
  title,
  subtitle,
  value,
  valueColor,
  onPress,
  chevron = !!onPress,
  right,
}: {
  icon?: IconName;
  iconTone?: "plain" | "accent" | "bad" | "warn";
  title: string;
  subtitle?: string;
  value?: string;
  valueColor?: string;
  onPress?: () => void;
  chevron?: boolean;
  right?: React.ReactNode;
}) {
  const c = useColors();
  const tone = iconTone === "accent" ? [c.accentSoft, c.accentInk] : iconTone === "bad" ? [c.badSoft, c.bad] : iconTone === "warn" ? [c.warnSoft, c.warn] : [c.sunken, c.ink2];
  const content = (
    <>
      {icon && (
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: tone[0], alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={icon} size={20} color={tone[1]} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="600" numberOfLines={2}>
          {title}
        </Txt>
        {!!subtitle && (
          <Txt muted size={14} numberOfLines={2}>
            {subtitle}
          </Txt>
        )}
      </View>
      {!!value && (
        <Txt weight="700" color={valueColor}>
          {value}
        </Txt>
      )}
      {right}
      {chevron && <Ionicons name="chevron-forward" size={18} color={c.ink3} />}
    </>
  );
  const style = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 60 };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [style, { opacity: pressed ? 0.6 : 1 }]}>
      {content}
    </Pressable>
  );
}
/** Карточка-группа строк с разделителями. */
export function List({ children }: { children: React.ReactNode }) {
  const c = useColors();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.l, overflow: "hidden" }}>
      {items.map((child, i) => (
        <View key={i}>
          {/* Разделитель с отступом слева, содержимое строки — без сдвига. */}
          {i > 0 && <View style={{ height: 1, backgroundColor: c.line, marginLeft: 14 }} />}
          {child}
        </View>
      ))}
    </View>
  );
}

/** Переключатель вариантов (чипы). */
export function Chips<T extends string>({ value, items, onChange, scroll = false }: { value: T; items: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; scroll?: boolean }) {
  const c = useColors();
  const chips = items.map((i) => {
    const on = i.value === value;
    return (
      <Pressable
        key={i.value}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => onChange(i.value)}
        style={({ pressed }) => ({
          minHeight: 40,
          paddingHorizontal: 14,
          borderRadius: 20,
          backgroundColor: on ? c.ink : c.surface,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {i.icon && <Ionicons name={i.icon} size={16} color={on ? c.bg : c.ink2} />}
        <NativeText maxFontSizeMultiplier={1.4} style={{ fontSize: 15, fontWeight: "600", color: on ? c.bg : c.ink }}>
          {i.label}
        </NativeText>
      </Pressable>
    );
  });
  if (scroll)
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 16 }} style={{ flexGrow: 0 }}>
        {chips}
      </ScrollView>
    );
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chips}</View>;
}
/** Чипы с множественным выбором (филиалы сотрудника и т. п.). */
export function MultiChips({ values, items, onChange, disabled }: { values: string[]; items: { value: string; label: string }[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((i) => {
        const on = values.includes(i.value);
        return (
          <Pressable
            key={i.value}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => onChange(on ? values.filter((v) => v !== i.value) : [...values, i.value])}
            style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: on ? c.accentSoft : c.sunken, borderWidth: 2, borderColor: on ? c.accent : "transparent", flexDirection: "row", alignItems: "center", gap: 6, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 })}
          >
            <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={16} color={on ? c.accentInk : c.ink3} />
            <NativeText maxFontSizeMultiplier={1.4} style={{ fontSize: 15, fontWeight: "600", color: on ? c.accentInk : c.ink }}>
              {i.label}
            </NativeText>
          </Pressable>
        );
      })}
    </View>
  );
}
/** Совместимость со старыми экранами: подпись + чипы. */
export function Choice({ label, value, items, onChange }: { label: string; value: string; items: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <SectionLabel>{label}</SectionLabel>
      <Chips value={value} items={items} onChange={onChange} />
    </View>
  );
}

/** Сегменты на всю ширину (способ оплаты, период). */
export function Segments<T extends string>({ value, items, onChange, inCard = false }: { value: T; items: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; inCard?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable
            key={i.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(i.value)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: i.icon ? 72 : 44,
              borderRadius: radius.m,
              borderWidth: 2,
              borderColor: on ? c.accent : "transparent",
              backgroundColor: on ? c.accentSoft : inCard ? c.sunken : c.surface,
              alignItems: "center",
              justifyContent: "center",
              gap: 4,
              paddingHorizontal: 6,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {i.icon && <Ionicons name={i.icon} size={24} color={on ? c.accentInk : c.ink2} />}
            <NativeText maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontSize: 14, fontWeight: "700", color: on ? c.accentInk : c.ink }}>
              {i.label}
            </NativeText>
          </Pressable>
        );
      })}
    </View>
  );
}

// ───────────── Поля ─────────────

/** Поле ввода. На белой карточке (inCard) — серая заливка, на фоне экрана — белая. */
export function Field({ label, icon, right, inCard = true, ...props }: TextInputProps & { label?: string; icon?: IconName; right?: React.ReactNode; inCard?: boolean }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      {!!label && (
        <Txt muted size={14} weight="600">
          {label}
        </Txt>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, borderRadius: radius.m, backgroundColor: inCard ? c.sunken : c.surface, paddingHorizontal: 14, gap: 10, opacity: props.editable === false ? 0.55 : 1 }}>
        {icon && <Ionicons name={icon} size={20} color={c.ink3} />}
        <TextInput
          accessibilityLabel={label ?? props.placeholder}
          placeholderTextColor={c.ink3}
          maxFontSizeMultiplier={1.5}
          {...props}
          style={[{ flex: 1, minHeight: 52, fontSize: 17, color: c.ink, paddingVertical: 0 }, props.style]}
        />
        {right}
      </View>
    </View>
  );
}

/** Кнопки −/+ с количеством посередине. */
export function Stepper({ value, onChange, disabled, step = 1, min = 0, label }: { value: number; onChange: (n: number) => void; disabled?: boolean; step?: number; min?: number; label?: string }) {
  const c = useColors();
  const btn = (icon: IconName, next: number, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      disabled={disabled || next < min}
      onPress={() => onChange(Math.round(next * 1000) / 1000)}
      hitSlop={4}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 12, backgroundColor: c.sunken, alignItems: "center", justifyContent: "center", opacity: disabled || next < min ? 0.35 : pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={20} color={c.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel={label}>
      {btn("remove", value - step, "−1")}
      <Txt weight="700" size={17} style={{ minWidth: 40, textAlign: "center" }}>
        {qty(value)}
      </Txt>
      {btn("add", value + step, "+1")}
    </View>
  );
}

/**
 * Цифровая клавиатура кассы: ввод суммы без системной клавиатуры.
 * value — строка в тенге («1250», «12,5»); decimals — сколько знаков после запятой можно.
 */
export function Numpad({ value, onChange, decimals = 2, max = 12 }: { value: string; onChange: (v: string) => void; decimals?: number; max?: number }) {
  const c = useColors();
  const press = (k: string) => {
    if (k === "⌫") return onChange(value.slice(0, -1));
    if (k === ",") {
      if (!decimals || value.includes(",")) return;
      return onChange((value || "0") + ",");
    }
    const [, frac] = value.split(",");
    if (frac !== undefined && frac.length >= decimals) return;
    if (value.replace(",", "").length >= max) return;
    if (value === "0" && k !== "00") return onChange(k);
    if (!value && (k === "0" || k === "00")) return onChange("0");
    onChange(value + k);
  };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", decimals ? "," : "00", "0", "⌫"];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {keys.map((k) => (
        <Pressable
          key={k}
          accessibilityRole="button"
          accessibilityLabel={k === "⌫" ? "Стереть" : k}
          onPress={() => press(k)}
          onLongPress={k === "⌫" ? () => onChange("") : undefined}
          style={({ pressed }) => ({ width: "31.8%", flexGrow: 1, height: 56, borderRadius: radius.m, backgroundColor: pressed ? c.sunken : c.surface, alignItems: "center", justifyContent: "center" })}
        >
          {k === "⌫" ? <Ionicons name="backspace-outline" size={26} color={c.ink} /> : <NativeText style={{ fontSize: 26, fontWeight: "500", color: c.ink }}>{k}</NativeText>}
        </Pressable>
      ))}
    </View>
  );
}
/** «12 500,5» из ввода клавиатуры — для показа. */
export const formatTyped = (v: string) => {
  const [int, frac] = v.split(",");
  const n = (int || "0").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return frac === undefined ? n : `${n},${frac}`;
};

/** Крупная сумма по центру. */
export function Amount({ value, caption, color, size = 44 }: { value: string; caption?: string; color?: string; size?: number }) {
  return (
    <View style={{ alignItems: "center", gap: 2, paddingVertical: 8 }}>
      {!!caption && (
        <Txt muted size={15}>
          {caption}
        </Txt>
      )}
      <Txt size={size} weight="800" color={color} style={{ letterSpacing: -1 }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Txt>
    </View>
  );
}

// ───────────── Листы и состояния ─────────────

/** Нижний лист поверх экрана: заголовок, содержимое и закреплённые кнопки. */
export function Sheet({ open, onClose, title, children, footer, full = false }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode; footer?: React.ReactNode; full?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Закрыть" onPress={onClose} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.overlay }} />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ maxHeight: "94%", height: full ? "94%" : undefined }}>
          <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Math.max(insets.bottom, 12), flexShrink: 1, height: full ? "100%" : undefined }}>
            <View style={{ alignItems: "center", paddingTop: 8 }}>
              <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.lineStrong }} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, gap: 8 }}>
              <View style={{ flex: 1 }}>{!!title && <Title size={20}>{title}</Title>}</View>
              <IconBtn icon="close" label="Закрыть" size={40} onPress={onClose} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 12 }} style={{ flexShrink: 1 }}>
              {children}
            </ScrollView>
            {footer && <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 8 }}>{footer}</View>}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** Ошибка под полем формы. */
export function FieldError({ text }: { text?: string }) {
  const c = useColors();
  if (!text) return null;
  return (
    <Txt color={c.bad} size={14} accessibilityRole="alert" style={{ marginTop: -4 }}>
      {text}
    </Txt>
  );
}
export function ErrorText({ error }: { error: unknown }) {
  const c = useColors();
  if (!error) return null;
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 10, padding: 14, borderRadius: radius.m, backgroundColor: c.badSoft, alignItems: "flex-start" }}>
      <Ionicons name="alert-circle" size={20} color={c.bad} style={{ marginTop: 2 }} />
      <Txt color={c.bad} style={{ flex: 1 }}>
        {error instanceof Error ? error.message : String(error)}
      </Txt>
    </View>
  );
}
export function Notice({ children, tone = "accent", icon = "information-circle" }: { children: React.ReactNode; tone?: "accent" | "warn" | "bad" | "ok"; icon?: IconName }) {
  const c = useColors();
  const [bg, fg] = tone === "warn" ? [c.warnSoft, c.warn] : tone === "bad" ? [c.badSoft, c.bad] : tone === "ok" ? [c.okSoft, c.ok] : [c.accentSoft, c.accentInk];
  return (
    <View style={{ flexDirection: "row", gap: 10, padding: 14, borderRadius: radius.m, backgroundColor: bg, alignItems: "flex-start" }}>
      <Ionicons name={icon} size={20} color={fg} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>{typeof children === "string" ? <Txt>{children}</Txt> : children}</View>
    </View>
  );
}
export function Busy({ text }: { text?: string }) {
  const { t } = useSession();
  const c = useColors();
  return (
    <View style={{ padding: 24, gap: 10, alignItems: "center" }} accessibilityLiveRegion="polite">
      <ActivityIndicator color={c.accent} />
      <Txt muted>{text ?? t("common.wait")}</Txt>
    </View>
  );
}
export function Empty({ icon, title, text, action }: { icon: IconName; title: string; text?: string; action?: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 32, paddingHorizontal: 16 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.sunken, alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
        <Ionicons name={icon} size={34} color={c.ink3} />
      </View>
      <Txt weight="700" size={18} center>
        {title}
      </Txt>
      {!!text && (
        <Txt muted center>
          {text}
        </Txt>
      )}
      {action}
    </View>
  );
}
export function Badge({ text, tone = "plain" }: { text: string; tone?: "plain" | "ok" | "warn" | "bad" | "accent" }) {
  const c = useColors();
  const [bg, fg] = tone === "ok" ? [c.okSoft, c.ok] : tone === "warn" ? [c.warnSoft, c.warn] : tone === "bad" ? [c.badSoft, c.bad] : tone === "accent" ? [c.accentSoft, c.accentInk] : [c.sunken, c.ink2];
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: bg, alignSelf: "flex-start" }}>
      <NativeText maxFontSizeMultiplier={1.3} style={{ fontSize: 13, fontWeight: "700", color: fg }}>
        {text}
      </NativeText>
    </View>
  );
}
/** Плитка показателя: подпись и крупное значение. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 140, padding: 14, borderRadius: radius.l, backgroundColor: c.surface, gap: 4 }}>
      <Txt muted size={14}>
        {label}
      </Txt>
      <Txt size={22} weight="800" adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Txt>
      {!!hint && (
        <Txt faint size={13}>
          {hint}
        </Txt>
      )}
    </View>
  );
}
/** Пары «подпись — сумма» (итоги чека, X-отчёт). */
export function Lines({ items }: { items: ([string, string] | [string, string, "bold" | "muted"] | null | false)[] }) {
  return (
    <View style={{ gap: 6 }}>
      {items.filter(Boolean).map((item, i) => {
        const [k, v, kind] = item as [string, string, string?];
        return (
          <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
            <Txt muted={kind !== "bold"} size={kind === "bold" ? 18 : 15} weight={kind === "bold" ? "800" : undefined} style={{ flexShrink: 1 }}>
              {k}
            </Txt>
            <Txt size={kind === "bold" ? 18 : 15} weight={kind === "bold" ? "800" : "600"}>
              {v}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}
export { Ionicons };
