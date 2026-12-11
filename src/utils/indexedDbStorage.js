// 장부 기록과 일상점검 기록·전자서명을 개별 카드 단위로 저장하는 IndexedDB 엔진입니다.
// 기존 localStorage 데이터를 첫 실행 시 무손실로 자동 이관하며,
// IndexedDB를 사용할 수 없는 환경(테스트 jsdom 또는 제한된 WebView)에서는 localStorage로 자동 폴백합니다.

export const LOCAL_DB_NAME = 'deliveryTrackerLocalDB';
export const LOCAL_DB_VERSION = 1;

export const STORE_DELIVERY_ENTRIES = 'delivery_entries';
export const STORE_GUEST_IMPORT_BACKUPS = 'guest_import_backups';
export const STORE_DAILY_INSPECTION_RECORDS = 'daily_inspection_records';
export const STORE_DAILY_INSPECTION_SIGNATURES = 'daily_inspection_signatures';
export const STORE_META = 'storage_meta';

const DELIVERY_USER_KEY_PREFIX = 'deliveryEntries:v2:user:';
const DELIVERY_GUEST_KEY = 'deliveryEntries:v2:guest';
const GUEST_IMPORT_BACKUP_KEY = 'deliveryEntries:v2:guest:imported-backup';
const PENDING_WAL_PREFIX = 'deliveryIdbWal:v1:';
const MAX_WAL_ITEMS = 40;

let dbPromise = null;
let idbDisabled = false;

// 소유자별 장부 메모리 캐시 및 IndexedDB에 마지막으로 반영된 카드 스냅샷
const entriesMemoryCache = new Map(); // ownerScope -> Array<Entry>
const persistedEntriesByOwner = new Map(); // ownerScope -> Map<entryId, { ref, json }>
const hydratedEntryScopes = new Set();
const hydratingScopePromises = new Map();
const writeVersionByScope = new Map();
const writeQueueByScope = new Map();

// 게스트 가져오기 백업 메모리 캐시
let guestImportBackupCache = null;
let persistedGuestBackups = new Map(); // sourceId -> { ref, json }
let guestBackupHydrated = false;
let guestBackupHydratingPromise = null;
let guestBackupWriteVersion = 0;
let guestBackupWriteQueue = Promise.resolve();

// localStorage 폴백 환경에서 외부(테스트 등)가 직접 localStorage를 수정·초기화했는지 감지하기 위한 스냅샷
const lastRawLocalStorageByKey = new Map();

export function isIndexedDbAvailable() {
    if (idbDisabled) return false;
    try {
        return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
    } catch (_) {
        return false;
    }
}

export function getOwnerScopeFromUserId(userId) {
    return userId ? `user:${String(userId)}` : 'guest';
}

export function parseDeliveryStorageKey(storageKey) {
    if (storageKey === DELIVERY_GUEST_KEY) {
        return { kind: 'entries', ownerScope: 'guest', userId: null, storageKey };
    }
    if (storageKey === GUEST_IMPORT_BACKUP_KEY) {
        return { kind: 'guest_backup', ownerScope: 'guest_backup', userId: null, storageKey };
    }
    if (typeof storageKey === 'string' && storageKey.startsWith(DELIVERY_USER_KEY_PREFIX)) {
        const userId = storageKey.slice(DELIVERY_USER_KEY_PREFIX.length);
        if (userId) {
            return { kind: 'entries', ownerScope: `user:${userId}`, userId, storageKey };
        }
    }
    return null;
}

export function getStorageKeyFromOwnerScope(ownerScope) {
    if (ownerScope === 'guest') return DELIVERY_GUEST_KEY;
    if (ownerScope.startsWith('user:')) {
        return `${DELIVERY_USER_KEY_PREFIX}${ownerScope.slice('user:'.length)}`;
    }
    return DELIVERY_GUEST_KEY;
}

// YYYY-MM-DD 형식은 문자열 비교로 즉시 정렬하고, 그 외 형식만 Date 파싱으로 폴백합니다.
export function sortEntriesByDateDesc(entries) {
    if (!Array.isArray(entries)) return [];
    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    return [...entries].sort((a, b) => {
        const dateA = String(a?.date ?? '');
        const dateB = String(b?.date ?? '');
        if (ISO_DATE_RE.test(dateA) && ISO_DATE_RE.test(dateB)) {
            if (dateB > dateA) return 1;
            if (dateB < dateA) return -1;
            return 0;
        }
        return new Date(dateB) - new Date(dateA);
    });
}

function getWalKey(ownerScope) {
    return `${PENDING_WAL_PREFIX}${ownerScope}`;
}

function writeCrashSafeWal(ownerScope, toPut, toDelete) {
    try {
        if (toPut.length === 0 && toDelete.length === 0) return;
        if (toPut.length + toDelete.length > MAX_WAL_ITEMS) return;
        localStorage.setItem(
            getWalKey(ownerScope),
            JSON.stringify({ put: toPut, del: toDelete })
        );
    } catch (_) {
        // localStorage 용량이 가득 찼더라도 IndexedDB 비동기 트랜잭션으로 정상 저장됩니다.
    }
}

