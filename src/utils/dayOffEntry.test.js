import {
    insertOrResolveDayOffEntry,
    isDayOffUniqueConflict,
    isSameUniqueDayOffDate,
    reconcileLocalDayOffEntry,
} from './dayOffEntry';

const existingDayOff = {
    id: 'server-day-off',
    date: '2026-11-25',
    memo: '[휴무]',
    custom_items: [{ key: 'dayOff', name: '휴무' }],
};

function makeClient({ lookups = [], insertResult = { data: { id: 'inserted-id' }, error: null } } = {}) {
    let lookupIndex = 0;
    const insertSingle = jest.fn().mockResolvedValue(insertResult);
    const insert = jest.fn(() => ({
        select: jest.fn(() => ({ single: insertSingle })),
    }));
    const from = jest.fn(() => ({
        select: jest.fn(() => {
            const query = {
                eq: jest.fn((field) => {
                    if (field === 'date') {
                        const response = lookups[lookupIndex] || { data: [], error: null };
                        lookupIndex += 1;
                        return Promise.resolve(response);
                    }
                    return query;
                }),
            };
            return query;
        }),
        insert,
    }));

    return { client: { from }, from, insert, insertSingle };
}

describe('day-off duplicate synchronization', () => {
    test('matches a server day-off by user and date without inserting another row', async () => {
        const { client, insert } = makeClient({ lookups: [{ data: [existingDayOff], error: null }] });

        const result = await insertOrResolveDayOffEntry(
            client,
            'account-a',
            { date: '2026-11-25', customItems: [{ key: 'dayOff' }] },
            { user_id: 'account-a', date: '2026-11-25', custom_items: [{ key: 'dayOff' }] }
        );

        expect(result).toEqual({ data: existingDayOff, error: null });
        expect(insert).not.toHaveBeenCalled();
    });

    test('inserts a new day-off when no matching server date exists', async () => {
        const insertedRow = { id: 'new-server-day-off', date: '2026-11-25' };
        const { client, insert } = makeClient({
            lookups: [{ data: [], error: null }],
            insertResult: { data: insertedRow, error: null },
        });

        const result = await insertOrResolveDayOffEntry(
            client,
            'account-a',
            { date: '2026-11-25', memo: '[휴무]' },
            { user_id: 'account-a', date: '2026-11-25', memo: '[휴무]' }
        );

        expect(insert).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ data: insertedRow, error: null });
    });

    test('rechecks after the exact unique-index conflict and adopts the existing row', async () => {
        const conflict = {
            code: '23505',
            message: 'duplicate key value violates unique constraint "entries_unique_day_off_per_user_date_idx"',
        };
        const { client, insert } = makeClient({
            lookups: [
                { data: [], error: null },
                { data: [existingDayOff], error: null },
            ],
            insertResult: { data: null, error: conflict },
        });

        const result = await insertOrResolveDayOffEntry(
            client,
            'account-a',
            { date: '2026-11-25', memo: '[휴무]' },
            { user_id: 'account-a', date: '2026-11-25', memo: '[휴무]' }
        );

        expect(insert).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ data: existingDayOff, error: null });
    });

    test('keeps the unique conflict when the follow-up lookup cannot verify a day-off row', async () => {
        const conflict = {
            code: '23505',
            message: 'duplicate key value violates unique constraint "entries_unique_day_off_per_user_date_idx"',
        };
        const { client } = makeClient({
            lookups: [
                { data: [], error: null },
                { data: [], error: null },
            ],
            insertResult: { data: null, error: conflict },
        });

        const result = await insertOrResolveDayOffEntry(
            client,
            'account-a',
            { date: '2026-11-25', memo: '[휴무]' },
            { user_id: 'account-a', date: '2026-11-25', memo: '[휴무]' }
        );

        expect(result.error).toBe(conflict);
    });

    test('does not classify other unique-index conflicts as day-off duplicates', () => {
        expect(isDayOffUniqueConflict({
            code: '23505',
            message: 'duplicate key value violates unique constraint "some_other_index"',
        })).toBe(false);
        expect(isDayOffUniqueConflict({
            code: '23505',
            message: 'duplicate key value violates unique constraint "entries_unique_day_off_per_user_date_idx"',
        })).toBe(true);
    });

    test('matches day-off markers across memo/custom item representations on the same date only', () => {
        expect(isSameUniqueDayOffDate(
            { date: '2026-11-25', customItems: [{ key: 'dayOff' }] },
            existingDayOff
        )).toBe(true);
        expect(isSameUniqueDayOffDate(
            { date: '2026-11-24', memo: '[휴무]' },
            existingDayOff
        )).toBe(false);
    });

    test('removes a pending local duplicate when the server row is already in the account list', () => {
        const result = reconcileLocalDayOffEntry([
            { id: 'slegacy-1', date: '2026-11-25', isSynced: false },
            { id: 'server-day-off', date: '2026-11-25', isSynced: true },
        ], 'slegacy-1', existingDayOff, 'account-a');

        expect(result).toHaveLength(1);
        expect(result[0]).toEqual(expect.objectContaining({
            id: 'server-day-off',
            ownerId: 'account-a',
            isSynced: true,
        }));
    });

    test('replaces the local ID when the server row is not already cached', () => {
        const result = reconcileLocalDayOffEntry([
            { id: 'slegacy-1', date: '2026-11-25', isSynced: false },
        ], 'slegacy-1', existingDayOff, 'account-a');

        expect(result).toEqual([
            expect.objectContaining({
                id: 'server-day-off',
                ownerId: 'account-a',
                isSynced: true,
            }),
        ]);
    });
});
