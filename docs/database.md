# Схема базы данных

Источник истины — [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma): 62 таблицы, 40 перечислений. Ниже — ER-диаграммы по предметным областям (показаны ключевые поля; `organizationId` есть во всех таблицах арендатора и на диаграммах опущен).

## Соглашения

| Что | Как хранится |
|---|---|
| Первичный ключ | UUID v7 |
| Деньги | `BigInt`, тиыны |
| Количество | `Decimal(14,3)` |
| Проценты, ставки | `Int`, базисные пункты (1600 = 16 %) |
| Изоляция | `organizationId` + RLS |
| Удаление | `deletedAt` (мягкое) у справочников и документов |
| Журналы | `StockMovement`, `MoneyTransaction`, `BonusTransaction`, `AuditLog` — только добавление |
| Кэши | `StockBalance`, `MoneyAccount.balance`, `Supplier.balance`, `Customer.bonusBalance` — обновляются в одной транзакции с записью журнала |
| Снимки | `SaleItem` и `DocumentItem` хранят название, цену и ставку НДС на момент операции |

## 1. Организация, доступ, тарифы

```mermaid
erDiagram
  User ||--o{ Membership : "состоит"
  User ||--o{ Session : "входы"
  Organization ||--o{ Membership : "сотрудники"
  Organization ||--o{ Role : "роли"
  Organization ||--|| Subscription : "подписка"
  Plan ||--o{ Subscription : "тариф"
  Role ||--o{ Membership : "назначена"
  Organization ||--o{ Branch : "филиалы"
  Membership ||--o{ MembershipBranch : "доступ"
  Branch ||--o{ MembershipBranch : ""
  Organization ||--o{ AuditLog : "журнал"

  User { uuid id PK
    string email UK
    string phone UK
    string passwordHash
    string totpSecret }
  Organization { uuid id PK
    string name
    string bin
    bool isVatPayer
    int vatRateBp
    enum costingMethod }
  Membership { uuid id PK
    uuid userId FK
    uuid roleId FK
    bool isOwner
    bigint baseSalary
    int salesPercentBp
    int serviceOrderPercentBp }
  Role { uuid id PK
    string name
    string[] permissions }
  Plan { uuid id PK
    string code UK
    bigint priceMonthly
    int maxEmployees
    int maxRegisters
    int maxBranches }
  Subscription { uuid id PK
    enum status
    datetime trialEndsAt }
  AuditLog { uuid id PK
    uuid actorId
    string action
    string entityType
    json changes }
```

## 2. Филиалы, склады, кассы, номенклатура

```mermaid
erDiagram
  Branch ||--o{ Warehouse : ""
  Branch ||--o{ CashRegister : ""
  Warehouse ||--o{ CashRegister : "склад списания"
  MoneyAccount ||--o{ CashRegister : "денежный ящик"
  Category ||--o{ Category : "вложенность"
  Category ||--o{ Product : ""
  Unit ||--o{ Product : ""
  Product ||--|{ ProductVariant : "варианты (SKU)"
  Product ||--o{ ProductImage : ""
  ProductVariant ||--o{ Barcode : ""
  ProductVariant ||--o{ BranchPrice : "цена в филиале"
  Branch ||--o{ BranchPrice : ""

  CashRegister { uuid id PK
    string name
    enum ofdProvider
    string registrationNumber }
  Product { uuid id PK
    string name
    enum type
    bool trackStock
    enum vatMode
    string tnvedCode }
  ProductVariant { uuid id PK
    string sku UK
    json attributes
    bigint price
    bigint purchasePrice
    decimal minStock }
  Barcode { uuid id PK
    string code UK }
```

## 3. Склад и закупки

```mermaid
erDiagram
  Warehouse ||--o{ StockBalance : ""
  ProductVariant ||--o{ StockBalance : ""
  Warehouse ||--o{ StockMovement : ""
  ProductVariant ||--o{ StockMovement : ""
  ProductVariant ||--o{ StockLot : "партии FIFO"
  StockDocument ||--|{ StockDocumentItem : ""
  StockDocumentItem ||--o{ StockLot : "создаёт"
  Warehouse ||--o{ StockDocument : "склад / склад-получатель"
  Supplier ||--o{ StockDocument : "приход"
  Supplier ||--o{ PurchaseOrder : ""
  PurchaseOrder ||--|{ PurchaseOrderItem : ""
  PurchaseOrder ||--o{ StockDocument : "приёмка"
  PurchaseRequest ||--|{ PurchaseRequestItem : ""
  PurchaseRequestItem ||--o{ PurchaseOrderItem : "закрыта заказом"

  StockBalance { uuid warehouseId PK
    uuid variantId PK
    decimal quantity
    decimal reserved
    bigint avgCost }
  StockMovement { uuid id PK
    enum type
    decimal quantity
    bigint unitCost
    string sourceType
    uuid sourceId }
  StockLot { uuid id PK
    datetime receivedAt
    decimal remainingQty
    bigint unitCost }
  StockDocument { uuid id PK
    enum type
    enum status
    string number
    bigint totalCost }
  StockDocumentItem { uuid id PK
    decimal quantity
    bigint unitCost
    decimal expectedQty
    decimal countedQty }
  PurchaseOrder { uuid id PK
    enum status
    bigint total
    bigint paidAmount }
  Supplier { uuid id PK
    string name
    string bin
    bigint balance }
```

`StockDocument` — один тип для четырёх документов (`RECEIPT`, `TRANSFER`, `WRITE_OFF`, `INVENTORY`): у них одинаковая шапка и строки, различается только правило проведения. Для ревизии строка хранит учётный (`expectedQty`) и фактический (`countedQty`) остаток.

