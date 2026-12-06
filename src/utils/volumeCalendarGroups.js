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
