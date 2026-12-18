// src/services/autoScheduleConfigService.js
import { supabase } from '../lib/supabaseClient';

const DEFAULT_CONFIG = {
    organization_id: null,
    enabled: false,
    run_weekday: 5, // 금요일 (0=일 ~ 6=토)
    run_hour: 9,    // 오전 9시 (KST)
    auto_confirm_when_no_warnings: true,
    disabled_team_ids: [],
    last_run_at: null,
    last_target_week_start: null,
    last_run_status: null,
    last_run_summary: {}
};

/**
 * 현재 로그인한 관리자의 회사 자동 근무표 생성·확정 설정을 조회합니다.
 */
export async function fetchMyOrganizationAutoScheduleConfig() {
    const { data, error } = await supabase.rpc('get_my_organization_auto_schedule_config');
    if (error) throw error;
    return {
        ...DEFAULT_CONFIG,
        ...(data || {}),
        disabled_team_ids: Array.isArray(data?.disabled_team_ids) ? data.disabled_team_ids : []
    };
}

/**
 * 회사 자동 근무표 생성·확정 설정을 저장합니다.
 */
export async function saveMyOrganizationAutoScheduleConfig({
    enabled,
    runWeekday,
    runHour,
    autoConfirmWhenNoWarnings = true,
    disabledTeamIds = []
}) {
    const { data, error } = await supabase.rpc('save_my_organization_auto_schedule_config', {
        p_enabled: Boolean(enabled),
        p_run_weekday: Number(runWeekday),
        p_run_hour: Number(runHour),
        p_auto_confirm_when_no_warnings: Boolean(autoConfirmWhenNoWarnings),
        p_disabled_team_ids: Array.isArray(disabledTeamIds) ? disabledTeamIds.map(String) : []
    });
    if (error) throw error;
    return {
        ...DEFAULT_CONFIG,
        ...(data || {}),
        disabled_team_ids: Array.isArray(data?.disabled_team_ids) ? data.disabled_team_ids : []
    };
}

/**
 * 다가오는 다음 주 근무표에 대해 무인 자동 생성·확정 서버 함수를 즉시 수동 실행합니다.
 */
export async function triggerAutoScheduleNow() {
    const { data, error } = await supabase.functions.invoke('auto-generate-weekly-schedules', {
        body: { mode: 'manual' }
    });
    if (error) throw error;
    if (data && data.success === false) {
        throw new Error(data.error || '자동 근무표 생성 실행에 실패했습니다.');
    }
    return data;
}
