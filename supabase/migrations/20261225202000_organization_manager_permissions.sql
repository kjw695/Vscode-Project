-- 지역/팀별 중간 관리자(팀장) 권한 분리 스키마 및 보안 RPC 마이그레이션
-- 대표(Owner)가 회사 규모에 맞춰 팀장별 담당 범위(전체 / 특정 지역 / 특정 팀)와
-- 세부 권한(근무표 / 휴무 승인 / 직원 관리 / 노선·우편번호 관리)을 자유롭게 설정할 수 있습니다.

BEGIN;

-- 1. 팀장(중간 관리자) 권한 테이블
CREATE TABLE IF NOT EXISTS public.organization_managers (
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    scope_type text NOT NULL DEFAULT 'regions' CHECK (scope_type IN ('all', 'regions', 'teams')),
    managed_regions text[] NOT NULL DEFAULT '{}'::text[],
    managed_team_ids text[] NOT NULL DEFAULT '{}'::text[],
    permissions jsonb NOT NULL DEFAULT '{"schedule":true,"requests":true,"employees":true,"routes":true}'::jsonb
        CHECK (jsonb_typeof(permissions) = 'object'),
    created_by uuid REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_organization_managers_user_id
    ON public.organization_managers (user_id);

ALTER TABLE public.organization_managers ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.organization_managers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.organization_managers TO authenticated;

DROP POLICY IF EXISTS organization_managers_select_owner_or_self ON public.organization_managers;
CREATE POLICY organization_managers_select_owner_or_self
    ON public.organization_managers
    FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR public.is_current_user_organization_owner(organization_id)
    );

