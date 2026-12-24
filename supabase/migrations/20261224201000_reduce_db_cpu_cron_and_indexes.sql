-- 운영 DB CPU 부하 절감 마이그레이션:
-- 1) 매 1분(* * * * *) 실행되던 process-due-organization-deletions 크론을 매 1시간(0 * * * *)으로 완화
-- 2) 10만 회 이상 풀스캔이 발생한 public.profiles(organization_id) 인덱스 추가
-- 3) 누적된 7일 이전 cron.job_run_details 로그 정리

BEGIN;

-- 1. 조직 삭제 예정일 처리 크론을 매 1분에서 매 1시간(정각)으로 변경
DO $cron$
DECLARE
    v_job_id bigint;
BEGIN
    SELECT j.jobid
    INTO v_job_id
    FROM cron.job j
    WHERE j.jobname = 'process-due-organization-deletions'
    LIMIT 1;

    IF v_job_id IS NOT NULL THEN
        PERFORM cron.unschedule(v_job_id);
    END IF;

    PERFORM cron.schedule(
        'process-due-organization-deletions',
        '0 * * * *',
        'SELECT public.process_due_organization_deletions();'
    );
END;
$cron$;

-- 2. profiles 테이블 organization_id 조회 시 Seq Scan 방지 인덱스 추가
CREATE INDEX IF NOT EXISTS idx_profiles_organization_id
    ON public.profiles (organization_id);

-- 3. 오래된 cron 실행 로그(7일 초과) 정리로 테이블·WAL 부하 경감
DELETE FROM cron.job_run_details
WHERE end_time < now() - interval '7 days';

COMMIT;