## 4. Касса и фискализация

```mermaid
erDiagram
  CashRegister ||--o{ Shift : ""
  Shift ||--o{ Sale : ""
  Shift ||--o{ CashOperation : "внесение / изъятие"
  Sale ||--|{ SaleItem : ""
  Sale ||--o{ Payment : "смешанная оплата"
  Sale ||--o| FiscalReceipt : ""
  CashOperation ||--o| FiscalReceipt : ""
  Sale ||--o{ Sale : "возвраты"
  Sale ||--o{ ReceiptDelivery : "SMS / WhatsApp / email"
  ProductVariant ||--o{ SaleItem : ""
  Customer ||--o{ Sale : ""
  Membership ||--o{ Sale : "кассир"
  MoneyAccount ||--o{ Payment : ""

  Shift { uuid id PK
    int number
    enum status
    bigint openingCash
    bigint expectedCash
    bigint actualCash
    json totals }
  Sale { uuid id PK
    enum type
    enum status
    string number
    bigint subtotal
    bigint discountTotal
    bigint total
    bigint vatTotal
    bigint costTotal
    bool isOffline }
  SaleItem { uuid id PK
    string name
    decimal quantity
    bigint price
    bigint discountAmount
    bigint total
    int vatRateBp
    bigint vatAmount
    bigint costAmount }
  Payment { uuid id PK
    enum method
    bigint amount
    string externalRef }
  FiscalReceipt { uuid id PK
    enum kind
    enum provider
    enum status
    string fiscalSign
    string qrUrl
    bool isOffline }
```

Отложенный чек — это `Sale` в статусе `PARKED`. Возврат — отдельный `Sale` с `type = REFUND` и ссылкой `refundOfId`; строки ссылаются на исходные через `refundOfItemId`, что не даёт вернуть больше проданного.

## 5. Клиенты, заказы сервиса

```mermaid
erDiagram
  Customer ||--o{ BonusTransaction : ""
  Customer ||--o{ ServiceOrder : ""
  Customer ||--o{ Message : ""
  Customer ||--o{ CallRecord : ""
  Segment ||--o{ Campaign : ""
  Campaign ||--o{ Message : ""
  ServiceOrder ||--o{ ServiceOrderItem : "запчасти и работы"
  ServiceOrder ||--o{ ServiceOrderEvent : "история статусов"
  ServiceOrder ||--o{ Payment : "предоплата"
  ServiceOrder ||--o{ PurchaseRequest : "запчасти под заказ"
  Membership ||--o{ ServiceOrder : "исполнитель"
  ProductVariant ||--o{ ServiceOrderItem : ""

  Customer { uuid id PK
    string fullName
    string phone UK
    string cardNumber UK
    int discountBp
    bigint bonusBalance
    bigint totalSpent }
  ServiceOrder { uuid id PK
    string number
    enum status
    string itemName
    datetime dueAt
    bigint total
    bigint prepaidAmount }
  ServiceOrderItem { uuid id PK
    enum kind
    decimal quantity
    bigint price
    bigint costAmount }
  Segment { uuid id PK
    string name
    json filter }
```

## 6. Деньги, зарплата, ЭДО

```mermaid
erDiagram
  MoneyAccount ||--o{ MoneyTransaction : "счёт / счёт-получатель"
  MoneyCategory ||--o{ MoneyTransaction : "статья"
  Supplier ||--o{ MoneyTransaction : "оплаты"
  Customer ||--o{ MoneyTransaction : ""
  PayrollRun ||--|{ PayrollItem : ""
  Membership ||--o{ PayrollItem : ""
  Document ||--|{ DocumentItem : ""
  PrintTemplate ||--o{ Document : ""
  Customer ||--o{ Document : ""
  Sale ||--o{ Document : "основание"

  MoneyAccount { uuid id PK
    enum type
    bigint balance }
  MoneyCategory { uuid id PK
    enum direction
    enum activity }
  MoneyTransaction { uuid id PK
    enum type
    bigint amount
    datetime occurredAt
    string sourceType
    uuid sourceId }
  PayrollItem { uuid id PK
    bigint baseAmount
    bigint salesBonus
    bigint serviceBonus
    bigint adjustment
    bigint total }
  Document { uuid id PK
    enum type
    enum status
    string number
    bigint total
    json payload
    string externalId }
  PrintTemplate { uuid id PK
    string kind
    json content }
```

`MoneyCategory.activity` (операционная / инвестиционная / финансовая) раскладывает движения по разделам отчёта ДДС.

## 7. Служебные таблицы

| Таблица | Назначение |
|---|---|
| `OtpCode` | Одноразовые коды входа: канал (email / SMS), хэш, попытки, срок |
| `Device` | Устройства для офлайн-синхронизации и push |
| `Integration` | Настройки адаптеров (SMS, телефония, эквайринг, ОФД, ЭСФ) |
| `ApiKey`, `WebhookEndpoint`, `WebhookDelivery` | Публичный API и исходящие вебхуки |
| `Notification` | Уведомления в интерфейсе |
| `NumberSequence` | Счётчики номеров документов |
| `IdempotencyKey` | Защита от повторного выполнения запросов |

## Что добавится миграциями помимо Prisma

- RLS-политики на все таблицы с `organizationId`.
- `CHECK`-ограничения: суммы ≥ 0, `Payment.amount > 0`, одна открытая смена на кассу (частичный уникальный индекс `WHERE status = 'OPEN'`).
- Триграммный индекс (`pg_trgm`) для поиска товаров и клиентов по названию.
