import { supabase } from '../lib/supabaseClient';
import { normalizeHomeSummaryLayout } from '../utils/homeSummaryLayout';

// 서버 settings 테이블과 로컬 appSettings 객체를 상호 변환합니다.
export function mapCloudSettingsToLocal(row) {
    if (!row || typeof row !== 'object') return null;

    const mapped = {};
    if (Array.isArray(row.income_config)) mapped.incomeConfig = row.income_config;
    if (Array.isArray(row.expense_config)) mapped.expenseConfig = row.expense_config;
    if (Number.isFinite(Number(row.goal_amount)) && Number(row.goal_amount) > 0) {
        mapped.goalAmount = Number(row.goal_amount);
    }
    if (Number.isFinite(Number(row.monthly_start_day)) || Number.isFinite(Number(row.monthly_end_day))) {
        mapped.monthlyPeriod = {
            startDay: Number(row.monthly_start_day) || 26,
            endDay: Number(row.monthly_end_day) || 25
        };
    }
    if (Array.isArray(row.favorite_unit_prices)) {
        mapped.favoriteUnitPrices = row.favorite_unit_prices;
    }
    if (row.selected_insurance !== undefined) {
        mapped.selectedInsurance = row.selected_insurance || null;
    }
    if (Array.isArray(row.selected_items_for_average)) {
        mapped.selectedItemsForAverage = row.selected_items_for_average;
    }

    if (row.dashboard_config && typeof row.dashboard_config === 'object') {
        mapped.dashboardConfig = row.dashboard_config;
        if (row.dashboard_config.homeCalendarDesign) {
            mapped.homeCalendarDesign = row.dashboard_config.homeCalendarDesign;
        }
        if (row.dashboard_config.homeCalendarVolumeItems) {
            mapped.homeCalendarVolumeItems = row.dashboard_config.homeCalendarVolumeItems;
        }
        if (Array.isArray(row.dashboard_config.homeCalendarVolumeGroups)) {
            mapped.homeCalendarVolumeGroups = row.dashboard_config.homeCalendarVolumeGroups;
        }
        if (row.dashboard_config.homeSummaryLayout) {
            mapped.homeSummaryLayout = normalizeHomeSummaryLayout(row.dashboard_config.homeSummaryLayout);
        }
    }

    return Object.keys(mapped).length > 0 ? mapped : null;
}

export function mapLocalSettingsToCloud(userId, localSettings = {}) {
    const dashboardConfig = {
        ...(localSettings.dashboardConfig && typeof localSettings.dashboardConfig === 'object'
            ? localSettings.dashboardConfig
            : {}),
        ...(localSettings.homeCalendarDesign ? { homeCalendarDesign: localSettings.homeCalendarDesign } : {}),
        ...(localSettings.homeCalendarVolumeItems ? { homeCalendarVolumeItems: localSettings.homeCalendarVolumeItems } : {}),
        ...(Array.isArray(localSettings.homeCalendarVolumeGroups) ? { homeCalendarVolumeGroups: localSettings.homeCalendarVolumeGroups } : {}),
        ...(localSettings.homeSummaryLayout ? { homeSummaryLayout: normalizeHomeSummaryLayout(localSettings.homeSummaryLayout) } : {})
    };

    return {
        user_id: userId,
        income_config: Array.isArray(localSettings.incomeConfig) ? localSettings.incomeConfig : null,
        expense_config: Array.isArray(localSettings.expenseConfig) ? localSettings.expenseConfig : null,
        goal_amount: Number(localSettings.goalAmount) || 7000000,
        monthly_start_day: Number(localSettings.monthlyPeriod?.startDay) || 26,
        monthly_end_day: Number(localSettings.monthlyPeriod?.endDay) || 25,
        favorite_unit_prices: Array.isArray(localSettings.favoriteUnitPrices) ? localSettings.favoriteUnitPrices : [],
        dashboard_config: Object.keys(dashboardConfig).length > 0 ? dashboardConfig : null,
        selected_insurance: localSettings.selectedInsurance || null,
        selected_items_for_average: Array.isArray(localSettings.selectedItemsForAverage)
            ? localSettings.selectedItemsForAverage
            : ['배송', '반품']
    };
}

export async function fetchCloudSettings(userId) {
    if (!userId) return { data: null, error: null };

    try {
        const { data, error } = await supabase
            .from('settings')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();

        if (error) {
            console.warn('[SettingsCloud] 서버 설정 조회 실패:', error.message);
            return { data: null, error };
        }

        return { data: mapCloudSettingsToLocal(data), error: null };
    } catch (error) {
        console.warn('[SettingsCloud] 서버 설정 조회 중 예외:', error);
        return { data: null, error };
    }
}

export async function saveCloudSettings(userId, localSettings) {
    if (!userId || !localSettings || typeof localSettings !== 'object') {
        return { success: false };
    }

    try {
        const payload = mapLocalSettingsToCloud(userId, localSettings);
        const { data: existing, error: selectError } = await supabase
            .from('settings')
            .select('user_id')
            .eq('user_id', userId)
            .maybeSingle();

        if (selectError) {
            console.warn('[SettingsCloud] 기존 서버 설정 확인 실패:', selectError.message);
            return { success: false, error: selectError };
        }

        if (existing) {
            const { user_id: _ignored, ...updatePayload } = payload;
            const { error: updateError } = await supabase
                .from('settings')
                .update(updatePayload)
                .eq('user_id', userId);
            if (updateError) {
                console.warn('[SettingsCloud] 서버 설정 업데이트 실패:', updateError.message);
                return { success: false, error: updateError };
            }
        } else {
            const { error: insertError } = await supabase
                .from('settings')
                .insert(payload);
            if (insertError) {
                console.warn('[SettingsCloud] 서버 설정 저장 실패:', insertError.message);
                return { success: false, error: insertError };
            }
        }

        return { success: true };
    } catch (error) {
        console.warn('[SettingsCloud] 서버 설정 저장 중 예외:', error);
        return { success: false, error };
    }
}
