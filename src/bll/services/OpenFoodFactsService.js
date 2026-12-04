// Клиент Open Food Facts (https://world.openfoodfacts.org) — открытая база
// товаров по штрихкоду. Данные под лицензией ODbL: приложение показывает
// «Данные: Open Food Facts» у товаров с source = 'openfoodfacts'.
//
// Правила OFF: в User-Agent — название приложения и контакт; чтение товара —
// не чаще 100 запросов в минуту. Найденный товар сохраняется у нас
// (ProductService), поэтому повторные сканы в OFF не ходят.
import { randomUUID } from 'crypto';
import { writeFile, unlink } from 'fs/promises';
import path from 'path';
import { FILES_DIR } from '../utils/files.js';
import { makeThumb, removeThumb } from '../utils/thumbs.js';

const API_URL = 'https://world.openfoodfacts.org/api/v2/product';
const USER_AGENT = 'NutriFlow/1.0 (yourofferapp@gmail.com)';
const REQUEST_TIMEOUT_MS = 5000;
const IMAGE_TIMEOUT_MS = 5000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_MIME_TO_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

// Наше поле → ключ OFF (значение *_100g в граммах) и множитель в наши
// единицы (см. NUTRIFLOW_FRONTEND/src/services/nutrients.js): г ×1,
// мг ×1000, мкг ×1 000 000. Калории и натрий считаются отдельно.
const G = 1;
const MG = 1000;
const MCG = 1000000;
const NUTRIENT_MAP = {
  protein: ['proteins', G],
  carbs: ['carbohydrates', G],
  fat: ['fat', G],
  fiber: ['fiber', G],
  sugar: ['sugars', G],
  saturated_fat: ['saturated-fat', G],
  cholesterol: ['cholesterol', MG],
  omega_3: ['omega-3-fat', G],
  omega_6: ['omega-6-fat', G],
  omega_9: ['omega-9-fat', G],
  vitamin_a: ['vitamin-a', MCG],
  vitamin_b1: ['vitamin-b1', MG],
  vitamin_b2: ['vitamin-b2', MG],
  vitamin_b3: ['vitamin-pp', MG],
  vitamin_b5: ['pantothenic-acid', MG],
  vitamin_b6: ['vitamin-b6', MG],
  vitamin_b7: ['biotin', MCG],
  vitamin_b9: ['vitamin-b9', MCG],
  vitamin_b12: ['vitamin-b12', MCG],
  vitamin_c: ['vitamin-c', MG],
  vitamin_d: ['vitamin-d', MCG],
  vitamin_e: ['vitamin-e', MG],
  vitamin_k: ['vitamin-k', MCG],
  calcium: ['calcium', MG],
  iron: ['iron', MG],
  magnesium: ['magnesium', MG],
  phosphorus: ['phosphorus', MG],
  potassium: ['potassium', MG],
  zinc: ['zinc', MG],
  copper: ['copper', MG],
  manganese: ['manganese', MG],
  selenium: ['selenium', MCG],
  iodine: ['iodine', MCG]
};

// Число >= 0 или undefined (отсутствующее/кривое значение не передаём —
// в БД у нутриентов DEFAULT 0).
function toAmount(value) {
  const number = typeof value === 'string' ? Number(value.replace(',', '.')) : value;
  return typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : undefined;
}

const round3 = value => Math.round(value * 1000) / 1000;

