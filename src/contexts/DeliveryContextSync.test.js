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

function SyncProbe() {
    const { entries, deleteEntry, pendingSyncCount, isDataLoaded } = useDelivery();
    const [deleteResult, setDeleteResult] = useState(null);

    return (
        <div>
            <output data-testid="loaded">{String(isDataLoaded)}</output>
            <output data-testid="pending">{String(pendingSyncCount)}</output>
            <output data-testid="entries">{JSON.stringify(entries.map(e => ({ id: e.id, isSynced: e.isSynced })))}</output>
            <output data-testid="delete-result">{deleteResult ? JSON.stringify(deleteResult) : ''}</output>
            <button type="button" onClick={async () => setDeleteResult(await deleteEntry(501))}>
                서버삭제
            </button>
        </div>
    );
}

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
        writeJsonStorage(getDeliveryEntriesStorageKey('account-sync-test'), [{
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
        }]);

        const insertSingle = jest.fn().mockResolvedValue({
            data: { id: 888, date: '2026-11-28' },
            error: null,
        });

        supabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    order: () => Promise.resolve({ data: [], error: null }),
                }),
            }),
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

    test('서버 삭제 실패 시 로컬 기록을 지우지 않고 유지한다', async () => {
        supabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    order: () => Promise.resolve({
                        data: [{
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
                        }],
                        error: null,
                    }),
                }),
            }),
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