-- 2. 현재 로그인 사용자가 회사 관리자(대표 또는 지정 팀장)인지 판별하는 헬퍼
CREATE OR REPLACE FUNCTION public.is_current_user_organization_admin(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT auth.uid() IS NOT NULL
       AND (
            public.is_current_user_organization_owner(p_organization_id)
            OR EXISTS (
                SELECT 1
                FROM public.profiles p
                JOIN public.organization_managers m
                  ON m.organization_id = p.organization_id
                 AND m.user_id = p.id
                WHERE p.id = auth.uid()
                  AND p.organization_id = p_organization_id
            )
       );
$function$;

REVOKE ALL ON FUNCTION public.is_current_user_organization_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_organization_admin(uuid) TO authenticated;

-- 3. 특정 팀에 대해 현재 사용자가 지정된 권한(schedule / requests / employees / routes)을 갖는지 검증
CREATE OR REPLACE FUNCTION public.can_current_user_manage_team(
    p_organization_id uuid,
    p_team_id text,
    p_permission text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_manager public.organization_managers%ROWTYPE;
    v_team_region text;
BEGIN
    IF v_user_id IS NULL OR p_organization_id IS NULL THEN
        RETURN false;
    END IF;

    IF public.is_current_user_organization_owner(p_organization_id) THEN
        RETURN true;
    END IF;

    SELECT m.* INTO v_manager
    FROM public.organization_managers m
    JOIN public.profiles p
      ON p.id = m.user_id
     AND p.organization_id = m.organization_id
    WHERE m.organization_id = p_organization_id
      AND m.user_id = v_user_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF p_permission IS NOT NULL AND btrim(p_permission) <> '' THEN
        IF NOT COALESCE((v_manager.permissions ->> btrim(p_permission))::boolean, false) THEN
            RETURN false;
        END IF;
    END IF;

    IF v_manager.scope_type = 'all' THEN
        RETURN true;
    END IF;

    IF p_team_id IS NULL OR btrim(p_team_id) = '' THEN
        RETURN false;
    END IF;

    IF v_manager.scope_type = 'teams' THEN
        RETURN btrim(p_team_id) = ANY(COALESCE(v_manager.managed_team_ids, '{}'::text[]));
    END IF;

    -- scope_type = 'regions': organization_admin_state.teams 에서 해당 팀의 region 을 조회하여 대조
    SELECT COALESCE(NULLIF(btrim(t.elem ->> 'region'), ''), '기본 지역')
    INTO v_team_region
    FROM public.organization_admin_state s,
         LATERAL jsonb_array_elements(COALESCE(s.teams, '[]'::jsonb)) AS t(elem)
    WHERE s.organization_id = p_organization_id
      AND COALESCE(t.elem ->> 'id', '') = btrim(p_team_id)
    LIMIT 1;

    IF v_team_region IS NULL THEN
        RETURN false;
    END IF;

    RETURN v_team_region = ANY(COALESCE(v_manager.managed_regions, '{}'::text[]));
END;
$function$;

REVOKE ALL ON FUNCTION public.can_current_user_manage_team(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_current_user_manage_team(uuid, text, text) TO authenticated;

-- 4. 현재 로그인 사용자의 관리자 접근 권한 요약 조회 RPC
CREATE OR REPLACE FUNCTION public.get_my_admin_access()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_org_id uuid;
    v_owner_id uuid;
    v_manager public.organization_managers%ROWTYPE;
BEGIN
    IF v_user_id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT p.organization_id, o.owner_id
    INTO v_org_id, v_owner_id
    FROM public.profiles p
    LEFT JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.id = v_user_id;

    IF v_org_id IS NULL THEN
        RETURN NULL;
    END IF;

    IF v_owner_id = v_user_id THEN
        RETURN jsonb_build_object(
            'organization_id', v_org_id,
            'role', 'owner',
            'scope_type', 'all',
            'managed_regions', '[]'::jsonb,
            'managed_team_ids', '[]'::jsonb,
            'permissions', jsonb_build_object(
                'schedule', true,
                'requests', true,
                'employees', true,
                'routes', true
            )
        );
    END IF;

    SELECT m.* INTO v_manager
    FROM public.organization_managers m
    WHERE m.organization_id = v_org_id
      AND m.user_id = v_user_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'organization_id', v_org_id,
            'role', 'manager',
            'scope_type', v_manager.scope_type,
            'managed_regions', to_jsonb(COALESCE(v_manager.managed_regions, '{}'::text[])),
            'managed_team_ids', to_jsonb(COALESCE(v_manager.managed_team_ids, '{}'::text[])),
            'permissions', COALESCE(v_manager.permissions, '{}'::jsonb)
        );
    END IF;

    RETURN jsonb_build_object(
        'organization_id', v_org_id,
        'role', 'member',
        'scope_type', null,
        'managed_regions', '[]'::jsonb,
        'managed_team_ids', '[]'::jsonb,
        'permissions', '{}'::jsonb
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_admin_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_admin_access() TO authenticated;

-- 5. 대표(Owner) 전용: 팀장 목록 조회 / 등록·수정 / 해제 RPC
CREATE OR REPLACE FUNCTION public.list_my_organization_managers()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_org_id uuid;
    v_result jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_org_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_org_id IS NULL OR NOT public.is_current_user_organization_owner(v_org_id) THEN
        RAISE EXCEPTION '회사 대표 계정만 팀장 권한 목록을 조회할 수 있습니다.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'user_id', m.user_id,
            'display_name', COALESCE(
                NULLIF(btrim(p.display_name), ''),
                NULLIF(btrim(p.full_name), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''),
                '이름 미등록'
            ),
            'username', COALESCE(NULLIF(btrim(p.username), ''), ''),
            'email', COALESCE(u.email, ''),
            'scope_type', m.scope_type,
            'managed_regions', to_jsonb(COALESCE(m.managed_regions, '{}'::text[])),
            'managed_team_ids', to_jsonb(COALESCE(m.managed_team_ids, '{}'::text[])),
            'permissions', m.permissions,
            'updated_at', m.updated_at
        )
        ORDER BY m.created_at ASC
    ), '[]'::jsonb)
    INTO v_result
    FROM public.organization_managers m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    LEFT JOIN auth.users u ON u.id = m.user_id
    WHERE m.organization_id = v_org_id;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_my_organization_managers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_organization_managers() TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_my_organization_manager(
    p_user_id uuid,
    p_scope_type text,
    p_managed_regions text[],
    p_managed_team_ids text[],
    p_permissions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor_id uuid := auth.uid();
    v_org_id uuid;
    v_scope text := lower(btrim(COALESCE(p_scope_type, 'regions')));
    v_regions text[] := COALESCE(p_managed_regions, '{}'::text[]);
    v_team_ids text[] := COALESCE(p_managed_team_ids, '{}'::text[]);
    v_perms jsonb;
    v_saved public.organization_managers%ROWTYPE;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_org_id
    FROM public.profiles p
    WHERE p.id = v_actor_id;

    IF v_org_id IS NULL OR NOT public.is_current_user_organization_owner(v_org_id) THEN
        RAISE EXCEPTION '회사 대표 계정만 팀장 권한을 설정할 수 있습니다.';
    END IF;

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION '팀장으로 지정할 직원을 선택해주세요.';
    END IF;

    IF p_user_id = v_actor_id THEN
        RAISE EXCEPTION '회사 대표 계정은 이미 전체 권한을 가지고 있습니다.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles target_p
        WHERE target_p.id = p_user_id
          AND target_p.organization_id = v_org_id
    ) THEN
        RAISE EXCEPTION '현재 회사에 가입된 계정만 팀장으로 지정할 수 있습니다.';
    END IF;

    IF v_scope NOT IN ('all', 'regions', 'teams') THEN
        RAISE EXCEPTION '담당 범위 형식이 올바르지 않습니다.';
    END IF;

    IF v_scope = 'regions' AND cardinality(v_regions) = 0 THEN
        RAISE EXCEPTION '담당 지역을 1개 이상 선택해주세요.';
    END IF;

    IF v_scope = 'teams' AND cardinality(v_team_ids) = 0 THEN
        RAISE EXCEPTION '담당 팀을 1개 이상 선택해주세요.';
    END IF;

    v_perms := jsonb_build_object(
        'schedule', COALESCE((p_permissions ->> 'schedule')::boolean, true),
        'requests', COALESCE((p_permissions ->> 'requests')::boolean, true),
        'employees', COALESCE((p_permissions ->> 'employees')::boolean, true),
        'routes', COALESCE((p_permissions ->> 'routes')::boolean, true)
    );

    INSERT INTO public.organization_managers (
        organization_id, user_id, scope_type, managed_regions, managed_team_ids, permissions, created_by, updated_at
    )
    VALUES (
        v_org_id,
        p_user_id,
        v_scope,
        CASE WHEN v_scope = 'regions' THEN v_regions ELSE '{}'::text[] END,
        CASE WHEN v_scope = 'teams' THEN v_team_ids ELSE '{}'::text[] END,
        v_perms,
        v_actor_id,
        now()
    )
    ON CONFLICT (organization_id, user_id)
    DO UPDATE SET
        scope_type = EXCLUDED.scope_type,
        managed_regions = EXCLUDED.managed_regions,
        managed_team_ids = EXCLUDED.managed_team_ids,
        permissions = EXCLUDED.permissions,
        updated_at = now()
    RETURNING * INTO v_saved;

    RETURN jsonb_build_object(
        'user_id', v_saved.user_id,
        'scope_type', v_saved.scope_type,
        'managed_regions', to_jsonb(v_saved.managed_regions),
        'managed_team_ids', to_jsonb(v_saved.managed_team_ids),
        'permissions', v_saved.permissions,
        'updated_at', v_saved.updated_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_my_organization_manager(uuid, text, text[], text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_my_organization_manager(uuid, text, text[], text[], jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_my_organization_manager(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_actor_id uuid := auth.uid();
    v_org_id uuid;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_org_id
    FROM public.profiles p
    WHERE p.id = v_actor_id;

    IF v_org_id IS NULL OR NOT public.is_current_user_organization_owner(v_org_id) THEN
        RAISE EXCEPTION '회사 대표 계정만 팀장 권한을 해제할 수 있습니다.';
    END IF;

    DELETE FROM public.organization_managers
    WHERE organization_id = v_org_id
      AND user_id = p_user_id;

    RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_my_organization_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_my_organization_manager(uuid) TO authenticated;

-- 6. organization_admin_state 조회 RPC: 대표(전체) + 팀장(담당 범위만 서버에서 필터링)
DROP POLICY IF EXISTS organization_admin_state_select_for_owner ON public.organization_admin_state;
CREATE POLICY organization_admin_state_select_for_owner
    ON public.organization_admin_state
    FOR SELECT
    TO authenticated
    USING (public.is_current_user_organization_admin(organization_id));

CREATE OR REPLACE FUNCTION public.get_my_organization_admin_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_state public.organization_admin_state%ROWTYPE;
    v_manager public.organization_managers%ROWTYPE;
    v_allowed_team_ids text[];
    v_scoped_teams jsonb;
    v_scoped_regions jsonb;
    v_scoped_employees jsonb;
    v_scoped_routes jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id
    INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL
       OR NOT public.is_current_user_organization_admin(v_organization_id) THEN
        RAISE EXCEPTION '회사 관리자 계정만 공용 운영 데이터를 조회할 수 있습니다.';
    END IF;

    SELECT s.*
    INTO v_state
    FROM public.organization_admin_state s
    WHERE s.organization_id = v_organization_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- 대표 또는 전 지역(all) 팀장은 전체 반환
    IF public.is_current_user_organization_owner(v_organization_id) THEN
        RETURN jsonb_build_object(
            'organization_id', v_state.organization_id,
            'regions', v_state.regions,
            'teams', v_state.teams,
            'employees', v_state.employees,
            'routes', v_state.routes,
            'version', v_state.version,
            'updated_by', v_state.updated_by,
            'updated_at', v_state.updated_at
        );
    END IF;

    SELECT m.* INTO v_manager
    FROM public.organization_managers m
    WHERE m.organization_id = v_organization_id
      AND m.user_id = v_user_id;

    IF v_manager.scope_type = 'all' THEN
        RETURN jsonb_build_object(
            'organization_id', v_state.organization_id,
            'regions', v_state.regions,
            'teams', v_state.teams,
            'employees', v_state.employees,
            'routes', v_state.routes,
            'version', v_state.version,
            'updated_by', v_state.updated_by,
            'updated_at', v_state.updated_at
        );
    END IF;

    -- 담당 범위(지역 또는 팀)에 해당하는 팀 목록 추출
    SELECT COALESCE(array_agg(t.elem ->> 'id'), '{}'::text[]),
           COALESCE(jsonb_agg(t.elem), '[]'::jsonb)
    INTO v_allowed_team_ids, v_scoped_teams
    FROM jsonb_array_elements(COALESCE(v_state.teams, '[]'::jsonb)) AS t(elem)
    WHERE (
        v_manager.scope_type = 'teams'
        AND COALESCE(t.elem ->> 'id', '') = ANY(COALESCE(v_manager.managed_team_ids, '{}'::text[]))
    ) OR (
        v_manager.scope_type = 'regions'
        AND COALESCE(NULLIF(btrim(t.elem ->> 'region'), ''), '기본 지역') = ANY(COALESCE(v_manager.managed_regions, '{}'::text[]))
    );

    SELECT COALESCE(jsonb_agg(DISTINCT to_jsonb(reg_name)), '[]'::jsonb)
    INTO v_scoped_regions
    FROM (
        SELECT COALESCE(NULLIF(btrim(t.elem ->> 'region'), ''), '기본 지역') AS reg_name
        FROM jsonb_array_elements(v_scoped_teams) AS t(elem)
        UNION
        SELECT r_name AS reg_name
        FROM unnest(CASE WHEN v_manager.scope_type = 'regions' THEN COALESCE(v_manager.managed_regions, '{}'::text[]) ELSE '{}'::text[] END) AS r_name
    ) AS regs;

    SELECT COALESCE(jsonb_agg(e.elem), '[]'::jsonb)
    INTO v_scoped_employees
    FROM jsonb_array_elements(COALESCE(v_state.employees, '[]'::jsonb)) AS e(elem)
    WHERE COALESCE(e.elem ->> 'team_id', '') = ANY(v_allowed_team_ids)
       OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(e.elem -> 'supportTeamIds', '[]'::jsonb)) AS st(tid)
            WHERE st.tid = ANY(v_allowed_team_ids)
       );

    SELECT COALESCE(jsonb_agg(rt.elem), '[]'::jsonb)
    INTO v_scoped_routes
    FROM jsonb_array_elements(COALESCE(v_state.routes, '[]'::jsonb)) AS rt(elem)
    WHERE COALESCE(rt.elem ->> 'team_id', '') = ANY(v_allowed_team_ids);

    RETURN jsonb_build_object(
        'organization_id', v_state.organization_id,
        'regions', v_scoped_regions,
        'teams', v_scoped_teams,
        'employees', v_scoped_employees,
        'routes', v_scoped_routes,
        'version', v_state.version,
        'updated_by', v_state.updated_by,
        'updated_at', v_state.updated_at
    );
END;
$function$;

-- 7. organization_admin_state 저장 RPC: 팀장이 저장할 때 타 지역 데이터는 DB에서 안전하게 보존·병합
CREATE OR REPLACE FUNCTION public.save_my_organization_admin_state(
    p_regions jsonb,
    p_teams jsonb,
    p_employees jsonb,
    p_routes jsonb,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_state public.organization_admin_state%ROWTYPE;
    v_inserted integer := 0;
    v_is_owner boolean := false;
    v_manager public.organization_managers%ROWTYPE;
    v_allowed_team_ids text[];
    v_can_edit_employees boolean := false;
    v_can_edit_routes boolean := false;
    v_merged_employees jsonb;
    v_merged_routes jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    IF p_expected_version IS NULL OR p_expected_version < 0 THEN
        RAISE EXCEPTION '공용 데이터 버전이 올바르지 않습니다.';
    END IF;

    IF jsonb_typeof(p_regions) IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_teams) IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_employees) IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_routes) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION '회사 운영 데이터 형식이 올바르지 않습니다.';
    END IF;

    IF pg_column_size(p_regions) + pg_column_size(p_teams)
       + pg_column_size(p_employees) + pg_column_size(p_routes) > 800000 THEN
        RAISE EXCEPTION '회사 운영 데이터가 허용 크기(약 800KB)를 초과했습니다.';
    END IF;

    SELECT p.organization_id
    INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL
       OR NOT public.is_current_user_organization_admin(v_organization_id) THEN
        RAISE EXCEPTION '회사 관리자 계정만 공용 운영 데이터를 수정할 수 있습니다.';
    END IF;

    v_is_owner := public.is_current_user_organization_owner(v_organization_id);

    IF v_is_owner THEN
        INSERT INTO public.organization_admin_state (
            organization_id, regions, teams, employees, routes, version, updated_by
        )
        VALUES (
            v_organization_id, p_regions, p_teams, p_employees, p_routes, 1, v_user_id
        )
        ON CONFLICT (organization_id) DO NOTHING;

        GET DIAGNOSTICS v_inserted = ROW_COUNT;

        IF v_inserted = 1 THEN
            SELECT s.* INTO v_state
            FROM public.organization_admin_state s
            WHERE s.organization_id = v_organization_id;
            RETURN jsonb_build_object(
                'organization_id', v_state.organization_id,
                'regions', v_state.regions,
                'teams', v_state.teams,
                'employees', v_state.employees,
                'routes', v_state.routes,
                'version', v_state.version,
                'updated_by', v_state.updated_by,
                'updated_at', v_state.updated_at
            );
        END IF;

        SELECT s.* INTO v_state
        FROM public.organization_admin_state s
        WHERE s.organization_id = v_organization_id
        FOR UPDATE;

        IF NOT FOUND OR v_state.version <> p_expected_version THEN
            RAISE EXCEPTION '공용 데이터가 다른 기기에서 변경되었습니다. 최신 데이터를 다시 불러온 뒤 다시 시도해주세요.'
                USING ERRCODE = '40001';
        END IF;

        UPDATE public.organization_admin_state
        SET regions = p_regions,
            teams = p_teams,
            employees = p_employees,
            routes = p_routes,
            version = version + 1,
            updated_by = v_user_id,
            updated_at = now()
        WHERE organization_id = v_organization_id
        RETURNING * INTO v_state;

        RETURN jsonb_build_object(
            'organization_id', v_state.organization_id,
            'regions', v_state.regions,
            'teams', v_state.teams,
            'employees', v_state.employees,
            'routes', v_state.routes,
            'version', v_state.version,
            'updated_by', v_state.updated_by,
            'updated_at', v_state.updated_at
        );
    END IF;

    -- 팀장(Manager) 저장: 권한 및 담당 범위 내 직원·노선만 안전하게 병합하고 타 지역·팀 설정은 보존
    SELECT m.* INTO v_manager
    FROM public.organization_managers m
    WHERE m.organization_id = v_organization_id
      AND m.user_id = v_user_id;

    v_can_edit_employees := COALESCE((v_manager.permissions ->> 'employees')::boolean, false);
    v_can_edit_routes := COALESCE((v_manager.permissions ->> 'routes')::boolean, false);

    IF NOT v_can_edit_employees AND NOT v_can_edit_routes THEN
        RAISE EXCEPTION '직원 또는 노선 수정 권한이 없습니다. 회사 대표에게 권한을 요청해주세요.';
    END IF;

    SELECT s.* INTO v_state
    FROM public.organization_admin_state s
    WHERE s.organization_id = v_organization_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '회사 공용 데이터가 아직 초기화되지 않았습니다. 대표 계정이 먼저 초기 설정을 완료해야 합니다.';
    END IF;

    IF v_state.version <> p_expected_version THEN
        RAISE EXCEPTION '공용 데이터가 다른 기기에서 변경되었습니다. 최신 데이터를 다시 불러온 뒤 다시 시도해주세요.'
            USING ERRCODE = '40001';
    END IF;

    SELECT COALESCE(array_agg(t.elem ->> 'id'), '{}'::text[])
    INTO v_allowed_team_ids
    FROM jsonb_array_elements(COALESCE(v_state.teams, '[]'::jsonb)) AS t(elem)
    WHERE v_manager.scope_type = 'all'
       OR (v_manager.scope_type = 'teams' AND COALESCE(t.elem ->> 'id', '') = ANY(COALESCE(v_manager.managed_team_ids, '{}'::text[])))
       OR (v_manager.scope_type = 'regions' AND COALESCE(NULLIF(btrim(t.elem ->> 'region'), ''), '기본 지역') = ANY(COALESCE(v_manager.managed_regions, '{}'::text[])));

    IF v_can_edit_employees THEN
        SELECT COALESCE(jsonb_agg(emp_row), '[]'::jsonb)
        INTO v_merged_employees
        FROM (
            -- 담당 범위 밖 기존 직원 보존
            SELECT e.elem AS emp_row
            FROM jsonb_array_elements(COALESCE(v_state.employees, '[]'::jsonb)) AS e(elem)
            WHERE NOT (COALESCE(e.elem ->> 'team_id', '') = ANY(v_allowed_team_ids))
            UNION ALL
            -- 담당 범위 내 팀장 제출 직원 반영
            SELECT ne.elem AS emp_row
            FROM jsonb_array_elements(COALESCE(p_employees, '[]'::jsonb)) AS ne(elem)
            WHERE COALESCE(ne.elem ->> 'team_id', '') = ANY(v_allowed_team_ids)
        ) AS combined_emps;
    ELSE
        v_merged_employees := v_state.employees;
    END IF;

    IF v_can_edit_routes THEN
        SELECT COALESCE(jsonb_agg(rt_row), '[]'::jsonb)
        INTO v_merged_routes
        FROM (
            -- 담당 범위 밖 기존 노선 보존
            SELECT r.elem AS rt_row
            FROM jsonb_array_elements(COALESCE(v_state.routes, '[]'::jsonb)) AS r(elem)
            WHERE NOT (COALESCE(r.elem ->> 'team_id', '') = ANY(v_allowed_team_ids))
            UNION ALL
            -- 담당 범위 내 팀장 제출 노선 반영
            SELECT nr.elem AS rt_row
            FROM jsonb_array_elements(COALESCE(p_routes, '[]'::jsonb)) AS nr(elem)
            WHERE COALESCE(nr.elem ->> 'team_id', '') = ANY(v_allowed_team_ids)
        ) AS combined_rts;
    ELSE
        v_merged_routes := v_state.routes;
    END IF;

    UPDATE public.organization_admin_state
    SET employees = v_merged_employees,
        routes = v_merged_routes,
        version = version + 1,
        updated_by = v_user_id,
        updated_at = now()
    WHERE organization_id = v_organization_id
    RETURNING * INTO v_state;

    -- 팀장에게는 자신의 스코프 결과와 최신 버전을 반환
    RETURN public.get_my_organization_admin_state();
