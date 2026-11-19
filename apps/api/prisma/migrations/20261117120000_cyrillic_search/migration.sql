-- Поиск без учёта регистра для кириллицы.
-- База создана с LC_CTYPE=C: в нём ILIKE и lower() не знают русских букв («хлеб» не находит «Хлеб»).
-- ICU-сопоставление «und-x-icu» правильно сравнивает любые алфавиты; меняем его у колонок, по которым ищут.
ALTER TABLE "Product" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "SaleItem" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Category" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Organization" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "User" ALTER COLUMN "fullName" TYPE TEXT COLLATE "und-x-icu";
