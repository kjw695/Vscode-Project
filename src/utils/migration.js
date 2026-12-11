// Account-safe preparation of legacy local data.
// This phase never uploads legacy records or settings to Supabase.
import { supabase } from '../lib/supabaseClient';
import {
    getDeliveryEntriesStorageKey,
    getAppSettingsStorageKey,
    getMigrationStateStorageKey,
    hydrateDeliveryStorageForOwner,
    readJsonStorage,
    writeJsonStorage,
} from './accountDataStorage';
import { GUEST_ENTRIES_STORAGE_KEY, GUEST_ENTRIES_IMPORT_BACKUP_KEY } from './guestLedgerImport';
import { isDuplicateEntry } from './calculator';
import { isSameUniqueDayOffDate } from './dayOffEntry';
import { fetchAllUserEntries } from './entriesPagination';

const LEGACY_ENTRIES_KEY = 'deliveryEntries';
const LEGACY_SETTINGS_KEY = 'appSettings';
const SNAPSHOT_PREFIX = 'legacy_snapshot:v2:';
const UNCLASSIFIED_KEY = 'legacy_unclassified:v2';

const stableJson = (value) => {
    if (Array.isArray(value)) return value.map(stableJson);
    if (value && typeof value === 'object') {
        return Object.keys(value).sort().reduce((result, key) => {
            result[key] = stableJson(value[key]);
            return result;
        }, {});
    }
    return value;
};

const sameValue = (a, b) =>
    JSON.stringify(stableJson(a ?? null)) === JSON.stringify(stableJson(b ?? null));

function getPreparedMigrationStates() {
    const prefix = 'migration_state:v2:';
    const states = [];
    try {
        for (let index = 0; index < localStorage.length; index += 1) {
            const key = localStorage.key(index);
            if (!key || !key.startsWith(prefix)) continue;
            const state = readJsonStorage(key, null);
            if (state?.prepared === true) {
                states.push({
                    userId: key.slice(prefix.length),
                    preparedAt: state.preparedAt || '1970-01-01T00:00:00.000Z',
                });
            }
        }
    } catch (error) {
        console.warn('[Migration] 계정별 이관 상태 확인 실패:', error);
    }
    return states.sort((a, b) => String(a.preparedAt).localeCompare(String(b.preparedAt)));
}

function getPreparedMigrationUserIds() {
    return getPreparedMigrationStates().map((state) => state.userId);
}

function isFirstPreparedMigrationAccount(userId) {
    const preparedStates = getPreparedMigrationStates();
    return preparedStates.length === 0 || preparedStates[0].userId === userId;
}

function legacyEntryFingerprint(entry) {
    return JSON.stringify(stableJson({
        id: entry?.id ?? null,
        date: entry?.date ?? null,
        type: entry?.type ?? null,
        unitPrice: Number(entry?.unitPrice ?? entry?.unit_price ?? 0),
        round: Number(entry?.round ?? 0),
        memo: entry?.memo ?? null,
        customItems: entry?.customItems ?? entry?.custom_items ?? [],
        timestamp: entry?.timestamp ?? null,
    }));
}

function mergeLegacyEntries(...entryLists) {
    const merged = new Map();
    entryLists.flat().forEach((entry) => {
        if (!entry || typeof entry !== 'object') return;
        const fingerprint = legacyEntryFingerprint(entry);
        if (!merged.has(fingerprint)) merged.set(fingerprint, entry);
    });
    return [...merged.values()];
}

function matchesServerRecord(localEntry, serverRow) {
    // The database permits only one day-off row per account and date.
    // Restored legacy rows can have a different local ID/timestamp or marker
    // representation, so use that same database identity before strict matching.
    if (isSameUniqueDayOffDate(localEntry, serverRow)) return true;

    // A server ID alone is not sufficient: compare the record contents as well.
    return String(localEntry.id) === String(serverRow.id) &&
        localEntry.date === serverRow.date &&
        localEntry.type === serverRow.type &&
        Number(localEntry.unitPrice ?? localEntry.unit_price ?? 0) === Number(serverRow.unit_price ?? 0) &&
        Number(localEntry.round ?? 0) === Number(serverRow.round ?? 0) &&
        (localEntry.memo ?? null) === (serverRow.memo ?? null) &&
        sameValue(localEntry.customItems ?? localEntry.custom_items ?? [], serverRow.custom_items ?? []);
}

