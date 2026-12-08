const STORAGE_PREFIX = 'dailyInspection:v2:user:';
const getOwnerKey = (userId) => encodeURIComponent(String(userId || 'guest').trim() || 'guest');
const getHistoryKey = (userId) => `${STORAGE_PREFIX}${getOwnerKey(userId)}:history`;
const getSavedDriverIdentityKey = (userId) => `${getDailyInspectionStoragePrefix(userId)}saved-driver-identity`;
export const getDailyInspectionStoragePrefix = (userId) => `${STORAGE_PREFIX}${getOwnerKey(userId)}:`;
export const getDailyInspectionStorageKey = (userId, date) => `${getDailyInspectionStoragePrefix(userId)}${String(date || '').slice(0, 10)}`;

const getLegacyMigrationCompleteKey = (userId) =>
    `${getDailyInspectionStoragePrefix(userId)}legacy-server-migration-done`;

export const isDailyInspectionLegacyMigrationComplete = (userId) => {
    if (!userId) return false;
    try {
        return localStorage.getItem(getLegacyMigrationCompleteKey(userId)) === '1';
    } catch (error) {
        console.warn('[DailyInspection] 구기록 이관 상태를 읽지 못했습니다.', error);
        return false;
    }
};

export const markDailyInspectionLegacyMigrationComplete = (userId) => {
    if (!userId) return false;
    try {
        localStorage.setItem(getLegacyMigrationCompleteKey(userId), '1');
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 구기록 이관 상태를 기기에 저장하지 못했습니다.', error);
        return false;
    }
};

const getLocalSignatureStorageKey = (userId, signatureRef) =>
    `${getDailyInspectionStoragePrefix(userId)}signature:${signatureRef}`;

const getSignatureReference = (signatureData) => {
    let hashA = 2166136261;
    let hashB = 5381;
    for (let index = 0; index < signatureData.length; index += 1) {
        const code = signatureData.charCodeAt(index);
        hashA = Math.imul(hashA ^ code, 16777619);
        hashB = Math.imul(hashB, 33) ^ code;
    }
    return `${(hashA >>> 0).toString(36)}-${(hashB >>> 0).toString(36)}-${signatureData.length.toString(36)}`;
};

const compactStoredRecord = (userId, record) => {
    if (!record || typeof record !== 'object') return record;
    const signature = String(record.driverSignature || '');
    const signatureRef = record.driverSignatureRef || (signature ? getSignatureReference(signature) : '');
    if (!signatureRef) return record;
    if (signature) {
        try {
            const key = getLocalSignatureStorageKey(userId, signatureRef);
            if (localStorage.getItem(key) !== signature) localStorage.setItem(key, signature);
        } catch (error) {
            console.warn('[DailyInspection] 공용 서명 캐시 저장 실패. 원본 서명을 유지합니다.', error);
            return record;
        }
    }
    if (!signature) return record;
    const { driverSignature, ...metadata } = record;
    return { ...metadata, driverSignatureRef: signatureRef };
};

const hydrateStoredRecord = (userId, record) => {
    if (!record || typeof record !== 'object' || record.driverSignature || !record.driverSignatureRef) return record;
    try {
        return {
            ...record,
            driverSignature: localStorage.getItem(getLocalSignatureStorageKey(userId, record.driverSignatureRef)) || ''
        };
    } catch (error) {
        console.warn('[DailyInspection] 공용 서명 캐시 읽기 실패:', error);
        return { ...record, driverSignature: '' };
    }
};

