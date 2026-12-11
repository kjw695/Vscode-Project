import {
    HOME_CALENDAR_VOLUME_METRICS,
    DEFAULT_HOME_CALENDAR_VOLUME_ITEMS,
    getTodayLocal,
    getSmartCurrentMonth,
    buildHomeCalendarQueryRange,
    generateHomeCalendarDays,
    mergeCalendarDaysWithDayOff,
    computeYearlyPeriod
} from './appCalendarUtils';

describe('appCalendarUtils 단위 테스트', () => {
    test('getTodayLocal은 YYYY-MM-DD 형식 문자열을 반환한다', () => {
        expect(getTodayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    test('getSmartCurrentMonth는 시작일 기준 YYYY-MM 형식 문자열을 반환한다', () => {
        expect(getSmartCurrentMonth(26)).toMatch(/^\d{4}-\d{2}$/);
    });

    test('buildHomeCalendarQueryRange는 일요일 시작 ~ 토요일 종료 주간 범위를 생성한다', () => {
        const range = buildHomeCalendarQueryRange({
            currentCalendarDate: new Date(2026, 4, 1), // 2026년 5월 장부 (4/26 ~ 5/25)
            monthlyStartDay: 26,
            monthlyEndDay: 25
        });

        const start = new Date(`${range.startDate}T12:00:00`);
        const end = new Date(`${range.endDate}T12:00:00`);
        expect(start.getDay()).toBe(0); // 일요일
        expect(end.getDay()).toBe(6);   // 토요일
        expect(range.startDate <= '2026-04-26').toBe(true);
        expect(range.endDate >= '2026-05-25').toBe(true);
    });

    test('generateHomeCalendarDays와 mergeCalendarDaysWithDayOff가 실적과 휴무 상태를 정확히 병합한다', () => {
        const entries = [
            {
                id: 'e1',
                date: '2026-05-10',
                type: 'income',
                customItems: [
                    { key: 'deliveryCount', type: 'income', count: 120, unitPrice: 1000 },
                    { key: 'returnCount', type: 'income', count: 15, unitPrice: 1000 },
                    { key: 'freshBagCount_200', type: 'income', count: 30, unitPrice: 200 }
                ]
            }
        ];

        const incomeConfig = [
            { key: 'deliveryCount', label: '배송' },
            { key: 'returnCount', label: '반품' },
            { key: 'freshBagCount_200', label: '프레시백 200원' }
        ];
        const itemLabels = {
            deliveryCount: '배송',
            returnCount: '반품',
            freshBagCount_200: '프레시백 200원'
        };

        const calendarDays = generateHomeCalendarDays({
            currentCalendarDate: new Date(2026, 4, 1),
            monthlyStartDay: 26,
            monthlyEndDay: 25,
            monthlyProfit: {
                dailyBreakdown: {
                    '2026-05-10': { revenue: 141000, expenses: 5000 }
                }
            },
            entries,
            incomeConfig,
            itemLabels,
            selectedItemsForAverage: ['배송', '반품']
        });

        const merged = mergeCalendarDaysWithDayOff({
            calendarDays,
            personalDayOffDates: new Set(['2026-05-11']),
            hasOrganization: true,
            homeScheduleSyncFrom: '2026-05-01',
            homeMyPublishedScheduleByDate: {
                '2026-05-12': { status: 'off' }
            },
            homeExtraDayOffRequestStatusByDate: {
                '2026-05-13': 'pending'
            },
            homeCalendarVolumeItems: DEFAULT_HOME_CALENDAR_VOLUME_ITEMS
        });

        const workDay = merged.find((d) => d.date === '2026-05-10');
        expect(workDay).toBeDefined();
        expect(workDay.isCurrentMonth).toBe(true);
        expect(workDay.revenue).toBe(141000);
        expect(workDay.expenses).toBe(5000);
        expect(workDay.volume).toBe(135); // 배송 120 + 반품 15
        // freshBagCount 별칭은 중복 합산하지 않으므로 120 + 15 + 30 = 165
        expect(workDay.homeCalendarVolumeGroupTotal).toBe(165);
        expect(workDay.volumeDisplayTotal).toBe(165);

        const managerOffDay = merged.find((d) => d.date === '2026-05-12');
        expect(managerOffDay.isDayOff).toBe(true);

        const extraReqDay = merged.find((d) => d.date === '2026-05-13');
        expect(extraReqDay.extraDayOffRequestStatus).toBe('pending');
        expect(HOME_CALENDAR_VOLUME_METRICS).toHaveLength(4);
    });

    test('computeYearlyPeriod는 시작일 > 종료일 여부에 따라 연간 집계 기간을 반환한다', () => {
        const crossYear = computeYearlyPeriod({
            selectedYear: '2026',
            monthlyStartDay: 26,
            monthlyEndDay: 25
        });
        expect(crossYear.startDate).toContain('2025');
        expect(crossYear.endDate).toContain('2026');

        const sameYear = computeYearlyPeriod({
            selectedYear: '2026',
            monthlyStartDay: 1,
            monthlyEndDay: 31
        });
        expect(sameYear.startDate).toContain('2026');
        expect(sameYear.endDate).toContain('2026');
    });
});