function createLegacySnapshot(ownerId = 'device') {
    const timestamp = new Date().toISOString();
    const rawValues = {};
    const otherPendingKeys = [];

    for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key && (/pending/i.test(key) || /migration_completed_v1/.test(key))) {
            otherPendingKeys.push({ key, value: localStorage.getItem(key) });
        }
    }

    rawValues[LEGACY_ENTRIES_KEY] = localStorage.getItem(LEGACY_ENTRIES_KEY);
    rawValues[LEGACY_SETTINGS_KEY] = localStorage.getItem(LEGACY_SETTINGS_KEY);

    const snapshotKey = `${SNAPSHOT_PREFIX}${Date.now()}`;
    writeJsonStorage(snapshotKey, {
        ownerId,
        createdAt: timestamp,
        rawValues,
        relatedPendingAndMigrationKeys: otherPendingKeys,
    });
    return snapshotKey;
}

/**
 * One-time, per-account classification.
 * Confirmed server matches are cached for this account; all ambiguous legacy
 * records remain in a device-level review bucket and are never uploaded here.
 */
export async function migrateLocalDataToServer(userId) {
    if (!userId) {
        return { success: false, prepared: false, unclassifiedCount: 0, error: '사용자 정보가 없습니다.' };
    }

    const stateKey = getMigrationStateStorageKey(userId);
    const previousState = readJsonStorage(stateKey, null);
    const bucketAtStart = readJsonStorage(UNCLASSIFIED_KEY, null);
    const hasPendingBucketForThisAccount = bucketAtStart?.status === 'pending' &&
        (bucketAtStart.reviewUserId === userId || bucketAtStart.reviewUserId === 'device');

    // 이미 처리한 계정이라도 검토 대기 장부가 남아 있으면 서버 소유권을 다시 확인해
    // 실제 해당 계정의 기록만 미분류 목록에서 제거합니다.
    if (previousState?.prepared === true && !hasPendingBucketForThisAccount) {
        return {
            success: true,
            prepared: true,
            alreadyPrepared: true,
            unclassifiedCount: bucketAtStart?.reviewUserId === userId && bucketAtStart.status === 'pending'
                ? (bucketAtStart.entries || []).length : 0,
        };
    }

    let snapshotKey;
    try {
        snapshotKey = createLegacySnapshot(userId);
        const legacyEntries = readJsonStorage(LEGACY_ENTRIES_KEY, []);
        const safeLegacyEntries = Array.isArray(legacyEntries) ? legacyEntries : [];

        const { data: serverRows, error } = await fetchAllUserEntries(supabase, userId);

        if (error) throw new Error(`현재 계정 서버 데이터 확인 실패: ${error.message}`);

        await hydrateDeliveryStorageForOwner(userId);
        const accountKey = getDeliveryEntriesStorageKey(userId);
        const accountEntries = readJsonStorage(accountKey, []);
        const existingBucket = readJsonStorage(UNCLASSIFIED_KEY, null);
        const existingBucketEntries = existingBucket?.status === 'pending' && Array.isArray(existingBucket.entries)
            ? existingBucket.entries : [];
        const candidateEntries = mergeLegacyEntries(safeLegacyEntries, existingBucketEntries);
        const confirmed = [];
        const unclassified = [];

        candidateEntries.forEach((entry) => {
            const matchingServerRow = (serverRows || []).find((row) =>
                matchesServerRecord(entry, row)
            );

            if (matchingServerRow) {
                confirmed.push({
                    ...entry,
                    id: matchingServerRow.id,
                    ownerId: userId,
                    isSynced: true,
                });
            } else {
                unclassified.push({ ...entry });
            }
        });

        if (confirmed.length > 0) {
            const merged = [...accountEntries];
            confirmed.forEach((entry) => {
                if (!merged.some((existing) => String(existing.id) === String(entry.id))) {
                    merged.push(entry);
                }
            });
            writeJsonStorage(accountKey, merged);
        }

        const legacySettings = readJsonStorage(LEGACY_SETTINGS_KEY, null);
        const hasLegacySettings = !!(legacySettings && typeof legacySettings === 'object' && Object.keys(legacySettings).length);
        const isFirstPreparedAccount = isFirstPreparedMigrationAccount(userId);
        const canManageReviewBucket = !existingBucket
            ? isFirstPreparedAccount
            : existingBucket.status === 'pending' && (
                existingBucket.reviewUserId === userId ||
                (existingBucket.reviewUserId === 'device' && isFirstPreparedAccount)
            );
        const hasLegacySource = candidateEntries.length > 0 || hasLegacySettings || !!existingBucket;

        if (canManageReviewBucket) {
            const hasSettingsToReview = !!existingBucket?.hasSettings || hasLegacySettings;
            if (unclassified.length > 0 || hasSettingsToReview) {
                writeJsonStorage(UNCLASSIFIED_KEY, {
                    ...(existingBucket || {}),
                    // 'device'는 검토 대기 상태일 뿐 소유권이 아닙니다.
                    // 실제 계정 소유권은 사용자 확인 버튼을 눌렀을 때만 지정합니다.
                    reviewUserId: existingBucket?.reviewUserId === userId ? userId : 'device',
                    status: 'pending',
                    createdAt: existingBucket?.createdAt || new Date().toISOString(),
                    snapshotKey: existingBucket?.snapshotKey || snapshotKey,
                    entries: unclassified,
                    hasSettings: hasSettingsToReview,
                });
            } else if (hasLegacySource) {
                // 모든 기존 장부가 현재 계정의 서버 기록과 일치한 경우에도
                // 원본 legacy 키를 나중에 게스트 데이터로 다시 포장하지 않도록 완료 표시를 남깁니다.
                writeJsonStorage(UNCLASSIFIED_KEY, {
                    ...(existingBucket || {}),
                    reviewUserId: userId,
                    status: 'classified',
                    createdAt: existingBucket?.createdAt || new Date().toISOString(),
                    snapshotKey: existingBucket?.snapshotKey || snapshotKey,
                    entries: [],
                    hasSettings: false,
                    resolvedAt: new Date().toISOString(),
                });
            }
        } else if (existingBucket?.status === 'pending' && existingBucketEntries.length > 0) {
            // 다른 계정의 검토 대기함에 현재 계정 서버 소유로 확인된 항목이 섞여 있으면
            // 그 항목만 현재 계정 저장소로 옮기고 원래 검토 대기함에서는 제외합니다.
            const verifiedFingerprints = new Set(
                existingBucketEntries
                    .filter((entry) => (serverRows || []).some((row) => matchesServerRecord(entry, row)))
                    .map(legacyEntryFingerprint)
            );
            if (verifiedFingerprints.size > 0) {
                const remainingEntries = existingBucketEntries.filter(
                    (entry) => !verifiedFingerprints.has(legacyEntryFingerprint(entry))
                );
                writeJsonStorage(UNCLASSIFIED_KEY, {
                    ...existingBucket,
                    status: remainingEntries.length > 0 || existingBucket.hasSettings ? 'pending' : 'classified',
                    entries: remainingEntries,
                    resolvedAt: remainingEntries.length === 0 && !existingBucket.hasSettings
                        ? new Date().toISOString()
                        : existingBucket.resolvedAt,
                });
            }
        }

        const savedBucket = readJsonStorage(UNCLASSIFIED_KEY, null);
        const savedUnclassifiedCount = savedBucket?.reviewUserId === userId && savedBucket.status === 'pending'
            ? (savedBucket.entries || []).length : 0;

        writeJsonStorage(stateKey, {
            prepared: true,
            preparedAt: new Date().toISOString(),
            snapshotKey,
            confirmedCount: confirmed.length,
            unclassifiedCount: savedUnclassifiedCount,
        });

        return {
            success: true,
            prepared: true,
            snapshotKey,
            confirmedCount: confirmed.length,
            unclassifiedCount: savedUnclassifiedCount,
        };
    } catch (error) {
        console.error('[Migration] 안전한 로컬 분류 준비 실패:', error);
        return {
            success: false,
            prepared: false,
            snapshotKey: snapshotKey || null,
            unclassifiedCount: 0,
            error: error.message,
        };
    }
}