const compactLegacyDailyInspectionKeys = (userId) => {
    const markerKey = `${getDailyInspectionStoragePrefix(userId)}signature-storage-v1`;
    try {
        if (localStorage.getItem(markerKey) === '1') return;
        const prefixes = [getDailyInspectionStoragePrefix(userId), getLegacyDailyInspectionStoragePrefix(userId)];
        Object.keys(localStorage).forEach((key) => {
            const prefix = prefixes.find((candidate) => key.startsWith(candidate));
            if (!prefix || key === getHistoryKey(userId) || key === markerKey || key.includes(':signature:')) return;
            const suffix = key.slice(prefix.length);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(suffix)) return;
            try {
                const record = JSON.parse(localStorage.getItem(key) || 'null');
                if (!record || typeof record !== 'object') return;
                const compacted = compactStoredRecord(userId, record);
                if (compacted !== record) localStorage.setItem(key, JSON.stringify(compacted));
            } catch (error) {
                console.warn('[DailyInspection] 이전 날짜별 기록 서명 정리 실패:', error);
            }
        });
        localStorage.setItem(markerKey, '1');
    } catch (error) {
        console.warn('[DailyInspection] 이전 서명 저장 구조 정리 실패:', error);
    }
};


export const getLegacyDailyInspectionStoragePrefix = (userId) =>
    `dailyInspection:v1:user:${getOwnerKey(userId)}:`;

export const clearDailyInspectionLocalRecords = (userId) => {
    if (!userId) return 0;

    const prefixes = [
        getDailyInspectionStoragePrefix(userId),
        getLegacyDailyInspectionStoragePrefix(userId)
    ];
    let removedCount = 0;

    Object.keys(localStorage).forEach((key) => {
        if (prefixes.some((prefix) => key.startsWith(prefix))) {
            localStorage.removeItem(key);
            removedCount += 1;
        }
    });

    return removedCount;
};

const readHistory = (userId) => {
    try {
        const parsed = JSON.parse(localStorage.getItem(getHistoryKey(userId)) || '[]');
        const records = Array.isArray(parsed) ? parsed : [];
        const compacted = records.map((record) => compactStoredRecord(userId, record));
        if (compacted.some((record, index) => record !== records[index])) {
            try {
                localStorage.setItem(getHistoryKey(userId), JSON.stringify(compacted));
            } catch (storageError) {
                console.warn('[DailyInspection] 서명 중복 정리 결과를 이력에 반영하지 못했습니다.', storageError);
            }
        }
        compactLegacyDailyInspectionKeys(userId);
        return compacted.map((record) => hydrateStoredRecord(userId, record));
    } catch (error) {
        console.warn('[DailyInspection] 점검 이력을 읽지 못했습니다.', error);
        return [];
    }
};

export const listDailyInspectionRecords = (userId, year, month) => {
    const prefix = `${String(year)}-${String(month).padStart(2, '0')}-`;
    const history = readHistory(userId);
    const latestByDate = new Map();
    const undatedRecords = [];
    history.forEach((record) => {
        const recordDate = String(record.inspectionDate || record.date || '').slice(0, 10);
        if (recordDate) latestByDate.set(recordDate, record);
        else undatedRecords.push(record);
    });
    const deduplicatedHistory = [...latestByDate.values(), ...undatedRecords].sort((a, b) =>
        String(a.inspectionDate || a.date || '').localeCompare(String(b.inspectionDate || b.date || ''))
    );
    if (deduplicatedHistory.length < history.length) {
        try {
            localStorage.setItem(getHistoryKey(userId), JSON.stringify(deduplicatedHistory.map((record) => compactStoredRecord(userId, record))));
        } catch (error) {
            console.warn('[DailyInspection] 중복 이력 정리 실패:', error);
        }
    }
    return deduplicatedHistory.filter((record) =>
        String(record.inspectionDate || record.date || '').startsWith(prefix)
    );
};

export const readDailyInspectionRecord = (userId, date) => {
    if (!date) return null;
    const records = readHistory(userId).filter((record) =>
        String(record.inspectionDate || record.date || '').slice(0, 10) === String(date).slice(0, 10)
    );
    if (records.length) return records[records.length - 1];
    try {
        const legacyKey = `dailyInspection:v1:user:${getOwnerKey(userId)}:${String(date).slice(0, 10)}`;
        const parsed = JSON.parse(localStorage.getItem(legacyKey) || 'null');
        return parsed && typeof parsed === 'object' ? hydrateStoredRecord(userId, parsed) : null;
    } catch (error) {
        console.warn('[DailyInspection] 이전 점검 기록을 읽지 못했습니다.', error);
        return null;
    }
};

