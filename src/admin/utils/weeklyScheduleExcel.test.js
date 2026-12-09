import { TextEncoder } from 'util';
import { buildWeeklyScheduleExportRows, createWeeklyScheduleXlsxBytes, WEEKLY_EXCEL_HEADERS } from './weeklyScheduleExcel';

// Jest(jsdom) 환경에서 브라우저 내장 TextEncoder를 사용할 수 있도록 보강합니다.
if (typeof global.TextEncoder === 'undefined') {
    global.TextEncoder = TextEncoder;
}

describe('weekly schedule Excel export', () => {
    const weekDates = Array.from({ length: 7 }, (_, index) => new Date(2026, 11, 6 + index));
    const dateKey = (date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + d;
    };
    const schedule = Object.fromEntries(weekDates.map((date) => [dateKey(date), { offEmployeeIds: [], subs: [] }]));

    test('builds one upload row per employee per day using linked account profile fields', () => {
        const rows = buildWeeklyScheduleExportRows({
            employees: [{
                id: 'member-1',
                linkedUserId: 'member-1',
                accountMember: true,
                name: '홍길동',
                type: 'base',
                accountUsername: 'driver01',
                excelRotations: ['1회전']
            }],
            routes: [{ name: '청주A', assigned_emp_id: 'member-1' }],
            schedule,
            weekDates,
            team: { shift: 'day' },
            businessRegistrationNumber: '123-45-67890',
            campName: '청주1'
        });

        expect(rows[0]).toEqual([
            '업무일', '사업자등록번호', '캠프명', '웨이브', '아이디', '업무상태', '회전', '업무라우트'
        ]);
        expect(rows[0]).not.toContain('차량번호');
        expect(rows).toHaveLength(8);
        expect(rows[1]).toEqual([
            dateKey(weekDates[0]), '1234567890', '청주1', 'WAVE2',
            'driver01', '출근', '1회전', '청주A'
        ]);
    });

    test('exports an actual XLSX zip payload', () => {
        const bytes = createWeeklyScheduleXlsxBytes([WEEKLY_EXCEL_HEADERS], '근무표');
        expect(bytes[0]).toBe(0x50);
        expect(bytes[1]).toBe(0x4b);
        expect(bytes.length).toBeGreaterThan(100);
    });

    test('stops when a working employee has no rotation selected', () => {
        expect(() => buildWeeklyScheduleExportRows({
            employees: [{
                id: 'member-1',
                accountMember: true,
                name: '홍길동',
                type: 'base',
                accountUsername: 'driver01',
                excelRotations: []
            }],
            routes: [{ name: '청주A', assigned_emp_id: 'member-1' }],
            schedule,
            weekDates,
            team: { shift: 'day' },
            businessRegistrationNumber: '1234567890',
            campName: '청주1'
        })).toThrow('회전을 설정해주세요.');
    });
});
