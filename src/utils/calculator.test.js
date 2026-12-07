import { calculateData, isDuplicateEntry } from './calculator';

describe('isDuplicateEntry', () => {
    const baseEntry = {
        date: '2026-11-28',
        type: 'income',
        unitPrice: 700,
        round: 1,
        memo: '오전 배송',
        timestamp: '2026-11-28T02:00:00.000Z',
        customItems: [
            {
                id: 'local-item-id',
                key: 'deliveryCount',
                name: '배송',
                type: 'income',
                count: 10,
                unitPrice: 700,
                amount: 0
            }
        ]
    };

    test('recognizes the same record even if server JSON item key order and local item IDs differ', () => {
        const incoming = {
            ...baseEntry,
            timestamp: '2026-11-28T11:00:00+09:00',
            customItems: [{
                amount: 0,
                unitPrice: 700,
                count: 10,
                type: 'income',
                name: '배송',
                key: 'deliveryCount',
                id: 'another-local-id'
            }]
        };

        expect(isDuplicateEntry(baseEntry, incoming)).toBe(true);
    });

    test('does not treat different rounds as duplicates', () => {
        expect(isDuplicateEntry(baseEntry, { ...baseEntry, round: 2 })).toBe(false);
    });

    test('does not treat different memos as duplicates', () => {
        expect(isDuplicateEntry(baseEntry, { ...baseEntry, memo: '오후 배송' })).toBe(false);
    });

    test('uses timestamps to distinguish otherwise identical records when both timestamps exist', () => {
        expect(isDuplicateEntry(baseEntry, {
            ...baseEntry,
            timestamp: '2026-11-28T03:00:00.000Z'
        })).toBe(false);
    });

    test('keeps compatibility with older records that do not have timestamps', () => {
        const { timestamp, ...olderEntry } = baseEntry;
        expect(isDuplicateEntry(olderEntry, { ...olderEntry, timestamp: undefined })).toBe(true);
    });
});


describe('calculateData round breakdown', () => {
    test('does not create an 기타 round for a zero-value personal day-off record', () => {
        const result = calculateData([{
            date: '2026-12-08',
            type: 'income',
            round: 0,
            customItems: [{
                key: 'dayOff',
                name: '휴무',
                type: 'income',
                amount: 0,
                count: 1,
                unitPrice: 0
            }]
        }]);

        expect(result.roundBreakdown).toEqual({});
        expect(result.totalRevenue).toBe(0);
        expect(result.totalVolume).toBe(0);
    });

    test('keeps actual sales without a round under 기타', () => {
        const result = calculateData([{
            date: '2026-12-08',
            type: 'income',
            round: 0,
            customItems: [{
                key: 'deliveryCount',
                name: '배송',
                type: 'income',
                amount: 0,
                count: 2,
                unitPrice: 700
            }]
        }]);

        expect(result.roundBreakdown[0]).toEqual({ revenue: 1400, volume: 2 });
        expect(result.totalRevenue).toBe(1400);
        expect(result.totalVolume).toBe(2);
    });

    test('does not change overall totals when an empty round is excluded', () => {
        const result = calculateData([
            {
                date: '2026-12-08',
                type: 'income',
                round: 0,
                customItems: [{ key: 'dayOff', name: '휴무', type: 'income', amount: 0, count: 1, unitPrice: 0 }]
            },
            {
                date: '2026-12-08',
                type: 'income',
                round: 1,
                customItems: [{ key: 'deliveryCount', name: '배송', type: 'income', amount: 0, count: 3, unitPrice: 700 }]
            }
        ]);

        expect(result.roundBreakdown).toEqual({ 1: { revenue: 2100, volume: 3 } });
        expect(result.totalRevenue).toBe(2100);
        expect(result.totalVolume).toBe(3);
    });
});
