const getCustomItems = (entry) => {
    if (Array.isArray(entry?.customItems)) return entry.customItems;
    if (Array.isArray(entry?.custom_items)) return entry.custom_items;
    return [];
};

/**
 * Normalize database date values and local calendar dates to YYYY-MM-DD.
 * Date objects use local calendar fields so the displayed day does not shift
 * because of UTC conversion.
 */
export function normalizeDayOffDate(value) {
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return '';
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    if (value === null || value === undefined) return '';

    const match = String(value).trim().match(/^(\\d{4})-(\\d{2})-(\\d{2})(?=$|[T\\s])/);
    if (!match) return '';

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));

    if (
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== day
    ) {
        return '';
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
}

export function isDayOffCustomItem(item) {
    const key = String(item?.key ?? '').trim().toLowerCase();
    const label = String(item?.name ?? item?.label ?? '').trim();

    return ['dayoff', 'day_off', '휴무'].includes(key) ||
        ['휴무', '휴무일'].includes(label);
}

/**
 * Broad marker used for visual indicators and day-based status checks.
 * This deliberately recognizes the same legacy formats across screens.
 */
export function hasDayOffMarker(entry) {
    if (!entry || typeof entry !== 'object') return false;

    const memo = String(entry.memo ?? '').trim();
    return memo.includes('휴무') ||
        entry.isDayOff === true ||
        getCustomItems(entry).some(isDayOffCustomItem);
}

/**
 * Strict predicate for a standalone zero-value personal day-off ledger row.
 * Keep this narrower than hasDayOffMarker because it is also used by the
 * existing company-schedule cleanup path.
 */
export function isStandaloneDayOffEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;

    const items = getCustomItems(entry);
    const memo = String(entry.memo ?? '').trim();
    const hasStandaloneMarker = memo === '[휴무]' ||
        memo === '휴무' ||
        items.some(isDayOffCustomItem);
    const hasOnlyDayOffItems = items.every(isDayOffCustomItem);

    const unitPrice = Number(String(entry.unitPrice ?? entry.unit_price ?? 0).replace(/[\\s,원]/g, ''));
    const round = Number(String(entry.round ?? 0).replace(/[^0-9.-]/g, ''));

    return entry.type === 'income' &&
        Number.isFinite(unitPrice) && unitPrice === 0 &&
        Number.isFinite(round) && round === 0 &&
        hasStandaloneMarker &&
        hasOnlyDayOffItems;
}

export function getPersonalDayOffDates(entries) {
    const dates = new Set();

    (Array.isArray(entries) ? entries : []).forEach((entry) => {
        if (!hasDayOffMarker(entry)) return;
        const dateKey = normalizeDayOffDate(entry?.date);
        if (dateKey) dates.add(dateKey);
    });

    return dates;
}

export function getStandaloneDayOffDates(entries) {
    const dates = new Set();

    (Array.isArray(entries) ? entries : []).forEach((entry) => {
        if (!isStandaloneDayOffEntry(entry)) return;
        const dateKey = normalizeDayOffDate(entry?.date);
        if (dateKey) dates.add(dateKey);
    });

    return dates;
}

export function getPersonalDayOffEntryMap(entries) {
    const byDate = {};

    (Array.isArray(entries) ? entries : []).forEach((entry) => {
        if (!hasDayOffMarker(entry)) return;
        const dateKey = normalizeDayOffDate(entry?.date);
        if (dateKey) byDate[dateKey] = entry.id;
    });

    return byDate;
}