function clearCrashSafeWal(ownerScope) {
    try {
        localStorage.removeItem(getWalKey(ownerScope));
    } catch (_) {}
}

function readCrashSafeWal(ownerScope) {
    try {
        const raw = localStorage.getItem(getWalKey(ownerScope));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        return {
            put: Array.isArray(parsed.put) ? parsed.put : [],
            del: Array.isArray(parsed.del) ? parsed.del.map(String) : [],
        };
    } catch (_) {
        return null;
    }
}

function readRawArrayFromLocalStorage(storageKey) {
    try {
        const raw = localStorage.getItem(storageKey);
        if (raw === null) return { exists: false, raw: null, items: [] };
        const parsed = JSON.parse(raw);
        return {
            exists: true,
            raw,
            items: Array.isArray(parsed) ? parsed : [],
        };
    } catch (error) {
        console.warn(`[IndexedDB] localStorage(${storageKey}) 파싱 실패:`, error);
        return { exists: false, raw: null, items: [] };
    }
}

function applyWalToEntries(entries, wal) {
    if (!wal) return entries;
    const byId = new Map();
    entries.forEach((item) => {
        if (item && item.id != null) byId.set(String(item.id), item);
    });
    wal.del.forEach((id) => byId.delete(String(id)));
    wal.put.forEach((item) => {
        if (item && item.id != null) byId.set(String(item.id), item);
    });
    return sortEntriesByDateDesc([...byId.values()]);
}

export function openLocalDatabase() {
    if (!isIndexedDbAvailable()) {
        return Promise.resolve(null);
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve) => {
        let settled = false;
        const finish = (db) => {
            if (settled) return;
            settled = true;
            resolve(db);
        };

        try {
            const request = indexedDB.open(LOCAL_DB_NAME, LOCAL_DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                if (!db.objectStoreNames.contains(STORE_DELIVERY_ENTRIES)) {
                    const entryStore = db.createObjectStore(STORE_DELIVERY_ENTRIES, { keyPath: 'recordKey' });
                    entryStore.createIndex('by_owner', 'ownerScope', { unique: false });
                }

                if (!db.objectStoreNames.contains(STORE_GUEST_IMPORT_BACKUPS)) {
                    db.createObjectStore(STORE_GUEST_IMPORT_BACKUPS, { keyPath: 'sourceId' });
                }

                if (!db.objectStoreNames.contains(STORE_DAILY_INSPECTION_RECORDS)) {
                    const inspectionStore = db.createObjectStore(STORE_DAILY_INSPECTION_RECORDS, { keyPath: 'recordKey' });
                    inspectionStore.createIndex('by_owner', 'ownerKey', { unique: false });
                }

                if (!db.objectStoreNames.contains(STORE_DAILY_INSPECTION_SIGNATURES)) {
                    const sigStore = db.createObjectStore(STORE_DAILY_INSPECTION_SIGNATURES, { keyPath: 'signatureKey' });
                    sigStore.createIndex('by_owner', 'ownerKey', { unique: false });
                }

                if (!db.objectStoreNames.contains(STORE_META)) {
                    db.createObjectStore(STORE_META, { keyPath: 'metaKey' });
                }
            };

            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => {
                    try {
                        db.close();
                    } catch (_) {}
                    dbPromise = null;
                };
                finish(db);
            };

            request.onerror = () => {
                console.warn('[IndexedDB] 데이터베이스 열기 실패. localStorage 폴백을 사용합니다.', request.error);
                idbDisabled = true;
                dbPromise = null;
                finish(null);
            };

            request.onblocked = () => {
                console.warn('[IndexedDB] 데이터베이스 열기가 지연되고 있습니다.');
            };
        } catch (error) {
            console.warn('[IndexedDB] 초기화 예외 발생. localStorage 폴백을 사용합니다.', error);
            idbDisabled = true;
            dbPromise = null;
            finish(null);
        }
    });

    return dbPromise;
}

function idbRequestToPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB 요청 실패'));
    });
}

function idbTransactionDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 트랜잭션 오류'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 트랜잭션 중단'));
    });
}

function enqueueScopeWrite(ownerScope, task) {
    const prev = writeQueueByScope.get(ownerScope) || Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    writeQueueByScope.set(ownerScope, next);
    return next;
}

