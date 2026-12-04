import LabReportController from '../../../../controllers/labReport.js'
import auth from '../../../../hooks/preHendler.js';

// Полностью пользовательская сущность — своих анализов, поэтому только под
// /app, без /admin: разбор запускает сам пользователь при загрузке файла.
export default async function appLabReportRoutes(fastify, _options) {
    fastify.get('/', {preHandler: [auth()]}, LabReportController.getAll);
    fastify.get('/quota', {preHandler: [auth()]}, LabReportController.getQuota);
    fastify.get('/results/history', {preHandler: [auth()]}, LabReportController.getResultHistory);
    fastify.get('/:id', {preHandler: [auth()]}, LabReportController.getById);
    // каждый разбор стоит денег (Gemini): кроме лимитов подписки (LabQuotaService)
    // — ограничение частоты по IP против перебора с многих аккаунтов
    fastify.post('/', {preHandler: [auth()], config: {rateLimit: {max: 10, timeWindow: '1 hour'}}}, LabReportController.create);
    fastify.delete('/:id', {preHandler: [auth()]}, LabReportController.remove);
}