END;
$function$;

-- 8. 주간 근무표 저장 RPC (v1 & v2): 대표 또는 schedule 권한을 가진 해당 범위 팀장 허용
CREATE OR REPLACE FUNCTION public.save_my_organization_weekly_schedule(
    p_team_id text,
    p_team_label text,
    p_week_start date,
    p_week_end date,
    p_status text,
    p_schedule jsonb,
    p_employee_details jsonb,
    p_warnings jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_effective_from date;
    v_saved public.organization_weekly_schedules%ROWTYPE;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    IF p_team_id IS NULL OR btrim(p_team_id) = ''
       OR p_week_start IS NULL
       OR EXTRACT(DOW FROM p_week_start) <> 0
       OR p_week_end IS DISTINCT FROM p_week_start + 6 THEN
        RAISE EXCEPTION '팀 정보와 일요일부터 토요일까지의 7일 근무표를 확인해주세요.';
    END IF;

    IF p_status IS NULL OR p_status NOT IN ('draft', 'confirmed') THEN
        RAISE EXCEPTION '근무표 상태는 draft 또는 confirmed만 허용됩니다.';
    END IF;

    IF p_schedule IS NULL OR jsonb_typeof(p_schedule) <> 'object'
       OR p_employee_details IS NULL OR jsonb_typeof(p_employee_details) <> 'object'
       OR p_warnings IS NULL OR jsonb_typeof(p_warnings) <> 'array' THEN
        RAISE EXCEPTION '근무표 데이터 형식이 올바르지 않습니다.';
    END IF;

    SELECT p.organization_id
    INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL THEN
        RAISE EXCEPTION '회사에 소속된 관리자 계정만 공유 근무표를 저장할 수 있습니다.';
    END IF;

    SELECT o.schedule_sync_from
    INTO v_effective_from
    FROM public.organizations o
    WHERE o.id = v_organization_id;

    IF v_effective_from IS NULL OR p_week_end < v_effective_from THEN
        RAISE EXCEPTION '연동 시작일 이전의 근무표는 공유 저장할 수 없습니다. 과거 기록은 기존 데이터로 유지됩니다.';
    END IF;

    IF NOT public.can_current_user_manage_team(v_organization_id, btrim(p_team_id), 'schedule') THEN
        RAISE EXCEPTION '해당 팀의 공유 근무표 저장 권한이 없습니다. 회사 대표에게 권한을 확인해주세요.';
    END IF;

    IF p_status = 'confirmed' AND p_employee_details = '{}'::jsonb THEN
        RAISE EXCEPTION '직원 정보가 없는 근무표는 확정할 수 없습니다.';
    END IF;

    INSERT INTO public.organization_weekly_schedules (
        organization_id,
        team_id,
        team_label,
        week_start,
        week_end,
        status,
        version,
        schedule,
        employee_details,
        warnings,
        created_by,
        updated_by,
        confirmed_at,
        updated_at
    ) VALUES (
        v_organization_id,
        btrim(p_team_id),
        COALESCE(NULLIF(btrim(p_team_label), ''), btrim(p_team_id)),
        p_week_start,
        p_week_end,
        p_status,
        1,
        p_schedule,
        p_employee_details,
        p_warnings,
        v_user_id,
        v_user_id,
        CASE WHEN p_status = 'confirmed' THEN now() ELSE NULL END,
        now()
    )
    ON CONFLICT (organization_id, team_id, week_start)
    DO UPDATE SET
        team_label = EXCLUDED.team_label,
        week_end = EXCLUDED.week_end,
        status = EXCLUDED.status,
        version = public.organization_weekly_schedules.version + 1,
        schedule = EXCLUDED.schedule,
        employee_details = EXCLUDED.employee_details,
        warnings = EXCLUDED.warnings,
        updated_by = EXCLUDED.updated_by,
        confirmed_at = EXCLUDED.confirmed_at,
        updated_at = now()
    RETURNING * INTO v_saved;

    RETURN jsonb_build_object(
        'id', v_saved.id,
        'team_id', v_saved.team_id,
        'team_label', v_saved.team_label,
        'week_start', v_saved.week_start,
        'week_end', v_saved.week_end,
        'status', v_saved.status,
        'version', v_saved.version,
        'confirmed_at', v_saved.confirmed_at,
        'updated_at', v_saved.updated_at
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_my_organization_weekly_schedule_v2(
    p_team_id text,
    p_team_label text,
    p_week_start date,
    p_week_end date,
    p_status text,
    p_schedule jsonb,
    p_employee_details jsonb,
    p_warnings jsonb,
    p_expected_version integer,
    p_change_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_sync_from date;
    v_current public.organization_weekly_schedules%ROWTYPE;
    v_reason text := NULLIF(left(btrim(COALESCE(p_change_reason, '')), 300), '');
    v_changed_confirmed boolean := false;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    IF p_team_id IS NULL OR btrim(p_team_id) = ''
       OR p_week_start IS NULL
       OR EXTRACT(DOW FROM p_week_start) <> 0
       OR p_week_end IS DISTINCT FROM p_week_start + 6 THEN
        RAISE EXCEPTION '팀 정보와 일요일부터 토요일까지의 7일 근무표를 확인해주세요.';
    END IF;

    IF p_status IS NULL OR p_status NOT IN ('draft', 'confirmed')
       OR jsonb_typeof(p_schedule) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_employee_details) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_warnings) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION '근무표 데이터 형식이 올바르지 않습니다.';
    END IF;

    IF p_expected_version IS NULL OR p_expected_version < 0 THEN
        RAISE EXCEPTION '근무표 버전 정보가 올바르지 않습니다.';
    END IF;

    SELECT p.organization_id INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL
       OR NOT public.can_current_user_manage_team(v_organization_id, btrim(p_team_id), 'schedule') THEN
        RAISE EXCEPTION '해당 팀의 근무표를 저장할 권한이 없습니다.';
    END IF;

    SELECT o.schedule_sync_from INTO v_sync_from
    FROM public.organizations o
    WHERE o.id = v_organization_id;

    IF v_sync_from IS NULL OR p_week_end < v_sync_from THEN
        RAISE EXCEPTION '연동 시작일 이전의 근무표는 공유 저장할 수 없습니다.';
    END IF;

    IF p_status = 'confirmed' AND p_employee_details = '{}'::jsonb THEN
        RAISE EXCEPTION '직원 정보가 없는 근무표는 확정할 수 없습니다.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(
        v_organization_id::text || ':' || btrim(p_team_id) || ':' || p_week_start::text
    ));

    SELECT s.* INTO v_current
    FROM public.organization_weekly_schedules s
    WHERE s.organization_id = v_organization_id
      AND s.team_id = btrim(p_team_id)
      AND s.week_start = p_week_start
    FOR UPDATE;

    IF NOT FOUND THEN
        IF p_expected_version <> 0 THEN
            RAISE EXCEPTION '근무표가 다른 기기에서 변경되었습니다. 최신 근무표를 다시 불러와주세요.'
                USING ERRCODE = '40001';
        END IF;
    ELSE
        IF v_current.version <> p_expected_version THEN
            RAISE EXCEPTION '근무표가 다른 기기에서 변경되었습니다. 최신 근무표를 다시 불러와주세요.'
                USING ERRCODE = '40001';
        END IF;

        v_changed_confirmed := v_current.status = 'confirmed' AND (
            v_current.status IS DISTINCT FROM p_status
            OR v_current.team_label IS DISTINCT FROM COALESCE(NULLIF(btrim(p_team_label), ''), btrim(p_team_id))
            OR v_current.week_end IS DISTINCT FROM p_week_end
            OR v_current.schedule IS DISTINCT FROM p_schedule
            OR v_current.employee_details IS DISTINCT FROM p_employee_details
            OR v_current.warnings IS DISTINCT FROM p_warnings
        );

        IF v_changed_confirmed AND v_reason IS NULL THEN
            RAISE EXCEPTION '확정된 근무표를 변경하려면 변경 사유를 입력해주세요.';
        END IF;

        IF v_current.status = 'draft' AND p_status = 'confirmed' AND v_reason IS NULL THEN
            SELECT r.change_reason INTO v_reason
            FROM public.organization_weekly_schedule_revisions r
            WHERE r.schedule_id = v_current.id
              AND r.change_reason IS NOT NULL
              AND r.change_type IN ('reopened', 'admin_changed', 'restored')
            ORDER BY r.result_version DESC, r.captured_at DESC
            LIMIT 1;
        END IF;
    END IF;

    PERFORM set_config('app.schedule_change_reason', COALESCE(v_reason, ''), true);

    RETURN public.save_my_organization_weekly_schedule(
        p_team_id, p_team_label, p_week_start, p_week_end, p_status,
        p_schedule, p_employee_details, p_warnings
    );
