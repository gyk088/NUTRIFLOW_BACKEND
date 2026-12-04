// Товары по штрихкоду (см. install/steps/25.sql).
//
// Поиск: свой товар пользователя → общий товар у нас → Open Food Facts.
// Внутренние коды магазинов (весовой товар, см. isRestrictedBarcode) в OFF
// не ищем: по ним находятся только свои товары пользователя.
// Найденный в OFF товар сохраняется как общий (is_public, kind = 'product',
// source = 'openfoodfacts'), поэтому следующий скан того же кода в OFF не
// ходит. Товары не входят в каталог и синхронизацию, но открываются по id и в
// составе рецептов.
import IngredientModel from '../models/IngredientModel.js';
import IngredientTranslationModel from '../models/IngredientTranslationModel.js';
import LanguageModel from '../models/LanguageModel.js';
import IngredientService from './IngredientService.js';
import LanguageService from './LanguageService.js';
import OpenFoodFactsService, { OFF_UNAVAILABLE } from './OpenFoodFactsService.js';
import { normalizeBarcode, isRestrictedBarcode } from '../utils/barcode.js';
import { NotFoundError, loadAuthors } from '../utils/ownership.js';

const MAX_NAME_LENGTH = 100;

// Коды, которых нет в OFF, помним час: повторные сканы того же неизвестного
// товара не тратят лимит OFF (100 запросов в минуту). Ошибки сети сюда не
// попадают — их стоит повторить.
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const NOT_FOUND_MAX = 5000;
const notFoundCache = new Map();

function rememberNotFound(barcode) {
  if (notFoundCache.size >= NOT_FOUND_MAX) notFoundCache.delete(notFoundCache.keys().next().value);
  notFoundCache.set(barcode, Date.now() + NOT_FOUND_TTL_MS);
}

function isKnownNotFound(barcode) {
  const until = notFoundCache.get(barcode);
  if (!until) return false;
  if (until > Date.now()) return true;
  notFoundCache.delete(barcode);
  return false;
}

export class ProductNotFoundError extends NotFoundError {
  constructor() {
    super('Product not found');
    this.code = 'PRODUCT_NOT_FOUND';
  }
}

// «Название (Бренд)», если бренда ещё нет в названии; не длиннее лимита.
function withBrand(name, brand) {
  let full = name;
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) full = `${name} (${brand})`;
  if (full.length > MAX_NAME_LENGTH) full = name;
  return full.slice(0, MAX_NAME_LENGTH).trim();
}

// Переводы товара: свои названия на наших языках; на языке по умолчанию
// перевод есть всегда (из общего названия OFF), чтобы было на что откатиться.
function buildTranslations(product, barcode, defaultLang) {
  const names = { ...product.names };
  if (!names[defaultLang]) names[defaultLang] = product.genericName || Object.values(names)[0] || `Товар ${barcode}`;
  return Object.entries(names).map(([languageCode, name]) => ({
    language_code: languageCode,
    name: withBrand(name, product.brand)
  }));
}

export default class ProductService {
  // Товар по штрихкоду в формате GET /app/ingredients/:id. Бросает
  // InvalidBarcodeError (400) или ProductNotFoundError (404).
  static async findByBarcode(rawBarcode, userId, lang) {
    const barcode = normalizeBarcode(rawBarcode);

    // внутренний код магазина у разных магазинов означает разные товары:
    // по нему находим только свой товар пользователя и в OFF не ходим
    const restricted = isRestrictedBarcode(barcode);
    const [existing] = (await IngredientModel.getByBarcode(barcode, userId))
      .filter(row => !restricted || row.f.user_id === userId);
    if (existing) return IngredientService.getFullById(existing.f.id, lang, { viewerId: userId });

    if (restricted || isKnownNotFound(barcode)) throw new ProductNotFoundError();
    const created = await ProductService.importFromOpenFoodFacts(barcode);
    if (!created) throw new ProductNotFoundError();
    return IngredientService.getFullById(created.f.id, lang, { viewerId: userId });
  }

  // Загружает товар из OFF и сохраняет его как общий. null — OFF не знает
  // товар (или у него нет калорий) либо недоступен.
  static async importFromOpenFoodFacts(barcode) {
    const languages = await LanguageModel.getAll();
    const product = await OpenFoodFactsService.fetchProduct(barcode, languages.map(language => language.f.code));
    if (product === OFF_UNAVAILABLE) return null;
    if (!product) {
      rememberNotFound(barcode);
      return null;
    }

    const defaultLang = await LanguageService.getDefaultCode();
    const translations = buildTranslations(product, barcode, defaultLang);
    // Сеть — до транзакции: держать соединение с БД, пока качается картинка, незачем.
    const image = await OpenFoodFactsService.downloadImage(product.imageUrl);

    let saved = null;
    let createdNew = false;
    try {
      saved = await IngredientModel.createTransaction(async () => {
        // Два одновременных скана одного кода: второй ждёт здесь первого и
        // находит уже созданный товар, а не создаёт дубль.
        await IngredientModel.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`barcode:${barcode}`]);
        const [already] = await IngredientModel.select(
          'WHERE barcode = $1 AND deleted_at IS NULL AND is_public LIMIT 1',
          [barcode]
        );
        if (already) return already;

        const ingredient = new IngredientModel({
          ...product.nutrients,
          barcode,
          kind: 'product',
          source: 'openfoodfacts',
          is_public: true,
          image_url: image,
          default_unit: 'g',
          grams_per_unit: product.servingGrams ? { piece: product.servingGrams } : {}
        });
        await ingredient.save();
        await IngredientTranslationModel.insertMany(translations.map(t => ({ ...t, ingredient_id: ingredient.f.id })));
        createdNew = true;
        return ingredient;
      });
    } finally {
      if (!createdNew) await OpenFoodFactsService.removeImage(image);
    }
    return saved;
  }

  // ---- Админка ----

  // Общие товары по штрихкоду. search — по названию или цифрам штрихкода.
  static async getAdminList({ search, source, lang } = {}) {
    let ids = null;
    if (search) {
      const digits = String(search).replace(/\D/g, '');
      const byName = await IngredientTranslationModel.searchIngredientIds(search);
      const byBarcode = digits.length >= 4
        ? (await IngredientModel.select('WHERE barcode LIKE $1 AND deleted_at IS NULL', [`%${digits}%`])).map(row => row.f.id)
        : [];
      ids = [...new Set([...byName, ...byBarcode])];
    }
    const products = await IngredientModel.getProducts({ source, ids });
    const [authors, resolved] = await Promise.all([
      loadAuthors(products),
      IngredientService.resolveMany(products, lang)
    ]);
    return resolved.map(full => ({ ...full, author: authors.get(full.user_id) || null }));
  }
}
