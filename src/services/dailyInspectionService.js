import {
    clearOwnerDailyInspectionFromIdb,
    deleteDailyInspectionSignatureCardFromIdb,
    isIndexedDbAvailable,
    loadOwnerDailyInspectionFromIdb,
    saveDailyInspectionCardsToIdb,
} from '../utils/indexedDbStorage';

const STORAGE_PREFIX = 'dailyInspection:v2:user:';
const SAVED_SIGNATURE_REF_KEY = '__saved__';

const getOwnerKey = (userId) => encodeURIComponent(String(userId || 'guest').trim() || 'guest');
const getHistoryKey = (userId) => `${STORAGE_PREFIX}${getOwnerKey(userId)}:history`;
const getSavedDriverIdentityKey = (userId) => `${getDailyInspectionStoragePrefix(userId)}saved-driver-identity`;
export const getDailyInspectionStoragePrefix = (userId) => `${STORAGE_PREFIX}${getOwnerKey(userId)}:`;
export const getDailyInspectionStorageKey = (userId, date) => `${getDailyInspectionStoragePrefix(userId)}${String(date || '').slice(0, 10)}`;

// IndexedDB 모드에서 동기 읽기 API(readDailyInspectionRecord 등)를 즉시 응답하기 위한 계정별 메모리 캐시
const inspectionRecordsCacheByOwner = new Map(); // ownerKey -> Map<dayKey, compactedRecord>
const inspectionSignaturesCacheByOwner = new Map(); // ownerKey -> Map<refKey, dataUrl>
const hydratedInspectionOwners = new Set();
const hydratingInspectionPromises = new Map();

function getOrCreateRecordMap(ownerKey) {
    if (!inspectionRecordsCacheByOwner.has(ownerKey)) {
        inspectionRecordsCacheByOwner.set(ownerKey, new Map());
    }
    return inspectionRecordsCacheByOwner.get(ownerKey);
}

function getOrCreateSignatureMap(ownerKey) {
    if (!inspectionSignaturesCacheByOwner.has(ownerKey)) {
        inspectionSignaturesCacheByOwner.set(ownerKey, new Map());
    }
    return inspectionSignaturesCacheByOwner.get(ownerKey);
}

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

// 서명 원문을 공용 캐시(IndexedDB 또는 폴백 localStorage)로 분리해 날짜별 메타데이터 크기를 최소화합니다.
const compactStoredRecord = (userId, record, { useIdbMemory = false } = {}) => {
    if (!record || typeof record !== 'object') return record;
    const signature = String(record.driverSignature || '');
    const signatureRef = record.driverSignatureRef || (signature ? getSignatureReference(signature) : '');
    if (!signatureRef) return record;
    if (signature) {
        if (useIdbMemory) {
            const ownerKey = getOwnerKey(userId);
            getOrCreateSignatureMap(ownerKey).set(signatureRef, signature);
        } else {
            try {
                const key = getLocalSignatureStorageKey(userId, signatureRef);
                if (localStorage.getItem(key) !== signature) localStorage.setItem(key, signature);
            } catch (error) {
                console.warn('[DailyInspection] 공용 서명 캐시 저장 실패. 원본 서명을 유지합니다.', error);
                return record;
            }
        }
    }
    if (!signature) return record;
    const { driverSignature, ...metadata } = record;
    return { ...metadata, driverSignatureRef: signatureRef };
};

