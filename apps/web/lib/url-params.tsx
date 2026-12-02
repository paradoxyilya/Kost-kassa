"use client";

import { Suspense, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

function Inner({ onChange }: { onChange: (p: URLSearchParams) => void }) {
  const params = useSearchParams();
  const key = params.toString();
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    cb.current(new URLSearchParams(key));
  }, [key]);
  return null;
}

// отдаёт странице параметры адреса (?q=, ?open=) при заходе и при каждом их изменении.
// в Suspense, иначе next ругается на useSearchParams при сборке
export function UrlParams({ onChange }: { onChange: (p: URLSearchParams) => void }) {
  return (
    <Suspense fallback={null}>
      <Inner onChange={onChange} />
    </Suspense>
  );
}
