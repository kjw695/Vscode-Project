import { normalizeFreshBagIncomeConfig } from './freshBagIncomeConfig';

describe('normalizeFreshBagIncomeConfig', () => {
    test('항목 관리에서 초기화한 단일 프레시백 설정은 재실행 후에도 한 항목으로 유지한다', () => {
        const resetConfig = [
            { key: 'deliveryCount', label: '배송', isVisible: true },
            { key: 'deliveryInterruptionAmount', label: '중단', isVisible: true },
            { key: 'returnCount', label: '반품', isVisible: true },
            {
                key: 'freshBagCount',
                label: '프레시백',
                isVisible: true,
                type: 'income',
                keepSingleFreshBag: true
            }
        ];

        // 앱 재실행과 동일하게 localStorage에 저장된 JSON을 다시 읽은 형태로 검사합니다.
        const reloadedConfig = JSON.parse(JSON.stringify(resetConfig));
        const normalized = normalizeFreshBagIncomeConfig(reloadedConfig);

        expect(normalized.filter(item => String(item.key).startsWith('freshBagCount'))).toHaveLength(1);
        expect(normalized[3]).toMatchObject({
            key: 'freshBagCount',
            keepSingleFreshBag: true,
            isVisible: true
        });
    });

    test('초기화 표식이 없는 기존 단일 프레시백 설정은 100원·200원 항목으로 계속 마이그레이션한다', () => {
        const legacyConfig = [
            { key: 'deliveryCount', label: '배송', isVisible: true },
            { key: 'freshBagCount', label: '프레시백', isVisible: true, type: 'income' }
        ];

        const normalized = normalizeFreshBagIncomeConfig(legacyConfig);
        const freshBagItems = normalized.filter(item => String(item.key).startsWith('freshBagCount'));

        expect(freshBagItems).toHaveLength(3);
        expect(freshBagItems.find(item => item.key === 'freshBagCount100')).toMatchObject({
            isVisible: true,
            useCustomPrice: true,
            customPrice: [100]
        });
        expect(freshBagItems.find(item => item.key === 'freshBagCount200')).toMatchObject({
            isVisible: true,
            useCustomPrice: true,
            customPrice: [200]
        });
        expect(freshBagItems.find(item => item.key === 'freshBagCount')).toMatchObject({
            isVisible: false,
            useCustomPrice: false,
            customPrice: []
        });
    });

    test('프레시백 항목이 없는 설정은 그대로 둔다', () => {
        const config = [{ key: 'deliveryCount', label: '배송', isVisible: true }];
        expect(normalizeFreshBagIncomeConfig(config)).toBe(config);
    });
});
