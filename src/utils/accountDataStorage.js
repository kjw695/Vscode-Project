import {
    clearDeliveryEntriesSyncByScope,
    getOwnerScopeFromUserId,
    hydrateDeliveryStorageForOwner,
    parseDeliveryStorageKey,
    readDeliveryEntriesSyncByScope,
    readGuestImportBackupSync,
    writeDeliveryEntriesSyncByScope,
    writeGuestImportBackupSync,
} from './indexedDbStorage';

// 계정별 로컬 저장소 키 생성 유틸리티입니다. 사용자 ID는 Supabase Auth UID를 사용합니다.
export const getDeliveryEntriesStorageKey = (userId) =>
    userId ? `deliveryEntries:v2:user:${userId}` : 'deliveryEntries:v2:guest';

export const getAppSettingsStorageKey = (userId) =>
    userId ? `appSettings:v2:user:${userId}` : 'appSettings:v2:guest';

export const getMigrationStateStorageKey = (userId) =>
    `migration_state:v2:${userId}`;

export function readJsonStorage(key, fallback) {
    const parsedKey = parseDeliveryStorageKey(key);
    if (parsedKey) {
        if (parsedKey.kind === 'guest_backup') {
            return readGuestImportBackupSync(fallback);
        }
        return readDeliveryEntriesSyncByScope(parsedKey.ownerScope, fallback);
    }

    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
        console.warn(`[AccountStorage] ${key} 읽기 실패:`, error);
        return fallback;
    }
}

export function writeJsonStorage(key, value) {
    const parsedKey = parseDeliveryStorageKey(key);
    if (parsedKey) {
        if (parsedKey.kind === 'guest_backup') {
            writeGuestImportBackupSync(value);
            return;
        }
        writeDeliveryEntriesSyncByScope(parsedKey.ownerScope, value);
        return;
    }

    localStorage.setItem(key, JSON.stringify(value));
}

export function removeDeliveryEntriesForOwner(userId) {
    clearDeliveryEntriesSyncByScope(getOwnerScopeFromUserId(userId));
}

export { hydrateDeliveryStorageForOwner };