export function prepareLegacyDataForGuest() {
    const existingBucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (existingBucket) {
        // 계정에 귀속되지 않은 기기 소유의 데이터는 로그인하지 않은 동안
        // 별도 검토함에 두지 않고 실제 게스트 저장소로 자동 복구합니다.
        if (existingBucket.reviewUserId === 'device' && existingBucket.status === 'pending') {
            const restoredToGuest = keepUnclassifiedLegacyDataOnDevice('device');
            return {
                prepared: Boolean(restoredToGuest),
                unclassifiedCount: 0,
                restoredToGuest: Boolean(restoredToGuest),
            };
        }
        return {
            prepared: true,
            unclassifiedCount: existingBucket.reviewUserId === 'device' && existingBucket.status === 'pending'
                ? (existingBucket.entries || []).length : 0,
        };
    }

    // 계정 이관이 한 번이라도 완료됐다면, 남아 있는 구버전 전역 키는
    // 이미 계정 소유권 확인에 사용된 원본입니다. 로그아웃 후 게스트 데이터로 재분류하지 않습니다.
    if (getPreparedMigrationUserIds().length > 0) {
        return { prepared: true, unclassifiedCount: 0, alreadyAccountScoped: true };
    }

    try {
        const snapshotKey = createLegacySnapshot('device');
        const legacyEntries = readJsonStorage(LEGACY_ENTRIES_KEY, []);
        const entries = Array.isArray(legacyEntries) ? legacyEntries : [];
        const legacySettings = readJsonStorage(LEGACY_SETTINGS_KEY, null);
        const hasSettings = !!(legacySettings && typeof legacySettings === 'object' && Object.keys(legacySettings).length);
        if (entries.length > 0 || hasSettings) {
            writeJsonStorage(UNCLASSIFIED_KEY, {
                reviewUserId: 'device',
                status: 'pending',
                createdAt: new Date().toISOString(),
                snapshotKey,
                entries,
                hasSettings,
            });
            const restoredToGuest = keepUnclassifiedLegacyDataOnDevice('device');
            return {
                prepared: Boolean(restoredToGuest),
                snapshotKey,
                unclassifiedCount: 0,
                hasSettings,
                restoredToGuest: Boolean(restoredToGuest),
            };
        }
        return { prepared: true, snapshotKey, unclassifiedCount: 0, hasSettings: false };
    } catch (error) {
        console.error('[Migration] 게스트 기존 데이터 보관 준비 실패:', error);
        return { prepared: false, unclassifiedCount: 0, error: error.message };
    }
}

