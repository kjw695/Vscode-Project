import {
    getDeliveryEntriesStorageKey,
    hydrateDeliveryStorageForOwner,
    readJsonStorage,
    removeDeliveryEntriesForOwner,
    writeJsonStorage,
} from './accountDataStorage';
import {
    flushPendingIndexedDbWrites,
    resetIndexedDbMemoryStateForTests,
    STORE_DELIVERY_ENTRIES,
} from './indexedDbStorage';
import {
    clearDailyInspectionLocalRecords,
    hydrateDailyInspectionStorage,
    listDailyInspectionRecords,
    markDailyInspectionLegacyMigrationComplete,
    isDailyInspectionLegacyMigrationComplete,
    readDailyInspectionRecord,
    readSavedDriverSignature,
    resetDailyInspectionMemoryCacheForTests,
    saveDailyInspectionRecord,
    saveSavedDriverSignature,
} from '../services/dailyInspectionService';

// Jest(jsdom) 환경에서 실제 브라우저 IndexedDB 트랜잭션·인덱스·호출 횟수를 정밀 검증하기 위한 경량 스펙 구현체
function createMockIndexedDbEnvironment() {
    const databases = new Map();
    const counters = {
        putByStore: new Map(),
        deleteByStore: new Map(),
    };

    const bump = (map, storeName) => {
        map.set(storeName, (map.get(storeName) || 0) + 1);
    };

    class MockIDBKeyRange {
        constructor(onlyValue) {
            this.onlyValue = onlyValue;
        }
        static only(value) {
            return new MockIDBKeyRange(value);
        }
        matches(val) {
            return val === this.onlyValue;
        }
    }

    const makeAsyncRequest = (executor, tx = null) => {
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        if (tx) tx._pending += 1;
        Promise.resolve().then(() => {
            try {
                req.result = executor();
                if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
            } catch (err) {
                req.error = err;
                if (typeof req.onerror === 'function') req.onerror({ target: req });
                if (tx && typeof tx.onerror === 'function') tx.onerror({ target: tx });
            } finally {
                if (tx) {
                    tx._pending -= 1;
                    tx._checkComplete();
                }
            }
        });
        return req;
    };

    const createDatabase = (name, version) => {
        const stores = new Map();
        const db = {
            name,
            version,
            onversionchange: null,
            objectStoreNames: {
                contains: (storeName) => stores.has(storeName),
            },
            createObjectStore: (storeName, options = {}) => {
                const storeMeta = {
                    name: storeName,
                    keyPath: options.keyPath || 'id',
                    records: new Map(),
                    indexes: new Map(),
                };
                stores.set(storeName, storeMeta);
                return {
                    createIndex: (indexName, keyPath) => {
                        storeMeta.indexes.set(indexName, { name: indexName, keyPath });
                    },
                };
            },
            transaction: (storeNames) => {
                const names = Array.isArray(storeNames) ? storeNames : [storeNames];
                const tx = {
                    error: null,
                    oncomplete: null,
                    onerror: null,
                    onabort: null,
                    _pending: 0,
                    _completed: false,
                    _checkComplete() {
                        if (!this._completed && this._pending === 0) {
                            this._completed = true;
                            Promise.resolve().then(() => {
                                if (typeof this.oncomplete === 'function') {
                                    this.oncomplete({ target: this });
                                }
                            });
                        }
                    },
                    objectStore: (storeName) => {
                        if (!names.includes(storeName) || !stores.has(storeName)) {
                            throw new Error(`ObjectStore not found in transaction: ${storeName}`);
                        }
                        const meta = stores.get(storeName);
                        return {
                            put: (value) =>
                                makeAsyncRequest(() => {
                                    bump(counters.putByStore, storeName);
                                    const key = value[meta.keyPath];
                                    meta.records.set(key, JSON.parse(JSON.stringify(value)));
                                    return key;
                                }, tx),
                            delete: (key) =>
                                makeAsyncRequest(() => {
                                    bump(counters.deleteByStore, storeName);
                                    meta.records.delete(key);
                                }, tx),
                            clear: () =>
                                makeAsyncRequest(() => {
                                    meta.records.clear();
                                }, tx),
                            getAll: () =>
                                makeAsyncRequest(
                                    () => [...meta.records.values()].map((v) => JSON.parse(JSON.stringify(v))),
                                    tx
                                ),
                            index: (indexName) => {
                                const idxMeta = meta.indexes.get(indexName);
                                if (!idxMeta) throw new Error(`Index not found: ${indexName}`);
                                return {
                                    getAll: (range) =>
                                        makeAsyncRequest(() => {
                                            const out = [];
                                            meta.records.forEach((val) => {
                                                if (!range || range.matches(val[idxMeta.keyPath])) {
                                                    out.push(JSON.parse(JSON.stringify(val)));
                                                }
                                            });
                                            return out;
                                        }, tx),
                                    getAllKeys: (range) =>
                                        makeAsyncRequest(() => {
                                            const out = [];
                                            meta.records.forEach((val, primaryKey) => {
                                                if (!range || range.matches(val[idxMeta.keyPath])) {
                                                    out.push(primaryKey);
                                                }
                                            });
                                            return out;
                                        }, tx),
                                };
                            },
                        };
                    },
                };
                // 아무 요청도 실행하지 않은 빈 트랜잭션도 다음 마이크로태스크에 정상 종료되도록 보장합니다.
                Promise.resolve().then(() => tx._checkComplete());
                return tx;
            },
            close: () => {},
            _stores: stores,
        };
        return db;
    };

    const indexedDB = {
        open: (name, version = 1) => {
            const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
            Promise.resolve().then(() => {
                let db = databases.get(name);
                const isUpgrade = !db || db.version < version;
                if (!db) {
                    db = createDatabase(name, version);
                    databases.set(name, db);
                } else {
                    db.version = version;
                }
                req.result = db;
                if (isUpgrade && typeof req.onupgradeneeded === 'function') {
                    req.onupgradeneeded({ target: req });
                }
                if (typeof req.onsuccess === 'function') {
                    req.onsuccess({ target: req });
                }
            });
            return req;
        },
    };

    return {
        indexedDB,
        IDBKeyRange: MockIDBKeyRange,
        counters,
        resetCounters: () => {
            counters.putByStore.clear();
            counters.deleteByStore.clear();
        },
        getRawDatabase: (name) => databases.get(name),
    };
}