export const saveDailyInspectionRecord = async (userId, date, record, options = {}) => {
    if (!date || !record || typeof record !== 'object') throw new Error('저장할 점검 날짜 또는 내용이 없습니다.');
    const history = readHistory(userId);
    const dayKey = String(date).slice(0, 10);
    const previousDayRecords = history.filter((item) =>
        String(item.inspectionDate || item.date || '').slice(0, 10) === dayKey
    );
    const previousRevision = previousDayRecords.reduce((max, item) =>
        Math.max(max, Number(item.revision) || 1), 0
    );
    const payload = {
        ...record,
        id: record.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `inspection-${Date.now()}-${Math.random().toString(36).slice(2)}`),
        date: dayKey,
        inspectionDate: dayKey,
        completedAt: new Date().toISOString(),
        storageMode: options.storageMode || 'device-only',
        ...(options.syncStatus ? { syncStatus: options.syncStatus } : {}),
        revision: previousRevision + 1
    };
    try {
        if (typeof crypto !== 'undefined' && crypto.subtle) {
            const bytes = new TextEncoder().encode(JSON.stringify(payload));
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            payload.contentHash = Array.from(new Uint8Array(digest)).map((v) => v.toString(16).padStart(2, '0')).join('');
        }
    } catch (error) {
        console.warn('[DailyInspection] 무결성 보조 해시 생성 실패:', error);
    }
    try {
        // 같은 날짜의 이전 완료본·정정본은 제거하고 최신 기록 하나만 보관합니다.
        const storedPayload = compactStoredRecord(userId, payload);
        const nextHistory = history
            .filter((item) => String(item.inspectionDate || item.date || '').slice(0, 10) !== dayKey)
            .map((item) => compactStoredRecord(userId, item));
        nextHistory.push(storedPayload);
        localStorage.setItem(getHistoryKey(userId), JSON.stringify(nextHistory));
        localStorage.setItem(getDailyInspectionStorageKey(userId, date), JSON.stringify(storedPayload));
    } catch (error) {
        console.error('[DailyInspection] 점검 기록 저장 실패:', error);
        throw new Error('점검 기록을 기기에 저장하지 못했습니다. 저장 공간을 확인해주세요.');
    }
    return payload;
};

export const readSavedDriverIdentity = (userId) => {
    try {
        const parsed = JSON.parse(localStorage.getItem(getSavedDriverIdentityKey(userId)) || 'null');
        const cached = {
            driverName: String(parsed?.driverName || '').trim(),
            vehicleNumber: String(parsed?.vehicleNumber || '').trim()
        };
        if (parsed && typeof parsed === 'object' && parsed.updatedAt) return cached;

        // Older app versions did not keep a separate identity cache. Reuse the
        // most recent locally saved inspection record as a migration fallback.
        const latestRecord = readHistory(userId)
            .filter((record) => record && (record.driverName || record.vehicleNumber))
            .sort((a, b) =>
                String(b.inspectionDate || b.date || b.completedAt || '')
                    .localeCompare(String(a.inspectionDate || a.date || a.completedAt || ''))
            )[0];
        return {
            driverName: String(latestRecord?.driverName || '').trim(),
            vehicleNumber: String(latestRecord?.vehicleNumber || '').trim()
        };
    } catch (error) {
        console.warn('[DailyInspection] 저장된 운전자 정보를 읽지 못했습니다.', error);
        return { driverName: '', vehicleNumber: '' };
    }
};

export const saveSavedDriverIdentity = (userId, identity = {}) => {
    try {
        const previous = readSavedDriverIdentity(userId);
        const next = {
            driverName: String(
                Object.prototype.hasOwnProperty.call(identity, 'driverName')
                    ? identity.driverName || ''
                    : previous.driverName || ''
            ).trim(),
            vehicleNumber: String(
                Object.prototype.hasOwnProperty.call(identity, 'vehicleNumber')
                    ? identity.vehicleNumber || ''
                    : previous.vehicleNumber || ''
            ).trim(),
            updatedAt: new Date().toISOString()
        };
        // Persist even an empty identity so an intentional clear is not
        // repopulated from an older inspection record on the next read.
        localStorage.setItem(getSavedDriverIdentityKey(userId), JSON.stringify(next));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 운전자 정보 기기 저장 실패:', error);
        return false;
    }
};