/**
 * Reserve the review prompt for the first authenticated account that encounters
 * this device-level bucket. This is NOT ownership attribution: records stay in
 * the unclassified bucket until the user explicitly accepts the import.
 */
export function reserveUnclassifiedLegacyDataForAccount(userId) {
    if (!userId) return false;
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (!bucket || bucket.status !== 'pending') return false;
    if (bucket.reviewUserId === 'device') {
        // 다른 계정의 이관이 이미 완료됐다면 새 계정에 검토 권한을 넘기지 않습니다.
        if (!isFirstPreparedMigrationAccount(userId)) return false;
        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...bucket,
            reviewUserId: userId,
            reviewAssignedAt: new Date().toISOString(),
        });
        return true;
    }
    return bucket.reviewUserId === userId;
}

function getPendingAttributionBucket(userId) {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (!userId || !bucket || bucket.status !== 'pending') return null;
    return bucket.reviewUserId === userId ? bucket : null;
}

function getImportableLegacyBucket(userId) {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (!userId || !bucket) return null;

    // Account-reserved legacy data can be assigned only to its reserved account.
    if (bucket.status === 'pending' && bucket.reviewUserId === userId) return bucket;

    // Device-only archives have no account owner. They can be assigned only
    // after the signed-in account is explicitly shown and confirmed in the UI.
    if (bucket.status === 'device_only' && bucket.reviewUserId === 'device') return bucket;

    return null;
}

