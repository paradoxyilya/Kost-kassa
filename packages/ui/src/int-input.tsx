"use client";

import { useEffect, useState } from "react";
import { Input, type InputProps } from "./field";

// поле для целого числа. хранит то что набрано строкой, поэтому его можно стереть в пустоту -
// раньше пустое сразу превращалось в 0, и ноль было не убрать. наружу отдаём число (пусто = 0)
export function IntInput({ value, onValue, maxDigits = 9, ...rest }: Omit<InputProps, "value" | "onChange"> & { value: number; onValue: (n: number) => void; maxDigits?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    // значение поменяли снаружи (загрузили настройки) - показываем его, но не трогаем то что человек набирает
    setText((t) => (Number(t || 0) === value ? t : String(value)));
  }, [value]);
  return (
    <Input
      numeric
      inputMode="numeric"
      {...rest}
      value={text}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, maxDigits);
        setText(digits);
        onValue(Number(digits || 0));
      }}
      onBlur={(e) => {
        if (text === "") setText("0");
        rest.onBlur?.(e);
      }}
    />
  );
}
