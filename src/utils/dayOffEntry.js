// Helpers for matching day-off rows using the same identity as the database unique index.
const DAY_OFF_UNIQUE_CONSTRAINT = 'entries_unique_day_off_per_user_date_idx';

export function hasUniqueDayOffMarker(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const items = Array.isArray(entry.customItems)
        ? entry.customItems
        : Array.isArray(entry.custom_items)
            ? entry.custom_items
            : [];

    // Keep this predicate aligned with entries_unique_day_off_per_user_date_idx:
    // memo = '[휴무]' OR custom_items contains an item whose key is 'dayOff'.
    return entry.memo === '[휴무]' || items.some((item) => item?.key === 'dayOff');
}

export function isSameUniqueDayOffDate(left, right) {
    return Boolean(
        left?.date &&
        left.date === right?.date &&
        hasUniqueDayOffMarker(left) &&
        hasUniqueDayOffMarker(right)
    );
}

export function isDayOffUniqueConflict(error) {
    if (error?.code !== '23505') return false;
    const description = [error.message, error.details, error.hint]
        .filter(Boolean)
        .join(' ');
    return description.includes(DAY_OFF_UNIQUE_CONSTRAINT);
}

export async function findExistingDayOffEntry(client, userId, date) {
    if (!client || !userId || !date) return null;

    const { data, error } = await client
        .from('entries')
        .select('id, date, memo, custom_items')
        .eq('user_id', userId)
        .eq('date', date);

    if (error) throw error;
    return (Array.isArray(data) ? data : []).find(hasUniqueDayOffMarker) || null;
}

/**
 * Resolve a local day-off row to its existing server row before inserting.
 * If another device inserts between the lookup and INSERT, resolve only the
 * specific day-off unique-index conflict by looking up the row once more.
 */
export async function insertOrResolveDayOffEntry(client, userId, entry, payload) {
    if (!hasUniqueDayOffMarker(entry)) {
        throw new Error('휴무 중복 확인 대상이 아닌 기록입니다.');
    }

    const existing = await findExistingDayOffEntry(client, userId, entry.date);
    if (existing) return { data: existing, error: null };

    const inserted = await client
        .from('entries')
        .insert(payload)
        .select()
        .single();

    if (!inserted?.error || !isDayOffUniqueConflict(inserted.error)) {
        return inserted;
    }

    const existingAfterConflict = await findExistingDayOffEntry(client, userId, entry.date);
    if (existingAfterConflict) return { data: existingAfterConflict, error: null };

    return inserted;
}

/**
 * Replace a pending local day-off row with its server identity.
 * If that server row is already in the local list, remove the temporary
 * duplicate instead of creating two local rows with the same server ID.
 */
export function reconcileLocalDayOffEntry(entries, localEntryId, serverRow, userId) {
    const source = Array.isArray(entries) ? entries : [];
    const serverId = serverRow?.id;
    if (serverId == null) return source;

    const localId = String(localEntryId);
    const resolvedId = String(serverId);
    const serverRowAlreadyPresent = source.some((item) =>
        String(item?.id) === resolvedId && String(item?.id) !== localId
    );

    if (serverRowAlreadyPresent) {
        return source
            .filter((item) => String(item?.id) !== localId)
            .map((item) => String(item?.id) === resolvedId
                ? { ...item, ownerId: userId, isSynced: true }
                : item);
    }

    return source.map((item) => String(item?.id) === localId
        ? { ...item, id: serverId, ownerId: userId, isSynced: true }
        : item
    );
}