const hydrateStoredRecord = (userId, record) => {
    if (!record || typeof record !== 'object' || record.driverSignature || !record.driverSignatureRef) return record;
    const ownerKey = getOwnerKey(userId);
    const sigMap = inspectionSignaturesCacheByOwner.get(ownerKey);
    if (sigMap && sigMap.has(record.driverSignatureRef)) {
        return {
            ...record,
            driverSignature: sigMap.get(record.driverSignatureRef) || '',
        };
    }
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

// localStorage에 남아 있는 구형 일상점검 기록·서명을 수집합니다.
function collectLegacyLocalStorageInspectionData(userId) {
    const v2Prefix = getDailyInspectionStoragePrefix(userId);
    const v1Prefix = getLegacyDailyInspectionStoragePrefix(userId);
    const historyKey = getHistoryKey(userId);
    const savedSigKey = getSavedDriverSignatureKey(userId);
    const sigPrefix = `${v2Prefix}signature:`;

    const recordsByDate = new Map();
    const signaturesByRef = new Map();
    const removableHeavyKeys = [];

    try {
        Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(sigPrefix)) {
                const ref = key.slice(sigPrefix.length);
                const val = localStorage.getItem(key);
                if (ref && val) signaturesByRef.set(ref, val);
                removableHeavyKeys.push(key);
                return;
            }
            if (key === savedSigKey) {
                const val = localStorage.getItem(key);
                if (val) signaturesByRef.set(SAVED_SIGNATURE_REF_KEY, val);
                removableHeavyKeys.push(key);
                return;
            }
            if (key === `${v2Prefix}signature-storage-v1`) {
                removableHeavyKeys.push(key);
                return;
            }
            if (key.startsWith(v2Prefix) || key.startsWith(v1Prefix)) {
                const activePrefix = key.startsWith(v2Prefix) ? v2Prefix : v1Prefix;
                const suffix = key.slice(activePrefix.length);
                if (/^\d{4}-\d{2}-\d{2}$/.test(suffix)) {
                    try {
                        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
                        if (parsed && typeof parsed === 'object') {
                            recordsByDate.set(suffix, { ...parsed, date: suffix, inspectionDate: suffix });
                        }
                    } catch (_) {}
                    removableHeavyKeys.push(key);
                }
            }
        });

        const rawHistory = localStorage.getItem(historyKey);
        if (rawHistory !== null) {
            removableHeavyKeys.push(historyKey);
            const parsedHistory = JSON.parse(rawHistory);
            if (Array.isArray(parsedHistory)) {
                parsedHistory.forEach((item) => {
                    if (!item || typeof item !== 'object') return;
                    const dayKey = String(item.inspectionDate || item.date || '').slice(0, 10);
                    if (!dayKey) return;
                    recordsByDate.set(dayKey, item);
                });
            }
        }
    } catch (error) {
        console.warn('[DailyInspection] localStorage 구기록 스캔 중 오류:', error);
    }

    return { recordsByDate, signaturesByRef, removableHeavyKeys };
}

function isNewerInspectionRecord(candidate, existing) {
    if (!existing) return true;
    const candRev = Number(candidate?.revision) || 0;
    const existRev = Number(existing?.revision) || 0;
    if (candRev !== existRev) return candRev > existRev;
    const candTime = Date.parse(candidate?.updatedAt || candidate?.completedAt || '') || 0;
    const existTime = Date.parse(existing?.updatedAt || existing?.completedAt || '') || 0;
    return candTime >= existTime;
}

