-- 매주 지정한 요일·시간(KST)에 다음 주 근무표를 서버에서 무인 자동 생성·확정하는 설정 테이블 및 RPC

BEGIN;

CREATE TABLE IF NOT EXISTS public.organization_auto_schedule_configs (
    organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    enabled boolean NOT NULL DEFAULT false,
    run_weekday smallint NOT NULL DEFAULT 5 CHECK (run_weekday BETWEEN 0 AND 6),
    run_hour smallint NOT NULL DEFAULT 9 CHECK (run_hour BETWEEN 0 AND 23),
    auto_confirm_when_no_warnings boolean NOT NULL DEFAULT true,
    disabled_team_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(disabled_team_ids) = 'array'),
    last_run_at timestamptz,
    last_target_week_start date,
    last_run_status text CHECK (last_run_status IS NULL OR last_run_status IN ('success', 'partial', 'skipped', 'error')),
    last_run_summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(last_run_summary) = 'object'),
    updated_by uuid REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_auto_schedule_configs ENABLE ROW LEVEL SECURITY;

-- 클라이언트는 아래 SECURITY DEFINER RPC를 통해서만 접근합니다.
REVOKE ALL PRIVILEGES ON TABLE public.organization_auto_schedule_configs
    FROM PUBLIC, anon, authenticated;

-- 현재 로그인한 관리자의 회사 자동 생성 설정을 조회합니다.
CREATE OR REPLACE FUNCTION public.get_my_organization_auto_schedule_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_uid uuid := auth.uid();
    v_org_id uuid;
    v_row public.organization_auto_schedule_configs%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_org_id
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF v_org_id IS NULL THEN
        RETURN jsonb_build_object(
            'organization_id', null,
            'enabled', false,
            'run_weekday', 5,
            'run_hour', 9,
            'auto_confirm_when_no_warnings', true,
            'disabled_team_ids', '[]'::jsonb,
            'last_run_at', null,
            'last_target_week_start', null,
            'last_run_status', null,
            'last_run_summary', '{}'::jsonb
        );
    END IF;

    SELECT * INTO v_row
    FROM public.organization_auto_schedule_configs c
    WHERE c.organization_id = v_org_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'organization_id', v_org_id,
            'enabled', false,
            'run_weekday', 5,
            'run_hour', 9,
            'auto_confirm_when_no_warnings', true,
            'disabled_team_ids', '[]'::jsonb,
            'last_run_at', null,
            'last_target_week_start', null,
            'last_run_status', null,
            'last_run_summary', '{}'::jsonb
        );
    END IF;

    RETURN jsonb_build_object(
        'organization_id', v_row.organization_id,
        'enabled', v_row.enabled,
        'run_weekday', v_row.run_weekday,
        'run_hour', v_row.run_hour,
        'auto_confirm_when_no_warnings', v_row.auto_confirm_when_no_warnings,
        'disabled_team_ids', v_row.disabled_team_ids,
        'last_run_at', v_row.last_run_at,
        'last_target_week_start', v_row.last_target_week_start,
        'last_run_status', v_row.last_run_status,
        'last_run_summary', v_row.last_run_summary,
        'updated_at', v_row.updated_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_organization_auto_schedule_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_organization_auto_schedule_config() TO authenticated;

-- 현재 로그인한 관리자가 회사 자동 생성 설정을 저장합니다.
CREATE OR REPLACE FUNCTION public.save_my_organization_auto_schedule_config(
    p_enabled boolean,
    p_run_weekday smallint,
    p_run_hour smallint,
    p_auto_confirm_when_no_warnings boolean DEFAULT true,
    p_disabled_team_ids jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_uid uuid := auth.uid();
    v_org_id uuid;
    v_is_admin boolean := false;
    v_clean_disabled jsonb := COALESCE(p_disabled_team_ids, '[]'::jsonb);
    v_row public.organization_auto_schedule_configs%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_org_id
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF v_org_id IS NULL THEN
        RAISE EXCEPTION '소속된 회사가 없습니다.';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.organizations o
        LEFT JOIN public.profiles p ON p.id = v_uid
        WHERE o.id = v_org_id
          AND (
              o.owner_id = v_uid
              OR lower(COALESCE(p.role, '')) IN ('owner', 'admin', 'manager')
          )
    ) INTO v_is_admin;

    IF NOT v_is_admin THEN
        RAISE EXCEPTION '관리자 권한이 필요합니다.';
    END IF;

    IF p_run_weekday < 0 OR p_run_weekday > 6 THEN
        RAISE EXCEPTION '실행 요일은 0(일)~6(토) 사이여야 합니다.';
    END IF;

    IF p_run_hour < 0 OR p_run_hour > 23 THEN
        RAISE EXCEPTION '실행 시각은 0~23시 사이여야 합니다.';
    END IF;

    IF jsonb_typeof(v_clean_disabled) <> 'array' THEN
        v_clean_disabled := '[]'::jsonb;
    END IF;

    INSERT INTO public.organization_auto_schedule_configs (
        organization_id,
        enabled,
        run_weekday,
        run_hour,
        auto_confirm_when_no_warnings,
        disabled_team_ids,
        updated_by,
        updated_at
    )
    VALUES (
        v_org_id,
        COALESCE(p_enabled, false),
        p_run_weekday,
        p_run_hour,
        COALESCE(p_auto_confirm_when_no_warnings, true),
        v_clean_disabled,
        v_uid,
        now()
    )
    ON CONFLICT (organization_id) DO UPDATE SET
        enabled = EXCLUDED.enabled,
        run_weekday = EXCLUDED.run_weekday,
        run_hour = EXCLUDED.run_hour,
        auto_confirm_when_no_warnings = EXCLUDED.auto_confirm_when_no_warnings,
        disabled_team_ids = EXCLUDED.disabled_team_ids,
        updated_by = EXCLUDED.updated_by,
        updated_at = now()
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'organization_id', v_row.organization_id,
        'enabled', v_row.enabled,
        'run_weekday', v_row.run_weekday,
        'run_hour', v_row.run_hour,
        'auto_confirm_when_no_warnings', v_row.auto_confirm_when_no_warnings,
        'disabled_team_ids', v_row.disabled_team_ids,
        'last_run_at', v_row.last_run_at,
        'last_target_week_start', v_row.last_target_week_start,
        'last_run_status', v_row.last_run_status,
        'last_run_summary', v_row.last_run_summary,
        'updated_at', v_row.updated_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_my_organization_auto_schedule_config(boolean, smallint, smallint, boolean, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_organization_auto_schedule_config(boolean, smallint, smallint, boolean, jsonb) TO authenticated;

COMMIT;