function mapNutrients(nutriments = {}) {
  const result = {};

  let kcal = toAmount(nutriments['energy-kcal_100g']);
  if (kcal === undefined) {
    const kj = toAmount(nutriments['energy-kj_100g']) ?? toAmount(nutriments['energy_100g']);
    if (kj !== undefined) kcal = kj / 4.184;
  }
  if (kcal !== undefined) result.calories = round3(kcal);

  for (const [field, [key, factor]] of Object.entries(NUTRIENT_MAP)) {
    const value = toAmount(nutriments[`${key}_100g`]);
    if (value !== undefined) result[field] = round3(value * factor);
  }

  // натрий: г → мг; если OFF знает только соль — натрий = соль / 2.5
  const sodium = toAmount(nutriments['sodium_100g']);
  const salt = toAmount(nutriments['salt_100g']);
  if (sodium !== undefined) result.sodium = round3(sodium * MG);
  else if (salt !== undefined) result.sodium = round3((salt / 2.5) * MG);

  return result;
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Ответ fetchProduct, когда OFF недоступен (сеть, таймаут, 5xx) — в отличие
// от null («товара нет») такой результат не запоминается.
export const OFF_UNAVAILABLE = Symbol('OFF_UNAVAILABLE');

function cleanText(value) {
  return typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ') : null;
}

export default class OpenFoodFactsService {
  // Товар по штрихкоду в нашем формате; null — OFF его не знает или у него
  // нет калорий на 100 г; OFF_UNAVAILABLE — OFF недоступен (ошибки сети — не
  // повод отвечать пользователю 500: он сможет создать товар сам).
  // languageCodes — наши языки: для них берутся product_name_<код>.
  // Возвращает { names: { <код>: название }, genericName, brand, nutrients,
  // servingGrams, imageUrl }.
  static async fetchProduct(barcode, languageCodes) {
    const fields = [
      'code', 'product_name', 'generic_name', 'brands', 'serving_quantity', 'image_front_url', 'nutriments',
      ...languageCodes.map(code => `product_name_${code}`)
    ];
    const url = `${API_URL}/${encodeURIComponent(barcode)}?fields=${fields.join(',')}`;

    let body;
    try {
      const response = await fetchWithTimeout(url, REQUEST_TIMEOUT_MS);
      if (response.status === 404) return null;
      if (!response.ok) {
        console.warn(`[openfoodfacts] ${barcode}: HTTP ${response.status}`);
        return OFF_UNAVAILABLE;
      }
      body = await response.json();
    } catch (error) {
      console.warn(`[openfoodfacts] ${barcode}: ${error.name === 'AbortError' ? 'timeout' : error.message}`);
      return OFF_UNAVAILABLE;
    }

    const product = body?.status === 1 ? body.product : null;
    if (!product) return null;

    const nutrients = mapNutrients(product.nutriments);
    if (nutrients.calories === undefined) return null;

    const names = {};
    for (const code of languageCodes) {
      const name = cleanText(product[`product_name_${code}`]);
      if (name) names[code] = name;
    }

    const servingGrams = toAmount(product.serving_quantity);
    return {
      names,
      genericName: cleanText(product.product_name) || cleanText(product.generic_name),
      brand: cleanText(String(product.brands || '').split(',')[0]),
      nutrients,
      servingGrams: servingGrams > 0 ? round3(servingGrams) : null,
      imageUrl: /^https:\/\//.test(product.image_front_url || '') ? product.image_front_url : null
    };
  }

  // Скачивает картинку товара в files/ (с превью) и возвращает имя файла
  // или null. Хотлинк на OFF не делаем: картинка должна жить у нас.
  static async downloadImage(url) {
    if (!url) return null;
    try {
      const response = await fetchWithTimeout(url, IMAGE_TIMEOUT_MS);
      if (!response.ok) return null;
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim();
      const ext = IMAGE_MIME_TO_EXT[mime];
      if (!ext) return null;
      if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;

      const filename = `${randomUUID()}${ext}`;
      await writeFile(path.join(FILES_DIR, filename), buffer);
      await makeThumb(filename);
      return filename;
    } catch (error) {
      console.warn(`[openfoodfacts] image ${url}: ${error.name === 'AbortError' ? 'timeout' : error.message}`);
      return null;
    }
  }

  // Убрать скачанную картинку, если товар так и не сохранили.
  static async removeImage(filename) {
    if (!filename) return;
    await unlink(path.join(FILES_DIR, filename)).catch(() => {});
    await removeThumb(filename);
  }
}
