import LabReportService, { LabFileError } from '../bll/services/LabReportService.js';
import LabQuotaService, { LabQuotaError } from '../bll/services/LabQuotaService.js';

export default class LabReportController {
    static async create(request, reply) {
        try {
            const file = await request.file();
            const report = await LabReportService.create(request.user.f.id, file, request.query.lang);
            return report;
        } catch (error) {
            // 402 SUBSCRIPTION_REQUIRED, 409 ANALYSIS_IN_PROGRESS,
            // 429 LAB_LIMIT_REACHED / TOO_MANY_ATTEMPTS, 503 SERVICE_BUSY
            if (error instanceof LabQuotaError) {
                return reply.code(error.status).send({ error: error.message, code: error.code, ...error.details });
            }
            if (error instanceof LabFileError) {
                return reply.code(400).send({ error: error.message, code: error.code });
            }
            reply.code(400).send({ error: error.message });
        }
    }

    // План подписки и остаток разборов — чтобы приложение показало его до загрузки.
    static async getQuota(request, reply) {
        try {
            return await LabQuotaService.getQuota(request.user.f.id);
        } catch (error) {
            reply.code(400).send({ error: error.message });
        }
    }

    static async getById(request, reply) {
        try {
            const { id } = request.params;
            const report = await LabReportService.getFullById(id, request.user.f.id);
            return report;
        } catch (error) {
            reply.code(404).send({ error: error.message });
        }
    }

    static async getAll(request, reply) {
        try {
            const reports = await LabReportService.getAll(request.user.f.id);
            return reports;
        } catch (error) {
            reply.code(400).send({ error: error.message });
        }
    }

    static async remove(request, reply) {
        try {
            const { id } = request.params;
            const result = await LabReportService.remove(id, request.user.f.id);
            return result;
        } catch (error) {
            reply.code(400).send({ error: error.message });
        }
    }

    static async getResultHistory(request, reply) {
        try {
            const { name } = request.query;
            const history = await LabReportService.getResultHistory(request.user.f.id, name);
            return history;
        } catch (error) {
            reply.code(400).send({ error: error.message });
        }
    }
}