const getSavedTransportCompanyNameKey = (userId) => `${getDailyInspectionStoragePrefix(userId)}saved-transport-company-name`;

export const readSavedTransportCompanyName = (userId) => {
    try {
        const key = getSavedTransportCompanyNameKey(userId);
        const cachedValue = localStorage.getItem(key);
        // An existing empty value means the user deliberately cleared the field.
        if (cachedValue !== null) return cachedValue;

        // Older versions only saved the company name inside completed inspection
        // records. Recover the newest locally available value immediately.
        const latestRecord = readHistory(userId)
            .filter((record) => record && String(record.transportCompanyName || '').trim())
            .sort((a, b) =>
                String(b.inspectionDate || b.date || b.completedAt || '')
                    .localeCompare(String(a.inspectionDate || a.date || a.completedAt || ''))
            )[0];
        const recoveredName = String(latestRecord?.transportCompanyName || '').trim();
        if (recoveredName) localStorage.setItem(key, recoveredName);
        return recoveredName;
    } catch (error) {
        console.warn('[DailyInspection] 저장된 운송사업자명을 읽지 못했습니다.', error);
        return '';
    }
};

export const saveSavedTransportCompanyName = (userId, companyName) => {
    try {
        const value = String(companyName || '').trim();
        // Keep an empty marker too, so a deliberate clear is not replaced by
        // an older company name recovered from inspection history.
        localStorage.setItem(getSavedTransportCompanyNameKey(userId), value);
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 운송사업자명 저장 실패:', error);
        throw new Error('운송사업자명을 기기에 저장하지 못했습니다.');
    }
};

const getPendingProfileIdentityKey = (userId) => `${getDailyInspectionStoragePrefix(userId)}profile-identity-pending`;