// 두 장부 항목 병합 시 미동기화 로컬 수정본(isSynced === false) 또는 최신 수정본을 우선 보존합니다.
function mergeEntryLists(idbEntries, legacyLocalEntries) {
    const byId = new Map();
    (Array.isArray(idbEntries) ? idbEntries : []).forEach((entry) => {
        if (entry && entry.id != null) {
            byId.set(String(entry.id), entry);
        }
    });
    (Array.isArray(legacyLocalEntries) ? legacyLocalEntries : []).forEach((entry) => {
        if (!entry || entry.id == null) return;
        const key = String(entry.id);
        const existing = byId.get(key);
        if (!existing) {
            byId.set(key, entry);
            return;
        }
        // 로컬 미전송 수정본이 있으면 유실되지 않도록 우선합니다.
        if (entry.isSynced === false && existing.isSynced !== false) {
            byId.set(key, entry);
            return;
        }
        const existingTime = Date.parse(existing.timestamp || '') || 0;
        const incomingTime = Date.parse(entry.timestamp || '') || 0;
        if (incomingTime > existingTime) {
            byId.set(key, entry);
        }
    });
    return sortEntriesByDateDesc([...byId.values()]);
}

function rebuildPersistedMap(entries) {
    const map = new Map();
    entries.forEach((entry) => {
        if (entry && entry.id != null) {
            map.set(String(entry.id), {
                ref: entry,
                json: JSON.stringify(entry),
            });
        }
    });
    return map;
}

// 앱 시작 또는 계정 전환 시 해당 소유자(및 게스트)의 IndexedDB 카드를 메모리에 적재하고,
// 남아 있는 구형 localStorage 배열이 있으면 카드 단위로 무손실 이관합니다.
export async function hydrateDeliveryEntriesScope(ownerScope) {
    if (!isIndexedDbAvailable()) {
        const storageKey = getStorageKeyFromOwnerScope(ownerScope);
        const { raw, items } = readRawArrayFromLocalStorage(storageKey);
        const sorted = sortEntriesByDateDesc(items);
        entriesMemoryCache.set(ownerScope, sorted);
        lastRawLocalStorageByKey.set(storageKey, raw);
        hydratedEntryScopes.add(ownerScope);
        return sorted;
    }

    if (hydratedEntryScopes.has(ownerScope)) {
        // 테스트나 외부 코드가 localStorage에 새로 시드한 데이터가 있다면 안전하게 흡수합니다.
        const storageKey = getStorageKeyFromOwnerScope(ownerScope);
        const legacy = readRawArrayFromLocalStorage(storageKey);
        if (legacy.exists && legacy.items.length > 0) {
            const merged = mergeEntryLists(entriesMemoryCache.get(ownerScope) || [], legacy.items);
            await persistEntriesFullSyncToIdb(ownerScope, merged, storageKey);
        }
        return entriesMemoryCache.get(ownerScope) || [];
    }

    if (hydratingScopePromises.has(ownerScope)) {
        return hydratingScopePromises.get(ownerScope);
    }

    const promise = (async () => {
        const versionAtStart = writeVersionByScope.get(ownerScope) || 0;
        const storageKey = getStorageKeyFromOwnerScope(ownerScope);
        const db = await openLocalDatabase();

        if (!db) {
            const { raw, items } = readRawArrayFromLocalStorage(storageKey);
            const sorted = sortEntriesByDateDesc(items);
            entriesMemoryCache.set(ownerScope, sorted);
            lastRawLocalStorageByKey.set(storageKey, raw);
            hydratedEntryScopes.add(ownerScope);
            return sorted;
        }

        try {
            const readTx = db.transaction([STORE_DELIVERY_ENTRIES, STORE_META], 'readonly');
            const index = readTx.objectStore(STORE_DELIVERY_ENTRIES).index('by_owner');
            const rows = await idbRequestToPromise(index.getAll(IDBKeyRange.only(ownerScope)));
            const idbEntries = (Array.isArray(rows) ? rows : [])
                .map((row) => row?.entry)
                .filter(Boolean);

            const legacy = readRawArrayFromLocalStorage(storageKey);
            const wal = readCrashSafeWal(ownerScope);

            let resolved = idbEntries;
            const needsMigrationWrite = legacy.exists || Boolean(wal);

            if (legacy.exists) {
                resolved = mergeEntryLists(resolved, legacy.items);
            }
            if (wal) {
                resolved = applyWalToEntries(resolved, wal);
            }
            resolved = sortEntriesByDateDesc(resolved);

            // 비동기 적재 도중 동기 쓰기(saveEntry 등)가 먼저 발생했다면 최신 메모리 상태를 우선합니다.
            const currentVersion = writeVersionByScope.get(ownerScope) || 0;
            if (currentVersion !== versionAtStart && entriesMemoryCache.has(ownerScope)) {
                resolved = entriesMemoryCache.get(ownerScope);
            } else {
                entriesMemoryCache.set(ownerScope, resolved);
            }

            if (needsMigrationWrite || currentVersion !== versionAtStart) {
                await persistEntriesFullSyncToIdb(ownerScope, resolved, storageKey);
            } else {
                persistedEntriesByOwner.set(ownerScope, rebuildPersistedMap(resolved));
            }

            hydratedEntryScopes.add(ownerScope);
            return resolved;
        } catch (error) {
            console.warn(`[IndexedDB] ${ownerScope} 장부 적재 실패. localStorage 폴백을 사용합니다.`, error);
            const { raw, items } = readRawArrayFromLocalStorage(storageKey);
            const sorted = sortEntriesByDateDesc(items);
            entriesMemoryCache.set(ownerScope, sorted);
            lastRawLocalStorageByKey.set(storageKey, raw);
            hydratedEntryScopes.add(ownerScope);
            return sorted;
        } finally {
            hydratingScopePromises.delete(ownerScope);
        }
    })();

    hydratingScopePromises.set(ownerScope, promise);
    return promise;
}

