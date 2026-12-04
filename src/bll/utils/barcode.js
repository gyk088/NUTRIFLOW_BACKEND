// Штрихкоды товаров: EAN-8, UPC-A (12), EAN-13, GTIN-14.
//
// UPC-A приводим к EAN-13 с ведущим 0: iOS отдаёт такой код как EAN-13, а
// Android — как 12-значный UPC-A. Без приведения один товар находился бы
// не на всех телефонах. Open Food Facts тоже хранит его 13-значным.

export class InvalidBarcodeError extends Error {
  constructor(message = 'barcode must be 8, 12, 13 or 14 digits with a valid check digit') {
    super(message);
    this.code = 'INVALID_BARCODE';
  }
}

// Контрольная цифра GTIN: веса 3 и 1 справа налево, без последней цифры.
function hasValidCheckDigit(code) {
  const digits = code.split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  digits.reverse().forEach((digit, i) => { sum += digit * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === check;
}

// Возвращает нормализованный код или бросает InvalidBarcodeError.
export function normalizeBarcode(value) {
  const code = String(value ?? '').trim();
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) throw new InvalidBarcodeError();
  if (!hasValidCheckDigit(code)) throw new InvalidBarcodeError();
  return code.length === 12 ? `0${code}` : code;
}

// Коды «ограниченного обращения»: магазин печатает их сам (весовой товар,
// часто с весом или ценой внутри кода), и один код в разных магазинах — разные
// товары. Искать их в общей базе (Open Food Facts) и делать общими нельзя;
// свой товар с таким кодом пользователь завести может.
// EAN-13: префикс 2 и 02/04 (UPC-A с number system 2/4); EAN-8: префикс 0 и 2.
export function isRestrictedBarcode(code) {
  if (code.length === 13) return code[0] === '2' || code.startsWith('02') || code.startsWith('04');
  if (code.length === 8) return code[0] === '0' || code[0] === '2';
  return false;
}

// Для полей формы: пусто → null, иначе нормализованный код.
export function normalizeOptionalBarcode(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  return normalizeBarcode(value);
}