function readLegacySettingsForBucket(bucket) {
    if (bucket?.archivedSettings && typeof bucket.archivedSettings === 'object' &&
        Object.keys(bucket.archivedSettings).length > 0) {
        return bucket.archivedSettings;
    }

    // Prefer the snapshot taken at classification time over the mutable
    // global legacy key, which may later be reused by another local session.
    if (bucket?.snapshotKey) {
        const snapshot = readJsonStorage(bucket.snapshotKey, null);
        const rawSettings = snapshot?.rawValues?.[LEGACY_SETTINGS_KEY];
        if (typeof rawSettings === 'string') {
            try {
                const parsed = JSON.parse(rawSettings);
                if (parsed && typeof parsed === 'object') return parsed;
            } catch (error) {
                console.warn('[Migration] 보관 스냅샷의 앱 설정을 읽지 못했습니다:', error);
            }
        }
    }

    const directSettings = readJsonStorage(LEGACY_SETTINGS_KEY, null);
    if (directSettings && typeof directSettings === 'object' && Object.keys(directSettings).length > 0) {
        return directSettings;
    }
    return null;
}

export function getUnclassifiedLegacyData(userId) {
    const bucket = getPendingAttributionBucket(userId);
    return Array.isArray(bucket?.entries) ? bucket.entries : [];
}

export function getUnclassifiedLegacySettings(userId) {
    const bucket = getPendingAttributionBucket(userId);
    if (!bucket || !bucket.hasSettings) return null;
    return readLegacySettingsForBucket(bucket);
}

export function getDeviceArchivedLegacyData() {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    return bucket?.reviewUserId === 'device' && bucket.status === 'device_only' && Array.isArray(bucket.entries)
        ? bucket.entries
        : [];
}

export function getDeviceArchivedLegacySettings() {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (bucket?.reviewUserId !== 'device' || bucket.status !== 'device_only' || !bucket.hasSettings) return null;
    return readLegacySettingsForBucket(bucket);
}

/**
 * Explicit user choice: classify legacy records into this account's local
 * queue. Device-only archives are available only after explicit account
 * confirmation in the account screen.
 */
export function importUnclassifiedLegacyDataToAccount(userId) {
    const bucket = getImportableLegacyBucket(userId);
    if (!bucket) return { imported: 0, importedSettings: false, skipped: 0 };

    const entries = Array.isArray(bucket.entries) ? bucket.entries : [];
    const accountKey = getDeliveryEntriesStorageKey(userId);
    const currentValue = readJsonStorage(accountKey, []);
    const current = Array.isArray(currentValue) ? currentValue : [];
    const existingLegacyIds = new Set(
        current
            .filter((entry) => entry?.legacyId != null)
            .map((entry) => String(entry.legacyId))
    );
    const existingLegacyFingerprints = new Set(
        current
            .filter((entry) => entry?.legacySourceFingerprint)
            .map((entry) => String(entry.legacySourceFingerprint))
    );
    const timestamp = Date.now();
    // Existing account rows take priority. The backup restore flow may have
    // assigned a new ID, so legacy IDs/fingerprints alone cannot detect those
    // already-restored rows. Use normal content matching plus the database's
    // account-and-date identity for day-off records before importing anything.
    const imported = [];
    entries.forEach((entry, index) => {
        const fingerprint = legacyEntryFingerprint(entry);
        const alreadyImportedByLegacyMarker =
            existingLegacyIds.has(String(entry?.id ?? '')) ||
            existingLegacyFingerprints.has(fingerprint);
        const alreadyPresentByContent = current.some((existingEntry) =>
            isDuplicateEntry(existingEntry, entry) ||
            isSameUniqueDayOffDate(existingEntry, entry)
        );
        const alreadyAddedFromThisBucket = imported.some((existingEntry) =>
            isDuplicateEntry(existingEntry, entry) ||
            isSameUniqueDayOffDate(existingEntry, entry)
        );

        if (alreadyImportedByLegacyMarker || alreadyPresentByContent || alreadyAddedFromThisBucket) {
            return;
        }

        imported.push({
            ...entry,
            id: `${entry.type === 'expense' ? 'z' : 's'}legacy_${timestamp}_${index}_${encodeURIComponent(String(entry.id ?? index))}`,
            legacyId: entry.id ?? null,
            legacySourceFingerprint: fingerprint,
            legacySourceType: 'unclassified-v2',
            ownerId: userId,
            timestamp: entry.timestamp || new Date().toISOString(),
            isEdited: entry.isEdited || false,
            isSynced: false,
        });
    });

    if (imported.length > 0) writeJsonStorage(accountKey, [...current, ...imported]);

    // Preserve destination settings. Legacy settings are copied only when the
    // destination account has no settings; existing account settings win.
    const legacySettings = bucket.hasSettings ? readLegacySettingsForBucket(bucket) : null;
    const settingsKey = getAppSettingsStorageKey(userId);
    const currentSettings = readJsonStorage(settingsKey, null);
    let importedSettings = false;
    if (legacySettings && typeof legacySettings === 'object' &&
        Object.keys(legacySettings).length > 0 &&
        (!currentSettings || Object.keys(currentSettings).length === 0)) {
        writeJsonStorage(settingsKey, legacySettings);
        importedSettings = true;
    }

    writeJsonStorage(UNCLASSIFIED_KEY, {
        ...bucket,
        reviewUserId: userId,
        status: 'imported_locally',
        importedToAccountId: userId,
        resolvedAt: new Date().toISOString(),
        entries,
        settingsImportedToAccount: importedSettings || Boolean(bucket.settingsImportedToAccount),
    });

    return {
        imported: imported.length,
        importedSettings,
        skipped: entries.length - imported.length,
        importedEntries: imported,
        totalEntries: entries.length,
    };
}