const createPendingProfileIdentityQueueId = () =>
    `profile-identity-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const readPendingDailyInspectionProfileIdentity = (userId) => {
    if (!userId) return null;
    try {
        const parsed = JSON.parse(localStorage.getItem(getPendingProfileIdentityKey(userId)) || 'null');
        if (!parsed || typeof parsed !== 'object') return null;

        // updatedAt is accepted only as a queue identifier for data written by
        // the first unreleased implementation. It is never used for server ordering.
        const queueId = String(parsed.queueId || parsed.updatedAt || '');
        if (!queueId) return null;

        const expectedUpdatedAt = parsed.expectedUpdatedAt == null
            ? null
            : String(parsed.expectedUpdatedAt);
        if (expectedUpdatedAt !== null && Number.isNaN(Date.parse(expectedUpdatedAt))) return null;

        return {
            fullName: String(parsed.fullName || '').trim(),
            transportCompanyName: String(parsed.transportCompanyName || '').trim(),
            vehicleNumber: String(parsed.vehicleNumber || '').trim(),
            expectedUpdatedAt,
            queueId
        };
    } catch (error) {
        console.warn('[DailyInspection] 프로필 동기화 대기 정보를 읽지 못했습니다.', error);
        return null;
    }
};

export const savePendingDailyInspectionProfileIdentity = (userId, identity = {}) => {
    if (!userId) return false;

    const next = {
        fullName: String(identity.fullName || '').trim(),
        transportCompanyName: String(identity.transportCompanyName || '').trim(),
        vehicleNumber: String(identity.vehicleNumber || '').trim(),
        expectedUpdatedAt: identity.expectedUpdatedAt == null
            ? null
            : String(identity.expectedUpdatedAt),
        queueId: String(identity.queueId || createPendingProfileIdentityQueueId())
    };

    if (
        !next.fullName
        || !next.queueId
        || (next.expectedUpdatedAt !== null && Number.isNaN(Date.parse(next.expectedUpdatedAt)))
    ) {
        return false;
    }

    try {
        // This is a single per-account "latest local edit" queue. Do not compare
        // device timestamps: device clocks can be wrong or changed while offline.
        localStorage.setItem(getPendingProfileIdentityKey(userId), JSON.stringify(next));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 프로필 동기화 대기 정보를 저장하지 못했습니다.', error);
        return false;
    }
};

export const clearPendingDailyInspectionProfileIdentity = (userId, expectedQueueId = null) => {
    if (!userId) return false;
    try {
        const current = readPendingDailyInspectionProfileIdentity(userId);
        if (!current) return true;
        if (expectedQueueId && current.queueId !== String(expectedQueueId)) return false;
        localStorage.removeItem(getPendingProfileIdentityKey(userId));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 프로필 동기화 대기 정보를 정리하지 못했습니다.', error);
        return false;
    }
};

const getSavedDriverSignatureKey = (userId) => `${getDailyInspectionStoragePrefix(userId)}saved-driver-signature`;

export const readSavedDriverSignature = (userId) => {
    try {
        return localStorage.getItem(getSavedDriverSignatureKey(userId)) || '';
    } catch (error) {
        console.warn('[DailyInspection] 저장된 서명을 읽지 못했습니다.', error);
        return '';
    }
};

export const saveSavedDriverSignature = (userId, signatureDataUrl) => {
    if (!signatureDataUrl || typeof signatureDataUrl !== 'string' || !signatureDataUrl.startsWith('data:image/png;base64,')) {
        throw new Error('저장할 서명이 올바르지 않습니다. 다시 서명해주세요.');
    }
    try {
        localStorage.setItem(getSavedDriverSignatureKey(userId), signatureDataUrl);
        return true;
    } catch (error) {
        console.error('[DailyInspection] 서명 저장 실패:', error);
        throw new Error('서명을 기기에 저장하지 못했습니다. 저장 공간을 확인해주세요.');
    }
};

export const clearSavedDriverSignature = (userId) => {
    try {
        localStorage.removeItem(getSavedDriverSignatureKey(userId));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 저장된 서명을 삭제하지 못했습니다.', error);
        return false;
    }
};


// Logged-in records saved while offline are kept in a separate retry queue.
export const listPendingDailyInspectionRecords = (userId) =>
    readHistory(userId).filter((record) => record.syncStatus === 'pending');

export const markDailyInspectionRecordSynced = (userId, date, serverRecord, expectedLocalRecord = null) => {
    const dayKey = String(date || '').slice(0, 10);
    if (!dayKey) return false;

    let syncedRecord = null;
    const expectedId = expectedLocalRecord?.id ? String(expectedLocalRecord.id) : '';
    const expectedRevision = expectedLocalRecord?.revision == null
        ? null
        : Number(expectedLocalRecord.revision);
    const nextHistory = readHistory(userId).map((record) => {
        const recordDate = String(record.inspectionDate || record.date || '').slice(0, 10);
        if (recordDate !== dayKey) return record;

        // A newer same-day local save must never be replaced by an older upload response.
        if (expectedId && String(record.id || '') !== expectedId) return record;
        if (expectedRevision !== null && Number(record.revision || 1) !== expectedRevision) return record;

        syncedRecord = {
            ...record,
            ...(serverRecord || {}),
            driverSignature: serverRecord?.driverSignature || record.driverSignature || '',
            storageMode: 'server-cache',
            syncStatus: 'synced',
            syncedAt: new Date().toISOString()
        };
        return syncedRecord;
    });

    if (!syncedRecord) return false;
    try {
        localStorage.setItem(getHistoryKey(userId), JSON.stringify(nextHistory.map((record) => compactStoredRecord(userId, record))));
        localStorage.setItem(getDailyInspectionStorageKey(userId, dayKey), JSON.stringify(compactStoredRecord(userId, syncedRecord)));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 서버 동기화 상태를 기기에 반영하지 못했습니다:', error);
        return false;
    }
};

// Used once when moving legacy device-only records to the cloud.
// Pending records are handled by the retry queue; synced records no longer need migration.
export const listAllLocalDailyInspectionRecords = (userId) =>
    readHistory(userId).filter((record) => !['pending', 'synced'].includes(record.syncStatus));

