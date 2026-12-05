export const MAX_VOLUME_CALENDAR_GROUPS = 4;

const DEFAULT_GROUP_SPECS = [
    { id: 'volume-delivery', key: 'deliveryCount', keys: ['deliveryCount'], label: '배송' },
    { id: 'volume-interruption', key: 'deliveryInterruptionAmount', keys: ['deliveryInterruptionAmount'], label: '중단' },
    { id: 'volume-return', key: 'returnCount', keys: ['returnCount'], label: '반품' },
    { id: 'volume-fresh-bag', key: 'freshBagCount', keys: ['freshBagCount100', 'freshBagCount200', 'freshBagCount'], label: '프레시백' }
];

export function normalizeVolumeCalendarGroups(groups) {
    if (!Array.isArray(groups)) return [];

    const assignedKeys = new Set();
    const ids = new Set();

    return groups.slice(0, MAX_VOLUME_CALENDAR_GROUPS).reduce((result, group, index) => {
        if (!group || typeof group !== 'object') return result;

        const sourceItemKeys = Array.from(new Set(
            (Array.isArray(group.itemKeys) ? group.itemKeys : [])
                .map((key) => String(key || '').trim())
                .filter(Boolean)
        ));
        const hasFreshBagVariants = sourceItemKeys.some((key) => (
            key === 'freshBagCount100' || key === 'freshBagCount200'
        ));
        // 단가가 확인되지 않은 과거 프레시백은 가격별 그룹에 자동 귀속하지 않습니다.
        const itemKeys = Array.from(new Set(
            sourceItemKeys.map((key) => (
                hasFreshBagVariants && key === 'freshBagCount'
                    ? 'freshBagCountLegacy'
                    : key
            ))
        )).filter((key) => (
            key &&
            key !== 'freshBagCountLegacy' &&
            !assignedKeys.has(key)
        ));

        if (itemKeys.length === 0) return result;

        itemKeys.forEach((key) => assignedKeys.add(key));

        let id = String(group.id || '').trim() || `volume-group-${index + 1}`;
        while (ids.has(id)) id = `${id}-${index + 1}`;
        ids.add(id);

        const name = String(group.name || '').trim() || itemKeys[0];

        result.push({
            id,
            name,
            shortLabel: String(group.shortLabel || name.slice(0, 1)),
            itemKeys
        });

        return result;
    }, []);
}

export function createDefaultVolumeCalendarGroups(incomeConfig = [], legacyDisplayItems = {}) {
    const config = Array.isArray(incomeConfig)
        ? incomeConfig.filter((item) => (
            item &&
            item.key &&
            item.isLegacyCompatibilityOnly !== true
        ))
        : [];

    const assignedKeys = new Set();

    return DEFAULT_GROUP_SPECS.reduce((groups, spec) => {
        if (legacyDisplayItems && legacyDisplayItems[spec.key] === false) return groups;
        if (spec.key === 'freshBagCount' && legacyDisplayItems?.freshBagCount === false) return groups;

        const hasFreshBagVariants = config.some((item) => (
            item.key === 'freshBagCount100' || item.key === 'freshBagCount200'
        ));
        const baseKeys = spec.key === 'freshBagCount' && hasFreshBagVariants
            ? ['freshBagCount100', 'freshBagCount200']
            : (spec.key === 'freshBagCount' ? ['freshBagCount'] : spec.keys);
        const primaryItem = config.find((item) => baseKeys.includes(item.key));
        const name = String(primaryItem?.label || spec.label).trim() || spec.label;
        const matchingKeys = config
            .filter((item) => (
                String(item.label || '').trim() === name &&
                !(spec.key === 'freshBagCount' && hasFreshBagVariants && item.key === 'freshBagCount')
            ))
            .map((item) => String(item.key));

        const itemKeys = Array.from(new Set([
            ...baseKeys,
            ...matchingKeys
        ])).filter((key) => key && !assignedKeys.has(key));

        if (itemKeys.length === 0) return groups;
        itemKeys.forEach((key) => assignedKeys.add(key));

        groups.push({
            id: spec.id,
            name,
            shortLabel: name.slice(0, 1),
            itemKeys
        });

        return groups;
    }, []);
}
