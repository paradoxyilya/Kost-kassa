"use client";

// последний рубеж: упал сам корневой layout, провайдеров нет - поэтому без них и на трёх языках сразу
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ru">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f7f6f3", color: "#1c1c1a" }}>
        <main style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 16, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: 0 }}>Что-то пошло не так</h1>
          <p style={{ margin: 0, color: "#5c5c57" }}>Бірдеңе дұрыс болмады · Something went wrong</p>
          <button onClick={reset} style={{ marginTop: 12, height: 44, padding: "0 20px", borderRadius: 8, border: 0, background: "#1f5e4b", color: "#fff", fontSize: 16, cursor: "pointer" }}>
            Обновить страницу
          </button>
        </main>
      </body>
    </html>
  );
}
