BEGIN;

-- 1. Add account-level fields shared with the daily inspection form.
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS transport_company_name text,
    ADD COLUMN IF NOT EXISTS daily_inspection_identity_updated_at timestamptz;

COMMENT ON COLUMN public.profiles.transport_company_name
    IS '일상점검표와 연동되는 계정 운송사업자명';

COMMENT ON COLUMN public.profiles.daily_inspection_identity_updated_at
    IS '운전자 신원정보의 서버 기준 최종 수정 시각(동시 수정 충돌 방지용)';


-- 2. Backfill only missing profile fields from the newest inspection record.
-- Existing profile values are preserved.
WITH latest_inspection AS (
    SELECT DISTINCT ON (d.user_id)
        d.user_id,
        NULLIF(BTRIM(d.driver_name), '') AS driver_name,
        NULLIF(BTRIM(d.transport_company_name), '') AS transport_company_name,
        NULLIF(BTRIM(d.vehicle_number), '') AS vehicle_number,
        COALESCE(
            d.updated_at,
            d.completed_at,
            d.created_at,
            now()
        ) AS identity_updated_at
    FROM public.daily_inspection_records AS d
    ORDER BY
        d.user_id,
        d.inspection_date DESC,
        d.updated_at DESC,
        d.completed_at DESC,
        d.id DESC
)
UPDATE public.profiles AS p
SET
    full_name = COALESCE(
        NULLIF(BTRIM(p.full_name), ''),
        latest.driver_name
    ),
    transport_company_name = COALESCE(
        NULLIF(BTRIM(p.transport_company_name), ''),
        latest.transport_company_name
    ),
    vehicle_number = COALESCE(
        NULLIF(BTRIM(p.vehicle_number), ''),
        latest.vehicle_number
    ),
    daily_inspection_identity_updated_at = GREATEST(
        COALESCE(
            p.daily_inspection_identity_updated_at,
            '-infinity'::timestamptz
        ),
        latest.identity_updated_at
    )
FROM latest_inspection AS latest
WHERE p.id = latest.user_id
  AND (
      (
          NULLIF(BTRIM(p.full_name), '') IS NULL
          AND latest.driver_name IS NOT NULL
      )
      OR (
          NULLIF(BTRIM(p.transport_company_name), '') IS NULL
          AND latest.transport_company_name IS NOT NULL
      )
      OR (
          NULLIF(BTRIM(p.vehicle_number), '') IS NULL
          AND latest.vehicle_number IS NOT NULL
      )
  );


-- 3. The server owns the profile version timestamp.
-- Clients may not directly alter the timestamp without changing identity fields.
CREATE OR REPLACE FUNCTION public.guard_profile_identity_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
    identity_changed boolean;
BEGIN
    identity_changed :=
        NEW.full_name IS DISTINCT FROM OLD.full_name
        OR NEW.transport_company_name IS DISTINCT FROM OLD.transport_company_name
        OR NEW.vehicle_number IS DISTINCT FROM OLD.vehicle_number;

    IF identity_changed THEN
        NEW.daily_inspection_identity_updated_at := GREATEST(
            clock_timestamp(),
            COALESCE(
                OLD.daily_inspection_identity_updated_at + interval '1 microsecond',
                '-infinity'::timestamptz
            )
        );
    ELSIF NEW.daily_inspection_identity_updated_at
          IS DISTINCT FROM OLD.daily_inspection_identity_updated_at THEN
        NEW.daily_inspection_identity_updated_at :=
            OLD.daily_inspection_identity_updated_at;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS profiles_identity_timestamp_guard
    ON public.profiles;

CREATE TRIGGER profiles_identity_timestamp_guard
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.guard_profile_identity_timestamp();


-- 4. Compare-and-set RPC: update only if the profile still has the version
-- that this device last read. This avoids trusting a mobile device's clock.
CREATE OR REPLACE FUNCTION public.sync_my_daily_inspection_identity(
    p_full_name text,
    p_transport_company_name text,
    p_vehicle_number text,
    p_expected_identity_updated_at timestamptz
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_updated_rows integer;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    IF NULLIF(BTRIM(p_full_name), '') IS NULL
       OR CHAR_LENGTH(BTRIM(p_full_name)) > 60 THEN
        RAISE EXCEPTION '운전자명은 1~60자로 입력해주세요.';
    END IF;

    IF CHAR_LENGTH(BTRIM(COALESCE(p_transport_company_name, ''))) > 100 THEN
        RAISE EXCEPTION '운송사업자명은 100자 이내로 입력해주세요.';
    END IF;

    IF CHAR_LENGTH(BTRIM(COALESCE(p_vehicle_number, ''))) > 30 THEN
        RAISE EXCEPTION '차량번호는 30자 이내로 입력해주세요.';
    END IF;

    -- Atomic optimistic concurrency check. PostgreSQL re-evaluates this
    -- predicate after waiting for a concurrent UPDATE of the same profile row.
    UPDATE public.profiles
    SET
        full_name = BTRIM(p_full_name),
        transport_company_name =
            NULLIF(BTRIM(COALESCE(p_transport_company_name, '')), ''),
        vehicle_number =
            NULLIF(BTRIM(COALESCE(p_vehicle_number, '')), '')
    WHERE id = v_user_id
      AND daily_inspection_identity_updated_at
          IS NOT DISTINCT FROM p_expected_identity_updated_at;

    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;

    IF v_updated_rows = 0 THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.profiles AS p
            WHERE p.id = v_user_id
        ) THEN
            RAISE EXCEPTION '계정 프로필을 찾을 수 없습니다.';
        END IF;

        RETURN 'stale';
    END IF;

    RETURN 'updated';
END;
$function$;


-- 5. Least-privilege grants. The timestamp is written only by the trigger.
-- Existing RLS policies remain unchanged and continue to restrict access
-- to the authenticated user's own profile row.
GRANT UPDATE (transport_company_name)
ON TABLE public.profiles TO authenticated;

REVOKE ALL ON FUNCTION
    public.sync_my_daily_inspection_identity(text, text, text, timestamptz)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
    public.sync_my_daily_inspection_identity(text, text, text, timestamptz)
TO authenticated;

REVOKE ALL ON FUNCTION
    public.guard_profile_identity_timestamp()
FROM PUBLIC, anon, authenticated;

COMMIT;
