import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { gtinSchema } from "@kassa/shared";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { CreateProductDto, UpdateProductDto } from "../../common/dto";
import { AppError, notFound } from "../../common/errors";
import { env } from "../../config/env";
import { CatalogService } from "./catalog.service";
import { ProductsService } from "./products.service";

@ApiTags("Товары")
@ApiBearerAuth()
@Controller()
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly catalog: CatalogService,
  ) {}

  @Get("products")
  @RequirePermission("catalog.product.view")
  @ApiOperation({ summary: "Номенклатура с остатками. q — название, артикул или штрихкод" })
  list(@Auth() auth: OrgContext, @Query("q") q?: string) {
    return this.products.list(auth, typeof q === "string" ? q : undefined);
  }

  @Post("products")
  @RequirePermission("catalog.product.manage")
  @ApiOperation({ summary: "Создать товар; quantity — начальный остаток на основном складе" })
  create(@Auth() auth: OrgContext, @Body() dto: CreateProductDto) {
    return this.products.create(auth, dto);
  }

  @Patch("products/:id")
  @RequirePermission("catalog.product.manage")
  @ApiOperation({ summary: "Изменить карточку товара (id варианта). Цена — дополнительно право «Менять цены». Остаток — через складские документы" })
  update(@Auth() auth: OrgContext, @Param("id", new ParseUUIDPipe()) id: string, @Body() dto: UpdateProductDto) {
    return this.products.update(auth, id, dto);
  }

  @Delete("products/:id")
  @HttpCode(204)
  @RequirePermission("catalog.product.manage")
  @ApiOperation({ summary: "Удалить товар (только с нулевым остатком). История продаж сохраняется" })
  async remove(@Auth() auth: OrgContext, @Param("id", new ParseUUIDPipe()) id: string) {
    await this.products.remove(auth, id);
  }

  @Post("products/samples")
  @RequirePermission("catalog.product.manage")
  @ApiOperation({ summary: "Только для разработки и автотестов: 20 образцов продуктового магазина. На боевом сервере — 404" })
  samples(@Auth() auth: OrgContext) {
    // Склад настоящей компании не наполняем выдуманными товарами: попробовать кассу — в демо-режиме веба.
    if (env().NODE_ENV === "production") throw notFound("Страница");
    return this.products.addSamples(auth);
  }

  @Get("catalog/barcode/:code")
  @RequirePermission("catalog.product.view")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Найти товар в Национальном каталоге по штрихкоду (GTIN)" })
  byBarcode(@Param("code") code: string) {
    const parsed = gtinSchema.safeParse(code);
    if (!parsed.success) throw new AppError("validation", parsed.error.issues[0]!.message, 400, { fields: { code: parsed.error.issues[0]!.message } });
    return this.catalog.byBarcode(parsed.data);
  }

  @Get("catalog/search")
  @RequirePermission("catalog.product.view")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Найти товар в Национальном каталоге по названию" })
  search(@Query("q") q?: string) {
    return this.catalog.byName(typeof q === "string" ? q : "");
  }
}
