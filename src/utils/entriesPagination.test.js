import { fetchAllUserEntries } from './entriesPagination';

describe('fetchAllUserEntries', () => {
    test('페이지 크기를 초과하는 장부를 끝까지 조회하고 중복 ID를 제거한다', async () => {
        const range = jest.fn()
            .mockResolvedValueOnce({
                data: [
                    { id: 4, date: '2026-11-04' },
                    { id: 3, date: '2026-11-03' },
                ],
                error: null,
            })
            .mockResolvedValueOnce({
                data: [
                    { id: 3, date: '2026-11-03' },
                    { id: 2, date: '2026-11-02' },
                ],
                error: null,
            })
            .mockResolvedValueOnce({
                data: [
                    { id: 1, date: '2026-11-01' },
                ],
                error: null,
            });

        const queryBuilder = {
            order: jest.fn(() => queryBuilder),
            range,
        };
        const client = {
            from: jest.fn(() => ({
                select: jest.fn(() => ({
                    eq: jest.fn(() => queryBuilder),
                })),
            })),
        };

        const result = await fetchAllUserEntries(client, 'user-1', { pageSize: 2 });

        expect(result.error).toBeNull();
        expect(result.data.map((row) => row.id)).toEqual([4, 3, 2, 1]);
        expect(range).toHaveBeenNthCalledWith(1, 0, 1);
        expect(range).toHaveBeenNthCalledWith(2, 2, 3);
        expect(range).toHaveBeenNthCalledWith(3, 4, 5);
    });

    test('페이지 조회 중 서버 오류가 발생하면 오류를 반환한다', async () => {
        const range = jest.fn()
            .mockResolvedValueOnce({
                data: [{ id: 2 }, { id: 1 }],
                error: null,
            })
            .mockResolvedValueOnce({
                data: null,
                error: { message: 'network timeout' },
            });

        const queryBuilder = {
            order: jest.fn(() => queryBuilder),
            range,
        };
        const client = {
            from: jest.fn(() => ({
                select: jest.fn(() => ({
                    eq: jest.fn(() => queryBuilder),
                })),
            })),
        };

        const result = await fetchAllUserEntries(client, 'user-1', { pageSize: 2 });
        expect(result.data).toBeNull();
        expect(result.error).toEqual({ message: 'network timeout' });
    });
});