describe('IndexedDB 카드 캐비닛 저장 엔진 및 무손실 자동 이관', () => {
    let originalIndexedDB;
    let originalIDBKeyRange;
    let mockEnv;

    beforeEach(async () => {
        originalIndexedDB = global.indexedDB;
        originalIDBKeyRange = global.IDBKeyRange;
        localStorage.clear();
        mockEnv = createMockIndexedDbEnvironment();
        global.indexedDB = mockEnv.indexedDB;
        global.IDBKeyRange = mockEnv.IDBKeyRange;
        await resetIndexedDbMemoryStateForTests();
        resetDailyInspectionMemoryCacheForTests();
    });

    afterEach(async () => {
        await resetIndexedDbMemoryStateForTests();
        resetDailyInspectionMemoryCacheForTests();
        localStorage.clear();
        global.indexedDB = originalIndexedDB;
        global.IDBKeyRange = originalIDBKeyRange;
    });

    test('기존 localStorage에 있던 대량 장부를 IndexedDB로 무손실 자동 이관하고 대용량 localStorage 키를 정리한다', async () => {
        const userId = 'driver-migration-test';
        const storageKey = getDeliveryEntriesStorageKey(userId);
        const legacyEntries = Array.from({ length: 1500 }, (_, idx) => ({
            id: idx === 0 ? 's1_pending' : 10000 + idx,
            ownerId: userId,
            date: `2026-${String((idx % 12) + 1).padStart(2, '0')}-${String((idx % 28) + 1).padStart(2, '0')}`,
            type: 'income',
            unitPrice: 850,
            round: 1,
            isSynced: idx !== 0,
        }));

        // 업데이트 이전 앱 상태(localStorage 대용량 문자열)를 시뮬레이션합니다.
        localStorage.setItem(storageKey, JSON.stringify(legacyEntries));

        const hydrated = await hydrateDeliveryStorageForOwner(userId);
        await flushPendingIndexedDbWrites();

        expect(hydrated).toHaveLength(1500);
        expect(hydrated.some((e) => e.id === 's1_pending' && e.isSynced === false)).toBe(true);
        // IndexedDB로 안전하게 옮겨진 뒤 대용량 localStorage 두루마리는 제거됩니다.
        expect(localStorage.getItem(storageKey)).toBeNull();

        // 앱 재실행(메모리 캐시 초기화) 후에도 IndexedDB만으로 1,500건 전체가 그대로 복원되어야 합니다.
        await resetIndexedDbMemoryStateForTests();
        const reloaded = await hydrateDeliveryStorageForOwner(userId);
        expect(reloaded).toHaveLength(1500);
        expect(readJsonStorage(storageKey, [])).toHaveLength(1500);
    });

    test('1,500건이 저장된 상태에서 새 배송 1건을 추가하거나 삭제할 때 변경된 카드 1장만 IndexedDB에 반영한다', async () => {
        const userId = 'driver-delta-test';
        const storageKey = getDeliveryEntriesStorageKey(userId);
        const initialEntries = Array.from({ length: 1500 }, (_, idx) => ({
            id: 20000 + idx,
            ownerId: userId,
            date: '2026-11-15',
            type: 'income',
            unitPrice: 900,
            round: 1,
            isSynced: true,
        }));

        localStorage.setItem(storageKey, JSON.stringify(initialEntries));
        await hydrateDeliveryStorageForOwner(userId);
        await flushPendingIndexedDbWrites();

        // 초기 이관 이후 카운터를 0으로 초기화해 순수 증분(Delta) 호출만 측정합니다.
        mockEnv.resetCounters();

        const current = readJsonStorage(storageKey, []);
        const newCard = {
            id: 's_today_new',
            ownerId: userId,
            date: '2026-12-10',
            type: 'income',
            unitPrice: 950,
            round: 2,
            isSynced: false,
        };

        // 1건 추가
        writeJsonStorage(storageKey, [newCard, ...current]);
        await flushPendingIndexedDbWrites();

        expect(mockEnv.counters.putByStore.get(STORE_DELIVERY_ENTRIES)).toBe(1);
        expect(mockEnv.counters.deleteByStore.get(STORE_DELIVERY_ENTRIES) || 0).toBe(0);
        expect(readJsonStorage(storageKey, [])).toHaveLength(1501);

        // 1건 삭제
        mockEnv.resetCounters();
        const afterAdd = readJsonStorage(storageKey, []);
        writeJsonStorage(
            storageKey,
            afterAdd.filter((item) => item.id !== 's_today_new')
        );
        await flushPendingIndexedDbWrites();

        expect(mockEnv.counters.putByStore.get(STORE_DELIVERY_ENTRIES) || 0).toBe(0);
        expect(mockEnv.counters.deleteByStore.get(STORE_DELIVERY_ENTRIES)).toBe(1);
        expect(readJsonStorage(storageKey, [])).toHaveLength(1500);
    });

    test('계정별 데이터 격리를 유지하고 특정 계정 데이터 삭제 시 다른 계정과 게스트 카드는 보존한다', async () => {
        const keyA = getDeliveryEntriesStorageKey('user-a');
        const keyB = getDeliveryEntriesStorageKey('user-b');
        const keyGuest = getDeliveryEntriesStorageKey(null);

        writeJsonStorage(keyA, [{ id: 'a-1', ownerId: 'user-a', date: '2026-12-01', type: 'income' }]);
        writeJsonStorage(keyB, [{ id: 'b-1', ownerId: 'user-b', date: '2026-12-02', type: 'income' }]);
        writeJsonStorage(keyGuest, [{ id: 'g-1', ownerId: null, date: '2026-12-03', type: 'income' }]);
        await flushPendingIndexedDbWrites();

        removeDeliveryEntriesForOwner('user-a');
        await flushPendingIndexedDbWrites();

        await resetIndexedDbMemoryStateForTests();
        await hydrateDeliveryStorageForOwner('user-a');
        await hydrateDeliveryStorageForOwner('user-b');

        expect(readJsonStorage(keyA, [])).toEqual([]);
        expect(readJsonStorage(keyB, []).map((e) => e.id)).toEqual(['b-1']);
        expect(readJsonStorage(keyGuest, []).map((e) => e.id)).toEqual(['g-1']);
    });

    test('일상점검 기록과 전자서명 이미지를 IndexedDB로 자동 이관하고 localStorage 서명 용량을 비운다', async () => {
        const userId = 'inspection-idb-user';
        const prefix = `dailyInspection:v2:user:${userId}:`;
        const signaturePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

        const legacyRecord = {
            id: 'legacy-rec-1',
            date: '2026-12-09',
            inspectionDate: '2026-12-09',
            answers: { cleanliness: 'good' },
            transportCompanyName: '한진물류',
            driverName: '김기사',
            vehicleNumber: '80아1234',
            driverSignature: signaturePng,
            completedAt: '2026-12-09T06:30:00.000Z',
            revision: 1,
        };

        localStorage.setItem(`${prefix}history`, JSON.stringify([legacyRecord]));
        localStorage.setItem(`${prefix}2026-12-09`, JSON.stringify(legacyRecord));
        localStorage.setItem(`${prefix}saved-driver-signature`, signaturePng);
        markDailyInspectionLegacyMigrationComplete(userId);

        await hydrateDailyInspectionStorage(userId);

        // 대용량 이력·날짜별 중복 본문·Base64 서명 키는 localStorage에서 모두 제거되어야 합니다.
        expect(localStorage.getItem(`${prefix}history`)).toBeNull();
        expect(localStorage.getItem(`${prefix}2026-12-09`)).toBeNull();
        expect(localStorage.getItem(`${prefix}saved-driver-signature`)).toBeNull();
        // 가벼운 상태 플래그는 그대로 유지됩니다.
        expect(isDailyInspectionLegacyMigrationComplete(userId)).toBe(true);

        // 새 날짜 점검 기록 1건 추가
        await saveDailyInspectionRecord(userId, '2026-12-10', {
            answers: { cleanliness: 'good' },
            transportCompanyName: '한진물류',
            driverName: '김기사',
            vehicleNumber: '80아1234',
            driverSignature: signaturePng,
            completed: true,
        });
        saveSavedDriverSignature(userId, signaturePng);

        // 앱 재실행 시뮬레이션 후에도 2건의 점검표와 서명 원문이 IndexedDB에서 온전히 복원되어야 합니다.
        resetDailyInspectionMemoryCacheForTests();
        await hydrateDailyInspectionStorage(userId);

        expect(listDailyInspectionRecords(userId, 2026, 12)).toHaveLength(2);
        expect(readDailyInspectionRecord(userId, '2026-12-09')?.driverSignature).toBe(signaturePng);
        expect(readDailyInspectionRecord(userId, '2026-12-10')?.driverSignature).toBe(signaturePng);
        expect(readSavedDriverSignature(userId)).toBe(signaturePng);

        // 계정 점검 기록 전체 삭제 시 IndexedDB에서도 깨끗이 제거되어야 합니다.
        clearDailyInspectionLocalRecords(userId);
        await flushPendingIndexedDbWrites();
        resetDailyInspectionMemoryCacheForTests();
        await hydrateDailyInspectionStorage(userId);
        expect(listDailyInspectionRecords(userId, 2026, 12)).toHaveLength(0);
    });

    test('비로그인(게스트) 일상점검 기록도 IndexedDB에 보존되며 게스트 기록 삭제 시 로그인 계정은 건드리지 않는다', async () => {
        const signaturePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

        await saveDailyInspectionRecord(null, '2026-12-11', {
            answers: { cleanliness: 'good' },
            transportCompanyName: '게스트운송',
            driverName: '비로그인기사',
            vehicleNumber: '90바9999',
            driverSignature: signaturePng,
            completed: true,
        });
        await saveDailyInspectionRecord('member-keep', '2026-12-11', {
            answers: { cleanliness: 'good' },
            transportCompanyName: '회원운송',
            driverName: '회원기사',
            vehicleNumber: '88아8888',
            driverSignature: signaturePng,
            completed: true,
        });

        // 앱 재실행 후 게스트 오늘 점검 기록 조회(홈 화면 배지 시나리오)
        resetDailyInspectionMemoryCacheForTests();
        await hydrateDailyInspectionStorage(undefined);
        expect(readDailyInspectionRecord(undefined, '2026-12-11')?.driverName).toBe('비로그인기사');

        // 게스트 본인 기록 삭제 후 새로고침 시나리오
        clearDailyInspectionLocalRecords('guest');
        await flushPendingIndexedDbWrites();
        resetDailyInspectionMemoryCacheForTests();
        await hydrateDailyInspectionStorage(undefined);
        await hydrateDailyInspectionStorage('member-keep');

        expect(readDailyInspectionRecord(undefined, '2026-12-11')).toBeNull();
        expect(readDailyInspectionRecord('member-keep', '2026-12-11')?.driverName).toBe('회원기사');
    });

    test('저장 직후 앱이 강제 종료되어 IndexedDB 트랜잭션 전에 꺼졌더라도 경량 WAL로 다음 실행 시 복구한다', async () => {
        const userId = 'wal-crash-recovery-user';
        const storageKey = getDeliveryEntriesStorageKey(userId);

        // 비동기 IndexedDB 완료 전에 강제 종료된 경량 WAL 상태를 시뮬레이션합니다.
        localStorage.setItem(
            `deliveryIdbWal:v1:user:${userId}`,
            JSON.stringify({
                put: [{
                    id: 's_crash_saved',
                    ownerId: userId,
                    date: '2026-12-11',
                    type: 'income',
                    unitPrice: 1000,
                    round: 1,
                    isSynced: false,
                }],
                del: [],
            })
        );

        const recovered = await hydrateDeliveryStorageForOwner(userId);
        await flushPendingIndexedDbWrites();

        expect(recovered.map((e) => e.id)).toEqual(['s_crash_saved']);
        expect(localStorage.getItem(`deliveryIdbWal:v1:user:${userId}`)).toBeNull();

        // 이후 재실행에서도 IndexedDB 본체에 영구 보존되어 있어야 합니다.
        await resetIndexedDbMemoryStateForTests();
        const reloaded = await hydrateDeliveryStorageForOwner(userId);
        expect(reloaded.map((e) => e.id)).toEqual(['s_crash_saved']);
        expect(readJsonStorage(storageKey, []).map((e) => e.id)).toEqual(['s_crash_saved']);
    });
});
