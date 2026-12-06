export const MAX_VOLUME_CALENDAR_GROUPS = 4;

const DEFAULT_GROUP_SPECS = [
    { key: 'deliveryCount', keys: ['deliveryCount'] },
    { key: 'deliveryInterruptionAmount', keys: ['deliveryInterruptionAmount'] },
    { key: 'returnCount', keys: ['returnCount'] },
    { key: 'freshBagCount', keys: ['freshBagCount100', 'freshBagCount200'] }
];

const FALLBACK_LABELS = {
    deliveryCount: '배송',
    deliveryInterruptionAmount: '중단',
    returnCount: '반품',
    freshBagCount100: '프레시백',
    freshBagCount200: '프레시백'
};

export function createVolumeCalendarItemGroups(incomeConfig = []) {
    const groupedItems = new Map();

    (Array.isArray(incomeConfig) ? incomeConfig : []).forEach((item) => {
        const key = String(item?.key || '').trim();
        if (
            !key ||
            key === 'freshBagCount' ||
            key === 'freshBagCountLegacy' ||
            item?.isVisible === false ||
            item?.isLegacyCompatibilityOnly === true
        ) {
            return;
        }

        const name = String(item?.label || FALLBACK_LABELS[key] || key).trim() || key;
        if (!groupedItems.has(name)) {
            groupedItems.set(name, {
                id: 'volume-item-' + key,
                name,
                shortLabel: name.slice(0, 1),
                itemKeys: []
            });
        }

        const group = groupedItems.get(name);
        if (!group.itemKeys.includes(key)) group.itemKeys.push(key);
    });

    return Array.from(groupedItems.values());
}

/**
 * 기존 그룹 설정도 항목별 표시 설정으로 변환합니다.
 * 서로 다른 이름의 항목이 하나의 구형 그룹에 묶여 있으면 각각 분리하고,
 * 같은 이름(예: 프레시백 100원/200원)은 하나의 표시 항목으로 합칩니다.
 */
export function normalizeVolumeCalendarGroups(groups, incomeConfig = []) {
    if (!Array.isArray(groups)) return [];

    const options = createVolumeCalendarItemGroups(incomeConfig);
    const optionByKey = new Map();
    options.forEach((option) => {
        option.itemKeys.forEach((key) => optionByKey.set(key, option));
    });

    const selectedByName = new Map();
    const assignedKeys = new Set();

    groups.forEach((group) => {
        if (!group || typeof group !== 'object') return;

        const itemKeys = Array.from(new Set(
            (Array.isArray(group.itemKeys) ? group.itemKeys : [])
                .map((key) => String(key || '').trim())
                .filter(Boolean)
        ));

        itemKeys.forEach((key) => {
            if (assignedKeys.has(key)) return;
            const option = optionByKey.get(key);
            if (!option) return;

            assignedKeys.add(key);
            if (!selectedByName.has(option.name)) {
                selectedByName.set(option.name, {
                    id: option.id,
                    name: option.name,
                    shortLabel: option.shortLabel,
                    itemKeys: []
                });
            }

            const selectedGroup = selectedByName.get(option.name);
            if (!selectedGroup.itemKeys.includes(key)) selectedGroup.itemKeys.push(key);
        });
    });

    return Array.from(selectedByName.values()).slice(0, MAX_VOLUME_CALENDAR_GROUPS);
}

export function createDefaultVolumeCalendarGroups(incomeConfig = [], legacyDisplayItems = {}) {
    const availableGroups = createVolumeCalendarItemGroups(incomeConfig);
    const selectedGroups = [];

    DEFAULT_GROUP_SPECS.forEach((spec) => {
        if (legacyDisplayItems?.[spec.key] === false) return;

        const matchingGroup = availableGroups.find((group) => (
            group.itemKeys.some((key) => spec.keys.includes(key))
        ));

        if (
            matchingGroup &&
            !selectedGroups.some((group) => group.name === matchingGroup.name)
        ) {
            selectedGroups.push(matchingGroup);
        }
    });

    return normalizeVolumeCalendarGroups(selectedGroups, incomeConfig);
}

