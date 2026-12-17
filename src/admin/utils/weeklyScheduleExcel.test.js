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

    test('merges extraRouteAssignments into fixed driver and standby driver Excel routes', () => {
        const firstDayKey = dateKey(weekDates[0]);
        const scheduleWithExtras = Object.fromEntries(weekDates.map((date) => {
            const key = dateKey(date);
            if (key === firstDayKey) {
                return [key, {
                    offEmployeeIds: ['base-off'],
                    subs: [],
                    extraRouteAssignments: [
                        { routeName: '605A', targetBaseId: 'base-off', targetBaseName: '김철수', assigneeId: 'base-work', assigneeName: '홍길동' },
                        { routeName: '605B', targetBaseId: 'base-off', targetBaseName: '김철수', assigneeId: 'standby-1', assigneeName: '예비기사' }
                    ]
                }];
            }
            return [key, { offEmployeeIds: ['standby-1'], subs: [] }];
        }));

        const rows = buildWeeklyScheduleExportRows({
            employees: [
                {
                    id: 'base-off',
                    name: '김철수',
                    type: 'base',
                    accountUsername: 'driver_off',
                    excelRotations: ['1회전']
                },
                {
                    id: 'base-work',
                    name: '홍길동',
                    type: 'base',
                    accountUsername: 'driver_work',
                    excelRotations: ['1회전']
                },
                {
                    id: 'standby-1',
                    name: '예비기사',
                    type: 'standby',
                    accountUsername: 'driver_standby',
                    excelRotations: ['1회전']
                }
            ],
            routes: [
                { name: '605A', assigned_emp_id: 'base-off' },
                { name: '605B', assigned_emp_id: 'base-off' },
                { name: '606A', assigned_emp_id: 'base-work' }
            ],
            schedule: scheduleWithExtras,
            weekDates,
            team: { shift: 'day' },
            businessRegistrationNumber: '1234567890',
            campName: '청주1'
        });

        const baseOffDay1 = rows.find((r) => r[0] === firstDayKey && r[4] === 'driver_off');
        const baseWorkDay1 = rows.find((r) => r[0] === firstDayKey && r[4] === 'driver_work');
        const standbyDay1 = rows.find((r) => r[0] === firstDayKey && r[4] === 'driver_standby');

        expect(baseOffDay1[5]).toBe('휴무');
        expect(baseOffDay1[7]).toBe('');
        // 근무 중인 고정 기사는 본인 노선(606A) 뒤에 추가 지원 노선(605A)이 쉼표로 병합됩니다.
        expect(baseWorkDay1[5]).toBe('출근');
        expect(baseWorkDay1[7]).toBe('606A,605A');
        // 예비 인원은 지원 투입된 날 출근으로 전환되며 배정받은 노선(605B)이 엑셀에 출력됩니다.
        expect(standbyDay1[5]).toBe('출근');
        expect(standbyDay1[7]).toBe('605B');
    });

    test('exports only assigned extra route when an OFF fixed driver covers an uncovered route', () => {
        const firstDayKey = dateKey(weekDates[0]);
        const scheduleWithOffFixedSupport = Object.fromEntries(weekDates.map((date) => {
            const key = dateKey(date);
            if (key === firstDayKey) {
                return [key, {
                    offEmployeeIds: ['base-off-a'],
                    subs: [{ subId: 'sub-1', subName: '백업1', targetBaseId: 'base-off-b', targetBaseName: '이영희', routeName: '606A' }],
                    extraRouteAssignments: [
                        {
                            routeName: '605A',
                            targetBaseId: 'base-off-a',
                            targetBaseName: '김철수',
                            assigneeId: 'base-off-b',
                            assigneeName: '이영희',
                            assigneeWasOff: true
                        }
                    ]
                }];
            }
            return [key, { offEmployeeIds: ['sub-1'], subs: [] }];
        }));

        const rows = buildWeeklyScheduleExportRows({
            employees: [
                { id: 'base-off-a', name: '김철수', type: 'base', accountUsername: 'driver_a', excelRotations: ['1회전'] },
                { id: 'base-off-b', name: '이영희', type: 'base', accountUsername: 'driver_b', excelRotations: ['1회전'] },
                { id: 'sub-1', name: '백업1', type: 'sub', accountUsername: 'sub_1', excelRotations: ['1회전'] }
            ],
            routes: [
                { name: '605A', assigned_emp_id: 'base-off-a' },
                { name: '606A', assigned_emp_id: 'base-off-b' }
            ],
            schedule: scheduleWithOffFixedSupport,
            weekDates,
            team: { shift: 'day' },
            businessRegistrationNumber: '1234567890',
            campName: '청주1'
        });

        const driverBDay1 = rows.find((r) => r[0] === firstDayKey && r[4] === 'driver_b');
        // 원래 휴무였던 고정 기사(606A)가 빈 노선(605A) 지원으로 출근하면 본인 고정 노선(606A)은 제외되고 605A만 출력됩니다.
        expect(driverBDay1[5]).toBe('출근');
        expect(driverBDay1[7]).toBe('605A');
    });
});