END;
$function$;

-- 9. 추가휴무 요청 조회·승인·이력 RPC: 대표 또는 requests 권한을 가진 해당 범위 팀장 허용
CREATE OR REPLACE FUNCTION public.list_pending_organization_extra_day_off_requests(
    p_team_id text DEFAULT NULL
)
RETURNS TABLE(
    id uuid,
    team_id text,
    team_label text,
    week_start date,
    employee_id uuid,
    employee_name text,
    requested_date date,
    note text,
    status text,
    created_at timestamptz,
    schedule_version integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
BEGIN
    SELECT p.organization_id INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL OR NOT public.is_current_user_organization_admin(v_organization_id) THEN
        RAISE EXCEPTION '회사 관리자만 직원의 추가휴무 요청을 확인할 수 있습니다.';
    END IF;

    RETURN QUERY
    SELECT r.id, r.team_id, r.team_label, r.week_start,
           r.employee_id, r.employee_name, r.requested_date, r.note,
           r.status, r.created_at, r.schedule_version
    FROM public.organization_extra_day_off_requests r
    WHERE r.organization_id = v_organization_id
      AND r.status = 'pending'
      AND (p_team_id IS NULL OR r.team_id = p_team_id)
      AND public.can_current_user_manage_team(v_organization_id, r.team_id, 'requests')
    ORDER BY r.created_at ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.respond_to_extra_day_off_request(
    p_request_id uuid,
    p_response text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_response text := lower(btrim(COALESCE(p_response, '')));
    v_request public.organization_extra_day_off_requests%ROWTYPE;
    v_organization_id uuid;
    v_schedule public.organization_weekly_schedules%ROWTYPE;
    v_day jsonb;
    v_previous_schedule jsonb;
    v_next_schedule jsonb;
    v_off_ids jsonb;
    v_warnings jsonb;
    v_has_shortage boolean := false;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;
    IF v_response NOT IN ('approved', 'declined') THEN
        RAISE EXCEPTION '응답은 approved 또는 declined만 허용됩니다.';
    END IF;

    SELECT r.* INTO v_request
    FROM public.organization_extra_day_off_requests r
    WHERE r.id = p_request_id
    FOR UPDATE;

    IF NOT FOUND OR v_request.status <> 'pending' THEN
        RAISE EXCEPTION '대기 중인 추가휴무 요청을 찾지 못했습니다.';
    END IF;

    SELECT p.organization_id INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL
       OR v_organization_id <> v_request.organization_id
       OR NOT public.can_current_user_manage_team(v_organization_id, v_request.team_id, 'requests') THEN
        RAISE EXCEPTION '이 팀의 추가휴무 요청을 처리할 권한이 없습니다.';
    END IF;

    IF v_response = 'declined' THEN
        UPDATE public.organization_extra_day_off_requests
        SET status = 'declined', reviewed_at = now(), reviewed_by = v_user_id
        WHERE id = v_request.id;
        RETURN jsonb_build_object('status', 'declined');
    END IF;

    SELECT s.* INTO v_schedule
    FROM public.organization_weekly_schedules s
    WHERE s.id = v_request.schedule_id
      AND s.organization_id = v_organization_id
    FOR UPDATE;

    IF NOT FOUND OR v_schedule.status <> 'confirmed' THEN
        RAISE EXCEPTION '해당 주의 관리자 근무표가 확정 상태가 아닙니다. 근무표를 다시 확인해주세요.';
    END IF;
    IF NOT (v_schedule.employee_details ? v_request.employee_id::text) THEN
        RAISE EXCEPTION '요청한 직원이 현재 근무표에 없습니다.';
    END IF;

    v_day := v_schedule.schedule -> v_request.requested_date::text;
    IF v_day IS NULL THEN
        RAISE EXCEPTION '요청 날짜의 근무표가 없습니다.';
    END IF;
    IF COALESCE(v_day -> 'offEmployeeIds', '[]'::jsonb)
       @> jsonb_build_array(v_request.employee_id::text) THEN
        RAISE EXCEPTION '요청 이후 해당 직원의 휴무가 이미 변경되었습니다. 근무표를 다시 확인해주세요.';
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(employee_id) ORDER BY employee_id), '[]'::jsonb)
    INTO v_off_ids
    FROM (
        SELECT DISTINCT item AS employee_id
        FROM jsonb_array_elements_text(COALESCE(v_day -> 'offEmployeeIds', '[]'::jsonb)) AS x(item)
        UNION
        SELECT v_request.employee_id::text
    ) AS ids;

    v_previous_schedule := v_schedule.schedule;
    v_next_schedule := private.rebuild_organization_schedule_day(
        v_schedule.schedule,
        v_schedule.employee_details,
        v_request.requested_date,
        v_off_ids
    );

    v_has_shortage := (v_next_schedule -> v_request.requested_date::text ->> 'status') = 'error';

    SELECT COALESCE(jsonb_agg(w.value ORDER BY w.ordinality), '[]'::jsonb)
    INTO v_warnings
    FROM jsonb_array_elements(COALESCE(v_schedule.warnings, '[]'::jsonb))
         WITH ORDINALITY AS w(value, ordinality)
    WHERE COALESCE(w.value #>> '{}', '') NOT LIKE
        '[백업 인원 확인 필요] ' || v_request.requested_date::text || ':%';

    IF v_has_shortage THEN
        v_warnings := v_warnings || jsonb_build_array(
            '[백업 인원 확인 필요] ' || v_request.requested_date::text ||
            ': 추가휴무 승인 후 백업 배정이 부족합니다. 대체 인력 또는 일정 조정이 필요합니다.'
        );
    END IF;

    UPDATE public.organization_weekly_schedules
    SET schedule = v_next_schedule,
        warnings = v_warnings,
        version = version + 1,
        updated_by = v_user_id,
        updated_at = now()
    WHERE id = v_schedule.id;

    INSERT INTO public.organization_schedule_change_history (
        organization_id, schedule_id, request_type, request_id, actor_id,
        changed_dates, previous_schedule, new_schedule, details
    ) VALUES (
        v_organization_id, v_schedule.id, 'extra_day_off', v_request.id, v_user_id,
        jsonb_build_array(v_request.requested_date::text),
        v_previous_schedule, v_next_schedule,
        jsonb_build_object(
            'employee_id', v_request.employee_id,
            'employee_name', v_request.employee_name,
            'requested_date', v_request.requested_date,
            'note', v_request.note
        )
    );

    UPDATE public.organization_extra_day_off_requests
    SET status = 'approved', reviewed_at = now(), reviewed_by = v_user_id
    WHERE id = v_request.id;

    RETURN jsonb_build_object(
        'status', 'approved',
        'schedule_id', v_schedule.id,
        'team_id', v_schedule.team_id,
        'week_start', v_schedule.week_start,
        'schedule', v_next_schedule,
        'warnings', v_warnings,
        'version', v_schedule.version + 1,
        'has_shortage', v_has_shortage
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_organization_day_off_request_history(
    p_team_id text DEFAULT NULL,
    p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_result jsonb;
    v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    SELECT p.organization_id INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL OR NOT public.is_current_user_organization_admin(v_organization_id) THEN
        RAISE EXCEPTION '회사 관리자 계정만 휴무 요청 이력을 조회할 수 있습니다.';
    END IF;

    WITH request_rows AS (
        SELECT
            r.id,
            'extra_day_off'::text AS request_type,
            r.team_id,
            r.team_label,
            r.employee_name AS requester_name,
            NULL::text AS receiver_name,
            r.requested_date::text AS source_date,
            NULL::text AS target_date,
            r.note,
            r.status,
            r.created_at,
            r.reviewed_at AS responded_at
        FROM public.organization_extra_day_off_requests r
        WHERE r.organization_id = v_organization_id
          AND (p_team_id IS NULL OR r.team_id = p_team_id)
          AND public.can_current_user_manage_team(v_organization_id, r.team_id, 'requests')

        UNION ALL

        SELECT
            x.id,
            'day_off_exchange'::text AS request_type,
            COALESCE(x.schedule_team_id, '') AS team_id,
            COALESCE(s.team_label, x.schedule_team_id, '팀 미확인') AS team_label,
            COALESCE(NULLIF(s.employee_details -> x.requester_id::text ->> 'name', ''), '신청 직원') AS requester_name,
            COALESCE(NULLIF(s.employee_details -> x.receiver_id::text ->> 'name', ''), '상대 직원') AS receiver_name,
            x.source_date::text AS source_date,
            x.target_date::text AS target_date,
            x.note,
            x.status,
            x.created_at,
            x.responded_at
        FROM public.shift_exchanges x
        LEFT JOIN public.organization_weekly_schedules s ON s.id = x.schedule_id
        WHERE x.organization_id = v_organization_id
          AND (p_team_id IS NULL OR COALESCE(x.schedule_team_id, '') = p_team_id)
          AND public.can_current_user_manage_team(v_organization_id, COALESCE(x.schedule_team_id, ''), 'requests')
    )
    SELECT COALESCE(jsonb_agg(row_item ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
        SELECT *
        FROM request_rows
        ORDER BY created_at DESC
        LIMIT v_limit
    ) AS row_item;

    RETURN v_result;
END;
$function$;

COMMIT;