async function persistEntriesFullSyncToIdb(ownerScope, entries, storageKeyToClean) {
    return enqueueScopeWrite(ownerScope, async () => {
        const db = await openLocalDatabase();
        if (!db) return;

        // 브라우저 IndexedDB 트랜잭션 자동 종료(TransactionInactiveError) 방지를 위해
        // 기존 키 조회(readonly)와 일괄 쓰기/삭제(readwrite)를 분리합니다.
        const readTx = db.transaction([STORE_DELIVERY_ENTRIES], 'readonly');
        const existingKeys = await idbRequestToPromise(
            readTx.objectStore(STORE_DELIVERY_ENTRIES).index('by_owner').getAllKeys(IDBKeyRange.only(ownerScope))
        );

        const tx = db.transaction([STORE_DELIVERY_ENTRIES, STORE_META], 'readwrite');
        const store = tx.objectStore(STORE_DELIVERY_ENTRIES);
        const metaStore = tx.objectStore(STORE_META);
        const nextRecordKeys = new Set();

        entries.forEach((entry) => {
            if (!entry || entry.id == null) return;
            const entryId = String(entry.id);
            const recordKey = `${ownerScope}::${entryId}`;
            nextRecordKeys.add(recordKey);
            store.put({
                recordKey,
                ownerScope,
                entryId,
                date: String(entry.date || ''),
                entry,
            });
        });

        (Array.isArray(existingKeys) ? existingKeys : []).forEach((oldKey) => {
            if (!nextRecordKeys.has(oldKey)) {
                store.delete(oldKey);
            }
        });

        metaStore.put({
            metaKey: `entries_migrated:${ownerScope}`,
            migratedAt: new Date().toISOString(),
            count: entries.length,
        });

        await idbTransactionDone(tx);

        persistedEntriesByOwner.set(ownerScope, rebuildPersistedMap(entries));
        clearCrashSafeWal(ownerScope);

        // IndexedDB 트랜잭션이 완전히 커밋된 것이 확인된 뒤에만 대용량 localStorage 문자열을 제거합니다.
        if (storageKeyToClean) {
            try {
                localStorage.removeItem(storageKeyToClean);
                lastRawLocalStorageByKey.delete(storageKeyToClean);
            } catch (_) {}
        }
    });
}

export async function hydrateGuestImportBackup() {
    if (!isIndexedDbAvailable()) {
        const { raw, items } = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
        guestImportBackupCache = items;
        lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, raw);
        guestBackupHydrated = true;
        return items;
    }

    if (guestBackupHydrated) {
        const legacy = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
        if (legacy.exists && legacy.items.length > 0) {
            const bySource = new Map((guestImportBackupCache || []).map((row) => [String(row?.sourceId), row]));
            legacy.items.forEach((row) => {
                if (row?.sourceId != null) bySource.set(String(row.sourceId), row);
            });
            const merged = [...bySource.values()];
            writeGuestImportBackupSync(merged);
            await guestBackupWriteQueue;
        }
        return guestImportBackupCache || [];
    }

    if (guestBackupHydratingPromise) return guestBackupHydratingPromise;

    guestBackupHydratingPromise = (async () => {
        const versionAtStart = guestBackupWriteVersion;
        const db = await openLocalDatabase();
        if (!db) {
            const { raw, items } = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
            guestImportBackupCache = items;
            lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, raw);
            guestBackupHydrated = true;
            return items;
        }

        try {
            const tx = db.transaction([STORE_GUEST_IMPORT_BACKUPS], 'readonly');
            const rows = await idbRequestToPromise(tx.objectStore(STORE_GUEST_IMPORT_BACKUPS).getAll());
            const bySource = new Map();
            (Array.isArray(rows) ? rows : []).forEach((row) => {
                if (row?.sourceId != null) bySource.set(String(row.sourceId), row);
            });

            const legacy = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
            if (legacy.exists) {
                legacy.items.forEach((row) => {
                    if (row?.sourceId != null) bySource.set(String(row.sourceId), row);
                });
            }

            let resolved = [...bySource.values()];
            if (guestBackupWriteVersion !== versionAtStart && Array.isArray(guestImportBackupCache)) {
                resolved = guestImportBackupCache;
            } else {
                guestImportBackupCache = resolved;
            }

            if (legacy.exists || guestBackupWriteVersion !== versionAtStart) {
                const writeTx = db.transaction([STORE_GUEST_IMPORT_BACKUPS, STORE_META], 'readwrite');
                const store = writeTx.objectStore(STORE_GUEST_IMPORT_BACKUPS);
                store.clear();
                resolved.forEach((row) => {
                    if (row?.sourceId != null) {
                        store.put({ ...row, sourceId: String(row.sourceId) });
                    }
                });
                writeTx.objectStore(STORE_META).put({
                    metaKey: 'guest_backup_migrated',
                    migratedAt: new Date().toISOString(),
                });
                await idbTransactionDone(writeTx);
                try {
                    localStorage.removeItem(GUEST_IMPORT_BACKUP_KEY);
                    lastRawLocalStorageByKey.delete(GUEST_IMPORT_BACKUP_KEY);
                } catch (_) {}
            }

            persistedGuestBackups = new Map(
                resolved
                    .filter((row) => row?.sourceId != null)
                    .map((row) => [String(row.sourceId), { ref: row, json: JSON.stringify(row) }])
            );
            guestBackupHydrated = true;
            return resolved;
        } catch (error) {
            console.warn('[IndexedDB] 게스트 가져오기 백업 적재 실패:', error);
            const { raw, items } = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
            guestImportBackupCache = items;
            lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, raw);
            guestBackupHydrated = true;
            return items;
        } finally {
            guestBackupHydratingPromise = null;
        }
    })();

    return guestBackupHydratingPromise;
}

