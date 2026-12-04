// Лимиты на разбор анализов через Gemini (каждый разбор стоит денег).
//
// 1. План подписки (SubscriptionService, RevenueCat):
//      week    — 1 разбор за 7 дней
//      month   — 2 разбора за 30 дней
//      year    — 2 разбора за 30 дней
//      unknown — 1 разбор за 30 дней (план не удалось определить)
//      none    — без подписки разбор недоступен (402)
//    Считаются удачные разборы и идущие сейчас; неудачные (ошибка Gemini) —
//    нет, чтобы сбой на нашей стороне не съедал лимит пользователя.
// 2. Не больше одного разбора пользователя одновременно.
// 3. Не больше LAB_ATTEMPTS_PER_DAY попыток пользователя за сутки — с
//    неудачными: защита от того, кто нарочно шлёт файлы, которые не
//    разбираются (неудачный разбор тоже тратит токены).
// 4. Не больше LAB_ANALYSES_PER_DAY разборов на весь сервер за сутки — защита
//    кредитов Gemini от множества фальшивых аккаунтов.
//
// Учёт — таблица lab_analysis (install/steps/26.sql): удаление отчёта лимит
// не возвращает.
import LabAnalysisModel from '../models/LabAnalysisModel.js';
import SubscriptionService from './SubscriptionService.js';

export const PLAN_LIMITS = {
  week: { limit: 1, periodDays: 7 },
  month: { limit: 2, periodDays: 30 },
  year: { limit: 2, periodDays: 30 },
  unknown: { limit: 1, periodDays: 30 },
  none: { limit: 0, periodDays: 30 }
};

const ATTEMPTS_PER_DAY = Number(process.env.LAB_ATTEMPTS_PER_DAY) || 5;
const ANALYSES_PER_DAY = Number(process.env.LAB_ANALYSES_PER_DAY) || 300;
// Разбор, который «идёт» дольше этого, считаем оборвавшимся (падение сервера):
// он не блокирует новый разбор и не занимает лимит.
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export class LabQuotaError extends Error {
  constructor(code, message, status, details = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function isLive(row, now) {
  return row.f.status === 'processing' && now - new Date(row.f.ctime).getTime() < STALE_PROCESSING_MS;
}

// Сводка лимита по строкам учёта за последние 30 дней.
function summarize(plan, rows, now = Date.now()) {
  const { limit, periodDays } = PLAN_LIMITS[plan];
  const since = now - periodDays * DAY_MS;
  const counted = rows
    .filter(row => new Date(row.f.ctime).getTime() > since)
    .filter(row => row.f.status === 'done' || isLive(row, now));
  const used = counted.length;
  // Когда освободится место: строки отсортированы от новых к старым; как
  // только limit-я по новизне выйдет из окна, учтённых станет меньше limit.
  let nextAvailableAt = null;
  if (limit > 0 && used >= limit) {
    nextAvailableAt = new Date(new Date(counted[limit - 1].f.ctime).getTime() + periodDays * DAY_MS);
  }
  return { plan, limit, periodDays, used, remaining: Math.max(0, limit - used), nextAvailableAt };
}

export default class LabQuotaService {
  // Для экрана приложения: план и остаток разборов.
  static async getQuota(userId) {
    const plan = await SubscriptionService.getPlan(userId);
    const rows = await LabAnalysisModel.getRecentByUser(userId, 30);
    return summarize(plan, rows);
  }

  // Проверяет лимиты и записывает начатый разбор — атомарно: два
  // одновременных запроса одного пользователя не пройдут оба. Возвращает
  // строку учёта (её нужно закрыть через finish). Бросает LabQuotaError.
  static async reserve(userId) {
    const plan = await SubscriptionService.getPlan(userId);
    if (plan === 'none') {
      throw new LabQuotaError('SUBSCRIPTION_REQUIRED', 'Lab report analysis requires a subscription', 402, { plan });
    }

    return LabAnalysisModel.createTransaction(async () => {
      await LabAnalysisModel.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lab_analysis:${userId}`]);
      const now = Date.now();
      const rows = await LabAnalysisModel.getRecentByUser(userId, 30);

      if (rows.some(row => isLive(row, now))) {
        throw new LabQuotaError('ANALYSIS_IN_PROGRESS', 'Another lab report is being analyzed, please wait', 409);
      }

      const attempts = rows.filter(row => new Date(row.f.ctime).getTime() > now - DAY_MS).length;
      if (attempts >= ATTEMPTS_PER_DAY) {
        throw new LabQuotaError('TOO_MANY_ATTEMPTS', `At most ${ATTEMPTS_PER_DAY} lab report uploads per day`, 429);
      }

      const quota = summarize(plan, rows, now);
      if (quota.remaining <= 0) {
        throw new LabQuotaError('LAB_LIMIT_REACHED', 'Lab report analysis limit reached for your plan', 429, quota);
      }

      if (await LabAnalysisModel.countLastDay() >= ANALYSES_PER_DAY) {
        console.warn(`[lab-quota] server daily limit ${ANALYSES_PER_DAY} reached`);
        throw new LabQuotaError('SERVICE_BUSY', 'Lab report analysis is temporarily unavailable, please try later', 503);
      }

      const analysis = new LabAnalysisModel({ user_id: userId, plan, status: 'processing' });
      await analysis.save();
      return analysis;
    });
  }

  // Закрывает разбор: статус, расход токенов, ошибка.
  static async finish(analysis, { status, reportId, usage, errorMessage }) {
    analysis.f.status = status;
    if (reportId) analysis.f.report_id = reportId;
    if (usage) {
      analysis.f.model = usage.model || null;
      analysis.f.input_tokens = usage.inputTokens ?? null;
      analysis.f.output_tokens = usage.outputTokens ?? null;
      analysis.f.thinking_tokens = usage.thinkingTokens ?? null;
    }
    if (errorMessage) analysis.f.error_message = String(errorMessage).slice(0, 1000);
    await analysis.save();
  }
}
