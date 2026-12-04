// План подписки пользователя по данным RevenueCat.
//
// Подписку оформляет мобильное приложение (RevenueCat SDK), а приложение
// вызывает Purchases.logIn(user.id) — поэтому app_user_id в RevenueCat равен
// нашему my_user.id и сервер может сам спросить RevenueCat о подписке.
// Плану, который присылает приложение, верить нельзя: его легко подменить.
//
// Планы: week | month | year — активная подписка; none — подписки нет;
// unknown — план не удалось определить (RevenueCat недоступен, ключ не
// настроен, пробный период без признака длительности) — для него свой,
// самый строгий лимит (см. LabQuotaService).
//
// REVENUECAT_SECRET_KEY — секретный ключ (Project settings → API keys →
// Secret API key, sk_...). Только для сервера, в приложение не попадает.

const API_URL = 'https://api.revenuecat.com/v1/subscribers';
const REQUEST_TIMEOUT_MS = 5000;
// Подписка есть — помним 10 минут; нет — 30 секунд, чтобы только что
// оплативший пользователь не ждал.
const ACTIVE_TTL_MS = 10 * 60 * 1000;
const NONE_TTL_MS = 30 * 1000;
const cache = new Map();

const PLAN_PRIORITY = ['year', 'month', 'week'];

// Длительность по идентификатору продукта (App Store: "nutriflow_monthly",
// Google Play: "premium:monthly"), иначе по сроку оплаченного периода.
function planOfSubscription(productId, sub) {
  const id = productId.toLowerCase();
  if (/year|annual|p1y|12m/.test(id)) return 'year';
  if (/month|p1m|1m\b/.test(id)) return 'month';
  if (/week|p1w|7d/.test(id)) return 'week';

  // в пробный период срок — это длина пробного периода, а не подписки
  if (sub.period_type === 'trial') return 'unknown';
  const start = Date.parse(sub.purchase_date);
  const end = Date.parse(sub.expires_date);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'unknown';
  const days = (end - start) / 86400000;
  if (days <= 10) return 'week';
  if (days <= 45) return 'month';
  return 'year';
}

function isActive(sub, now) {
  if (sub.refunded_at) return false;
  const expires = sub.expires_date ? Date.parse(sub.expires_date) : Infinity;
  const grace = sub.grace_period_expires_date ? Date.parse(sub.grace_period_expires_date) : 0;
  return expires > now || grace > now;
}

// Самый ценный активный план из ответа RevenueCat (`subscriber`).
export function planFromSubscriber(subscriber, now = Date.now()) {
  const plans = Object.entries(subscriber?.subscriptions || {})
    .filter(([, sub]) => isActive(sub, now))
    .map(([productId, sub]) => planOfSubscription(productId, sub));
  if (!plans.length) return 'none';
  return PLAN_PRIORITY.find(plan => plans.includes(plan)) || 'unknown';
}

export default class SubscriptionService {
  static async getPlan(userId) {
    const secret = process.env.REVENUECAT_SECRET_KEY;
    if (!secret) return 'unknown';

    const cached = cache.get(userId);
    if (cached && cached.until > Date.now()) return cached.plan;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${API_URL}/${encodeURIComponent(userId)}`, {
        headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
        signal: controller.signal
      });
      if (!response.ok) {
        console.warn(`[revenuecat] user ${userId}: HTTP ${response.status}`);
        return 'unknown';
      }
      const body = await response.json();
      const plan = planFromSubscriber(body.subscriber);
      if (plan !== 'unknown') {
        cache.set(userId, { plan, until: Date.now() + (plan === 'none' ? NONE_TTL_MS : ACTIVE_TTL_MS) });
      }
      return plan;
    } catch (error) {
      console.warn(`[revenuecat] user ${userId}: ${error.name === 'AbortError' ? 'timeout' : error.message}`);
      return 'unknown';
    } finally {
      clearTimeout(timer);
    }
  }
}
