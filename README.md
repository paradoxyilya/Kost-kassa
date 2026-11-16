# Kassa

Облачная ERP-система с бесплатной онлайн-кассой для малого бизнеса Казахстана. Дипломный проект.

Веб-приложение, мобильное приложение (Android / iOS) и лендинг работают с одним бэкендом.

## Документация

- [Архитектура](docs/architecture.md) — стек, модули, мультитенантность, офлайн, фискализация, безопасность
- [Схема базы данных](docs/database.md) — ER-диаграммы и соглашения
- [Дизайн-система](docs/design-system.md) — токены, компоненты, правила, макеты
- [Prisma-схема](apps/api/prisma/schema.prisma)

## Стек

NestJS · PostgreSQL · Prisma · Redis + BullMQ · Next.js · Tailwind CSS · React Native + Expo · Turborepo + pnpm

## Этапы

| № | Этап | Статус |
|---|---|---|
| 1 | Архитектура, монорепозиторий, схема БД | готово |
| 2 | Дизайн-система и макеты ключевых экранов | готово |
| 3 | Бэкенд: авторизация, организации, роли и права | на согласовании |
| 4 | Касса, смены, mock-ОФД | — |
| 5 | Склад, закупки, ЭДО | — |
| 6 | CRM, деньги, персонал, филиалы | — |
| 7 | Отчёты и дашборд | — |
| 8 | Мобильное приложение | — |
| 9 | Лендинг, тарифы, локализация | — |
| 10 | Тесты, Docker, деплой, документация | — |

## Запуск

Нужны Node.js 22, pnpm 10 и Docker.

```bash
pnpm install
docker compose up -d                       # PostgreSQL, Redis, Mailpit
cp apps/api/.env.example apps/api/.env     # задайте APP_SECRET: openssl rand -hex 32
cp apps/web/.env.example apps/web/.env.local
pnpm db:deploy                             # миграции
pnpm dev                                   # API :4000, веб :3000
```

- Веб — http://localhost:3000, вход — `/login`
- Документация API (Swagger) — http://localhost:4000/docs
- Письма с кодами входа — http://localhost:8025 (Mailpit)

### Настоящая отправка писем

Код входа уходит через любой SMTP — достаточно одной переменной `SMTP_URL` в `apps/api/.env`:

| Сервис | Значение |
|---|---|
| Resend | `smtps://resend:re_КЛЮЧ@smtp.resend.com:465` и `MAIL_FROM` с адресом на подтверждённом домене |
| Gmail | `smtps://вы%40gmail.com:ПАРОЛЬ_ПРИЛОЖЕНИЯ@smtp.gmail.com:465` |

Без `SMTP_URL` код пишется в лог сервера.

## Проверка

```bash
pnpm typecheck
pnpm test        # e2e API на базе kassa_test; письма принимает встроенный SMTP-сервер
pnpm build
```
