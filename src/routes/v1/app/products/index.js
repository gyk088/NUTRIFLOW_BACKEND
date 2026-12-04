import ProductController from '../../../../controllers/product.js'
import auth from '../../../../hooks/preHendler.js';

// Товары по штрихкоду (см. install/steps/25.sql). Товар — запись ingredient
// с kind = 'product': в каталог и /app/sync не входит, открывается по id
// (GET /app/ingredients/:id) и в составе рецептов.
export default async function appProductRoutes(fastify, _options) {
    // Open Food Facts пускает не больше 100 запросов в минуту с нашего сервера —
    // один IP не должен выбрать этот лимит за всех
    fastify.get('/barcode/:code', {preHandler: [auth()], config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, ProductController.getByBarcode);
}
