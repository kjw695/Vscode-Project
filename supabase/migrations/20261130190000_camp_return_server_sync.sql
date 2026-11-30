-- 로그인 사용자의 채번 기록을 여러 기기에서 공유하고 서버를 단일 기준 데이터로 사용합니다.
BEGIN;

ALTER TABLE public.camp_return_records
    ADD COLUMN IF NOT EXISTS target_date date,
    ADD COLUMN IF NOT EXISTS client_record_key text;

CREATE UNIQUE INDEX IF NOT EXISTS camp_return_records_user_client_key_uidx
    ON public.camp_return_records (user_id, client_record_key)
    WHERE client_record_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS camp_return_records_user_target_date_idx
    ON public.camp_return_records (user_id, target_date DESC);

ALTER TABLE public.camp_return_records REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'camp_return_records'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.camp_return_records;
    END IF;
END $$;

COMMENT ON TABLE public.camp_return_records IS
    '로그인 계정의 채번 요청 기록. 요청 횟수와 수량 통계의 단일 기준 데이터이며, Google Forms 제출 여부와 무관합니다.';

COMMIT;
