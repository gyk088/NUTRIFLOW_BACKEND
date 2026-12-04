import ProductService from '../bll/services/ProductService.js';
import { NotFoundError } from '../bll/utils/ownership.js';

function sendError(reply, error) {
    if (error.code === 'PRODUCT_NOT_FOUND') return reply.code(404).send({ error: error.code });
    if (error instanceof NotFoundError) return reply.code(404).send({ error: error.message });
    if (error.code === 'INVALID_BARCODE') return reply.code(400).send({ error: error.message, code: error.code });
    return reply.code(400).send({ error: error.message });
}

export default class ProductController {
    // Товар по штрихкоду: свой → общий у нас → Open Food Facts. ?lang=
    static async getByBarcode(request, reply) {
        try {
            return await ProductService.findByBarcode(request.params.code, request.user.f.id, request.query.lang);
        } catch (error) {
            sendError(reply, error);
        }
    }

    // Админка: общие товары. ?search= (название или цифры штрихкода), ?source=, ?lang=
    static async getAdminList(request, reply) {
        try {
            const { search, source, lang } = request.query;
            return await ProductService.getAdminList({ search, source, lang });
        } catch (error) {
            sendError(reply, error);
        }
    }
}