export async function hydrateDeliveryStorageForOwner(userId) {
    const ownerScope = getOwnerScopeFromUserId(userId);
    const tasks = [hydrateDeliveryEntriesScope(ownerScope), hydrateGuestImportBackup()];
    if (ownerScope !== 'guest') {
        tasks.push(hydrateDeliveryEntriesScope('guest'));
    }
    const [ownerEntries] = await Promise.all(tasks);
    return ownerEntries;
}

// 동기 읽기: 메모리 캐시에서 즉시(O(1)) 반환하며, 아직 적재 전이거나 폴백 모드면 localStorage를 확인합니다.
export function readDeliveryEntriesSyncByScope(ownerScope, fallback = []) {
    const storageKey = getStorageKeyFromOwnerScope(ownerScope);

    if (!isIndexedDbAvailable()) {
        const currentRaw = (() => {
            try { return localStorage.getItem(storageKey); } catch (_) { return null; }
        })();
        if (entriesMemoryCache.has(ownerScope) && lastRawLocalStorageByKey.get(storageKey) === currentRaw) {
            return entriesMemoryCache.get(ownerScope);
        }
        if (currentRaw === null) {
            entriesMemoryCache.delete(ownerScope);
            lastRawLocalStorageByKey.set(storageKey, null);
            return fallback;
        }
        try {
            const parsed = JSON.parse(currentRaw);
            const items = Array.isArray(parsed) ? parsed : fallback;
            entriesMemoryCache.set(ownerScope, items);
            lastRawLocalStorageByKey.set(storageKey, currentRaw);
            return items;
        } catch (_) {
            return fallback;
        }
    }

    // IndexedDB 모드에서 외부/이관 전 localStorage에 데이터가 남아 있으면 병합해 반환합니다.
    const legacy = readRawArrayFromLocalStorage(storageKey);
    const wal = readCrashSafeWal(ownerScope);
    if (entriesMemoryCache.has(ownerScope)) {
        const cached = entriesMemoryCache.get(ownerScope);
        if (!legacy.exists) return cached;
        return mergeEntryLists(cached, legacy.items);
    }

    if (legacy.exists || wal) {
        const base = applyWalToEntries(legacy.items, wal);
        return base;
    }

    return fallback;
}

