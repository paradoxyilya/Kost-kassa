-- Бонусная программа: какую долю чека можно оплатить бонусами (в базисных пунктах, 5000 = 50 %).
ALTER TABLE "Organization" ADD COLUMN "bonusMaxSpendBp" INTEGER NOT NULL DEFAULT 5000;