function restoreLegacyEntriesToGuest(sourceEntries) {
    const guestCurrentValue = readJsonStorage(GUEST_ENTRIES_STORAGE_KEY, []);
    const guestCurrent = Array.isArray(guestCurrentValue) ? guestCurrentValue : [];
    const existingSourceIds = new Set(
        guestCurrent.flatMap((entry) => [entry?.legacyId, entry?.id])
            .filter((id) => id !== null && id !== undefined)
            .map(String)
    );
    const existingFingerprints = new Set(
        guestCurrent.flatMap((entry) => [
            entry?.legacySourceFingerprint,
            legacyEntryFingerprint(entry),
        ]).filter(Boolean)
    );
    const missingEntries = (Array.isArray(sourceEntries) ? sourceEntries : []).filter((entry) => (
        entry &&
        (entry.id == null || !existingSourceIds.has(String(entry.id))) &&
        !existingFingerprints.has(legacyEntryFingerprint(entry))
    ));
    const timestamp = Date.now();
    const guestEntries = missingEntries.map((entry, index) => ({
        ...entry,
        id: `${entry.type === 'expense' ? 'z' : 's'}legacy_guest_${timestamp}_${index}_${encodeURIComponent(String(entry.id ?? index))}`,
        legacyId: entry.id ?? null,
        legacySourceFingerprint: legacyEntryFingerprint(entry),
        ownerId: null,
        timestamp: entry.timestamp || new Date().toISOString(),
        isEdited: entry.isEdited || false,
        isSynced: false,
    }));

    if (guestEntries.length > 0) {
        writeJsonStorage(GUEST_ENTRIES_STORAGE_KEY, [...guestCurrent, ...guestEntries]);
    }
    return guestEntries.length;
}

