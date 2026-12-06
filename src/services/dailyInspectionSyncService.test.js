jest.mock('../lib/supabaseClient', () => ({ supabase: {} }));
jest.mock('./dailyInspectionCloudService', () => ({
    saveDailyInspectionRecordToServer: jest.fn(),
    saveDailyInspectionSignatureToServer: jest.fn(),
    saveDailyInspectionProfileIdentityToServer: jest.fn()
}));

import {
    listPendingDailyInspectionRecords,
    readDailyInspectionRecord,
    saveDailyInspectionRecord,
    savePendingDailyInspectionProfileIdentity,
    readPendingDailyInspectionProfileIdentity
} from './dailyInspectionService';
import {
    saveDailyInspectionRecordToServer,
    saveDailyInspectionSignatureToServer,
    saveDailyInspectionProfileIdentityToServer
} from './dailyInspectionCloudService';
import {
    syncPendingDailyInspectionRecords,
    waitForDailyInspectionSync
} from './dailyInspectionSyncService';

describe('dailyInspectionSyncService', () => {
    const userId = 'inspection-sync-test-user';
    const date = '2026-12-05';
    const signature = 'data:image/png;base64,dGVzdA==';
    const sampleRecord = {
        answers: {
            cleanliness: 'good',
            lighting: 'good',
            wipers: 'good',
            cargoBody: 'good',
            tires: 'good',
            cargoFixing: 'good',
            wheelNuts: 'good',
            fluidsAndWarning: 'good',
            seatBelt: 'good',
            fireExtinguisher: 'good',
            warningTriangle: 'good'
        },
        actionNotes: '',
        transportCompanyName: '테스트 운송사',
        driverName: '테스트 운전자',
        vehicleNumber: '12가3456',
        driverSignature: signature,
        completed: true
    };

    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
    });

    const savePendingRecord = async () => {
        const saved = await saveDailyInspectionRecord(
            userId,
            date,
            sampleRecord,
            { storageMode: 'device-pending', syncStatus: 'pending' }
        );
        savePendingDailyInspectionProfileIdentity(userId, {
            fullName: sampleRecord.driverName,
            transportCompanyName: sampleRecord.transportCompanyName,
            vehicleNumber: sampleRecord.vehicleNumber,
            expectedUpdatedAt: null,
            queueId: 'pending-profile-identity-1'
        });
        return saved;
    };

    test('uploads a pending local record and marks it synced', async () => {
        await savePendingRecord();
        saveDailyInspectionSignatureToServer.mockResolvedValue({
            signature_id: 'signature-version-1'
        });
        saveDailyInspectionRecordToServer.mockResolvedValue({
            id: 'server-record-1',
            date,
            inspectionDate: date,
            driverSignature: signature,
            completedAt: '2026-12-05T01:00:00.000Z',
            storageMode: 'server'
        });

        saveDailyInspectionProfileIdentityToServer.mockResolvedValue({ updated: true, stale: false });

        const result = await syncPendingDailyInspectionRecords(userId, userId);

        expect(saveDailyInspectionSignatureToServer).toHaveBeenCalledWith(signature);
        expect(saveDailyInspectionProfileIdentityToServer).toHaveBeenCalledWith(expect.objectContaining({
            fullName: sampleRecord.driverName,
            transportCompanyName: sampleRecord.transportCompanyName,
            vehicleNumber: sampleRecord.vehicleNumber
        }));
        expect(readPendingDailyInspectionProfileIdentity(userId)).toBeNull();
        expect(saveDailyInspectionRecordToServer).toHaveBeenCalledWith(
            userId,
            date,
            expect.objectContaining({ answers: sampleRecord.answers }),
            'signature-version-1'
        );
        expect(result).toMatchObject({
            syncedCount: 1,
            pendingCount: 0,
            blockedCount: 0,
            profileIdentitySynced: true,
            profileIdentityStale: false,
            profileIdentityPending: false
        });
        expect(listPendingDailyInspectionRecords(userId)).toHaveLength(0);
        expect(readDailyInspectionRecord(userId, date)).toMatchObject({
            id: 'server-record-1',
            storageMode: 'server-cache',
            syncStatus: 'synced'
        });
    });

    test('clears a stale profile queue without reporting it as a successful overwrite', async () => {
        await savePendingRecord();
        saveDailyInspectionSignatureToServer.mockResolvedValue({
            signature_id: 'signature-version-1'
        });
        saveDailyInspectionRecordToServer.mockResolvedValue({
            id: 'server-record-1',
            date,
            inspectionDate: date,
            driverSignature: signature,
            storageMode: 'server'
        });
        saveDailyInspectionProfileIdentityToServer.mockResolvedValue({ updated: false, stale: true });

        const profileSyncEvent = jest.fn();
        window.addEventListener('deliverytracker:profile-identity-sync-completed', profileSyncEvent);

        const result = await syncPendingDailyInspectionRecords(userId, userId);

        expect(result).toMatchObject({
            profileIdentitySynced: false,
            profileIdentityStale: true,
            profileIdentityPending: false
        });
        expect(readPendingDailyInspectionProfileIdentity(userId)).toBeNull();
        expect(profileSyncEvent).toHaveBeenCalledTimes(1);
        expect(profileSyncEvent.mock.calls[0][0].detail).toEqual({
            userId,
            result: 'stale'
        });

        window.removeEventListener('deliverytracker:profile-identity-sync-completed', profileSyncEvent);
    });

    test('keeps the local record pending when the server write fails', async () => {
        await savePendingRecord();
        saveDailyInspectionSignatureToServer.mockResolvedValue({
            signature_id: 'signature-version-1'
        });
        saveDailyInspectionRecordToServer.mockRejectedValue(new Error('network unavailable'));
        saveDailyInspectionProfileIdentityToServer.mockRejectedValue(new Error('network unavailable'));

        const result = await syncPendingDailyInspectionRecords(userId, userId);

        expect(result).toMatchObject({ syncedCount: 0, pendingCount: 1, blockedCount: 2, profileIdentityPending: true });
        expect(listPendingDailyInspectionRecords(userId)).toHaveLength(1);
    });

    test('coalesces repeated reconnect events into one upload and exposes the active sync to saves', async () => {
        await savePendingRecord();

        let resolveSignature;
        saveDailyInspectionSignatureToServer.mockReturnValue(
            new Promise((resolve) => { resolveSignature = resolve; })
        );
        saveDailyInspectionRecordToServer.mockResolvedValue({
            id: 'server-record-1',
            date,
            inspectionDate: date,
            driverSignature: signature,
            storageMode: 'server'
        });
        saveDailyInspectionProfileIdentityToServer.mockResolvedValue({ updated: true, stale: false });

        const firstSync = syncPendingDailyInspectionRecords(userId, userId);
        const secondSync = syncPendingDailyInspectionRecords(userId, userId);

        expect(secondSync).toBe(firstSync);
        expect(waitForDailyInspectionSync(userId, userId)).toBe(firstSync);

        resolveSignature({ signature_id: 'signature-version-1' });
        await firstSync;

        expect(saveDailyInspectionSignatureToServer).toHaveBeenCalledTimes(1);
        expect(saveDailyInspectionRecordToServer).toHaveBeenCalledTimes(1);
        await expect(waitForDailyInspectionSync(userId, userId)).resolves.toBeUndefined();
    });
});
