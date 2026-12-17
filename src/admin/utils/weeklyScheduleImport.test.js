// src/admin/utils/weeklyScheduleImport.test.js
// 근무표 엑셀(.xlsx) 및 CSV 역분석·자동 분류·멱등 병합 단위 테스트

import { TextDecoder, TextEncoder } from 'util';
import { buildWeeklyScheduleExportRows, createWeeklyScheduleXlsxBytes } from './weeklyScheduleExcel';
import { generateWeeklySchedule } from './schedulingEngine';
import {
    analyzeImportedScheduleRows,
    applyImportedSchedulePlan,
    extractNormalizedScheduleRows,
    normalizeBusinessRegistrationNumber,
    normalizeImportDate,
    parseCsvScheduleText,
    parseScheduleFileBytes
} from './weeklyScheduleImport';

if (typeof global.TextEncoder === 'undefined') {
    global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === 'undefined') {
    global.TextDecoder = TextDecoder;
}

const REAL_SAMPLE_CSV = `,,,,,,,
업무일,사업자등록번호,캠프명,웨이브,아이디,업무상태,회전,업무라우트
2024-11-24,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"
2024-11-25,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"
2024-11-26,8011400958,천안1,WAVE2,wjddn32,휴무,,
2024-11-27,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"
2024-11-28,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"
2024-11-29,8011400958,천안1,WAVE2,wjddn32,휴무,,
2024-11-30,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"
2024-11-26,8011400958,천안1,WAVE2,zbdz7239,출근,"1회전,2회전","016A,016B"
2024-11-29,8011400958,천안1,WAVE2,zbdz7239,출근,"1회전,2회전","016A,016B"
,,,,,,,
2024-11-24,8011400958,청주1,WAVE2,intothelive1226,휴무,,
2024-11-25,8011400958,청주1,WAVE2,intothelive1226,출근,"1회전,2회전","914C,914D"
2024-11-26,8011400958,청주1,WAVE2,intothelive1226,휴무,,
2024-11-27,8011400958,청주1,WAVE2,intothelive1226,출근,"1회전,2회전","606A,606B,606C,914C,914D"
2024-11-28,8011400958,청주1,WAVE2,intothelive1226,출근,"1회전,2회전","914C,914D"
2024-11-29,8011400958,청주1,WAVE2,intothelive1226,출근,"1회전,2회전","914C,914D"
2024-11-30,8011400958,청주1,WAVE2,intothelive1226,휴무,,
2024-11-24,8011400958,청주1,WAVE2,kjw695,휴무,,
2024-11-25,8011400958,청주1,WAVE2,kjw695,출근,"1회전,2회전","605D,606D"
2024-11-26,8011400958,청주1,WAVE2,kjw695,출근,"1회전,2회전",605C
2024-11-27,8011400958,청주1,WAVE2,kjw695,출근,"1회전,2회전","605D,606D"
2024-11-28,8011400958,청주1,WAVE2,kjw695,휴무,,
2024-11-29,8011400958,청주1,WAVE2,kjw695,출근,"1회전,2회전",608A
2024-11-30,8011400958,청주1,WAVE2,kjw695,출근,"1회전,2회전","914C,914D"
2024-11-24,8011400958,청주1,WAVE2,dlrakek,출근,"1회전,2회전","607D,601A"
2024-11-25,8011400958,청주1,WAVE2,dlrakek,휴무,,
2024-11-26,8011400958,청주1,WAVE2,dlrakek,휴무,,
2024-11-27,8011400958,청주1,WAVE2,dlrakek,출근,"1회전,2회전",605C
2024-11-28,8011400958,청주1,WAVE2,dlrakek,출근,"1회전,2회전",605B
2024-11-29,8011400958,청주1,WAVE2,dlrakek,출근,"1회전,2회전",607D
2024-11-30,8011400958,청주1,WAVE2,dlrakek,출근,"1회전,2회전","605D,606D"
2024-11-24,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-25,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-26,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-27,8011400958,청주1,WAVE2,egekobe8,휴무,,
2024-11-28,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-29,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-30,8011400958,청주1,WAVE2,egekobe8,출근,"1회전,2회전","605A,606A,606B,606C"
2024-11-24,8011400958,청주1,WAVE2,kcy3360,출근,"1회전,2회전","605D,606D"
2024-11-25,8011400958,청주1,WAVE2,kcy3360,휴무,,
2024-11-26,8011400958,청주1,WAVE2,kcy3360,출근,"1회전,2회전","605D,606D"
2024-11-27,8011400958,청주1,WAVE2,kcy3360,휴무,,
2024-11-28,8011400958,청주1,WAVE2,kcy3360,출근,"1회전,2회전","605D,606D"
2024-11-29,8011400958,청주1,WAVE2,kcy3360,출근,"1회전,2회전","605D,606D"
2024-11-30,8011400958,청주1,WAVE2,kcy3360,휴무,,
2024-11-24,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전",605B
2024-11-25,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전",605B
2024-11-26,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전",605B
2024-11-27,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전","605B,605A"
2024-11-28,8011400958,청주1,WAVE2,dogaabi3,휴무,,
2024-11-29,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전",605B
2024-11-30,8011400958,청주1,WAVE2,dogaabi3,출근,"1회전,2회전",605B
2024-11-24,8011400958,청주1,WAVE2,wooyeal,출근,"1회전,2회전",605C
2024-11-25,8011400958,청주1,WAVE2,wooyeal,출근,"1회전,2회전",605C
2024-11-26,8011400958,청주1,WAVE2,wooyeal,휴무,,
2024-11-27,8011400958,청주1,WAVE2,wooyeal,휴무,,
2024-11-28,8011400958,청주1,WAVE2,wooyeal,출근,"1회전,2회전",605C
2024-11-29,8011400958,청주1,WAVE2,wooyeal,출근,"1회전,2회전",605C
2024-11-30,8011400958,청주1,WAVE2,wooyeal,출근,"1회전,2회전",605C
2024-11-24,8011400958,청주1,WAVE2,dlrakeka1,휴무,,
2024-11-25,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-26,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-27,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-28,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-29,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-30,8011400958,청주1,WAVE2,dlrakeka1,출근,"1회전,2회전","607D,601A"
2024-11-24,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-25,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-26,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-27,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-28,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-29,8011400958,청주1,WAVE2,tjdgusld1,휴무,,
2024-11-30,8011400958,청주1,WAVE2,tjdgusld1,출근,"1회전,2회전",607D
2024-11-24,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-25,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-26,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-27,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-28,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-29,8011400958,청주1,WAVE2,tiger07,휴무,,
2024-11-30,8011400958,청주1,WAVE2,tiger07,출근,"1회전,2회전",608A
2024-11-24,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","914C,914D"
2024-11-25,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","712A,712B"
2024-11-26,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","803A,803B"
2024-11-27,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","712A,702B"
2024-11-28,8011400958,청주1,WAVE2,kjs170212,휴무,,
2024-11-29,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","712A,712B"
2024-11-30,8011400958,청주1,WAVE2,kjs170212,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-24,8011400958,청주1,WAVE2,iyris4167,출근,"1회전,2회전","712A,702B"
2024-11-25,8011400958,청주1,WAVE2,iyris4167,휴무,,
2024-11-26,8011400958,청주1,WAVE2,iyris4167,출근,"1회전,2회전","914C,914D"
2024-11-27,8011400958,청주1,WAVE2,iyris4167,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-28,8011400958,청주1,WAVE2,iyris4167,출근,"1회전,2회전","712A,712B"
2024-11-29,8011400958,청주1,WAVE2,iyris4167,휴무,,
2024-11-30,8011400958,청주1,WAVE2,iyris4167,출근,"1회전,2회전","803A,803B"
2024-11-24,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-25,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-26,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-27,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-28,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-29,8011400958,청주1,WAVE2,kyu4475,출근,"1회전,2회전","915A,915B,915C,915D"
2024-11-30,8011400958,청주1,WAVE2,kyu4475,휴무,,
2024-11-24,8011400958,청주1,WAVE2,smosmo1988,출근,"1회전,2회전","803A,803B"
2024-11-25,8011400958,청주1,WAVE2,smosmo1988,출근,"1회전,2회전","803A,803B"
2024-11-26,8011400958,청주1,WAVE2,smosmo1988,휴무,,
2024-11-27,8011400958,청주1,WAVE2,smosmo1988,출근,"1회전,2회전","803A,803B"
2024-11-28,8011400958,청주1,WAVE2,smosmo1988,출근,"1회전,2회전","803A,803B"
2024-11-29,8011400958,청주1,WAVE2,smosmo1988,출근,"1회전,2회전","803A,803B"
2024-11-30,8011400958,청주1,WAVE2,smosmo1988,휴무,,
2024-11-24,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-25,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-26,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-27,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-28,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-29,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-30,8011400958,청주1,WAVE2,hks9058,휴무,,
2024-11-24,8011400958,청주1,WAVE2,hjin1987,휴무,,
2024-11-25,8011400958,청주1,WAVE2,hjin1987,출근,"1회전,2회전","712A,702B"
2024-11-26,8011400958,청주1,WAVE2,hjin1987,출근,"1회전,2회전","712A,702B"
2024-11-27,8011400958,청주1,WAVE2,hjin1987,휴무,,
2024-11-28,8011400958,청주1,WAVE2,hjin1987,출근,"1회전,2회전","712A,702B"
2024-11-29,8011400958,청주1,WAVE2,hjin1987,출근,"1회전,2회전","712A,702B"
2024-11-30,8011400958,청주1,WAVE2,hjin1987,출근,"1회전,2회전","712A,702B"
2024-11-24,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-25,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-26,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-27,8011400958,청주1,WAVE2,fighter6689,휴무,,
2024-11-28,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-29,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-30,8011400958,청주1,WAVE2,fighter6689,출근,"1회전,2회전","714A,714B,714C,714D"
2024-11-24,8011400958,청주1,WAVE2,zbdz7239,출근,"1회전,2회전","712A,712B"
2024-11-25,8011400958,청주1,WAVE2,zbdz7239,휴무,,
2024-11-26,8011400958,청주1,WAVE2,zbdz7239,출근,"1회전,2회전","712A,712B"
2024-11-27,8011400958,청주1,WAVE2,zbdz7239,출근,"1회전,2회전","712A,712B"
2024-11-28,8011400958,청주1,WAVE2,zbdz7239,휴무,,
2024-11-29,8011400958,청주1,WAVE2,zbdz7239,휴무,,
2024-11-30,8011400958,청주1,WAVE2,zbdz7239,출근,"1회전,2회전","712A,712B"
`;

