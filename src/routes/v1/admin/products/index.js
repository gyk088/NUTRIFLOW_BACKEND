import ProductController from '../../../../controllers/product.js'
import auth from '../../../../hooks/preHendler.js';
import { ADMIN_AND_ABOVE } from '../../../../bll/utils/const.js';

// Общие товары по штрихкоду для админки. Создание и правка — через
// /admin/ingredients (поля barcode и kind).
export default async function adminProductRoutes(fastify, _options) {
    fastify.get('/', {preHandler: [auth(ADMIN_AND_ABOVE)]}, ProductController.getAdminList);
}
