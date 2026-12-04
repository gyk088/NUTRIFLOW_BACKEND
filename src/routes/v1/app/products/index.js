import ProductController from '../../../../controllers/product.js'
import auth from '../../../../hooks/preHendler.js';

// Товары по штрихкоду (см. install/steps/25.sql). Товар — запись ingredient
// с kind = 'product': в каталог и /app/sync не входит, открывается по id
// (GET /app/ingredients/:id) и в составе рецептов.
export default async function appProductRoutes(fastify, _options) {
    fastify.get('/barcode/:code', {preHandler: [auth()]}, ProductController.getByBarcode);
}
