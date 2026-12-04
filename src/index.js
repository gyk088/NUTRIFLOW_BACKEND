import './env.js'
import Fastify from 'fastify'
import authRoutes from './routes/v1/auth/index.js'
// Для мобильного приложения — только чтение каталогов + свой профиль (auth()).
import appUserRoutes from './routes/v1/app/users/index.js'
import appIngredientRoutes from './routes/v1/app/ingredients/index.js'
import appProductRoutes from './routes/v1/app/products/index.js'
import appRecipeRoutes from './routes/v1/app/recipes/index.js'
import appArticleRoutes from './routes/v1/app/articles/index.js'
import appLabReportRoutes from './routes/v1/app/labReports/index.js'
import appTagRoutes from './routes/v1/app/tags/index.js'
import appLanguageRoutes from './routes/v1/app/languages/index.js'
import appTranslationRoutes from './routes/v1/app/translations/index.js'
import appDictionaryRoutes from './routes/v1/app/dictionaries/index.js'
import appSyncRoutes from './routes/v1/app/sync/index.js'
import appUserDataRoutes from './routes/v1/app/userData/index.js'
import appFileRoutes from './routes/v1/app/files/index.js'
// Для админ-панели — запись контента + управление пользователями (admin+/super_admin).
import adminUserRoutes from './routes/v1/admin/users/index.js'
import adminIngredientRoutes from './routes/v1/admin/ingredients/index.js'
import adminProductRoutes from './routes/v1/admin/products/index.js'
import adminRecipeRoutes from './routes/v1/admin/recipes/index.js'
import adminArticleRoutes from './routes/v1/admin/articles/index.js'
import adminTagRoutes from './routes/v1/admin/tags/index.js'
import adminLanguageRoutes from './routes/v1/admin/languages/index.js'
import adminTranslationRoutes from './routes/v1/admin/translations/index.js'
import adminFileRoutes from './routes/v1/admin/files/index.js'
// import exampleRoutes from './routes/v1/_example/index.js' // раскомментируйте, переименовав папку/файлы под сущность

import fastifyMultipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fastifyView from '@fastify/view'
import ejs from 'ejs'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import PgObject from 'pgobject';
import { Pool, types } from 'pg'
import { fileURLToPath } from 'url'
import path from 'path'
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// По умолчанию node-postgres парсит DATE (OID 1082) в JS Date по ПОЛУНОЧИ
// ЛОКАЛЬНОГО времени сервера, а при сериализации в JSON (всегда UTC) дата
// может съехать на день назад/вперёд в зависимости от таймзоны сервера
// (напр. lab_report.taken_at). Отдаём DATE как есть, строкой 'YYYY-MM-DD' —
// без создания Date и, соответственно, без завязки на таймзону.
types.setTypeParser(1082, (value) => value);

const fastify = Fastify({
  logger: true,
  // За nginx-реверс-прокси — иначе request.protocol всегда 'http'
  trustProxy: true
})

fastify.register(fastifyMultipart, {
  limits: {
    fileSize: 5 * 1024 * 1024 // 5 МБ
  }
})

// Ограничение частоты по IP — только для маршрутов с config.rateLimit (вход,
// регистрация, сброс пароля, загрузка анализов, поиск по штрихкоду). IP —
// из X-Forwarded-For от nginx (trustProxy). Счётчики в памяти процесса.
await fastify.register(rateLimit, {
  global: false,
  errorResponseBuilder: (request, context) => ({
    statusCode: 429,
    error: 'Too many requests, please try again later',
    code: 'TOO_MANY_REQUESTS',
    retryAfter: Math.ceil(context.ttl / 1000)
  })
})

await fastify.register(cors, {
  origin: true, // TODO: сузить до конкретных доменов в проде
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
})

// раздача загруженных файлов
await fastify.register(fastifyStatic, {
  root: path.join(__dirname, '..', 'files'),
  prefix: '/files/',
})