export function keepUnclassifiedLegacyDataOnDevice(userId) {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (!bucket) return false;

    if (userId === 'device') {
        const canRestore = bucket.reviewUserId === 'device' &&
            (bucket.status === 'pending' || bucket.status === 'device_only');
        if (!canRestore) return false;

        restoreLegacyEntriesToGuest(bucket.entries);

        const legacySettings = bucket.hasSettings ? readLegacySettingsForBucket(bucket) : null;
        const guestSettingsKey = getAppSettingsStorageKey(null);
        const currentSettings = readJsonStorage(guestSettingsKey, null);
        const hasGuestSettings = !!(
            currentSettings && typeof currentSettings === 'object' && Object.keys(currentSettings).length > 0
        );
        const importedSettings = !!(
            legacySettings && Object.keys(legacySettings).length > 0 && !hasGuestSettings
        );

        if (importedSettings) writeJsonStorage(guestSettingsKey, legacySettings);

        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...bucket,
            reviewUserId: 'device',
            status: 'guest_local',
            resolvedAt: new Date().toISOString(),
            settingsImportedToGuest: importedSettings || Boolean(bucket.settingsImportedToGuest),
        });
        return true;
    }

    if (bucket.reviewUserId !== userId || bucket.status !== 'pending') return false;

    // "기기에만 보관"은 계정 귀속을 해제하는 동작입니다.
    // 원본은 전용 device-only 보관함에서 조회·복구할 수 있도록 보존합니다.
    const archivedSettings = bucket.hasSettings ? readLegacySettingsForBucket(bucket) : null;
    writeJsonStorage(UNCLASSIFIED_KEY, {
        ...bucket,
        reviewUserId: 'device',
        previousReviewUserId: userId,
        status: 'device_only',
        archivedSettings: archivedSettings || bucket.archivedSettings || null,
        deviceArchivedAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
    });
    return true;
}

/**
 * Release one account's local migration artifacts without touching another
 * account's data. Imported guest originals are restored to the device guest
 * ledger before their account-specific import backup markers are removed.
 */
export function cleanupAccountLegacyData(userId) {
    if (!userId) return { restoredGuestCount: 0, archivedLegacyCount: 0, removedSnapshots: 0 };

    const migrationStateKey = getMigrationStateStorageKey(userId);
    const migrationState = readJsonStorage(migrationStateKey, null);
    const linkedSnapshotKey = migrationState?.snapshotKey || null;
    let restoredGuestCount = 0;
    let backupRestoreFailed = false;

    try {
        const backupValue = readJsonStorage(GUEST_ENTRIES_IMPORT_BACKUP_KEY, []);
        const backupEntries = Array.isArray(backupValue) ? backupValue : [];
        const accountBackupEntries = backupEntries.filter((entry) => entry?.importedAccountId === userId);
        if (accountBackupEntries.length > 0) {
            const guestCurrentValue = readJsonStorage(GUEST_ENTRIES_STORAGE_KEY, []);
            const guestCurrent = Array.isArray(guestCurrentValue) ? guestCurrentValue : [];
            const existingIds = new Set(
                guestCurrent.flatMap((entry) => [entry?.id, entry?.legacyId])
                    .filter((id) => id !== null && id !== undefined)
                    .map(String)
            );
            const restored = accountBackupEntries
                .filter((entry) => entry?.sourceId != null && !existingIds.has(String(entry.sourceId)))
                .map((entry) => {
                    const {
                        sourceId,
                        importedAccountId,
                        importedAt,
                        importedEntryId,
                        ...source
                    } = entry;
                    return {
                        ...source,
                        id: String(sourceId),
                        ownerId: null,
                        isSynced: false,
                    };
                });

            // Write restored guest rows first. If the following backup update
            // fails, a retry will see the source IDs and will not duplicate them.
            if (restored.length > 0) {
                writeJsonStorage(GUEST_ENTRIES_STORAGE_KEY, [...guestCurrent, ...restored]);
                restoredGuestCount = restored.length;
            }
            writeJsonStorage(
                GUEST_ENTRIES_IMPORT_BACKUP_KEY,
                backupEntries.filter((entry) => entry?.importedAccountId !== userId)
            );
        }
    } catch (error) {
        backupRestoreFailed = true;
        console.error('[Migration] 계정 삭제 후 게스트 원본 복구 실패. 원본 백업은 유지합니다:', error);
    }

    let bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    let archivedLegacyCount = 0;

    // If server ownership could not be verified before deletion, preserve the
    // old global source as an unassigned device archive instead of letting the
    // next guest session silently reclassify or lose it.
    if (!bucket) {
        const legacyEntriesValue = readJsonStorage(LEGACY_ENTRIES_KEY, []);
        const legacyEntries = Array.isArray(legacyEntriesValue) ? legacyEntriesValue : [];
        const legacySettings = readJsonStorage(LEGACY_SETTINGS_KEY, null);
        const hasLegacySettings = !!(
            legacySettings && typeof legacySettings === 'object' && Object.keys(legacySettings).length > 0
        );
        if (legacyEntries.length > 0 || hasLegacySettings) {
            bucket = {
                reviewUserId: 'device',
                previousReviewUserId: userId,
                status: 'device_only',
                createdAt: new Date().toISOString(),
                deviceArchivedAt: new Date().toISOString(),
                entries: legacyEntries,
                hasSettings: hasLegacySettings,
                archivedSettings: hasLegacySettings ? legacySettings : null,
                snapshotKey: null,
            };
            writeJsonStorage(UNCLASSIFIED_KEY, bucket);
            archivedLegacyCount = legacyEntries.length;
        }
    }

    if (bucket?.reviewUserId === userId) {
        const bucketEntries = Array.isArray(bucket.entries) ? bucket.entries : [];
        archivedLegacyCount = bucketEntries.length;
        const hasRecoverableContent = bucketEntries.length > 0 || Boolean(bucket.hasSettings);
        const archivedSettings = bucket.hasSettings ? readLegacySettingsForBucket(bucket) : null;
        writeJsonStorage(UNCLASSIFIED_KEY, {
            ...bucket,
            reviewUserId: 'device',
            previousReviewUserId: userId,
            status: hasRecoverableContent ? 'device_only' : 'classified',
            archivedSettings: archivedSettings || bucket.archivedSettings || null,
            deviceArchivedAt: hasRecoverableContent ? new Date().toISOString() : bucket.deviceArchivedAt,
            resolvedAt: new Date().toISOString(),
            entries: bucketEntries,
        });
    }

    const snapshotKeysToRemove = new Set();
    if (linkedSnapshotKey) snapshotKeysToRemove.add(linkedSnapshotKey);
    for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key || !key.startsWith(SNAPSHOT_PREFIX)) continue;
        const snapshot = readJsonStorage(key, null);
        if (snapshot?.ownerId === userId) snapshotKeysToRemove.add(key);
    }
    snapshotKeysToRemove.forEach((key) => localStorage.removeItem(key));

    if (bucket?.snapshotKey && snapshotKeysToRemove.has(bucket.snapshotKey)) {
        const currentBucket = readJsonStorage(UNCLASSIFIED_KEY, null);
        if (currentBucket) {
            writeJsonStorage(UNCLASSIFIED_KEY, { ...currentBucket, snapshotKey: null });
        }
    }

    localStorage.removeItem(migrationStateKey);

    return {
        restoredGuestCount,
        archivedLegacyCount,
        removedSnapshots: snapshotKeysToRemove.size,
        backupRestoreFailed,
    };
}