// IndexedDB에서 해당 계정의 일상점검 카드와 서명 카드를 적재하고,
// localStorage에 남아 있던 구형 배열·서명 데이터를 무손실로 자동 이관합니다.
export async function hydrateDailyInspectionStorage(userId) {
    const ownerKey = getOwnerKey(userId);
    if (!isIndexedDbAvailable()) {
        hydratedInspectionOwners.add(ownerKey);
        return false;
    }

    if (hydratedInspectionOwners.has(ownerKey)) {
        const legacyCheck = collectLegacyLocalStorageInspectionData(userId);
        if (legacyCheck.removableHeavyKeys.length === 0) {
            return true;
        }
    }

    if (hydratingInspectionPromises.has(ownerKey)) {
        return hydratingInspectionPromises.get(ownerKey);
    }

    const promise = (async () => {
        try {
            const idbData = await loadOwnerDailyInspectionFromIdb(ownerKey);
            if (!idbData) {
                hydratedInspectionOwners.add(ownerKey);
                return false;
            }

            const recMap = getOrCreateRecordMap(ownerKey);
            const sigMap = getOrCreateSignatureMap(ownerKey);

            idbData.signatures.forEach((row) => {
                if (row?.refKey && row?.dataUrl && !sigMap.has(row.refKey)) {
                    sigMap.set(row.refKey, row.dataUrl);
                }
            });

            idbData.records.forEach((row) => {
                if (row?.date && row?.record) {
                    const existing = recMap.get(row.date);
                    if (isNewerInspectionRecord(row.record, existing)) {
                        recMap.set(row.date, row.record);
                    }
                }
            });

            const legacy = collectLegacyLocalStorageInspectionData(userId);
            const cardsToSave = [];
            const sigsToSave = [];

            legacy.signaturesByRef.forEach((dataUrl, refKey) => {
                if (!sigMap.has(refKey)) {
                    sigMap.set(refKey, dataUrl);
                }
                sigsToSave.push({ refKey, dataUrl: sigMap.get(refKey) });
            });

            legacy.recordsByDate.forEach((rawRecord, dayKey) => {
                const compacted = compactStoredRecord(userId, rawRecord, { useIdbMemory: true });
                if (compacted?.driverSignatureRef && sigMap.has(compacted.driverSignatureRef)) {
                    sigsToSave.push({
                        refKey: compacted.driverSignatureRef,
                        dataUrl: sigMap.get(compacted.driverSignatureRef),
                    });
                }
                const existing = recMap.get(dayKey);
                if (isNewerInspectionRecord(compacted, existing)) {
                    recMap.set(dayKey, compacted);
                }
                cardsToSave.push({ date: dayKey, record: recMap.get(dayKey) });
            });

            if (cardsToSave.length > 0 || sigsToSave.length > 0 || legacy.removableHeavyKeys.length > 0) {
                const persisted = await saveDailyInspectionCardsToIdb(ownerKey, cardsToSave, sigsToSave);
                if (persisted) {
                    // IndexedDB 커밋이 완료된 뒤에만 대용량 localStorage 기록·서명 키를 정리합니다.
                    legacy.removableHeavyKeys.forEach((key) => {
                        try { localStorage.removeItem(key); } catch (_) {}
                    });
                }
            }

            hydratedInspectionOwners.add(ownerKey);
            return true;
        } catch (error) {
            console.warn('[DailyInspection] IndexedDB 적재 실패. localStorage 폴백을 유지합니다.', error);
            return false;
        } finally {
            hydratingInspectionPromises.delete(ownerKey);
        }
    })();

    hydratingInspectionPromises.set(ownerKey, promise);
    return promise;
}

export const clearDailyInspectionLocalRecords = (userId) => {
    if (!userId) return 0;

    const ownerKey = getOwnerKey(userId);
    const cachedRecordCount = inspectionRecordsCacheByOwner.get(ownerKey)?.size || 0;
    const cachedSigCount = inspectionSignaturesCacheByOwner.get(ownerKey)?.size || 0;
    inspectionRecordsCacheByOwner.delete(ownerKey);
    inspectionSignaturesCacheByOwner.delete(ownerKey);
    hydratedInspectionOwners.delete(ownerKey);

    if (isIndexedDbAvailable()) {
        clearOwnerDailyInspectionFromIdb(ownerKey).catch((error) => {
            console.warn('[DailyInspection] IndexedDB 점검 데이터 삭제 실패:', error);
        });
    }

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

    return removedCount > 0 ? removedCount : (cachedRecordCount + cachedSigCount);
};

