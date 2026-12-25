-- 지역·팀장(Manager)이 본인 담당 범위의 주간 근무표(초안·확정 전체)를 정상 조회할 수 있도록
-- list_my_organization_weekly_schedules RPC 권한 조건을 확장합니다.

BEGIN;

CREATE OR REPLACE FUNCTION public.list_my_organization_weekly_schedules(
    p_start_date date,
    p_end_date date
)
RETURNS TABLE (
    id uuid,
    team_id text,
    team_label text,
    week_start date,
    week_end date,
    effective_from date,
    status text,
    version integer,
    confirmed_at timestamptz,
    updated_at timestamptz,
    schedule jsonb,
    employee_details jsonb,
    warnings jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_organization_id uuid;
    v_effective_from date;
    v_is_owner boolean := false;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '로그인이 필요합니다.';
    END IF;

    IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
        RAISE EXCEPTION '조회 기간이 올바르지 않습니다.';
    END IF;

    SELECT p.organization_id
    INTO v_organization_id
    FROM public.profiles p
    WHERE p.id = v_user_id;

    IF v_organization_id IS NULL THEN
        RETURN;
    END IF;

    SELECT o.schedule_sync_from
    INTO v_effective_from
    FROM public.organizations o
    WHERE o.id = v_organization_id;

    IF v_effective_from IS NULL THEN
        RETURN;
    END IF;

    v_is_owner := public.is_current_user_organization_owner(v_organization_id);

    RETURN QUERY
    SELECT
        s.id,
        s.team_id,
        s.team_label,
        s.week_start,
        s.week_end,
        v_effective_from AS effective_from,
        s.status,
        s.version,
        s.confirmed_at,
        s.updated_at,
        CASE
            WHEN v_is_owner
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'schedule')
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'requests')
            THEN s.schedule
            WHEN s.status = 'confirmed' THEN (
                SELECT COALESCE(
                    jsonb_object_agg(
                        day_row.day_key,
                        jsonb_build_object(
                            'date', day_row.day_record ->> 'date',
                            'status', CASE
                                WHEN EXISTS (
                                    SELECT 1
                                    FROM jsonb_array_elements(
                                        CASE
                                            WHEN jsonb_typeof(day_row.day_record -> 'offEmployeeIds') = 'array'
                                                THEN day_row.day_record -> 'offEmployeeIds'
                                            ELSE '[]'::jsonb
                                        END
                                    ) AS off_item(value)
                                    WHERE COALESCE(
                                        off_item.value ->> 'employeeId',
                                        off_item.value ->> 'employee_id',
                                        off_item.value ->> 'id',
                                        off_item.value #>> '{}'
                                    ) = v_user_id::text
                                ) THEN 'off'
                                WHEN EXISTS (
                                    SELECT 1
                                    FROM jsonb_array_elements(
                                        CASE
                                            WHEN jsonb_typeof(day_row.day_record -> 'subs') = 'array'
                                                THEN day_row.day_record -> 'subs'
                                            ELSE '[]'::jsonb
                                        END
                                    ) AS sub_item(value)
                                    WHERE sub_item.value ->> 'subId' = v_user_id::text
                                ) THEN 'backup'
                                ELSE 'work'
                            END,
                            'assignment', (
                                SELECT sub_item.value
                                FROM jsonb_array_elements(
                                    CASE
                                        WHEN jsonb_typeof(day_row.day_record -> 'subs') = 'array'
                                            THEN day_row.day_record -> 'subs'
                                        ELSE '[]'::jsonb
                                    END
                                ) AS sub_item(value)
                                WHERE sub_item.value ->> 'subId' = v_user_id::text
                                LIMIT 1
                            )
                        )
                    ),
                    '{}'::jsonb
                )
                FROM jsonb_each(s.schedule) AS day_row(day_key, day_record)
            )
            ELSE '{}'::jsonb
        END AS schedule,
        CASE
            WHEN v_is_owner
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'schedule')
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'requests')
            THEN s.employee_details
            WHEN s.status = 'confirmed' THEN jsonb_build_object(
                v_user_id::text,
                s.employee_details -> v_user_id::text
            )
            ELSE jsonb_build_object(
                v_user_id::text,
                jsonb_build_object('pending', true)
            )
        END AS employee_details,
        CASE
            WHEN v_is_owner
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'schedule')
              OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'requests')
            THEN s.warnings
            ELSE '[]'::jsonb
        END AS warnings
    FROM public.organization_weekly_schedules s
    WHERE s.organization_id = v_organization_id
      AND s.week_start <= p_end_date
      AND s.week_end >= GREATEST(p_start_date, v_effective_from)
      AND (
          v_is_owner
          OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'schedule')
          OR public.can_current_user_manage_team(v_organization_id, s.team_id, 'requests')
          OR s.employee_details ? v_user_id::text
      )
    ORDER BY s.week_start, s.team_label;
END;
$function$;

COMMIT;
