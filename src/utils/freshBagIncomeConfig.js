export const createDefaultIncomeConfig = (isKo = true) => [
    { key: 'deliveryCount', label: isKo ? '배송' : 'Delivery Count', isVisible: true },
    { key: 'deliveryInterruptionAmount', label: isKo ? '중단' : 'Interruption', isVisible: true },
    { key: 'returnCount', label: isKo ? '반품' : 'Return Count', isVisible: true },
    { key: 'freshBagCount100', label: isKo ? '프레시백' : 'Fresh Bag', isVisible: true, useCustomPrice: true, customPrice: [100] },
    { key: 'freshBagCount200', label: isKo ? '프레시백' : 'Fresh Bag', isVisible: true, useCustomPrice: true, customPrice: [200] },
    // 과거 장부 편집 호환용이며 일반 항목 관리·선택 목록에는 노출하지 않습니다.
    { key: 'freshBagCount', label: isKo ? '프레시백' : 'Fresh Bag', isVisible: false, useCustomPrice: false, customPrice: [], isLegacyCompatibilityOnly: true },
    { key: 'assignmentCount', label: isKo ? '채번' : 'Assignment Count', isVisible: false },
    { key: 'promotionAmount', label: isKo ? '프로모션' : 'Promotion', isVisible: false, useCustomPrice: true, customPrice: [1] }
];

export const createDefaultExpenseConfig = (isKo = true) => [
    { key: 'penaltyAmount', label: isKo ? '패널티' : 'Penalty', isVisible: true },
    { key: 'industrialAccidentCost', label: isKo ? '산재' : 'Industrial Accident', isVisible: true },
    { key: 'fuelCost', label: isKo ? '유류비' : 'Fuel Cost', isVisible: true },
    { key: 'maintenanceCost', label: isKo ? '유지보수비' : 'Maintenance', isVisible: true },
    { key: 'vatAmount', label: isKo ? '부가세' : 'VAT', isVisible: true },
    { key: 'incomeTaxAmount', label: isKo ? '종합소득세' : 'Income Tax', isVisible: true },
    { key: 'taxAccountantFee', label: isKo ? '세무사 비용' : 'Accountant Fee', isVisible: true }
];

// 새로 추가하는 항목은 이름을 기본 키로 사용하고, 같은 이름은 #1, #2 순서로 구분합니다.
export const createUniqueItemKey = (label, items = []) => {
    const normalizedLabel = String(label ?? '').trim();
    const currentItems = Array.isArray(items)
        ? items.filter(item => item?.isLegacyCompatibilityOnly !== true)
        : [];
    const existingKeys = new Set(currentItems.map(item => String(item?.key ?? '')));
    const sameNameCount = currentItems.filter(item => item?.label === normalizedLabel).length;

    if (sameNameCount === 0 && !existingKeys.has(normalizedLabel)) {
        return normalizedLabel;
    }

    const suffixPrefix = `${normalizedLabel}#`;
    let nextSuffix = Math.max(1, sameNameCount);

    currentItems.forEach(item => {
        const key = String(item?.key ?? '');
        if (!key.startsWith(suffixPrefix)) return;

        const suffixText = key.slice(suffixPrefix.length);
        if (/^\d+$/.test(suffixText)) {
            nextSuffix = Math.max(nextSuffix, Number(suffixText) + 1);
        }
    });

    while (existingKeys.has(`${normalizedLabel}#${nextSuffix}`)) {
        nextSuffix += 1;
    }

    return `${normalizedLabel}#${nextSuffix}`;
};

export const normalizeFreshBagIncomeConfig = (config) => {
    if (!Array.isArray(config)) return config;

    // 이미 구버전 장부 편집용으로 보관 중인 키는 기본 항목을 다시 생성하는 근거로 사용하지 않습니다.
    const legacyIndex = config.findIndex(item =>
        item?.key === 'freshBagCount' && item?.isLegacyCompatibilityOnly !== true
    );
    if (legacyIndex < 0) return config;

    const index100 = config.findIndex(item => item?.key === 'freshBagCount100');
    const index200 = config.findIndex(item => item?.key === 'freshBagCount200');
    const legacy = config[legacyIndex];

    // 이전 버전은 100원·200원 행을 만든 뒤 구 키를 숨겨 호환용으로 남겼습니다.
    // 그 상태에서 사용자가 한 행을 삭제했을 수 있으므로, 새 행이 하나라도 있으면
    // 누락된 행을 자동으로 되살리지 않고 구 키만 호환용으로 표시합니다.
    if (index100 >= 0 || index200 >= 0) {
        const compatibilityItem = {
            ...legacy,
            isVisible: false,
            useCustomPrice: false,
            customPrice: [],
            isLegacyCompatibilityOnly: true
        };
        delete compatibilityItem.keepSingleFreshBag;
        return config.map((item, index) => index === legacyIndex ? compatibilityItem : item);
    }

    const existing100 = null;
    const existing200 = null;
    const fallbackVisible = legacy?.isVisible ?? existing100?.isVisible ?? existing200?.isVisible ?? true;

    const freshBagItems = [
        {
            ...(existing100 || {}),
            key: 'freshBagCount100',
            label: '프레시백',
            isVisible: existing100?.isVisible ?? fallbackVisible,
            useCustomPrice: true,
            customPrice: [100]
        },
        {
            ...(existing200 || {}),
            key: 'freshBagCount200',
            label: '프레시백',
            isVisible: existing200?.isVisible ?? fallbackVisible,
            useCustomPrice: true,
            customPrice: [200]
        }
    ];

    // 과거 장부의 freshBagCount 키를 편집할 수 있도록 보관하되, 사용자 항목처럼 다시 마이그레이션하지 않습니다.
    if (legacy) {
        const legacyFields = { ...legacy };
        delete legacyFields.keepSingleFreshBag;
        delete legacyFields.isLegacyCompatibilityOnly;
        freshBagItems.push({
            ...legacyFields,
            key: 'freshBagCount',
            isVisible: false,
            useCustomPrice: false,
            customPrice: [],
            isLegacyCompatibilityOnly: true
        });
    }

    const sourceIndexes = [legacyIndex, index100, index200].filter(index => index >= 0);
    const insertAt = Math.min(...sourceIndexes);
    const remaining = config.filter(item =>
        !['freshBagCount', 'freshBagCount100', 'freshBagCount200'].includes(item?.key)
    );
    remaining.splice(Math.min(insertAt, remaining.length), 0, ...freshBagItems);
    return remaining;
};