const readHistoryFromLocalStorage = (userId) => {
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

const readHistory = (userId) => {
    const ownerKey = getOwnerKey(userId);
    if (!isIndexedDbAvailable()) {
        return readHistoryFromLocalStorage(userId);
    }

    // 아직 비동기 적재가 끝나지 않은 첫 호출 시점에도 localStorage 구기록이 있으면 놓치지 않고 합쳐서 보여줍니다.
    if (!hydratedInspectionOwners.has(ownerKey)) {
        hydrateDailyInspectionStorage(userId).catch(() => {});
    }

    const byDate = new Map();
    const recMap = inspectionRecordsCacheByOwner.get(ownerKey);
    if (recMap) {
        recMap.forEach((record, dayKey) => {
            byDate.set(dayKey, hydrateStoredRecord(userId, record));
        });
    }

    const legacy = collectLegacyLocalStorageInspectionData(userId);
    legacy.signaturesByRef.forEach((url, ref) => {
        const sigMap = getOrCreateSignatureMap(ownerKey);
        if (!sigMap.has(ref)) sigMap.set(ref, url);
    });
    legacy.recordsByDate.forEach((rawRecord, dayKey) => {
        if (!byDate.has(dayKey)) {
            byDate.set(dayKey, hydrateStoredRecord(userId, rawRecord));
        }
    });

    return [...byDate.values()].sort((a, b) =>
        String(a.inspectionDate || a.date || '').localeCompare(String(b.inspectionDate || b.date || ''))
    );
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
    if (!isIndexedDbAvailable() && deduplicatedHistory.length < history.length) {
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
    const dayKey = String(date).slice(0, 10);
    const records = readHistory(userId).filter((record) =>
        String(record.inspectionDate || record.date || '').slice(0, 10) === dayKey
    );
    if (records.length) return records[records.length - 1];
    try {
        const legacyKey = `dailyInspection:v1:user:${getOwnerKey(userId)}:${dayKey}`;
        const parsed = JSON.parse(localStorage.getItem(legacyKey) || 'null');
        return parsed && typeof parsed === 'object' ? hydrateStoredRecord(userId, parsed) : null;
    } catch (error) {
        console.warn('[DailyInspection] 이전 점검 기록을 읽지 못했습니다.', error);
        return null;
    }
};

export const saveDailyInspectionRecord = async (userId, date, record, options = {}) => {
    if (!date || !record || typeof record !== 'object') throw new Error('저장할 점검 날짜 또는 내용이 없습니다.');
    const ownerKey = getOwnerKey(userId);
    if (isIndexedDbAvailable() && !hydratedInspectionOwners.has(ownerKey)) {
        await hydrateDailyInspectionStorage(userId);
    }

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
        if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
            const bytes = new TextEncoder().encode(JSON.stringify(payload));
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            payload.contentHash = Array.from(new Uint8Array(digest)).map((v) => v.toString(16).padStart(2, '0')).join('');
        }
    } catch (error) {
        console.warn('[DailyInspection] 무결성 보조 해시 생성 실패:', error);
    }

    if (isIndexedDbAvailable()) {
        const storedPayload = compactStoredRecord(userId, payload, { useIdbMemory: true });
        getOrCreateRecordMap(ownerKey).set(dayKey, storedPayload);

        const sigCards = [];
        if (storedPayload.driverSignatureRef) {
            const sigData = getOrCreateSignatureMap(ownerKey).get(storedPayload.driverSignatureRef);
            if (sigData) sigCards.push({ refKey: storedPayload.driverSignatureRef, dataUrl: sigData });
        }

        try {
            // 전체 이력을 다시 직렬화하지 않고 오늘 날짜 카드 1장만 IndexedDB에 저장합니다.
            const savedToIdb = await saveDailyInspectionCardsToIdb(
                ownerKey,
                [{ date: dayKey, record: storedPayload }],
                sigCards
            );
            if (!savedToIdb) {
                throw new Error('IndexedDB 점검 카드 저장소를 열지 못했습니다.');
            }
            return payload;
        } catch (idbError) {
            console.warn('[DailyInspection] IndexedDB 저장 실패. localStorage로 폴백합니다.', idbError);
        }
    }

    try {
        // IndexedDB 미지원 환경 폴백: 같은 날짜의 이전 기록은 제거하고 최신 기록 하나만 보관합니다.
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
        if (cachedValue !== null) return cachedValue;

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
    const ownerKey = getOwnerKey(userId);
    if (isIndexedDbAvailable()) {
        const sigMap = inspectionSignaturesCacheByOwner.get(ownerKey);
        if (sigMap && sigMap.has(SAVED_SIGNATURE_REF_KEY)) {
            return sigMap.get(SAVED_SIGNATURE_REF_KEY) || '';
        }
    }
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

    const ownerKey = getOwnerKey(userId);
    if (isIndexedDbAvailable()) {
        getOrCreateSignatureMap(ownerKey).set(SAVED_SIGNATURE_REF_KEY, signatureDataUrl);
        saveDailyInspectionCardsToIdb(
            ownerKey,
            [],
            [{ refKey: SAVED_SIGNATURE_REF_KEY, dataUrl: signatureDataUrl }]
        ).then((saved) => {
            if (saved) {
                try { localStorage.removeItem(getSavedDriverSignatureKey(userId)); } catch (_) {}
            }
        }).catch((error) => {
            console.warn('[DailyInspection] IndexedDB 기본 서명 저장 실패:', error);
        });
        return true;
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
    const ownerKey = getOwnerKey(userId);
    const sigMap = inspectionSignaturesCacheByOwner.get(ownerKey);
    if (sigMap) sigMap.delete(SAVED_SIGNATURE_REF_KEY);

    if (isIndexedDbAvailable()) {
        deleteDailyInspectionSignatureCardFromIdb(ownerKey, SAVED_SIGNATURE_REF_KEY).catch(() => {});
    }

    try {
        localStorage.removeItem(getSavedDriverSignatureKey(userId));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 저장된 서명을 삭제하지 못했습니다.', error);
        return false;
    }
};

// 오프라인 중 저장된 로그인 계정의 동기화 대기 점검 목록을 반환합니다.
export const listPendingDailyInspectionRecords = (userId) =>
    readHistory(userId).filter((record) => record.syncStatus === 'pending');

export const markDailyInspectionRecordSynced = (userId, date, serverRecord, expectedLocalRecord = null) => {
    const dayKey = String(date || '').slice(0, 10);
    if (!dayKey) return false;

    const ownerKey = getOwnerKey(userId);
    let syncedRecord = null;
    const expectedId = expectedLocalRecord?.id ? String(expectedLocalRecord.id) : '';
    const expectedRevision = expectedLocalRecord?.revision == null
        ? null
        : Number(expectedLocalRecord.revision);
    const nextHistory = readHistory(userId).map((record) => {
        const recordDate = String(record.inspectionDate || record.date || '').slice(0, 10);
        if (recordDate !== dayKey) return record;

        // 같은 날 더 최신 로컬 수정본이 저장되었다면 이전 업로드 응답으로 덮어쓰지 않습니다.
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

    if (isIndexedDbAvailable()) {
        const compactedSynced = compactStoredRecord(userId, syncedRecord, { useIdbMemory: true });
        getOrCreateRecordMap(ownerKey).set(dayKey, compactedSynced);
        const sigCards = [];
        if (compactedSynced.driverSignatureRef) {
            const sigUrl = getOrCreateSignatureMap(ownerKey).get(compactedSynced.driverSignatureRef);
            if (sigUrl) sigCards.push({ refKey: compactedSynced.driverSignatureRef, dataUrl: sigUrl });
        }
        saveDailyInspectionCardsToIdb(
            ownerKey,
            [{ date: dayKey, record: compactedSynced }],
            sigCards
        ).catch((error) => {
            console.warn('[DailyInspection] IndexedDB 동기화 완료 표시 실패:', error);
        });
        return true;
    }

    try {
        localStorage.setItem(getHistoryKey(userId), JSON.stringify(nextHistory.map((record) => compactStoredRecord(userId, record))));
        localStorage.setItem(getDailyInspectionStorageKey(userId, dayKey), JSON.stringify(compactStoredRecord(userId, syncedRecord)));
        return true;
    } catch (error) {
        console.warn('[DailyInspection] 서버 동기화 상태를 기기에 반영하지 못했습니다:', error);
        return false;
    }
};

// 기기에만 저장된 구형 기록을 최초 1회 서버로 이관할 때 대상 목록을 조회합니다.
export const listAllLocalDailyInspectionRecords = (userId) =>
    readHistory(userId).filter((record) => !['pending', 'synced'].includes(record.syncStatus));

// 테스트 격리를 위한 일상점검 메모리 캐시 초기화 헬퍼
export function resetDailyInspectionMemoryCacheForTests() {
    inspectionRecordsCacheByOwner.clear();
    inspectionSignaturesCacheByOwner.clear();
    hydratedInspectionOwners.clear();
    hydratingInspectionPromises.clear();
}
