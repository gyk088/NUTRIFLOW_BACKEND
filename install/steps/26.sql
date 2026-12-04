-- step 26: учёт разборов анализов через Gemini (лимиты и расход).
--
-- Каждый разбор стоит денег (Gemini API), поэтому сервер ограничивает их:
-- по плану подписки пользователя (RevenueCat), не больше одного разбора
-- одновременно, не больше нескольких попыток в сутки и общий суточный предел
-- на весь сервер (см. LabQuotaService).
--
-- Учёт — отдельная таблица, а не lab_report: отчёт пользователь может удалить
-- (DELETE /app/lab-reports/:id удаляет строку), а использованный разбор
-- должен остаться в счёте. Поэтому report_id без внешнего ключа.
--
--   status        — processing | done | failed (как у отчёта)
--   plan          — план подписки на момент разбора: week | month | year | unknown
--   input_tokens / output_tokens / thinking_tokens — расход по usageMetadata
--                   Gemini (thinking — часть output, считается по цене выхода)
--
-- ON DELETE CASCADE: при удалении аккаунта учёт удаляется вместе с ним.

BEGIN;

CREATE TABLE lab_analysis (
    id              uuid DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id         uuid NOT NULL REFERENCES my_user(id) ON DELETE CASCADE,
    report_id       uuid,
    status          text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'done', 'failed')),
    plan            text,
    model           text,
    input_tokens    integer,
    output_tokens   integer,
    thinking_tokens integer,
    error_message   text,
    ctime           timestamp(6) with time zone NOT NULL DEFAULT now(),
    utime           timestamp(6) with time zone
);

CREATE INDEX lab_analysis_user_ctime_idx ON lab_analysis (user_id, ctime);
CREATE INDEX lab_analysis_ctime_idx ON lab_analysis (ctime);

GRANT SELECT, UPDATE, INSERT, DELETE ON TABLE lab_analysis TO @@DBUSER@@;

COMMENT ON TABLE  lab_analysis                 IS 'Учёт разборов анализов через Gemini: лимиты подписки и расход токенов. Не удаляется вместе с отчётом';
COMMENT ON COLUMN lab_analysis.report_id       IS 'lab_report.id (без FK: отчёт можно удалить, учёт остаётся)';
COMMENT ON COLUMN lab_analysis.status          IS 'processing | done | failed';
COMMENT ON COLUMN lab_analysis.plan            IS 'План подписки на момент разбора: week | month | year | unknown';
COMMENT ON COLUMN lab_analysis.input_tokens    IS 'usageMetadata.promptTokenCount';
COMMENT ON COLUMN lab_analysis.output_tokens   IS 'usageMetadata.candidatesTokenCount + thoughtsTokenCount (всё, что оплачивается по цене выхода)';
COMMENT ON COLUMN lab_analysis.thinking_tokens IS 'usageMetadata.thoughtsTokenCount';

COMMIT;