/**
 * Remove device-only legacy data when the signed-out user explicitly deletes
 * all guest data. Account-owned migration snapshots are never touched.
 */
export function clearDeviceLegacyData() {
    const hasPreparedAccounts = getPreparedMigrationUserIds().length > 0;
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    if (bucket?.reviewUserId === 'device') {
        if (bucket.snapshotKey) localStorage.removeItem(bucket.snapshotKey);
        localStorage.removeItem(UNCLASSIFIED_KEY);
    }

    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (!key || !key.startsWith(SNAPSHOT_PREFIX)) continue;
        const snapshot = readJsonStorage(key, null);
        const belongsToDevice = snapshot?.ownerId === 'device' ||
            (!hasPreparedAccounts && !snapshot?.ownerId);
        if (belongsToDevice) localStorage.removeItem(key);
    }

    // Older snapshots did not record an owner. Remove those unowned legacy
    // source keys only when no account migration state exists on this device.
    if (!hasPreparedAccounts) {
        localStorage.removeItem(LEGACY_ENTRIES_KEY);
        localStorage.removeItem(LEGACY_SETTINGS_KEY);
    }
    return true;
}

export function deferUnclassifiedLegacyData(userId) {
    const bucket = readJsonStorage(UNCLASSIFIED_KEY, null);
    return !!(bucket && bucket.reviewUserId === userId && bucket.status === 'pending');
}

export function listSnapshots() {
    const snapshots = [];
    for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key && key.startsWith(SNAPSHOT_PREFIX)) snapshots.push(key);
    }
    return snapshots.sort().reverse();
}

export function getSnapshot(snapshotKey) {
    return readJsonStorage(snapshotKey, null);
}
