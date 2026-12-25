// src/services/organizationManagerService.js
// 회사 대표(Owner)가 지역/팀별 팀장(Manager) 권한을 조회·지정·해제하고,
// 로그인한 관리자의 접근 범위(scope) 및 세부 권한(permissions)을 확인하는 서비스 모듈입니다.
import { supabase } from '../lib/supabaseClient';

export const DEFAULT_MANAGER_PERMISSIONS = {
    schedule: true,
    requests: true,
    employees: true,
    routes: true
};

/**
 * 현재 로그인한 사용자의 관리자 접근 권한(owner / manager / member, 담당 범위, 세부 권한)을 조회합니다.
 */
export async function fetchMyAdminAccess() {
    const { data, error } = await supabase.rpc('get_my_admin_access');
    if (error) {
        // 마이그레이션 미적용 구버전 환경에서도 기존 대표 흐름이 깨지지 않도록 null 반환
        console.warn('[organizationManagerService] get_my_admin_access 조회 실패:', error);
        return null;
    }
    if (!data || typeof data !== 'object') return null;
    return {
        organizationId: data.organization_id || null,
        role: data.role || 'member',
        scopeType: data.scope_type || null,
        managedRegions: Array.isArray(data.managed_regions) ? data.managed_regions : [],
        managedTeamIds: Array.isArray(data.managed_team_ids) ? data.managed_team_ids : [],
        permissions: data.permissions && typeof data.permissions === 'object'
            ? {
                schedule: Boolean(data.permissions.schedule),
                requests: Boolean(data.permissions.requests),
                employees: Boolean(data.permissions.employees),
                routes: Boolean(data.permissions.routes)
            }
            : { schedule: false, requests: false, employees: false, routes: false }
    };
}

/**
 * 대표(Owner) 전용: 현재 회사에 지정된 팀장 목록과 담당 범위·권한을 조회합니다.
 */
export async function listMyOrganizationManagers() {
    const { data, error } = await supabase.rpc('list_my_organization_managers');
    if (error) throw error;
    return Array.isArray(data) ? data : [];
}

/**
 * 대표(Owner) 전용: 특정 회사 구성원에게 팀장 권한과 담당 범위·세부 권한을 지정 또는 수정합니다.
 */
export async function upsertMyOrganizationManager({
    userId,
    scopeType = 'regions',
    managedRegions = [],
    managedTeamIds = [],
    permissions = DEFAULT_MANAGER_PERMISSIONS
}) {
    const { data, error } = await supabase.rpc('upsert_my_organization_manager', {
        p_user_id: userId,
        p_scope_type: scopeType,
        p_managed_regions: Array.isArray(managedRegions) ? managedRegions : [],
        p_managed_team_ids: Array.isArray(managedTeamIds) ? managedTeamIds : [],
        p_permissions: {
            schedule: Boolean(permissions?.schedule),
            requests: Boolean(permissions?.requests),
            employees: Boolean(permissions?.employees),
            routes: Boolean(permissions?.routes)
        }
    });
    if (error) throw error;
    return data;
}

/**
 * 대표(Owner) 전용: 특정 구성원의 팀장 권한을 해제(일반 기사로 복귀)합니다.
 */
export async function removeMyOrganizationManager(userId) {
    const { data, error } = await supabase.rpc('remove_my_organization_manager', {
        p_user_id: userId
    });
    if (error) throw error;
    return Boolean(data);
}
