export const createDefaultIncomeConfig = (isKo = true) => [
    { key: 'deliveryCount', label: isKo ? '배송' : 'Delivery Count', isVisible: true, type: 'income' },
    { key: 'deliveryInterruptionAmount', label: isKo ? '중단' : 'Interruption', isVisible: true, type: 'income' },
    { key: 'returnCount', label: isKo ? '반품' : 'Return Count', isVisible: true, type: 'income' },
    {
        key: 'freshBagCount',
        label: isKo ? '프레시백' : 'Fresh Bag',
        isVisible: true,
        type: 'income',
        keepSingleFreshBag: true,
        useCustomPrice: true,
        customPrice: [100, 200]
    }
];

export const normalizeFreshBagIncomeConfig = (config) => {
    if (!Array.isArray(config)) return config;
    const legacyIndex = config.findIndex(item => item?.key === 'freshBagCount');
    const index100 = config.findIndex(item => item?.key === 'freshBagCount100');
    const index200 = config.findIndex(item => item?.key === 'freshBagCount200');
    const legacy = legacyIndex >= 0 ? config[legacyIndex] : null;

    // 항목 관리에서 초기화한 단일 프레시백 설정은 사용자가 선택한 기본 구성이므로 유지합니다.
    if (legacy?.keepSingleFreshBag === true) return config;
    if (legacyIndex < 0 && index100 < 0 && index200 < 0) return config;

    const existing100 = index100 >= 0 ? config[index100] : null;
    const existing200 = index200 >= 0 ? config[index200] : null;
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

    // 기존 저장 건의 편집 호환을 위해 구 프레시백 키는 숨김 상태로만 유지합니다.
    if (legacy) {
        freshBagItems.push({
            ...legacy,
            key: 'freshBagCount',
            isVisible: false,
            useCustomPrice: false,
            customPrice: []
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