/**
 * 현재 달력 정산기간에 실제 입력된 수량을 기준으로 상위 4개 물량 항목을 반환합니다.
 * 프레시백의 가격별 키와 과거 호환 키는 하나의 항목으로 합산합니다.
 */
export function getTopVolumeCalendarItemGroups(
    entries = [],
    incomeConfig = [],
    currentCalendarDate = new Date(),
    monthlyStartDay = 1,
    monthlyEndDay = 31
) {
    const options = createVolumeCalendarItemGroups(incomeConfig);
    if (options.length === 0) return [];

    const anchorDate = currentCalendarDate instanceof Date &&
        !Number.isNaN(currentCalendarDate.getTime())
        ? currentCalendarDate
        : new Date(currentCalendarDate || Date.now());

    if (Number.isNaN(anchorDate.getTime())) return [];

    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const startDay = Math.max(1, Math.min(31, Number(monthlyStartDay) || 1));
    const endDay = Math.max(1, Math.min(31, Number(monthlyEndDay) || 31));

    const periodStart = startDay > endDay
        ? new Date(year, month - 1, startDay)
        : new Date(year, month, startDay);
    const periodEnd = startDay > endDay
        ? new Date(year, month, endDay)
        : new Date(year, month, endDay);

    const toDateKey = (date) => (
        String(date.getFullYear()).padStart(4, '0') + '-' +
        String(date.getMonth() + 1).padStart(2, '0') + '-' +
        String(date.getDate()).padStart(2, '0')
    );

    const startKey = toDateKey(periodStart);
    const endKey = toDateKey(periodEnd);
    const groupByKey = new Map();
    const totals = new Map();

    options.forEach((group) => {
        totals.set(group.name, 0);
        group.itemKeys.forEach((key) => groupByKey.set(key, group));
    });

    const freshBagGroup = options.find((group) => (
        group.itemKeys.some((key) => String(key).startsWith('freshBagCount'))
    ));

    if (freshBagGroup) {
        groupByKey.set('freshBagCount', freshBagGroup);
        groupByKey.set('freshBagCountLegacy', freshBagGroup);
    }

    const addCount = (key, rawCount) => {
        const count = Number(rawCount) || 0;
        if (count <= 0) return;

        const normalizedKey = String(key || '');
        const group = groupByKey.get(normalizedKey) || (
            normalizedKey.startsWith('freshBagCount') ? freshBagGroup : null
        );

        if (group) {
            totals.set(group.name, (totals.get(group.name) || 0) + count);
        }
    };

    (Array.isArray(entries) ? entries : []).forEach((entry) => {
        if (
            entry?.type !== 'income' ||
            !entry.date ||
            String(entry.date).slice(0, 10) < startKey ||
            String(entry.date).slice(0, 10) > endKey
        ) {
            return;
        }

        if (Array.isArray(entry.customItems) && entry.customItems.length > 0) {
            entry.customItems.forEach((item) => {
                if (item?.type === 'expense') return;
                addCount(item?.key, item?.count);
            });
            return;
        }

        (Array.isArray(incomeConfig) ? incomeConfig : []).forEach((item) => {
            if (!item?.key) return;
            addCount(item.key, entry[item.key]);
        });

        // 설정에서 제거된 기본 항목의 구형 직접 입력 필드도 호환 집계합니다.
        const configuredKeys = new Set(
            (Array.isArray(incomeConfig) ? incomeConfig : [])
                .map((item) => String(item?.key || ''))
        );
        ['deliveryCount', 'deliveryInterruptionAmount', 'returnCount', 'freshBagCount'].forEach((key) => {
            if (!configuredKeys.has(key)) addCount(key, entry[key]);
        });
    });

    return options
        .map((group, index) => ({
            ...group,
            count: totals.get(group.name) || 0,
            originalIndex: index
        }))
        .filter((group) => group.count > 0)
        .sort((a, b) => (
            b.count - a.count || a.originalIndex - b.originalIndex
        ))
        .slice(0, MAX_VOLUME_CALENDAR_GROUPS)
        .map(({ count, originalIndex, ...group }) => group);
}