// 동기 쓰기 + 변경된 카드만 IndexedDB에 반영(Delta Put/Delete)
export function writeDeliveryEntriesSyncByScope(ownerScope, entries) {
    const storageKey = getStorageKeyFromOwnerScope(ownerScope);
    const sorted = Array.isArray(entries) ? [...entries] : [];

    writeVersionByScope.set(ownerScope, (writeVersionByScope.get(ownerScope) || 0) + 1);
    entriesMemoryCache.set(ownerScope, sorted);

    if (!isIndexedDbAvailable()) {
        const serialized = JSON.stringify(sorted);
        localStorage.setItem(storageKey, serialized);
        lastRawLocalStorageByKey.set(storageKey, serialized);
        return sorted;
    }

    hydratedEntryScopes.add(ownerScope);

    const prevPersisted = persistedEntriesByOwner.get(ownerScope) || new Map();
    const toPut = [];
    const nextIds = new Set();

    sorted.forEach((entry) => {
        if (!entry || entry.id == null) return;
        const entryId = String(entry.id);
        nextIds.add(entryId);
        const prevInfo = prevPersisted.get(entryId);
        if (!prevInfo) {
            toPut.push(entry);
        } else if (prevInfo.ref !== entry) {
            const nextJson = JSON.stringify(entry);
            if (prevInfo.json !== nextJson) {
                toPut.push(entry);
            } else {
                // 내용은 같고 객체 참조만 바뀐 경우 참조만 갱신해 다음 비교도 O(1)로 유지합니다.
                prevInfo.ref = entry;
            }
        }
    });

    const toDelete = [];
    prevPersisted.forEach((_info, oldId) => {
        if (!nextIds.has(oldId)) {
            toDelete.push(oldId);
        }
    });

    if (toPut.length === 0 && toDelete.length === 0) {
        return sorted;
    }

    // 앱 강제 종료에 대비해 변경된 소수의 카드만 경량 WAL에 즉시 기록합니다.
    writeCrashSafeWal(ownerScope, toPut, toDelete);

    // 낙관적으로 스냅샷 맵을 갱신하고 IndexedDB에는 변경된 카드만 비동기 기록합니다.
    const nextPersisted = new Map(prevPersisted);
    toDelete.forEach((delId) => nextPersisted.delete(delId));
    toPut.forEach((entry) => {
        nextPersisted.set(String(entry.id), {
            ref: entry,
            json: JSON.stringify(entry),
        });
    });
    persistedEntriesByOwner.set(ownerScope, nextPersisted);

    const expectedWriteVersion = writeVersionByScope.get(ownerScope);

    enqueueScopeWrite(ownerScope, async () => {
        const db = await openLocalDatabase();
        if (!db) {
            // 런타임 중 IndexedDB 열기에 실패한 경우에만 localStorage 전체 저장으로 안전하게 폴백합니다.
            try {
                const latest = entriesMemoryCache.get(ownerScope) || sorted;
                const serialized = JSON.stringify(latest);
                localStorage.setItem(storageKey, serialized);
                lastRawLocalStorageByKey.set(storageKey, serialized);
            } catch (fallbackErr) {
                console.error('[IndexedDB] 폴백 localStorage 저장 실패:', fallbackErr);
            }
            return;
        }

        const tx = db.transaction([STORE_DELIVERY_ENTRIES], 'readwrite');
        const store = tx.objectStore(STORE_DELIVERY_ENTRIES);

        toDelete.forEach((delId) => {
            store.delete(`${ownerScope}::${delId}`);
        });

        toPut.forEach((entry) => {
            const entryId = String(entry.id);
            store.put({
                recordKey: `${ownerScope}::${entryId}`,
                ownerScope,
                entryId,
                date: String(entry.date || ''),
                entry,
            });
        });

        await idbTransactionDone(tx);

        // 후속 쓰기가 추가로 일어나지 않았을 때만 WAL과 레거시 키를 정리합니다.
        if (writeVersionByScope.get(ownerScope) === expectedWriteVersion) {
            clearCrashSafeWal(ownerScope);
            try {
                if (localStorage.getItem(storageKey) !== null) {
                    localStorage.removeItem(storageKey);
                    lastRawLocalStorageByKey.delete(storageKey);
                }
            } catch (_) {}
        }
    }).catch((error) => {
        console.error(`[IndexedDB] ${ownerScope} 카드 증분 저장 실패:`, error);
    });

    return sorted;
}

export function clearDeliveryEntriesSyncByScope(ownerScope) {
    const storageKey = getStorageKeyFromOwnerScope(ownerScope);
    writeVersionByScope.set(ownerScope, (writeVersionByScope.get(ownerScope) || 0) + 1);
    entriesMemoryCache.set(ownerScope, []);
    persistedEntriesByOwner.set(ownerScope, new Map());
    clearCrashSafeWal(ownerScope);

    try {
        localStorage.removeItem(storageKey);
        lastRawLocalStorageByKey.delete(storageKey);
    } catch (_) {}

    if (!isIndexedDbAvailable()) return;

    hydratedEntryScopes.add(ownerScope);

    enqueueScopeWrite(ownerScope, async () => {
        const db = await openLocalDatabase();
        if (!db) return;
        const readTx = db.transaction([STORE_DELIVERY_ENTRIES], 'readonly');
        const keys = await idbRequestToPromise(
            readTx.objectStore(STORE_DELIVERY_ENTRIES).index('by_owner').getAllKeys(IDBKeyRange.only(ownerScope))
        );
        if (!Array.isArray(keys) || keys.length === 0) return;
        const tx = db.transaction([STORE_DELIVERY_ENTRIES], 'readwrite');
        const store = tx.objectStore(STORE_DELIVERY_ENTRIES);
        keys.forEach((key) => store.delete(key));
        await idbTransactionDone(tx);
    }).catch((error) => {
        console.error(`[IndexedDB] ${ownerScope} 장부 삭제 실패:`, error);
    });
}

