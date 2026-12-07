import {
    getPersonalDayOffDates,
    getPersonalDayOffEntryMap,
    getStandaloneDayOffDates,
    hasDayOffMarker,
    isStandaloneDayOffEntry,
    normalizeDayOffDate,
} from './dayOffDetection';

describe('shared personal day-off detection', () => {
    test('normalizes date-only values, ISO timestamps, and Date objects to the same local calendar key', () => {
        expect(normalizeDayOffDate('2026-12-08')).toBe('2026-12-08');
        expect(normalizeDayOffDate('2026-12-08T00:00:00.000Z')).toBe('2026-12-08');
        expect(normalizeDayOffDate('2026-12-08 12:30:00')).toBe('2026-12-08');
        expect(normalizeDayOffDate(new Date(2026, 11, 8, 12, 0, 0))).toBe('2026-12-08');
        expect(normalizeDayOffDate('2026-02-30')).toBe('');
        expect(normalizeDayOffDate('not-a-date')).toBe('');
        expect(normalizeDayOffDate(null)).toBe('');
    });

    test.each([
        ['legacy memo marker', { memo: '[휴무]' }],
        ['plain memo marker', { memo: '휴무' }],
        ['memo text containing marker', { memo: '개인 휴무 등록' }],
        ['camelCase customItems', { customItems: [{ key: 'dayOff' }] }],
        ['snake_case custom_items', { custom_items: [{ key: 'day_off' }] }],
        ['legacy Korean item key', { custom_items: [{ key: '휴무' }] }],
        ['item label', { customItems: [{ name: '휴무일' }] }],
        ['explicit flag', { isDayOff: true }],
    ])('recognizes %s consistently', (_label, entry) => {
        expect(hasDayOffMarker({ date: '2026-12-08', ...entry })).toBe(true);
        expect(getPersonalDayOffDates([{ date: '2026-12-08', ...entry }]).has('2026-12-08')).toBe(true);
        expect(getPersonalDayOffEntryMap([{ id: 1, date: '2026-12-08', ...entry }])['2026-12-08']).toBe(1);
    });

    test('home/calendar date selectors agree when the stored date includes a timestamp', () => {
        const entries = [
            {
                id: 10,
                date: '2026-12-08T00:00:00.000Z',
                type: 'income',
                unitPrice: 0,
                round: 0,
                memo: '[휴무]',
            },
            { id: 11, date: '2026-12-09', custom_items: [{ key: 'day_off' }] },
            { id: 12, date: '2026-12-10T15:00:00.000Z', isDayOff: true },
            { id: 13, date: '2026-12-08', type: 'income', unitPrice: 1500, round: 1, customItems: [] },
        ];

        const homeDates = getPersonalDayOffDates(entries);
        const calendarEntriesByDate = getPersonalDayOffEntryMap(entries);
        const dataScreenDates = getStandaloneDayOffDates(entries);

        ['2026-12-08', '2026-12-09', '2026-12-10'].forEach((dateKey) => {
            expect(homeDates.has(dateKey)).toBe(true);
            expect(Object.prototype.hasOwnProperty.call(calendarEntriesByDate, dateKey)).toBe(true);
        });
        expect(dataScreenDates.has('2026-12-08')).toBe(true);
        expect(dataScreenDates.has('2026-12-09')).toBe(false);
        expect(homeDates.has('2026-12-11')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(calendarEntriesByDate, '2026-12-11')).toBe(false);
    });

    test('classifies only zero-value standalone income records as cleanup-eligible day-offs', () => {
        const valid = {
            id: 'day-off',
            date: '2026-12-08T00:00:00.000Z',
            type: 'income',
            unit_price: 0,
            round: 0,
            memo: '[휴무]',
            custom_items: [{ key: 'dayOff', name: '휴무' }],
        };

        expect(isStandaloneDayOffEntry(valid)).toBe(true);
        expect(getStandaloneDayOffDates([valid]).has('2026-12-08')).toBe(true);
        expect(isStandaloneDayOffEntry({ ...valid, unit_price: 1000 })).toBe(false);
        expect(isStandaloneDayOffEntry({ ...valid, round: 1 })).toBe(false);
        expect(isStandaloneDayOffEntry({ ...valid, type: 'expense' })).toBe(false);
        expect(isStandaloneDayOffEntry({
            ...valid,
            custom_items: [
                { key: 'dayOff', name: '휴무' },
                { key: 'deliveryCount', name: '배송' },
            ],
        })).toBe(false);
        expect(getStandaloneDayOffDates([{ ...valid, unit_price: 1000 }]).has('2026-12-08')).toBe(false);
    });

    test('does not classify an ordinary income row without a day-off marker', () => {
        const entry = {
            date: '2026-12-08',
            type: 'income',
            unitPrice: 0,
            round: 0,
            customItems: [],
            memo: null,
        };

        expect(hasDayOffMarker(entry)).toBe(false);
        expect(isStandaloneDayOffEntry(entry)).toBe(false);
        expect(getPersonalDayOffDates([entry]).size).toBe(0);
    });
});
