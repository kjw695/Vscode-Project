import {
    getRouteAssignedEmpIds,
    getRouteAssignedEmployees,
    getRouteSharedOffPolicy,
    isEmployeeAssignedToRoute,
    isRouteAssigned,
    withRouteAssignedEmpIds
} from './routeAssignment';
import { generateWeeklySchedule } from './schedulingEngine';

describe('노선 다중(공동) 배치 유틸리티 및 자동 생성 정책', () => {
    test('기존 단일 assigned_emp_id와 신규 assigned_emp_ids 배열을 모두 호환해서 읽는다', () => {
        const legacyRoute = { id: 'R1', name: '016A', assigned_emp_id: 'E1' };
        expect(getRouteAssignedEmpIds(legacyRoute)).toEqual(['E1']);
        expect(isRouteAssigned(legacyRoute)).toBe(true);
        expect(isEmployeeAssignedToRoute(legacyRoute, 'E1')).toBe(true);
        expect(isEmployeeAssignedToRoute(legacyRoute, 'E2')).toBe(false);

        const sharedRoute = withRouteAssignedEmpIds(legacyRoute, ['E1', 'E2', 'E1']);
        expect(sharedRoute.assigned_emp_ids).toEqual(['E1', 'E2']);
        expect(sharedRoute.assigned_emp_id).toBe('E1');
        expect(isEmployeeAssignedToRoute(sharedRoute, 'E2')).toBe(true);

        const emps = [
            { id: 'E1', name: '홍길동' },
            { id: 'E2', name: '김철수' }
        ];
        expect(getRouteAssignedEmployees(sharedRoute, emps).map((e) => e.name)).toEqual(['홍길동', '김철수']);
    });

    test('공동 배치 인원이 1명 이하로 줄어들면 approvedSharedCount가 초기화된다', () => {
        const route = {
            id: 'R1',
            name: '016A',
            assigned_emp_id: 'E1',
            assigned_emp_ids: ['E1', 'E2'],
            approvedSharedCount: 2,
            sharedOffPolicy: 'solo_cover'
        };
        expect(getRouteSharedOffPolicy(route)).toBe('solo_cover');
        const reduced = withRouteAssignedEmpIds(route, ['E1']);
        expect(reduced.assigned_emp_ids).toEqual(['E1']);
        expect(reduced.approvedSharedCount).toBeNull();
    });

    test('공동 노선 backup_each(기본) 정책에서는 2명 중 1명 휴무 시 백업이 자동 배정된다', () => {
        const result = generateWeeklySchedule({
            weekStart: '2026-12-20',
            employees: [
                { id: 'E1', name: '홍길동', type: 'base', team_id: 'T1', pattern: '주 6일', fixedOffWeekdays: [1], route: '016A' },
                { id: 'E2', name: '김철수', type: 'base', team_id: 'T1', pattern: '주 6일', fixedOffWeekdays: [2], route: '016A' },
                { id: 'S1', name: '박백업', type: 'sub', team_id: 'T1', pattern: '주 6일', fixedOffWeekdays: [0] }
            ],
            routes: [
                { id: 'R1', name: '016A', team_id: 'T1', assigned_emp_id: 'E1', assigned_emp_ids: ['E1', 'E2'], sharedOffPolicy: 'backup_each' }
            ]
        });

        // 2026-12-21(월): E1 휴무, E2 출근 -> backup_each이므로 백업 S1 배정
        expect(result.schedule['2026-12-21'].subs).toHaveLength(1);
        expect(result.schedule['2026-12-21'].subs[0].subId).toBe('S1');
        expect(result.schedule['2026-12-21'].subs[0].routeName).toBe('016A');
    });

    test('공동 노선 solo_cover 정책에서는 1명만 휴무일 때 백업을 생략하고, 2명 모두 휴무일 때만 백업 1명을 투입한다', () => {
        const result = generateWeeklySchedule({
            weekStart: '2026-12-20',
            employees: [
                { id: 'E1', name: '홍길동', type: 'base', team_id: 'T1', pattern: '주 5일', fixedOffWeekdays: [1, 3], route: '016A' },
                { id: 'E2', name: '김철수', type: 'base', team_id: 'T1', pattern: '주 5일', fixedOffWeekdays: [2, 3], route: '016A' },
                { id: 'S1', name: '박백업', type: 'sub', team_id: 'T1', pattern: '주 6일', fixedOffWeekdays: [0] },
                { id: 'S2', name: '이백업', type: 'sub', team_id: 'T1', pattern: '주 6일', fixedOffWeekdays: [0] }
            ],
            routes: [
                { id: 'R1', name: '016A', team_id: 'T1', assigned_emp_id: 'E1', assigned_emp_ids: ['E1', 'E2'], sharedOffPolicy: 'solo_cover' }
            ]
        });

        // 2026-12-21(월): E1만 휴무, E2 출근 -> 단독 커버로 백업 생략
        expect(result.schedule['2026-12-21'].subs).toHaveLength(0);
        // 2026-12-22(화): E2만 휴무, E1 출근 -> 단독 커버로 백업 생략
        expect(result.schedule['2026-12-22'].subs).toHaveLength(0);
        // 2026-12-23(수): E1, E2 모두 휴무 -> 백업 1명만 투입
        expect(result.schedule['2026-12-23'].subs).toHaveLength(1);
        expect(result.schedule['2026-12-23'].subs[0].routeName).toBe('016A');
    });
});
