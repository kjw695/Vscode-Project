import {
    hydrateDailyInspectionStorage,
    listPendingDailyInspectionRecords,
    markDailyInspectionRecordSynced,
    readSavedDriverSignature,
    readPendingDailyInspectionProfileIdentity,
    clearPendingDailyInspectionProfileIdentity
} from './dailyInspectionService';
import {
    saveDailyInspectionRecordToServer,
    saveDailyInspectionSignatureToServer,
    saveDailyInspectionProfileIdentityToServer
} from './dailyInspectionCloudService';

const syncPromisesByAccount = new Map();

const getAccountKey = (userId, authUserId) =>
    `${String(userId || 'guest')}:\u0000${String(authUserId || '')}`;

/**
 * Uploads locally queued inspection records in date order.
 * A single in-flight sync per account prevents overlapping online/resume events.
 */
export const syncPendingDailyInspectionRecords = (userId, authUserId) => {
    if (!userId || !authUserId) {
        return Promise.resolve({ syncedCount: 0, pendingCount: 0, blockedCount: 0 });
    }

    const accountKey = getAccountKey(userId, authUserId);
    const existingPromise = syncPromisesByAccount.get(accountKey);
    if (existingPromise) return existingPromise;

    const syncWork = (async () => {
        // 백그라운드 동기화 시에도 IndexedDB 점검 카드가 먼저 적재되도록 보장합니다.
        await hydrateDailyInspectionStorage(userId);
        let syncedCount = 0;
        let blockedCount = 0;
        const pendingRecords = listPendingDailyInspectionRecords(userId)
            .sort((a, b) => String(a.inspectionDate || a.date || '').localeCompare(
                String(b.inspectionDate || b.date || '')
            ));

        for (const localRecord of pendingRecords) {
            const recordDate = String(localRecord.inspectionDate || localRecord.date || '').slice(0, 10);
            const signature = localRecord.driverSignature || readSavedDriverSignature(userId);

            if (!recordDate || !signature) {
                blockedCount += 1;
                console.warn('[DailyInspection] 동기화 대기 기록에 날짜 또는 서명이 없습니다. 기기 기록을 유지합니다.', {
                    date: recordDate || null
                });
                continue;
            }

            try {
                const signatureVersion = await saveDailyInspectionSignatureToServer(signature);
                const serverRecord = await saveDailyInspectionRecordToServer(
                    authUserId,
                    recordDate,
                    localRecord,
                    signatureVersion?.signature_id
                );

                if (markDailyInspectionRecordSynced(userId, recordDate, serverRecord, localRecord)) {
                    syncedCount += 1;
                } else {
                    blockedCount += 1;
                    console.warn('[DailyInspection] 서버 저장은 완료됐지만 기기 동기화 상태를 갱신하지 못했습니다. 다음 재시도에서 서버 중복은 날짜 기준으로 방지됩니다.', {
                        date: recordDate
                    });
                }
            } catch (error) {
                blockedCount += 1;
                console.warn('[DailyInspection] 오프라인 점검 기록 동기화를 다음 연결 시 재시도합니다.', error);
                break;
            }
        }

        let profileIdentitySynced = false;
        let profileIdentityStale = false;
        let profileIdentityPending = false;
        const pendingIdentity = readPendingDailyInspectionProfileIdentity(userId);
        if (pendingIdentity) {
            try {
                const identitySyncResult = await saveDailyInspectionProfileIdentityToServer(pendingIdentity);
                clearPendingDailyInspectionProfileIdentity(userId, pendingIdentity.queueId);
                profileIdentitySynced = identitySyncResult.updated;
                profileIdentityStale = identitySyncResult.stale;

                // Keep the global AuthContext in step with the server when this
                // queue is retried outside the daily inspection screen.
                if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                    window.dispatchEvent(new CustomEvent('deliverytracker:profile-identity-sync-completed', {
                        detail: {
                            userId: authUserId,
                            result: identitySyncResult.stale ? 'stale' : 'updated'
                        }
                    }));
                }
            } catch (error) {
                blockedCount += 1;
                profileIdentityPending = true;
                console.warn('[DailyInspection] 내 정보 동기화를 다음 연결 시 재시도합니다.', error);
            }
        }

        return {
            syncedCount,
            pendingCount: listPendingDailyInspectionRecords(userId).length,
            blockedCount,
            profileIdentitySynced,
            profileIdentityStale,
            profileIdentityPending: profileIdentityPending || Boolean(readPendingDailyInspectionProfileIdentity(userId))
        };
    })();

    const trackedPromise = syncWork.finally(() => {
        if (syncPromisesByAccount.get(accountKey) === trackedPromise) {
            syncPromisesByAccount.delete(accountKey);
        }
    });

    syncPromisesByAccount.set(accountKey, trackedPromise);
    return trackedPromise;
};

/**
 * Waits for a sync already started by an app-level online/resume event.
 * A current form save can then write its newer revision after the older queue job.
 */
export const waitForDailyInspectionSync = (userId, authUserId) => {
    if (!userId || !authUserId) return Promise.resolve();
    return syncPromisesByAccount.get(getAccountKey(userId, authUserId)) || Promise.resolve();
};
