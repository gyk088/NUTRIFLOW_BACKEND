-- step 25: товары по штрихкоду.
--
-- Приложение сканирует штрихкод упаковки и получает товар с КБЖУ на 100 г/мл
-- (GET /app/products/barcode/:code). Товар — это строка ingredient: так его
-- без доработок можно класть в рецепты и считать КБЖУ.
--
--   barcode — штрихкод (только цифры: EAN-8, EAN-13, GTIN-14; UPC-A хранится
--             как EAN-13 с ведущим 0). Не уникален: у разных пользователей
--             могут быть личные товары с одним кодом.
--   source  — откуда запись: catalog (админка), user (создал пользователь
--             приложения), openfoodfacts (загружено из Open Food Facts).
--   kind    — basic (обычный ингредиент каталога) | product (товар).
--
-- Товары (kind = 'product') не попадают в общий каталог: список
-- /app/ingredients, синхронизацию /app/sync, Excel. Они открываются по id,
-- по штрихкоду и в составе рецептов. Свои личные товары пользователь видит в
-- каталоге и синхронизации, как остальные свои ингредиенты.

BEGIN;

ALTER TABLE ingredient ADD COLUMN barcode text;
ALTER TABLE ingredient ADD COLUMN source  text NOT NULL DEFAULT 'catalog';
ALTER TABLE ingredient ADD COLUMN kind    text NOT NULL DEFAULT 'basic';

UPDATE ingredient SET source = 'user' WHERE user_id IS NOT NULL;

ALTER TABLE ingredient ADD CONSTRAINT ingredient_source_check CHECK (source IN ('catalog', 'user', 'openfoodfacts'));
ALTER TABLE ingredient ADD CONSTRAINT ingredient_kind_check   CHECK (kind IN ('basic', 'product'));
ALTER TABLE ingredient ADD CONSTRAINT ingredient_barcode_check CHECK (barcode IS NULL OR barcode ~ '^[0-9]{8,14}$');

CREATE INDEX ingredient_barcode_idx ON ingredient (barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN ingredient.barcode IS 'Штрихкод товара (цифры; UPC-A хранится как EAN-13 с ведущим 0). Не уникален';
COMMENT ON COLUMN ingredient.source  IS 'Откуда запись: catalog — админка, user — пользователь приложения, openfoodfacts — Open Food Facts';
COMMENT ON COLUMN ingredient.kind    IS 'basic — ингредиент каталога, product — товар по штрихкоду (не показывается в каталоге и синхронизации)';

COMMIT;
