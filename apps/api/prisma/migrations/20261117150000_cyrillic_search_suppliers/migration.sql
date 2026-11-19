-- Поиск и проверка дублей поставщиков без учёта регистра для кириллицы (см. 20261117120000_cyrillic_search).
ALTER TABLE "Supplier" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Customer" ALTER COLUMN "fullName" TYPE TEXT COLLATE "und-x-icu";
