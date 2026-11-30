import { supabase } from '../lib/supabaseClient';
import {
    getDeliveryEntriesStorageKey,
    getAppSettingsStorageKey,
    getMigrationStateStorageKey,
    readJsonStorage,
    writeJsonStorage,
} from './accountDataStorage';
import { GUEST_ENTRIES_STORAGE_KEY, GUEST_ENTRIES_IMPORT_BACKUP_KEY } from './guestLedgerImport';
import {
    migrateLocalDataToServer,
    prepareLegacyDataForGuest,
    reserveUnclassifiedLegacyDataForAccount,
    getUnclassifiedLegacyData,
    getUnclassifiedLegacySettings,
    importUnclassifiedLegacyDataToAccount,
    keepUnclassifiedLegacyDataOnDevice,
    getDeviceArchivedLegacyData,
    getDeviceArchivedLegacySettings,
    cleanupAccountLegacyData,
} from './migration';

jest.mock('../lib/supabaseClient', () => ({
    supabase: {
        from: jest.fn(),
    },
}));

const LEGACY_ENTRIES_KEY = 'deliveryEntries';
const LEGACY_SETTINGS_KEY = 'appSettings';
const UNCLASSIFIED_KEY = 'legacy_unclassified:v2';

const makeEntry = (overrides = {}) => ({
    id: 's-legacy-1',
    date: '2026-11-10',
    type: 'income',
    unitPrice: 1200,
    round: 1,
    memo: null,
    customItems: [{ key: 'deliveryCount', value: 1 }],
    timestamp: '2026-11-10T10:00:00.000Z',
    ...overrides,
});

const makeServerRow = (entry, overrides = {}) => ({
    id: entry.id,
    date: entry.date,
    type: entry.type,
    unit_price: entry.unitPrice,
    round: entry.round,
    memo: entry.memo,
    custom_items: entry.customItems,
    ...overrides,
});

function mockServerRows(rows = [], error = null) {
    const eq = jest.fn().mockResolvedValue({ data: rows, error });
    const select = jest.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ select });
    return { select, eq };
}

function setLegacyData(entries, settings = null) {
    localStorage.setItem(LEGACY_ENTRIES_KEY, JSON.stringify(entries));
    if (settings) localStorage.setItem(LEGACY_SETTINGS_KEY, JSON.stringify(settings));
}

function setPendingReview(userId, entries, hasSettings = false) {
    writeJsonStorage(UNCLASSIFIED_KEY, {
        reviewUserId: userId,
        status: 'pending',
        createdAt: '2026-11-01T00:00:00.000Z',
        entries,
        hasSettings,
    });
}

describe('account-scoped local storage', () => {
    test('uses a different local storage key for every account and for guest data', () => {
        expect(getDeliveryEntriesStorageKey('account-a')).not.toBe(getDeliveryEntriesStorageKey('account-b'));
        expect(getDeliveryEntriesStorageKey(null)).not.toBe(getDeliveryEntriesStorageKey('account-a'));
        expect(getAppSettingsStorageKey('account-a')).not.toBe(getAppSettingsStorageKey('account-b'));
        expect(getMigrationStateStorageKey('account-a')).not.toBe(getMigrationStateStorageKey('account-b'));
    });
});