export function readGuestImportBackupSync(fallback = []) {
    if (!isIndexedDbAvailable()) {
        const currentRaw = (() => {
            try { return localStorage.getItem(GUEST_IMPORT_BACKUP_KEY); } catch (_) { return null; }
        })();
        if (guestImportBackupCache !== null && lastRawLocalStorageByKey.get(GUEST_IMPORT_BACKUP_KEY) === currentRaw) {
            return guestImportBackupCache;
        }
        if (currentRaw === null) {
            guestImportBackupCache = null;
            lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, null);
            return fallback;
        }
        try {
            const parsed = JSON.parse(currentRaw);
            const items = Array.isArray(parsed) ? parsed : fallback;
            guestImportBackupCache = items;
            lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, currentRaw);
            return items;
        } catch (_) {
            return fallback;
        }
    }

    const legacy = readRawArrayFromLocalStorage(GUEST_IMPORT_BACKUP_KEY);
    if (Array.isArray(guestImportBackupCache)) {
        if (!legacy.exists) return guestImportBackupCache;
        const bySource = new Map(guestImportBackupCache.map((r) => [String(r?.sourceId), r]));
        legacy.items.forEach((r) => {
            if (r?.sourceId != null && !bySource.has(String(r.sourceId))) {
                bySource.set(String(r.sourceId), r);
            }
        });
        return [...bySource.values()];
    }
    if (legacy.exists) return legacy.items;
    return fallback;
}

export function writeGuestImportBackupSync(rows) {
    const safeRows = Array.isArray(rows) ? rows : [];
    guestBackupWriteVersion += 1;
    guestImportBackupCache = safeRows;

    if (!isIndexedDbAvailable()) {
        const serialized = JSON.stringify(safeRows);
        localStorage.setItem(GUEST_IMPORT_BACKUP_KEY, serialized);
        lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, serialized);
        return safeRows;
    }

    guestBackupHydrated = true;
    const toPut = [];
    const nextIds = new Set();

    safeRows.forEach((row) => {
        if (!row || row.sourceId == null) return;
        const id = String(row.sourceId);
        nextIds.add(id);
        const prev = persistedGuestBackups.get(id);
        const json = JSON.stringify(row);
        if (!prev || prev.json !== json) {
            toPut.push({ ...row, sourceId: id });
        }
    });

    const toDelete = [];
    persistedGuestBackups.forEach((_val, oldId) => {
        if (!nextIds.has(oldId)) toDelete.push(oldId);
    });

    const nextPersisted = new Map(persistedGuestBackups);
    toDelete.forEach((id) => nextPersisted.delete(id));
    toPut.forEach((row) => nextPersisted.set(String(row.sourceId), { ref: row, json: JSON.stringify(row) }));
    persistedGuestBackups = nextPersisted;

    guestBackupWriteQueue = guestBackupWriteQueue.catch(() => {}).then(async () => {
        const db = await openLocalDatabase();
        if (!db) {
            const serialized = JSON.stringify(safeRows);
            localStorage.setItem(GUEST_IMPORT_BACKUP_KEY, serialized);
            lastRawLocalStorageByKey.set(GUEST_IMPORT_BACKUP_KEY, serialized);
            return;
        }
        const tx = db.transaction([STORE_GUEST_IMPORT_BACKUPS], 'readwrite');
        const store = tx.objectStore(STORE_GUEST_IMPORT_BACKUPS);
        toDelete.forEach((id) => store.delete(id));
        toPut.forEach((row) => store.put(row));
        await idbTransactionDone(tx);
        try {
            if (localStorage.getItem(GUEST_IMPORT_BACKUP_KEY) !== null) {
                localStorage.removeItem(GUEST_IMPORT_BACKUP_KEY);
                lastRawLocalStorageByKey.delete(GUEST_IMPORT_BACKUP_KEY);
            }
        } catch (_) {}
    }).catch((error) => {
        console.error('[IndexedDB] 게스트 가져오기 백업 저장 실패:', error);
    });

    return safeRows;
}

// 일상점검 전용 저수준 IndexedDB 헬퍼 (동일 계정의 저장·삭제·조회가 경합하지 않도록 순차 큐로 직렬화)
export async function loadOwnerDailyInspectionFromIdb(ownerKey) {
    return enqueueScopeWrite(`inspection:${ownerKey}`, async () => {
        const db = await openLocalDatabase();
        if (!db) return null;

        const tx = db.transaction([STORE_DAILY_INSPECTION_RECORDS, STORE_DAILY_INSPECTION_SIGNATURES], 'readonly');
        const recReq = tx.objectStore(STORE_DAILY_INSPECTION_RECORDS).index('by_owner').getAll(IDBKeyRange.only(ownerKey));
        const sigReq = tx.objectStore(STORE_DAILY_INSPECTION_SIGNATURES).index('by_owner').getAll(IDBKeyRange.only(ownerKey));
        const [recordRows, sigRows] = await Promise.all([
            idbRequestToPromise(recReq),
            idbRequestToPromise(sigReq),
        ]);

        return {
            records: Array.isArray(recordRows) ? recordRows : [],
            signatures: Array.isArray(sigRows) ? sigRows : [],
        };
    });
}

