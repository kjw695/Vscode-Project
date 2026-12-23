// src/admin/utils/routeAssignment.js
// 한 노선에 1명 또는 여러 명(공동 배치)이 배정될 수 있도록
// assigned_emp_ids(배열)와 기존 assigned_emp_id(단일 대표값)를 호환 처리하는 공통 유틸리티입니다.

/**
 * 노선에 배정된 모든 직원 ID 목록을 중복 없이 반환합니다.
 * 신규 assigned_emp_ids 배열을 우선 읽고, 없을 경우 기존 assigned_emp_id를 fallback으로 사용합니다.
 */
export function getRouteAssignedEmpIds(route) {
    if (!route || typeof route !== 'object') return [];
    const rawList = Array.isArray(route.assigned_emp_ids)
        ? route.assigned_emp_ids
        : (route.assigned_emp_id != null && route.assigned_emp_id !== '' ? [route.assigned_emp_id] : []);

    const seen = new Set();
    const result = [];
    rawList.forEach((id) => {
        if (id == null) return;
        const key = String(id).trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        result.push(id);
    });
    return result;
}

/**
 * 해당 노선에 배정된 직원이 1명 이상 있는지 여부를 반환합니다.
 */
export function isRouteAssigned(route) {
    return getRouteAssignedEmpIds(route).length > 0;
}

/**
 * 특정 직원이 해당 노선에 배정되어 있는지 여부를 반환합니다.
 */
export function isEmployeeAssignedToRoute(route, employeeId) {
    if (employeeId == null || employeeId === '') return false;
    const targetKey = String(employeeId).trim();
    return getRouteAssignedEmpIds(route).some((id) => String(id).trim() === targetKey);
}

/**
 * 노선에 배정된 직원 객체 목록을 배정 순서대로 반환합니다.
 */
export function getRouteAssignedEmployees(route, employees = []) {
    const ids = getRouteAssignedEmpIds(route);
    if (ids.length === 0) return [];
    const empById = new Map();
    (Array.isArray(employees) ? employees : []).forEach((emp) => {
        if (emp && emp.id != null) empById.set(String(emp.id).trim(), emp);
    });
    return ids
        .map((id) => empById.get(String(id).trim()))
        .filter(Boolean);
}

/**
 * 노선의 배정 직원 ID 목록을 갱신한 새 노선 객체를 반환합니다.
 * 기존 코드 호환을 위해 assigned_emp_id는 첫 번째 직원 ID(없으면 null)로 함께 맞춥니다.
 * 배정 인원이 1명 이하로 줄어들면 공동 노선 경고 숨김 설정(approvedSharedCount)을 초기화합니다.
 */
export function withRouteAssignedEmpIds(route, empIds, extraFields = {}) {
    const seen = new Set();
    const nextIds = [];
    (Array.isArray(empIds) ? empIds : []).forEach((id) => {
        if (id == null) return;
        const key = String(id).trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        nextIds.push(id);
    });

    const nextRoute = {
        ...route,
        ...extraFields,
        assigned_emp_ids: nextIds,
        assigned_emp_id: nextIds.length > 0 ? nextIds[0] : null
    };

    if (nextIds.length < 2 && extraFields.approvedSharedCount === undefined) {
        nextRoute.approvedSharedCount = null;
    }

    return nextRoute;
}

/**
 * 공동 노선에서 일부 기사 휴무 시 백업 투입 정책을 반환합니다.
 * - 'backup_each': 기본값. 휴무한 기사마다 각각 백업 배정
 * - 'solo_cover': 남은 1명이 단독 커버 (백업 생략, 전원 휴무 시에만 백업 배정)
 */
export function getRouteSharedOffPolicy(route) {
    return route?.sharedOffPolicy === 'solo_cover' ? 'solo_cover' : 'backup_each';
}
