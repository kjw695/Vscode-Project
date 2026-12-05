import React, { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { DeliveryProvider, useDelivery } from './DeliveryContext';
import { supabase } from '../lib/supabaseClient';
import { getDeliveryEntriesStorageKey, writeJsonStorage } from '../utils/accountDataStorage';

const mockAuthState = {
    user: { id: 'account-sync-test' },
    isLoggedIn: true,
    isAuthLoading: false,
};

jest.mock('./AuthContext', () => ({
    useAuth: () => mockAuthState,
}));

jest.mock('../lib/supabaseClient', () => ({
    supabase: {
        from: jest.fn(),
        rpc: jest.fn(),
        channel: jest.fn(),
        removeChannel: jest.fn(),
    },
}));

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function SyncProbe() {
    const { entries, deleteEntry, saveEntry, pendingSyncCount, isDataLoaded } = useDelivery();
    const [deleteResult, setDeleteResult] = useState(null);

    const updatePendingEntry = async () => saveEntry({
        id: 's1_1700000000',
        ownerId: 'account-sync-test',
        date: '2026-11-28',
        type: 'income',
        unitPrice: 1200,
        round: 1,
        customItems: [{ key: 'deliveryCount', name: '배송', type: 'income', count: 2, unitPrice: 1200 }],
        timestamp: '2026-11-28T10:00:00.000Z',
    });

    return (
        <div>
            <output data-testid="loaded">{String(isDataLoaded)}</output>
            <output data-testid="pending">{String(pendingSyncCount)}</output>
            <output data-testid="entries">{JSON.stringify(entries.map(e => ({
                id: e.id,
                isSynced: e.isSynced,
                customItems: e.customItems,
            })))}</output>
            <output data-testid="delete-result">{deleteResult ? JSON.stringify(deleteResult) : ''}</output>
            <button type="button" onClick={async () => setDeleteResult(await deleteEntry(501))}>
                서버삭제
            </button>
            <button type="button" onClick={() => deleteEntry('s1_1700000000')}>
                전송 중 기록 삭제
            </button>
            <button type="button" onClick={updatePendingEntry}>
                전송 중 기록 수정
            </button>
        </div>
    );
}

const makePendingEntry = () => ({
    id: 's1_1700000000',
    ownerId: 'account-sync-test',
    date: '2026-11-28',
    type: 'income',
    unitPrice: 1000,
    round: 1,
    customItems: [],
    timestamp: '2026-11-28T10:00:00.000Z',
    isEdited: false,
    isSynced: false,
});

const mockEntryLoad = (rows = []) => ({
    select: () => ({
        eq: () => ({
            order: () => Promise.resolve({ data: rows, error: null }),
        }),
    }),
});

describe('DeliveryContext auto sync and safe delete', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
        jest.spyOn(window, 'alert').mockImplementation(() => {});
        supabase.rpc.mockResolvedValue({ data: null, error: null });
        supabase.channel.mockReturnValue({
            on: jest.fn().mockReturnThis(),
            subscribe: jest.fn().mockReturnThis(),
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('로그인 직후 로컬 미전송 장부를 자동으로 서버에 동기화한다', async () => {
        writeJsonStorage(getDeliveryEntriesStorageKey('account-sync-test'), [makePendingEntry()]);

        const insertSingle = jest.fn().mockResolvedValue({
            data: { id: 888, date: '2026-11-28' },
            error: null,
        });

        supabase.from.mockImplementation(() => ({
            ...mockEntryLoad(),
            insert: () => ({
                select: () => ({
                    single: insertSingle,
                }),
            }),
        }));

        render(
            <DeliveryProvider>
                <SyncProbe />
            </DeliveryProvider>
        );

        await waitFor(() => {
            expect(insertSingle).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('pending')).toHaveTextContent('0');
        });

        expect(screen.getByTestId('entries')).toHaveTextContent('"id":888');
        expect(screen.getByTestId('entries')).toHaveTextContent('"isSynced":true');
    });

    test('자동 동기화 중 같은 기록을 수정해도 INSERT를 중복 실행하지 않고 서버 ID로 UPDATE한다', async () => {
        writeJsonStorage(getDeliveryEntriesStorageKey('account-sync-test'), [makePendingEntry()]);

        const pendingInsert = deferred();
        const insertSingle = jest.fn(() => pendingInsert.promise);
        const updateSingle = jest.fn().mockResolvedValue({
            data: { id: 888, date: '2026-11-28' },
            error: null,
        });

        const updateQuery = {
            eq: jest.fn(),
            select: jest.fn(),
            single: updateSingle,
        };
        updateQuery.eq.mockReturnValue(updateQuery);
        updateQuery.select.mockReturnValue(updateQuery);

        supabase.from.mockImplementation(() => ({
            ...mockEntryLoad(),
            insert: () => ({
                select: () => ({
                    single: insertSingle,
                }),
            }),
            update: () => updateQuery,
        }));

        render(
            <DeliveryProvider>
                <SyncProbe />
            </DeliveryProvider>
        );

        await waitFor(() => expect(insertSingle).toHaveBeenCalledTimes(1));

        await act(async () => {
            screen.getByRole('button', { name: '전송 중 기록 수정' }).click();
        });

        expect(insertSingle).toHaveBeenCalledTimes(1);

        await act(async () => {
            pendingInsert.resolve({
                data: { id: 888, date: '2026-11-28' },
                error: null,
            });
            await pendingInsert.promise;
        });

        await waitFor(() => {
            expect(updateSingle).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('entries')).toHaveTextContent('"id":888');
            expect(screen.getByTestId('entries')).toHaveTextContent('"isSynced":true');
        });

        expect(insertSingle).toHaveBeenCalledTimes(1);
        const storedEntries = JSON.parse(localStorage.getItem(getDeliveryEntriesStorageKey('account-sync-test')));
        expect(storedEntries).toEqual(expect.arrayContaining([
            expect.objectContaining({
                id: 888,
                isSynced: true,
                customItems: [expect.objectContaining({ count: 2, unitPrice: 1200 })],
            }),
        ]));
    });

    test('자동 동기화 중 삭제한 임시 기록은 INSERT 완료 후 서버에서도 삭제한다', async () => {
        writeJsonStorage(getDeliveryEntriesStorageKey('account-sync-test'), [makePendingEntry()]);

        const pendingInsert = deferred();
        const insertSingle = jest.fn(() => pendingInsert.promise);
        const deleteSecondEq = jest.fn().mockResolvedValue({ error: null });

        supabase.from.mockImplementation(() => ({
            ...mockEntryLoad(),
            insert: () => ({
                select: () => ({
                    single: insertSingle,
                }),
            }),
            delete: () => ({
                eq: () => ({
                    eq: deleteSecondEq,
                }),
            }),
        }));

        render(
            <DeliveryProvider>
                <SyncProbe />
            </DeliveryProvider>
        );

        await waitFor(() => expect(insertSingle).toHaveBeenCalledTimes(1));

        await act(async () => {
            screen.getByRole('button', { name: '전송 중 기록 삭제' }).click();
        });

        expect(screen.getByTestId('entries')).not.toHaveTextContent('s1_1700000000');

        await act(async () => {
            pendingInsert.resolve({
                data: { id: 889, date: '2026-11-28' },
                error: null,
            });
            await pendingInsert.promise;
        });

        await waitFor(() => {
            expect(deleteSecondEq).toHaveBeenCalledWith('user_id', 'account-sync-test');
        });

        expect(screen.getByTestId('entries')).not.toHaveTextContent('889');
        expect(JSON.parse(localStorage.getItem(getDeliveryEntriesStorageKey('account-sync-test'))))
            .not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 's1_1700000000' })]));
    });

    test('서버 삭제 실패 시 로컬 기록을 지우지 않고 유지한다', async () => {
        supabase.from.mockImplementation(() => ({
            ...mockEntryLoad([{
                id: 501,
                user_id: 'account-sync-test',
                date: '2026-11-29',
                type: 'income',
                unit_price: 1000,
                round: 1,
                memo: null,
                custom_items: [],
                is_edited: false,
                created_at: '2026-11-29T10:00:00.000Z',
            }]),
            delete: () => ({
                eq: () => ({
                    eq: () => Promise.resolve({ error: { message: 'network error' } }),
                }),
            }),
        }));

        render(
            <DeliveryProvider>
                <SyncProbe />
            </DeliveryProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('loaded')).toHaveTextContent('true');
        });

        await act(async () => {
            screen.getByRole('button', { name: '서버삭제' }).click();
        });

        await waitFor(() => {
            expect(screen.getByTestId('delete-result')).toHaveTextContent('"success":false');
        });

        expect(screen.getByTestId('entries')).toHaveTextContent('"id":501');
        expect(window.alert).toHaveBeenCalled();
    });
});