export async function saveDailyInspectionCardsToIdb(ownerKey, recordCards = [], signatureCards = []) {
    return enqueueScopeWrite(`inspection:${ownerKey}`, async () => {
        const db = await openLocalDatabase();
        if (!db) return false;

        const tx = db.transaction([STORE_DAILY_INSPECTION_RECORDS, STORE_DAILY_INSPECTION_SIGNATURES, STORE_META], 'readwrite');
        const recordStore = tx.objectStore(STORE_DAILY_INSPECTION_RECORDS);
        const sigStore = tx.objectStore(STORE_DAILY_INSPECTION_SIGNATURES);

        signatureCards.forEach(({ refKey, dataUrl }) => {
            if (!refKey || !dataUrl) return;
            sigStore.put({
                signatureKey: `${ownerKey}::${refKey}`,
                ownerKey,
                refKey,
                dataUrl,
            });
        });

        recordCards.forEach(({ date, record }) => {
            if (!date || !record) return;
            recordStore.put({
                recordKey: `${ownerKey}::${date}`,
                ownerKey,
                date,
                record,
            });
        });

        tx.objectStore(STORE_META).put({
            metaKey: `inspection_migrated:${ownerKey}`,
            migratedAt: new Date().toISOString(),
        });

        await idbTransactionDone(tx);
        return true;
    });
}

export async function deleteDailyInspectionSignatureCardFromIdb(ownerKey, refKey) {
    return enqueueScopeWrite(`inspection:${ownerKey}`, async () => {
        const db = await openLocalDatabase();
        if (!db) return false;
        const tx = db.transaction([STORE_DAILY_INSPECTION_SIGNATURES], 'readwrite');
        tx.objectStore(STORE_DAILY_INSPECTION_SIGNATURES).delete(`${ownerKey}::${refKey}`);
        await idbTransactionDone(tx);
        return true;
    });
}

export async function clearOwnerDailyInspectionFromIdb(ownerKey) {
    return enqueueScopeWrite(`inspection:${ownerKey}`, async () => {
        const db = await openLocalDatabase();
        if (!db) return false;

        const readTx = db.transaction([STORE_DAILY_INSPECTION_RECORDS, STORE_DAILY_INSPECTION_SIGNATURES], 'readonly');
        const recKeysReq = readTx.objectStore(STORE_DAILY_INSPECTION_RECORDS).index('by_owner').getAllKeys(IDBKeyRange.only(ownerKey));
        const sigKeysReq = readTx.objectStore(STORE_DAILY_INSPECTION_SIGNATURES).index('by_owner').getAllKeys(IDBKeyRange.only(ownerKey));
        const [recKeys, sigKeys] = await Promise.all([
            idbRequestToPromise(recKeysReq),
            idbRequestToPromise(sigKeysReq),
        ]);

        const tx = db.transaction([STORE_DAILY_INSPECTION_RECORDS, STORE_DAILY_INSPECTION_SIGNATURES, STORE_META], 'readwrite');
        const recStore = tx.objectStore(STORE_DAILY_INSPECTION_RECORDS);
        const sigStore = tx.objectStore(STORE_DAILY_INSPECTION_SIGNATURES);

        (Array.isArray(recKeys) ? recKeys : []).forEach((k) => recStore.delete(k));
        (Array.isArray(sigKeys) ? sigKeys : []).forEach((k) => sigStore.delete(k));
        tx.objectStore(STORE_META).delete(`inspection_migrated:${ownerKey}`);

        await idbTransactionDone(tx);
        return true;
    });
}

// 테스트 격리를 위한 대기열 플러시 및 내부 캐시 초기화 헬퍼
export async function flushPendingIndexedDbWrites() {
    const queues = [...writeQueueByScope.values(), guestBackupWriteQueue];
    await Promise.all(queues.map((q) => q.catch(() => {})));
}

export async function resetIndexedDbMemoryStateForTests() {
    await flushPendingIndexedDbWrites();
    if (dbPromise) {
        try {
            const db = await dbPromise;
            if (db && typeof db.close === 'function') db.close();
        } catch (_) {}
    }
    dbPromise = null;
    idbDisabled = false;
    entriesMemoryCache.clear();
    persistedEntriesByOwner.clear();
    hydratedEntryScopes.clear();
    hydratingScopePromises.clear();
    writeVersionByScope.clear();
    writeQueueByScope.clear();
    guestImportBackupCache = null;
    persistedGuestBackups.clear();
    guestBackupHydrated = false;
    guestBackupHydratingPromise = null;
    guestBackupWriteVersion = 0;
    guestBackupWriteQueue = Promise.resolve();
    lastRawLocalStorageByKey.clear();
}