describe('weeklyScheduleImport 역분석 및 자동 분류 엔진', () => {
    test('엑셀 시리얼 날짜와 지수 표기 사업자등록번호를 정확하게 정규화한다', () => {
        expect(normalizeImportDate('45620.0')).toBe('2024-11-24');
        expect(normalizeImportDate('45626')).toBe('2024-11-30');
        expect(normalizeImportDate('2024.11.5')).toBe('2024-11-05');
        expect(normalizeBusinessRegistrationNumber('8.011400958E9')).toBe('8011400958');
        expect(normalizeBusinessRegistrationNumber('801-14-00958')).toBe('8011400958');
    });

    test('실제 운영 CSV(빈 구분줄·천안1·청주1)에서 팀, 노선, 고정·백업 직원을 정확히 분류한다', () => {
        const matrix = parseCsvScheduleText(REAL_SAMPLE_CSV);
        const rows = extractNormalizedScheduleRows(matrix);
        const plan = analyzeImportedScheduleRows(rows);

        expect(plan.businessRegistrationNumber).toBe('8011400958');
        expect(plan.dateRange).toEqual({
            start: '2024-11-24',
            end: '2024-11-30',
            totalDays: 7
        });
        expect(plan.teams).toHaveLength(2);
        expect(plan.teams.map((t) => ({ camp: t.campName, region: t.region, shift: t.shift }))).toEqual([
            { camp: '천안1', region: '천안', shift: 'day' },
            { camp: '청주1', region: '청주', shift: 'day' }
        ]);

        // 전체 고유 기사 19명이 중복 없이 각 주 소속 팀에 1회씩 배치되는지 확인
        expect(plan.employees).toHaveLength(19);

        const byId = Object.fromEntries(plan.employees.map((emp) => [emp.loginId, emp]));

        // 천안1 고정 기사
        expect(byId.wjddn32.campName).toBe('천안1');
        expect(byId.wjddn32.type).toBe('base');
        expect(byId.wjddn32.assignedRoutes).toEqual(['016A', '016B']);
        expect(byId.wjddn32.pattern).toBe('주 5일');

        // 청주1 백업 기사 4명 자동 감지 검증
        expect(byId.kjw695.type).toBe('sub');
        expect(byId.dlrakek.type).toBe('sub');
        expect(byId.kjs170212.type).toBe('sub');
        expect(byId.iyris4167.type).toBe('sub');

        // 청주1 주요 고정 기사 및 공동 노선 분리 검증
        expect(byId.egekobe8.type).toBe('base');
        expect(byId.egekobe8.assignedRoutes).toEqual(['605A', '606A', '606B', '606C']);
        expect(byId.intothelive1226.type).toBe('base');
        expect(byId.intothelive1226.assignedRoutes).toEqual(['914C', '914D']);
        expect(byId.dogaabi3.type).toBe('base');
        expect(byId.dogaabi3.assignedRoutes).toEqual(['605B']);
        expect(byId.tjdgusld1.type).toBe('base');
        expect(byId.tjdgusld1.assignedRoutes).toEqual(['607D']);
        expect(byId.dlrakeka1.type).toBe('base');
        expect(byId.dlrakeka1.assignedRoutes).toEqual(['601A']);

        // 다중 캠프 기사(zbdz7239)는 근무일이 더 많은 청주1을 주 소속으로, 천안1을 겸직 캠프로 자동 감지
        expect(byId.zbdz7239.campName).toBe('청주1');
        expect(byId.zbdz7239.type).toBe('base');
        expect(byId.zbdz7239.supportCampKeys).toEqual(['천안1__WAVE2']);
        expect(byId.zbdz7239.noteBadge).toContain('천안1');

        // 기간 내 전일 휴무자(hks9058)는 예비 인원(standby)으로 자동 분류되고, 신규 직원 표시 이름은 빈칸으로 시작
        expect(byId.hks9058.type).toBe('standby');
        expect(byId.wjddn32.displayName).toBe('');
    });

    test('다운로드용 .xlsx 생성 바이트를 다시 업로드 파서로 읽어도 완벽히 역분석된다', async () => {
        const exportRows = [
            ['업무일', '사업자등록번호', '캠프명', '웨이브', '아이디', '업무상태', '회전', '업무라우트'],
            ['2026-12-13', '8011400958', '대전1', 'WAVE1', 'night_fixed_1', '출근', 'D1,D2', '101A,101B'],
            ['2026-12-14', '8011400958', '대전1', 'WAVE1', 'night_fixed_1', '출근', 'D1,D2', '101A,101B'],
            ['2026-12-15', '8011400958', '대전1', 'WAVE1', 'night_fixed_1', '휴무', '', ''],
            ['2026-12-13', '8011400958', '대전1', 'WAVE1', 'night_sub_1', '휴무', '', ''],
            ['2026-12-14', '8011400958', '대전1', 'WAVE1', 'night_sub_1', '휴무', '', ''],
            ['2026-12-15', '8011400958', '대전1', 'WAVE1', 'night_sub_1', '출근', 'D1,D2', '101A,101B']
        ];
        const xlsxBytes = createWeeklyScheduleXlsxBytes(exportRows, '근무표');
        const parsedMatrix = await parseScheduleFileBytes(xlsxBytes, '근무표.xlsx');
        const normalized = extractNormalizedScheduleRows(parsedMatrix);
        const plan = analyzeImportedScheduleRows(normalized);

        expect(plan.teams).toHaveLength(1);
        expect(plan.teams[0].shift).toBe('night');
        expect(plan.teams[0].region).toBe('대전');

        const fixedEmp = plan.employees.find((e) => e.loginId === 'night_fixed_1');
        const subEmp = plan.employees.find((e) => e.loginId === 'night_sub_1');
        expect(fixedEmp.type).toBe('base');
        expect(fixedEmp.excelRotations).toEqual(['D1', 'D2']);
        expect(subEmp.type).toBe('sub');
    });

    test('동일한 파일을 두 번 반영해도 팀·직원·노선이 중복 생성되지 않고 주간 근무표가 생성된다', () => {
        const matrix = parseCsvScheduleText(REAL_SAMPLE_CSV);
        const rows = extractNormalizedScheduleRows(matrix);
        const firstPlan = analyzeImportedScheduleRows(rows);
        const firstApplied = applyImportedSchedulePlan(firstPlan, {
            regions: [],
            teams: [],
            employees: [],
            routes: []
        });

        expect(firstApplied.nextRegions).toEqual(['천안', '청주']);
        expect(firstApplied.nextTeams).toHaveLength(2);
        expect(firstApplied.nextEmployees).toHaveLength(19);
        expect(firstApplied.weeklySchedulesToSave).toHaveLength(2);

        // 2차 재업로드 시 기존 상태를 전달하면 신규 생성 0건, 업데이트만 수행되어야 함
        const secondPlan = analyzeImportedScheduleRows(rows, {
            existingRegions: firstApplied.nextRegions,
            existingTeams: firstApplied.nextTeams,
            existingEmployees: firstApplied.nextEmployees,
            existingRoutes: firstApplied.nextRoutes
        });
        const secondApplied = applyImportedSchedulePlan(secondPlan, {
            regions: firstApplied.nextRegions,
            teams: firstApplied.nextTeams,
            employees: firstApplied.nextEmployees,
            routes: firstApplied.nextRoutes
        });

        expect(secondApplied.summary.createdTeamCount).toBe(0);
        expect(secondApplied.summary.createdEmployeeCount).toBe(0);
        expect(secondApplied.summary.createdRouteCount).toBe(0);
        expect(secondApplied.nextTeams).toHaveLength(2);
        expect(secondApplied.nextEmployees).toHaveLength(19);
        expect(secondApplied.nextRoutes).toHaveLength(firstApplied.nextRoutes.length);

        // 겸직 캠프(supportTeamIds)가 실제 팀 ID로 정상 연결되었는지 확인
        const cheonanTeam = firstApplied.nextTeams.find((t) => t.excelCampName === '천안1');
        const zbdzEmp = firstApplied.nextEmployees.find((e) => e.accountUsername === 'zbdz7239');
        expect(zbdzEmp.supportTeamIds).toContain(cheonanTeam.id);
    });

    test('타 캠프 출근일 연동 시 주간 휴무일을 보장하고, 예비 인원은 미출근 주에 엑셀 출력에서 제외된다', () => {
        // 1. 크로스캠프 연동: 주 6일 직원이 타 캠프에서 2일 출근 시 현재 캠프에서는 4일 출근 + 3일(타캠프2+휴무1) 오프 보장
        const crossCampResult = generateWeeklySchedule({
            weekStart: '2024-11-24',
            employees: [
                { id: 'E1', name: '김겸직', team_id: 'T_CJ', type: 'base', pattern: '주 6일', active: true },
                { id: 'E_STANDBY', name: '김사장', team_id: 'T_CJ', type: 'standby', pattern: '주 5일', active: true }
            ],
            externalBusyDatesByEmployee: {
                E1: ['2024-11-26', '2024-11-29']
            }
        });
        const scheduleKeys = Object.keys(crossCampResult.schedule).sort();
        const e1OffDates = scheduleKeys.filter((d) => crossCampResult.schedule[d].offEmployeeIds.includes('E1'));
        expect(e1OffDates).toContain('2024-11-26');
        expect(e1OffDates).toContain('2024-11-29');
        expect(e1OffDates).toHaveLength(3); // 타 캠프 2일 + 주간 휴무 1일 = 총 3일 비출근 -> 청주 4일 + 천안 2일 = 주 6일 준수

        // 예비 인원(E_STANDBY)은 전일 휴무(자동 배차 제외)
        const standbyOffDates = scheduleKeys.filter((d) => crossCampResult.schedule[d].offEmployeeIds.includes('E_STANDBY'));
        expect(standbyOffDates).toHaveLength(7);

        // 1-2. 반대로 청주1을 먼저 생성(천안1 미저장)해도 천안 지원 2일 예약이 있으면 주 4일 직원은 청주에 2일만 배정됨
        const cheongjuFirstResult = generateWeeklySchedule({
            weekStart: '2024-11-24',
            employees: [
                { id: 'E_FOUR', name: '김사일', team_id: 'T_CJ', type: 'base', pattern: '주 4일', active: true }
            ],
            reservedExternalDaysByEmployee: {
                E_FOUR: 2
            }
        });
        const cjFirstOffDates = Object.keys(cheongjuFirstResult.schedule).filter(
            (d) => cheongjuFirstResult.schedule[d].offEmployeeIds.includes('E_FOUR')
        );
        expect(cjFirstOffDates).toHaveLength(5); // 7일 - (4일 - 천안예약 2일) = 5일 비출근 -> 청주 2일만 출근!

        // 2. 엑셀 출력: 전일 휴무인 예비 인원은 엑셀에서 제외됨
        const weekDates = scheduleKeys.map((key) => {
            const [y, m, d] = key.split('-').map(Number);
            return new Date(y, m - 1, d);
        });
        const exportRows = buildWeeklyScheduleExportRows({
            employees: [
                { id: 'E1', name: '김겸직', type: 'base', accountUsername: 'zbdz7239', excelRotations: ['1회전', '2회전'] },
                { id: 'E_STANDBY', name: '김사장', type: 'standby', accountUsername: 'boss01', excelRotations: ['1회전', '2회전'] }
            ],
            routes: [{ name: '712B', assigned_emp_id: 'E1' }],
            schedule: crossCampResult.schedule,
            weekDates,
            team: { shift: 'day' },
            businessRegistrationNumber: '8011400958',
            campName: '청주1'
        });
        // 헤더 1행 + 김겸직 7행 = 8행 (예비 인원 boss01은 0일 출근이므로 제외)
        expect(exportRows).toHaveLength(8);
        expect(exportRows.some((r) => r[4] === 'boss01')).toBe(false);
    });
});
