import AuthController from '../../../controllers/auth.js'
import auth from '../../../hooks/preHendler.js';

// Лимиты частоты по IP (см. rateLimit в src/index.js) — против подбора
// паролей и массовой регистрации аккаунтов. С запасом: за одним IP мобильного
// оператора могут быть многие пользователи.
const limit = (max, timeWindow) => ({ config: { rateLimit: { max, timeWindow } } });

export default async function authRoutes(fastify, _options) {
    fastify.post('/login', limit(20, '15 minutes'), AuthController.loginByPassword)
    fastify.post('/register', limit(10, '1 hour'), AuthController.register)
    fastify.post('/google', limit(30, '15 minutes'), AuthController.loginWithGoogle)
    fastify.post('/apple', limit(30, '15 minutes'), AuthController.loginWithApple)
    fastify.post('/forgot-password', limit(5, '1 hour'), AuthController.requestPasswordReset)
    fastify.post('/reset-password', limit(10, '1 hour'), AuthController.resetPassword)
    fastify.post('/change-password', {preHandler: [auth()], ...limit(10, '1 hour')}, AuthController.changePassword)
    fastify.get('/sessions', {preHandler: [auth()]}, AuthController.getSessions)
    fastify.post('/sessions/revoke', {preHandler: [auth()]}, AuthController.revokeSession)
    fastify.post('/sessions/revoke-others', {preHandler: [auth()]}, AuthController.revokeOtherSessions)
}