describe('legacy data classification and account isolation', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
    });

    test('places only an exact server-record match in the matching account cache', async () => {
        const ownedEntry = makeEntry();
        const unrelatedEntry = makeEntry({
            id: 's-legacy-2',
            date: '2026-11-11',
            unitPrice: 2400,
        });
        setLegacyData([ownedEntry, unrelatedEntry]);
        const query = mockServerRows([makeServerRow(ownedEntry)]);

        const result = await migrateLocalDataToServer('account-a');

        expect(result.success).toBe(true);
        expect(result.confirmedCount).toBe(1);
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])).toEqual([
            expect.objectContaining({ id: ownedEntry.id, ownerId: 'account-a', isSynced: true }),
        ]);
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-b'), [])).toEqual([]);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            reviewUserId: 'device',
            status: 'pending',
            entries: [unrelatedEntry],
        }));
        expect(supabase.from).toHaveBeenCalledWith('entries');
        expect(query.eq).toHaveBeenCalledWith('user_id', 'account-a');
    });

    test('does not treat a reused server ID as ownership when record contents differ', async () => {
        const legacyEntry = makeEntry();
        setLegacyData([legacyEntry]);
        mockServerRows([makeServerRow(legacyEntry, { unit_price: 9999 })]);

        await migrateLocalDataToServer('account-a');

        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])).toEqual([]);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)?.entries).toEqual([legacyEntry]);
    });

    test('matches a restored day-off row by account and date when its local ID or fields differ', async () => {
        const localDayOff = makeEntry({
            id: 'restored-day-off-local',
            date: '2026-11-25',
            type: 'income',
            unitPrice: 0,
            round: 0,
            memo: null,
            customItems: [{ key: 'dayOff', name: '휴무', type: 'income', count: 1, amount: 0, unitPrice: 0 }],
            timestamp: '2026-11-25T01:00:00.000Z',
        });
        setLegacyData([localDayOff]);
        mockServerRows([{
            id: 'server-day-off-25',
            date: '2026-11-25',
            type: 'income',
            unit_price: 0,
            round: 0,
            memo: '[휴무]',
            custom_items: [{ key: 'dayOff', name: '휴무', type: 'income', count: 1, amount: 0, unitPrice: 0 }],
        }]);

        const result = await migrateLocalDataToServer('account-a');

        expect(result).toEqual(expect.objectContaining({
            success: true,
            confirmedCount: 1,
            unclassifiedCount: 0,
        }));
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])).toEqual([
            expect.objectContaining({
                id: 'server-day-off-25',
                date: '2026-11-25',
                ownerId: 'account-a',
                isSynced: true,
            }),
        ]);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            status: 'classified',
            entries: [],
        }));
    });

    test('does not import an unclassified day-off when the account already has that date', () => {
        const legacyDayOff = makeEntry({
            id: 'legacy-day-off-25',
            date: '2026-11-25',
            type: 'income',
            unitPrice: 0,
            round: 0,
            memo: null,
            customItems: [{ key: 'dayOff', name: '휴무', type: 'income', count: 1, amount: 0, unitPrice: 0 }],
        });
        setPendingReview('account-a', [legacyDayOff]);
        writeJsonStorage(getDeliveryEntriesStorageKey('account-a'), [{
            id: 'server-day-off-25',
            ownerId: 'account-a',
            date: '2026-11-25',
            type: 'income',
            unitPrice: 0,
            round: 0,
            memo: '[휴무]',
            customItems: [{ key: 'dayOff', name: '휴무', type: 'income', count: 1, amount: 0, unitPrice: 0 }],
            isSynced: true,
        }]);

        const result = importUnclassifiedLegacyDataToAccount('account-a');

        expect(result).toEqual(expect.objectContaining({
            imported: 0,
            skipped: 1,
            totalEntries: 1,
        }));
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])).toHaveLength(1);
        expect(supabase.from).not.toHaveBeenCalled();
    });

    test('reserves unclassified guest data for the first prepared account only', async () => {
        const guestEntry = makeEntry();
        setLegacyData([guestEntry]);
        mockServerRows([]);

        await migrateLocalDataToServer('account-a');

        expect(reserveUnclassifiedLegacyDataForAccount('account-a')).toBe(true);
        expect(getUnclassifiedLegacyData('account-a')).toEqual([guestEntry]);

        mockServerRows([]);
        await migrateLocalDataToServer('account-b');

        expect(reserveUnclassifiedLegacyDataForAccount('account-b')).toBe(false);
        expect(getUnclassifiedLegacyData('account-b')).toEqual([]);
        expect(getUnclassifiedLegacyData('account-a')).toEqual([guestEntry]);
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-b'), [])).toEqual([]);
    });

    test('does not reclassify legacy account data as guest data after an account migration', () => {
        const legacyEntry = makeEntry();
        setLegacyData([legacyEntry]);
        writeJsonStorage(getMigrationStateStorageKey('account-a'), {
            prepared: true,
            preparedAt: '2026-11-18T10:00:00.000Z',
        });

        const result = prepareLegacyDataForGuest();

        expect(result).toEqual(expect.objectContaining({
            prepared: true,
            unclassifiedCount: 0,
            alreadyAccountScoped: true,
        }));
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toBeNull();
    });

    test('does not overwrite settings already stored for the destination account', () => {
        const guestEntry = makeEntry();
        setLegacyData([guestEntry], { homeCalendarDesign: 'classic', goalAmount: 5000000 });
        setPendingReview('account-a', [guestEntry], true);
        writeJsonStorage(getAppSettingsStorageKey('account-a'), {
            homeCalendarDesign: 'current',
            goalAmount: 7000000,
        });

        const result = importUnclassifiedLegacyDataToAccount('account-a');

        expect(result).toEqual(expect.objectContaining({ imported: 1, importedSettings: false, skipped: 0, totalEntries: 1 }));
        expect(readJsonStorage(getAppSettingsStorageKey('account-a'), null)).toEqual({
            homeCalendarDesign: 'current',
            goalAmount: 7000000,
        });
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])[0]).toEqual(expect.objectContaining({
            ownerId: 'account-a',
            isSynced: false,
            legacyId: guestEntry.id,
        }));
        expect(supabase.from).not.toHaveBeenCalled();
    });

    test('skips an unclassified source already restored from backup even when its ID changed', () => {
        const sourceEntry = makeEntry();
        const restoredBackupEntry = {
            ...sourceEntry,
            id: 'restored-server-uuid',
            ownerId: 'account-a',
            isSynced: true,
        };
        const separateSameDayEntry = makeEntry({
            id: 'legacy-separate-entry',
            round: 2,
            timestamp: '2026-11-10T10:20:00.000Z',
            customItems: [{ key: 'deliveryCount', value: 2 }],
        });
        const duplicateInsideBucket = {
            ...separateSameDayEntry,
            id: 'legacy-separate-entry-duplicate',
        };

        writeJsonStorage(getDeliveryEntriesStorageKey('account-a'), [restoredBackupEntry]);
        setPendingReview('account-a', [
            sourceEntry,
            separateSameDayEntry,
            duplicateInsideBucket,
        ]);

        const result = importUnclassifiedLegacyDataToAccount('account-a');
        const savedEntries = readJsonStorage(getDeliveryEntriesStorageKey('account-a'), []);

        expect(result).toEqual(expect.objectContaining({
            imported: 1,
            importedSettings: false,
            skipped: 2,
            totalEntries: 3,
        }));
        expect(savedEntries).toHaveLength(2);
        expect(savedEntries[0]).toEqual(expect.objectContaining({
            id: 'restored-server-uuid',
            isSynced: true,
        }));
        expect(savedEntries[1]).toEqual(expect.objectContaining({
            legacyId: 'legacy-separate-entry',
            round: 2,
            isSynced: false,
        }));
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            status: 'imported_locally',
            entries: [sourceEntry, separateSameDayEntry, duplicateInsideBucket],
        }));
        expect(supabase.from).not.toHaveBeenCalled();
    });

    test('imports guest settings only when the destination account has none', () => {
        const guestSettings = { homeCalendarDesign: 'classic', goalAmount: 5000000 };
        setLegacyData([], guestSettings);
        setPendingReview('account-a', [], true);

        const result = importUnclassifiedLegacyDataToAccount('account-a');

        expect(result).toEqual(expect.objectContaining({ imported: 0, importedSettings: true, skipped: 0, totalEntries: 0 }));
        expect(readJsonStorage(getAppSettingsStorageKey('account-a'), null)).toEqual(guestSettings);
        expect(supabase.from).not.toHaveBeenCalled();
    });

    test('keeps unclassified data in a separate device archive without assigning it to an account', () => {
        const guestEntry = makeEntry();
        setPendingReview('account-a', [guestEntry], true);

        expect(keepUnclassifiedLegacyDataOnDevice('account-a')).toBe(true);

        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            reviewUserId: 'device',
            previousReviewUserId: 'account-a',
            status: 'device_only',
            entries: [guestEntry],
        }));
        expect(getUnclassifiedLegacyData('account-a')).toEqual([]);
        expect(getDeviceArchivedLegacyData()).toEqual([guestEntry]);
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-b'), [])).toEqual([]);
    });

    test('restores device-only archive into guest storage only after explicit restore', () => {
        const guestEntry = makeEntry();
        setPendingReview('device', [guestEntry], true);
        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...readJsonStorage(UNCLASSIFIED_KEY, null),
            status: 'device_only',
        });
        writeJsonStorage('appSettings', { homeCalendarDesign: 'classic' });

        expect(getDeviceArchivedLegacyData()).toEqual([guestEntry]);
        expect(keepUnclassifiedLegacyDataOnDevice('device')).toBe(true);

        expect(readJsonStorage(GUEST_ENTRIES_STORAGE_KEY, [])).toEqual([
            expect.objectContaining({
                legacyId: guestEntry.id,
                ownerId: null,
                isSynced: false,
                date: guestEntry.date,
            }),
        ]);
        expect(readJsonStorage(getAppSettingsStorageKey(null), null)).toEqual({ homeCalendarDesign: 'classic' });
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)?.status).toBe('guest_local');
        expect(getDeviceArchivedLegacyData()).toEqual([]);
    });

    test('allows explicit device archive import into the selected account and skips duplicate sources', () => {
        const archiveEntry = makeEntry();
        setPendingReview('device', [archiveEntry], false);
        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...readJsonStorage(UNCLASSIFIED_KEY, null),
            status: 'device_only',
        });

        const first = importUnclassifiedLegacyDataToAccount('account-b');
        const secondAttempt = importUnclassifiedLegacyDataToAccount('account-b');
        const accountEntries = readJsonStorage(getDeliveryEntriesStorageKey('account-b'), []);

        expect(first.imported).toBe(1);
        expect(first.importedEntries).toHaveLength(1);
        expect(secondAttempt.imported).toBe(0);
        expect(accountEntries).toHaveLength(1);
        expect(accountEntries[0]).toEqual(expect.objectContaining({
            ownerId: 'account-b',
            legacyId: archiveEntry.id,
            isSynced: false,
        }));
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            reviewUserId: 'account-b',
            status: 'imported_locally',
        }));
    });

    test('cleans only one account migration artifacts and restores that account guest imports', () => {
        const legacyEntry = makeEntry({ id: 'legacy-owned' });
        setPendingReview('account-a', [legacyEntry], true);
        const accountSnapshotKey = 'legacy_snapshot:v2:account-a';
        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...readJsonStorage(UNCLASSIFIED_KEY, null),
            snapshotKey: accountSnapshotKey,
        });
        const otherSnapshotKey = 'legacy_snapshot:v2:account-b';
        writeJsonStorage(getMigrationStateStorageKey('account-a'), {
            prepared: true,
            preparedAt: '2026-11-18T10:00:00.000Z',
            snapshotKey: accountSnapshotKey,
        });
        writeJsonStorage(accountSnapshotKey, {
            ownerId: 'account-a',
            rawValues: { appSettings: JSON.stringify({ homeCalendarDesign: 'classic', goalAmount: 5000000 }) }
        });
        writeJsonStorage(otherSnapshotKey, { ownerId: 'account-b', rawValues: {} });
        writeJsonStorage(GUEST_ENTRIES_STORAGE_KEY, []);
        writeJsonStorage(GUEST_ENTRIES_IMPORT_BACKUP_KEY, [
            {
                id: 'guest-source-a',
                sourceId: 'guest-source-a',
                importedAccountId: 'account-a',
                importedAt: '2026-11-20T10:00:00.000Z',
                importedEntryId: 'account-row-a',
                ownerId: null,
                date: '2026-11-20',
                type: 'income',
                unitPrice: 1200,
            },
            {
                id: 'guest-source-b',
                sourceId: 'guest-source-b',
                importedAccountId: 'account-b',
                ownerId: null,
                date: '2026-11-21',
                type: 'income',
                unitPrice: 900,
            },
        ]);

        const result = cleanupAccountLegacyData('account-a');

        expect(result.restoredGuestCount).toBe(1);
        expect(readJsonStorage(GUEST_ENTRIES_STORAGE_KEY, [])).toEqual([
            expect.objectContaining({ id: 'guest-source-a', ownerId: null, isSynced: false }),
        ]);
        expect(readJsonStorage(GUEST_ENTRIES_IMPORT_BACKUP_KEY, [])).toEqual([
            expect.objectContaining({ sourceId: 'guest-source-b', importedAccountId: 'account-b' }),
        ]);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            reviewUserId: 'device',
            status: 'device_only',
            entries: [legacyEntry],
        }));
        expect(getDeviceArchivedLegacySettings()).toEqual({ homeCalendarDesign: 'classic', goalAmount: 5000000 });
        expect(readJsonStorage(getMigrationStateStorageKey('account-a'), null)).toBeNull();
        expect(readJsonStorage(accountSnapshotKey, null)).toBeNull();
        expect(readJsonStorage(otherSnapshotKey, null)).not.toBeNull();
    });

    test('automatically restores legacy data and settings into guest storage while logged out', () => {
        const legacyEntry = makeEntry();
        const legacySettings = { homeCalendarDesign: 'classic', goalAmount: 5000000 };
        setLegacyData([legacyEntry], legacySettings);

        const result = prepareLegacyDataForGuest();

        expect(result).toEqual(expect.objectContaining({
            prepared: true,
            unclassifiedCount: 0,
            hasSettings: true,
            restoredToGuest: true,
        }));
        expect(readJsonStorage(getDeliveryEntriesStorageKey(null), [])).toEqual([
            expect.objectContaining({
                legacyId: legacyEntry.id,
                ownerId: null,
                isSynced: false,
                date: legacyEntry.date,
            }),
        ]);
        expect(readJsonStorage(getAppSettingsStorageKey(null), null)).toEqual(legacySettings);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)).toEqual(expect.objectContaining({
            reviewUserId: 'device',
            status: 'guest_local',
            settingsImportedToGuest: true,
        }));
        // 원본 legacy 데이터도 백업 목적으로 그대로 보존합니다.
        expect(localStorage.getItem(LEGACY_ENTRIES_KEY)).toBe(JSON.stringify([legacyEntry]));
        expect(localStorage.getItem(LEGACY_SETTINGS_KEY)).toBe(JSON.stringify(legacySettings));
    });

    test('retries an interrupted guest restore without adding duplicate entries or overwriting guest settings', () => {
        const legacyEntry = makeEntry();
        const legacySettings = { homeCalendarDesign: 'classic', goalAmount: 5000000 };
        const existingGuestSettings = { homeCalendarDesign: 'current', goalAmount: 7000000 };
        setLegacyData([legacyEntry], legacySettings);
        writeJsonStorage(getAppSettingsStorageKey(null), existingGuestSettings);

        prepareLegacyDataForGuest();

        // 게스트 저장은 끝났지만 완료 상태 기록 직전에 종료된 경우를 재현합니다.
        const pendingBucket = readJsonStorage(UNCLASSIFIED_KEY, null);
        writeJsonStorage(UNCLASSIFIED_KEY, { ...pendingBucket, status: 'pending' });

        const result = prepareLegacyDataForGuest();
        const guestEntries = readJsonStorage(getDeliveryEntriesStorageKey(null), []);

        expect(result.restoredToGuest).toBe(true);
        expect(guestEntries).toHaveLength(1);
        expect(readJsonStorage(getAppSettingsStorageKey(null), null)).toEqual(existingGuestSettings);
        expect(readJsonStorage(UNCLASSIFIED_KEY, null)?.status).toBe('guest_local');
    });

    test('preserves source data and does not mark migration complete when the server check fails', async () => {
        const legacyEntry = makeEntry();
        setLegacyData([legacyEntry], { goalAmount: 5000000 });
        mockServerRows([], { message: 'network unavailable' });

        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const result = await migrateLocalDataToServer('account-a');

        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
        expect(result.success).toBe(false);
        expect(result.prepared).toBe(false);
        expect(localStorage.getItem(LEGACY_ENTRIES_KEY)).toBe(JSON.stringify([legacyEntry]));
        expect(localStorage.getItem(LEGACY_SETTINGS_KEY)).toBe(JSON.stringify({ goalAmount: 5000000 }));
        expect(readJsonStorage(getMigrationStateStorageKey('account-a'), null)).toBeNull();
        expect(readJsonStorage(getDeliveryEntriesStorageKey('account-a'), [])).toEqual([]);

        const snapshotKeys = Object.keys(localStorage).filter(key => key.startsWith('legacy_snapshot:v2:'));
        expect(snapshotKeys.length).toBeGreaterThan(0);
        expect(readJsonStorage(snapshotKeys[0], null)?.rawValues).toEqual({
            [LEGACY_ENTRIES_KEY]: JSON.stringify([legacyEntry]),
            [LEGACY_SETTINGS_KEY]: JSON.stringify({ goalAmount: 5000000 }),
        });
    });

    test('skips another server lookup after an account is already prepared and no review is pending', async () => {
        writeJsonStorage(getMigrationStateStorageKey('account-a'), {
            prepared: true,
            preparedAt: '2026-11-18T10:00:00.000Z',
        });

        const result = await migrateLocalDataToServer('account-a');

        expect(result).toEqual(expect.objectContaining({
            success: true,
            prepared: true,
            alreadyPrepared: true,
        }));
        expect(supabase.from).not.toHaveBeenCalled();
    });
});
