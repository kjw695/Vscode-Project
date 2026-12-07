export const MAX_VOLUME_CALENDAR_GROUPS = 4;

// 홈 기본 배치 변경과 동일한 시점부터 가입한 회원에게 날짜별 상위 4개를 기본 적용합니다.
export const NEW_MEMBER_VOLUME_CALENDAR_MODE_EFFECTIVE_FROM = '2026-12-07T18:09:38.813Z';

/**
 * 저장된 표시 방식은 우선 보존하고, 기본값이 없는 신규 회원에게만 날짜별 상위 4개를 적용합니다.
 * 기존 회원은 과거 고정 항목 선택·숨김 설정을 추론해 유지합니다.
 */
export function resolveVolumeCalendarDisplayMode(settings = {}, memberCreatedAt) {
    if (settings.homeCalendarVolumeDisplayMode === 'fixed') return 'fixed';
    if (settings.homeCalendarVolumeDisplayMode === 'dailyTop4') return 'dailyTop4';

    const createdAt = memberCreatedAt ? new Date(memberCreatedAt).getTime() : NaN;
    const rolloutTime = new Date(NEW_MEMBER_VOLUME_CALENDAR_MODE_EFFECTIVE_FROM).getTime();
    if (Number.isFinite(createdAt) && createdAt >= rolloutTime) {
        return 'dailyTop4';
    }

    const hasSavedFixedGroups = Array.isArray(settings.homeCalendarVolumeGroups) &&
        settings.homeCalendarVolumeGroups.length > 0;
    const hasLegacyHiddenItems = Object.values(settings.homeCalendarVolumeItems || {})
        .some((isVisible) => isVisible === false);

    // 기존 회원의 과거 수동 설정을 이전 방식대로 보존합니다.
    return hasSavedFixedGroups || hasLegacyHiddenItems ? 'fixed' : 'dailyTop4';
}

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
 * 한 날짜의 물량 breakdown에서 실제 입력 수량 상위 4개 항목을 계산합니다.
 * 날짜별로 독립 계산하며, 프레시백 가격별 키와 과거 호환 수량은 한 항목으로 합칩니다.
 */
export function getDailyTopVolumeCalendarGroups(volumeBreakdown = {}, incomeConfig = []) {
    if (!volumeBreakdown || typeof volumeBreakdown !== 'object') return [];

    const configByKey = new Map(
        (Array.isArray(incomeConfig) ? incomeConfig : [])
            .filter((item) => item?.key)
            .map((item) => [String(item.key), item])
    );
    const groupedItems = new Map();

    Object.entries(volumeBreakdown).forEach(([rawKey, rawCount], originalIndex) => {
        const key = String(rawKey || '').trim();
        const count = Number(rawCount) || 0;
        if (
            !key ||
            key === 'freshBagCount' ||
            key === 'dayOff' ||
            key === '휴무' ||
            count <= 0
        ) return;

        const configItem = configByKey.get(key);
        if (configItem?.isLegacyCompatibilityOnly === true) return;

        const isFreshBagItem = key.startsWith('freshBagCount');
        const name = isFreshBagItem
            ? '프레시백'
            : String(configItem?.label || FALLBACK_LABELS[key] || key).trim() || key;

        if (!groupedItems.has(name)) {
            groupedItems.set(name, {
                id: 'volume-item-' + key,
                name,
                shortLabel: name.slice(0, 1),
                itemKeys: [],
                originalIndex
            });
        }

        const group = groupedItems.get(name);
        if (!group.itemKeys.includes(key)) group.itemKeys.push(key);
    });

    return Array.from(groupedItems.values())
        .map((group) => ({
            ...group,
            count: getVolumeCalendarGroupCount(volumeBreakdown, group)
        }))
        .filter((group) => group.count > 0)
        .sort((a, b) => (
            b.count - a.count || a.originalIndex - b.originalIndex
        ))
        .slice(0, MAX_VOLUME_CALENDAR_GROUPS)
        .map(({ originalIndex, ...group }) => group);
}

/**
 * 선택한 항목 그룹의 해당 날짜 수량을 계산합니다.
 * 프레시백의 구형 미분류 수량은 가격별 항목과 중복되지 않게 한 번만 더합니다.
 */
export function getVolumeCalendarGroupCount(volumeBreakdown = {}, group = {}) {
    const itemKeys = Array.isArray(group?.itemKeys) ? group.itemKeys : [];
    const includesFreshBag = itemKeys.some((key) => String(key).startsWith('freshBagCount'));

    const configuredCount = itemKeys.reduce((total, rawKey) => {
        const key = String(rawKey || '');
        if (key === 'freshBagCount' || key === 'freshBagCountLegacy') return total;
        return total + (Number(volumeBreakdown?.[key]) || 0);
    }, 0);

    return configuredCount + (
        includesFreshBag ? (Number(volumeBreakdown?.freshBagCountLegacy) || 0) : 0
    );
}
