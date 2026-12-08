import {
    listAllLocalDailyInspectionRecords,
    listPendingDailyInspectionRecords,
    markDailyInspectionRecordSynced,
    readSavedDriverIdentity,
    saveSavedDriverIdentity,
    readSavedTransportCompanyName,
    saveSavedTransportCompanyName,
    readPendingDailyInspectionProfileIdentity,
    savePendingDailyInspectionProfileIdentity,
    clearPendingDailyInspectionProfileIdentity,
    readDailyInspectionRecord,
    saveDailyInspectionRecord,
    clearDailyInspectionLocalRecords,
    isDailyInspectionLegacyMigrationComplete,
    markDailyInspectionLegacyMigrationComplete
} from './dailyInspectionService';

describe('dailyInspectionService offline persistence', () => {
    const userId = 'daily-inspection-test-user';
    const date = '2026-11-23';
    const sampleRecord = {
        answers: { cleanliness: 'good' },
        actionNotes: '',
        transportCompanyName: '테스트 운송사',
        driverName: '테스트 운전자',
        vehicleNumber: '12가3456',
        driverSignature: 'data:image/png;base64,dGVzdA==',
        completed: true
    };

    beforeEach(() => {
        localStorage.clear();
    });


    test('persists legacy migration completion per account and clears it with account data', () => {
        expect(isDailyInspectionLegacyMigrationComplete(userId)).toBe(false);
        expect(markDailyInspectionLegacyMigrationComplete(userId)).toBe(true);
        expect(isDailyInspectionLegacyMigrationComplete(userId)).toBe(true);
        expect(isDailyInspectionLegacyMigrationComplete('another-user')).toBe(false);

        expect(clearDailyInspectionLocalRecords(userId)).toBe(1);
        expect(isDailyInspectionLegacyMigrationComplete(userId)).toBe(false);
    });

    test('keeps driver name and vehicle number cached per account while offline', () => {
        saveSavedDriverIdentity(userId, {
            driverName: '캐시된 운전자',
            vehicleNumber: '34나5678'
        });

        expect(readSavedDriverIdentity(userId)).toMatchObject({
            driverName: '캐시된 운전자',
            vehicleNumber: '34나5678'
        });
        expect(readSavedDriverIdentity('another-user')).toEqual({
            driverName: '',
            vehicleNumber: ''
        });
    });

    test('restores driver identity from an older local inspection record', async () => {
        await saveDailyInspectionRecord(userId, date, sampleRecord);

        expect(readSavedDriverIdentity(userId)).toMatchObject({
            driverName: '테스트 운전자',
            vehicleNumber: '12가3456'
        });
    });

    test('allows an explicit empty profile value to clear an older local identity cache', () => {
        saveSavedDriverIdentity(userId, {
            driverName: '이전 운전자',
            vehicleNumber: '12가3456'
        });

        saveSavedDriverIdentity(userId, {
            driverName: '',
            vehicleNumber: ''
        });

        expect(readSavedDriverIdentity(userId)).toEqual({
            driverName: '',
            vehicleNumber: ''
        });
    });

    test('recovers the transport company name instantly from older local inspection history', async () => {
        await saveDailyInspectionRecord(userId, '2026-11-20', {
            ...sampleRecord,
            transportCompanyName: '기존 기록 운송사'
        });

        expect(readSavedTransportCompanyName(userId)).toBe('기존 기록 운송사');
        expect(localStorage.getItem('dailyInspection:v2:user:daily-inspection-test-user:saved-transport-company-name'))
            .toBe('기존 기록 운송사');
        expect(readSavedTransportCompanyName('another-user')).toBe('');
    });

    test('persists transport company name immediately and preserves an intentional clear', () => {
        saveSavedTransportCompanyName(userId, '즉시 저장 운송사');
        expect(readSavedTransportCompanyName(userId)).toBe('즉시 저장 운송사');

        saveSavedTransportCompanyName(userId, '');
        expect(readSavedTransportCompanyName(userId)).toBe('');
    });

    test('replaces the pending profile identity by local save order, not device clock time', () => {
        const firstLocalEdit = {
            fullName: '첫 번째 입력',
            transportCompanyName: '첫 번째 운송사',
            vehicleNumber: '11가1111',
            expectedUpdatedAt: '2026-12-05T00:00:00.000Z',
            queueId: 'queue-first'
        };
        const secondLocalEdit = {
            fullName: '두 번째 입력',
            transportCompanyName: '두 번째 운송사',
            vehicleNumber: '22나2222',
            expectedUpdatedAt: '2026-12-05T00:00:00.000Z',
            queueId: 'queue-second'
        };

        expect(savePendingDailyInspectionProfileIdentity(userId, secondLocalEdit)).toBe(true);
        expect(savePendingDailyInspectionProfileIdentity(userId, firstLocalEdit)).toBe(true);
        expect(readPendingDailyInspectionProfileIdentity(userId)).toEqual(firstLocalEdit);
        expect(readPendingDailyInspectionProfileIdentity('another-user')).toBeNull();

        expect(clearPendingDailyInspectionProfileIdentity(userId, secondLocalEdit.queueId)).toBe(false);
        expect(readPendingDailyInspectionProfileIdentity(userId)).toEqual(firstLocalEdit);
        expect(clearPendingDailyInspectionProfileIdentity(userId, firstLocalEdit.queueId)).toBe(true);
        expect(readPendingDailyInspectionProfileIdentity(userId)).toBeNull();
    });

    test('stores a null server baseline for profiles that have never had an identity version', () => {
        const identity = {
            fullName: '신규 운전자',
            transportCompanyName: '신규 운송사',
            vehicleNumber: '33다3333',
            expectedUpdatedAt: null,
            queueId: 'queue-null-baseline'
        };

        expect(savePendingDailyInspectionProfileIdentity(userId, identity)).toBe(true);
        expect(readPendingDailyInspectionProfileIdentity(userId)).toEqual(identity);
    });

    test('reads a pending queue created by the previous unreleased device-timestamp format', () => {
        const legacyQueue = {
            fullName: '기존 대기 운전자',
            transportCompanyName: '기존 대기 운송사',
            vehicleNumber: '44라4444',
            updatedAt: '2026-12-06T08:30:00.000Z'
        };
        localStorage.setItem(
            'dailyInspection:v2:user:daily-inspection-test-user:profile-identity-pending',
            JSON.stringify(legacyQueue)
        );

        expect(readPendingDailyInspectionProfileIdentity(userId)).toEqual({
            fullName: legacyQueue.fullName,
            transportCompanyName: legacyQueue.transportCompanyName,
            vehicleNumber: legacyQueue.vehicleNumber,
            expectedUpdatedAt: null,
            queueId: legacyQueue.updatedAt
        });
    });

    test('keeps an authenticated offline record in the pending queue', async () => {
        const saved = await saveDailyInspectionRecord(userId, date, sampleRecord, {
            storageMode: 'device-pending',
            syncStatus: 'pending'
        });

        expect(saved.storageMode).toBe('device-pending');
        expect(saved.syncStatus).toBe('pending');
        expect(listPendingDailyInspectionRecords(userId)).toHaveLength(1);
        expect(readDailyInspectionRecord(userId, date).driverSignature).toBe(sampleRecord.driverSignature);
    });

    test('does not let an older upload response overwrite a newer same-day local revision', async () => {
        const olderRecord = await saveDailyInspectionRecord(userId, date, sampleRecord, {
            storageMode: 'device-pending',
            syncStatus: 'pending'
        });
        const newerRecord = await saveDailyInspectionRecord(userId, date, {
            ...sampleRecord,
            actionNotes: '새 정정 내용'
        }, {
            storageMode: 'device-pending',
            syncStatus: 'pending'
        });

        expect(newerRecord.id).not.toBe(olderRecord.id);
        expect(newerRecord.revision).toBe(olderRecord.revision + 1);

        const marked = markDailyInspectionRecordSynced(userId, date, {
            id: 'older-server-record',
            date,
            inspectionDate: date,
            storageMode: 'server'
        }, olderRecord);

        expect(marked).toBe(false);
        expect(readDailyInspectionRecord(userId, date)).toMatchObject({
            id: newerRecord.id,
            actionNotes: '새 정정 내용',
            syncStatus: 'pending'
        });
    });

    test('marks a pending record as synced and excludes it from future migration', async () => {
        await saveDailyInspectionRecord(userId, date, sampleRecord, {
            storageMode: 'device-pending',
            syncStatus: 'pending'
        });

        const didMark = markDailyInspectionRecordSynced(userId, date, {
            id: 'server-record-id',
            date,
            inspectionDate: date,
            storageMode: 'server',
            completedAt: '2026-11-23T04:00:00.000Z'
        });

        expect(didMark).toBe(true);
        expect(listPendingDailyInspectionRecords(userId)).toHaveLength(0);
        expect(listAllLocalDailyInspectionRecords(userId)).toHaveLength(0);
        expect(readDailyInspectionRecord(userId, date)).toMatchObject({
            id: 'server-record-id',
            storageMode: 'server-cache',
            syncStatus: 'synced',
            driverSignature: sampleRecord.driverSignature
        });
    });

    test('keeps legacy device-only records eligible for the one-time migration', async () => {
        await saveDailyInspectionRecord(userId, date, sampleRecord);

        expect(listAllLocalDailyInspectionRecords(userId)).toHaveLength(1);
        expect(listPendingDailyInspectionRecords(userId)).toHaveLength(0);
    });
    test('clears both current and legacy inspection data for only the deleted account', () => {
        localStorage.setItem(`dailyInspection:v2:user:${userId}:2026-11-23`, '{"version":2}');
        localStorage.setItem(`dailyInspection:v1:user:${userId}:2026-11-20`, '{"version":1}');
        localStorage.setItem('dailyInspection:v2:user:another-user:2026-11-23', '{"version":2}');
        localStorage.setItem('dailyInspection:v1:user:another-user:2026-11-20', '{"version":1}');
        localStorage.setItem('dailyInspection:v2:user:guest:2026-11-23', '{"guest":true}');

        const removedCount = clearDailyInspectionLocalRecords(userId);

        expect(removedCount).toBe(2);
        expect(localStorage.getItem(`dailyInspection:v2:user:${userId}:2026-11-23`)).toBeNull();
        expect(localStorage.getItem(`dailyInspection:v1:user:${userId}:2026-11-20`)).toBeNull();
        expect(localStorage.getItem('dailyInspection:v2:user:another-user:2026-11-23')).not.toBeNull();
        expect(localStorage.getItem('dailyInspection:v1:user:another-user:2026-11-20')).not.toBeNull();
        expect(localStorage.getItem('dailyInspection:v2:user:guest:2026-11-23')).not.toBeNull();
    });


    test('stores the same signature once for multiple daily records and hydrates it on read', async () => {
        await saveDailyInspectionRecord(userId, date, sampleRecord);
        await saveDailyInspectionRecord(userId, '2026-11-24', sampleRecord);

        const historyKey = `dailyInspection:v2:user:${userId}:history`;
        const storedHistory = JSON.parse(localStorage.getItem(historyKey));
        expect(storedHistory).toHaveLength(2);
        expect(storedHistory.every((record) => !record.driverSignature)).toBe(true);
        expect(storedHistory[0].driverSignatureRef).toBe(storedHistory[1].driverSignatureRef);

        const signatureKeys = Object.keys(localStorage).filter((key) =>
            key.startsWith(`dailyInspection:v2:user:${userId}:signature:`)
        );
        expect(signatureKeys).toHaveLength(1);
        expect(readDailyInspectionRecord(userId, date).driverSignature).toBe(sampleRecord.driverSignature);
        expect(readDailyInspectionRecord(userId, '2026-11-24').driverSignature).toBe(sampleRecord.driverSignature);
    });

    test('compacts legacy inline signatures without losing the local record', () => {
        const record = {
            ...sampleRecord,
            date,
            inspectionDate: date,
            completedAt: '2026-11-23T03:00:00.000Z'
        };
        const prefix = `dailyInspection:v2:user:${userId}:`;
        localStorage.setItem(`${prefix}history`, JSON.stringify([record]));
        localStorage.setItem(`${prefix}${date}`, JSON.stringify(record));

        const loaded = readDailyInspectionRecord(userId, date);
        const storedHistory = JSON.parse(localStorage.getItem(`${prefix}history`));
        const storedDay = JSON.parse(localStorage.getItem(`${prefix}${date}`));

        expect(loaded.driverSignature).toBe(sampleRecord.driverSignature);
        expect(storedHistory[0].driverSignature).toBeUndefined();
        expect(storedDay.driverSignature).toBeUndefined();
        expect(Object.keys(localStorage).filter((key) => key.startsWith(`${prefix}signature:`))).toHaveLength(1);
    });

});