// статика (css/js) для серверно рендерённых публичных страниц
await fastify.register(fastifyStatic, {
  root: path.join(__dirname, '..', 'public'),
  prefix: '/static/',
  decorateReply: false,
})

// шаблонизатор для серверно рендерённых публичных страниц (см. src/views)
await fastify.register(fastifyView, {
  engine: { ejs },
  root: path.join(__dirname, 'views'),
})

fastify.register(authRoutes, { prefix: '/api/v1/auth' })

fastify.register(appUserRoutes, { prefix: '/api/v1/app/users' })
fastify.register(appUserDataRoutes, { prefix: '/api/v1/app/user-data' })
fastify.register(appIngredientRoutes, { prefix: '/api/v1/app/ingredients' })
fastify.register(appProductRoutes, { prefix: '/api/v1/app/products' })
fastify.register(appRecipeRoutes, { prefix: '/api/v1/app/recipes' })
fastify.register(appArticleRoutes, { prefix: '/api/v1/app/articles' })
fastify.register(appLabReportRoutes, { prefix: '/api/v1/app/lab-reports' })
fastify.register(appTagRoutes, { prefix: '/api/v1/app/tags' })
fastify.register(appLanguageRoutes, { prefix: '/api/v1/app/languages' })
fastify.register(appTranslationRoutes, { prefix: '/api/v1/app/translations' })
fastify.register(appDictionaryRoutes, { prefix: '/api/v1/app/dictionaries' })
fastify.register(appSyncRoutes, { prefix: '/api/v1/app/sync' })
fastify.register(appFileRoutes, { prefix: '/api/v1/app/files' })

fastify.register(adminUserRoutes, { prefix: '/api/v1/admin/users' })
fastify.register(adminIngredientRoutes, { prefix: '/api/v1/admin/ingredients' })
fastify.register(adminProductRoutes, { prefix: '/api/v1/admin/products' })
fastify.register(adminRecipeRoutes, { prefix: '/api/v1/admin/recipes' })
fastify.register(adminArticleRoutes, { prefix: '/api/v1/admin/articles' })
fastify.register(adminTagRoutes, { prefix: '/api/v1/admin/tags' })
fastify.register(adminLanguageRoutes, { prefix: '/api/v1/admin/languages' })
fastify.register(adminTranslationRoutes, { prefix: '/api/v1/admin/translations' })
fastify.register(adminFileRoutes, { prefix: '/api/v1/admin/files' })
// fastify.register(exampleRoutes, { prefix: '/api/v1/items' })

function connectToDatabase() {
  const client = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASS,
    port: process.env.DB_PORT,
  });
  PgObject.setClient(client);
  // Лог запросов pgobject пишет и значения параметров (токены сессий, хэши
  // паролей) — в продакшене выключен.
  PgObject.setLog(false);

  // С выключенным логом pgobject 3 не логирует и ошибки SQL, а контроллеры
  // отвечают 400 без записи в лог. Логируем ошибки сами — только текст
  // запроса, без значений. Все запросы моделей (select/insert/update/delete/
  // query) идут через PgObject.query.
  const query = PgObject.query;
  PgObject.query = async function (queryStr, values, classObj) {
    try {
      return await query.call(this, queryStr, values, classObj);
    } catch (error) {
      fastify.log.error({ err: error, sql: queryStr }, 'SQL error');
      throw error;
    }
  };
}

const start = async () => {
  try {
    connectToDatabase();
    // FASTIFY_HOST=127.0.0.1 — принимать запросы только от nginx на этом же
    // сервере: иначе в обход nginx можно подделать X-Forwarded-For и обойти
    // ограничения частоты по IP.
    await fastify.listen({ port: process.env.FASTIFY_PORT, host: process.env.FASTIFY_HOST || '0.0.0.0' })
    console.log(`Server is running on http://localhost:${process.env.FASTIFY_PORT}`)
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}
start()
