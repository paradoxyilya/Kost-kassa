/**
 * Каталог прав. Код права — «модуль.сущность.действие».
 * Сервер проверяет права всегда; клиент по этому же списку скрывает недоступное.
 */
export const PERMISSION_GROUPS = [
  {
    key: "pos",
    title: "Касса",
    permissions: [
      { code: "pos.sale.create", title: "Продавать" },
      { code: "pos.sale.refund", title: "Оформлять возвраты" },
      { code: "pos.discount.manual", title: "Давать скидку вручную" },
      { code: "pos.shift.manage", title: "Открывать и закрывать смену" },
      { code: "pos.cash.manage", title: "Вносить и изымать наличные" },
      { code: "pos.sale.view_all", title: "Видеть чеки других кассиров" },
    ],
  },
  {
    key: "catalog",
    title: "Товары",
    permissions: [
      { code: "catalog.product.view", title: "Смотреть номенклатуру" },
      { code: "catalog.product.manage", title: "Создавать и изменять товары" },
      { code: "catalog.price.manage", title: "Менять цены" },
    ],
  },
  {
    key: "stock",
    title: "Склад",
    permissions: [
      { code: "stock.balance.view", title: "Смотреть остатки" },
      { code: "stock.cost.view", title: "Видеть себестоимость и маржу" },
      { code: "stock.document.manage", title: "Приход, перемещение, списание" },
      { code: "stock.inventory.manage", title: "Проводить ревизию" },
    ],
  },
  {
    key: "purchasing",
    title: "Закупки",
    permissions: [
      { code: "purchasing.view", title: "Смотреть закупки и поставщиков" },
      { code: "purchasing.manage", title: "Заявки и заказы поставщикам" },
    ],
  },
  {
    key: "orders",
    title: "Заказы и сервис",
    permissions: [
      { code: "orders.view", title: "Смотреть заказы" },
      { code: "orders.manage", title: "Создавать и вести заказы" },
      { code: "orders.view_all", title: "Видеть заказы других исполнителей" },
    ],
  },
  {
    key: "crm",
    title: "Клиенты",
    permissions: [
      { code: "crm.customer.view", title: "Смотреть клиентов" },
      { code: "crm.customer.manage", title: "Изменять клиентов и бонусы" },
      { code: "crm.campaign.manage", title: "Отправлять рассылки" },
    ],
  },
  {
    key: "money",
    title: "Деньги",
    permissions: [
      { code: "money.view", title: "Смотреть счета и движение денег" },
      { code: "money.manage", title: "Вносить приходы и расходы" },
    ],
  },
  {
    key: "edo",
    title: "Документы",
    permissions: [
      { code: "edo.view", title: "Смотреть документы" },
      { code: "edo.manage", title: "Выписывать счета, накладные, ЭСФ" },
    ],
  },
  {
    key: "reports",
    title: "Отчёты",
    permissions: [
      { code: "reports.sales.view", title: "Отчёты по продажам" },
      { code: "reports.finance.view", title: "Финансовые отчёты и маржа" },
      { code: "reports.export", title: "Экспорт в Excel и PDF" },
    ],
  },
  {
    key: "staff",
    title: "Сотрудники",
    permissions: [
      { code: "staff.view", title: "Смотреть сотрудников" },
      { code: "staff.manage", title: "Приглашать и изменять сотрудников" },
      { code: "staff.role.manage", title: "Настраивать роли и права" },
      { code: "staff.payroll.manage", title: "Рассчитывать зарплату" },
      { code: "staff.audit.view", title: "Смотреть журнал действий" },
    ],
  },
  {
    key: "settings",
    title: "Настройки",
    permissions: [
      { code: "settings.organization.manage", title: "Реквизиты и настройки компании" },
      { code: "settings.branch.manage", title: "Филиалы, склады и кассы" },
      { code: "settings.integration.manage", title: "Интеграции и API" },
      { code: "settings.billing.manage", title: "Тариф и оплата" },
    ],
  },
] as const;

export type PermissionCode = (typeof PERMISSION_GROUPS)[number]["permissions"][number]["code"];

export const ALL_PERMISSIONS: PermissionCode[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.code));

const except = (...deny: PermissionCode[]) => ALL_PERMISSIONS.filter((p) => !deny.includes(p));

/** Системные роли, которые создаются вместе с организацией. Владелец получает все права всегда. */
export const SYSTEM_ROLES: { key: string; name: string; permissions: PermissionCode[] }[] = [
  { key: "owner", name: "Владелец", permissions: ALL_PERMISSIONS },
  { key: "admin", name: "Администратор", permissions: except("settings.billing.manage", "staff.role.manage") },
  {
    key: "cashier",
    name: "Кассир",
    permissions: ["pos.sale.create", "pos.sale.refund", "pos.shift.manage", "pos.cash.manage", "catalog.product.view", "stock.balance.view", "crm.customer.view", "crm.customer.manage"],
  },
  {
    key: "storekeeper",
    name: "Кладовщик",
    permissions: ["catalog.product.view", "catalog.product.manage", "stock.balance.view", "stock.cost.view", "stock.document.manage", "stock.inventory.manage", "purchasing.view", "purchasing.manage"],
  },
  {
    key: "master",
    name: "Мастер",
    permissions: ["orders.view", "orders.manage", "catalog.product.view", "stock.balance.view", "crm.customer.view"],
  },
  {
    key: "accountant",
    name: "Бухгалтер",
    permissions: ["money.view", "money.manage", "edo.view", "edo.manage", "reports.sales.view", "reports.finance.view", "reports.export", "catalog.product.view", "stock.balance.view", "stock.cost.view", "purchasing.view", "pos.sale.view_all", "staff.view", "staff.payroll.manage"],
  },
];
