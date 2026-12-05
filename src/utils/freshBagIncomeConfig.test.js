import {
    createDefaultExpenseConfig,
    createDefaultIncomeConfig,
    createUniqueItemKey,
    normalizeFreshBagIncomeConfig
} from './freshBagIncomeConfig';

describe('default item configurations', () => {
    test('최초 설치와 항목 초기화에서 사용할 수익 기본값은 프레시백 100원·200원을 별도 키로 제공한다', () => {
        const defaults = createDefaultIncomeConfig(true);
        const freshBagItems = defaults.filter(item => ['freshBagCount100', 'freshBagCount200'].includes(item.key));

        expect(freshBagItems).toEqual([
            {
                key: 'freshBagCount100',
                label: '프레시백',
                isVisible: true,
                useCustomPrice: true,
                customPrice: [100]
            },
            {
                key: 'freshBagCount200',
                label: '프레시백',
                isVisible: true,
                useCustomPrice: true,
                customPrice: [200]
            }
        ]);
        expect(defaults.find(item => item.key === 'assignmentCount')).toMatchObject({ isVisible: false });
        expect(defaults.find(item => item.key === 'freshBagCount')).toMatchObject({
            isVisible: false,
            isLegacyCompatibilityOnly: true
        });
        expect(defaults.find(item => item.key === 'promotionAmount')).toMatchObject({
            isVisible: false,
            useCustomPrice: true,
            customPrice: [1]
        });
    });

    test('지출 기본값도 최초 설치와 초기화에서 동일하고 산재 항목을 포함한다', () => {
        expect(createDefaultExpenseConfig(true).map(item => item.key)).toEqual([
            'penaltyAmount',
            'industrialAccidentCost',
            'fuelCost',
            'maintenanceCost',
            'vatAmount',
            'incomeTaxAmount',
            'taxAccountantFee'
        ]);
    });
});

describe('createUniqueItemKey', () => {
    test('첫 항목은 이름 그대로, 같은 이름의 다음 항목은 #1, #2로 구분한다', () => {
        const firstKey = createUniqueItemKey('주유비', []);
        expect(firstKey).toBe('주유비');

        const items = [{ key: firstKey, label: '주유비' }];
        const secondKey = createUniqueItemKey('주유비', items);
        expect(secondKey).toBe('주유비#1');

        const thirdKey = createUniqueItemKey('주유비', [
            ...items,
            { key: secondKey, label: '주유비' }
        ]);
        expect(thirdKey).toBe('주유비#2');
    });

    test('기존에 #2 식별 키가 있으면 삭제된 번호를 재사용하지 않고 다음 번호를 사용한다', () => {
        const items = [
            { key: '주유비#2', label: '주유비' }
        ];
        expect(createUniqueItemKey('주유비', items)).toBe('주유비#3');
    });

    test('기본 프레시백 두 행과 같은 이름을 추가해도 식별 키가 중복되지 않는다', () => {
        expect(createUniqueItemKey('프레시백', createDefaultIncomeConfig(true))).toBe('프레시백#2');
    });
});

describe('normalizeFreshBagIncomeConfig', () => {
    test('기존 단일 프레시백 설정을 100원·200원 별도 행으로 한 번만 변환한다', () => {
        const legacyConfig = [
            { key: 'deliveryCount', label: '배송', isVisible: true },
            {
                key: 'freshBagCount',
                label: '프레시백',
                isVisible: true,
                keepSingleFreshBag: true,
                useCustomPrice: true,
                customPrice: [100, 200]
            }
        ];

        const normalized = normalizeFreshBagIncomeConfig(legacyConfig);
        expect(normalized.find(item => item.key === 'freshBagCount100')).toMatchObject({
            label: '프레시백',
            isVisible: true,
            useCustomPrice: true,
            customPrice: [100]
        });
        expect(normalized.find(item => item.key === 'freshBagCount200')).toMatchObject({
            label: '프레시백',
            isVisible: true,
            useCustomPrice: true,
            customPrice: [200]
        });
        expect(normalized.find(item => item.key === 'freshBagCount')).toMatchObject({
            isVisible: false,
            useCustomPrice: false,
            customPrice: [],
            isLegacyCompatibilityOnly: true
        });

        const reloaded = normalizeFreshBagIncomeConfig(JSON.parse(JSON.stringify(normalized)));
        expect(reloaded).toEqual(normalized);
    });

    test('프레시백 한 행을 삭제한 후 재접속해도 삭제한 식별 키를 다시 만들지 않는다', () => {
        const legacyConfig = [
            { key: 'freshBagCount', label: '프레시백', isVisible: true }
        ];
        const normalized = normalizeFreshBagIncomeConfig(legacyConfig);
        const afterDelete = normalized.filter(item => item.key !== 'freshBagCount100');
        const reloaded = normalizeFreshBagIncomeConfig(JSON.parse(JSON.stringify(afterDelete)));

        expect(reloaded.some(item => item.key === 'freshBagCount100')).toBe(false);
        expect(reloaded.some(item => item.key === 'freshBagCount200')).toBe(true);
    });

    test('사용자가 숨긴 구형 단일 프레시백은 재접속 시 기본 행을 새로 만들지 않는다', () => {
        const hiddenLegacyConfig = [
            { key: 'freshBagCount', label: '프레시백', isVisible: false, useCustomPrice: false, customPrice: [] }
        ];

        const reloaded = normalizeFreshBagIncomeConfig(JSON.parse(JSON.stringify(hiddenLegacyConfig)));

        expect(reloaded).toEqual(hiddenLegacyConfig);
        expect(reloaded.some(item => item.key === 'freshBagCount100')).toBe(false);
        expect(reloaded.some(item => item.key === 'freshBagCount200')).toBe(false);
    });

    test('이전 버전에서 숨겨 둔 구 키가 있어도 삭제한 100원 행을 다시 만들지 않는다', () => {
        const previousVersionConfig = [
            { key: 'freshBagCount200', label: '프레시백', isVisible: true, useCustomPrice: true, customPrice: [200] },
            { key: 'freshBagCount', label: '프레시백', isVisible: false, useCustomPrice: false, customPrice: [] }
        ];

        const reloaded = normalizeFreshBagIncomeConfig(JSON.parse(JSON.stringify(previousVersionConfig)));

        expect(reloaded.some(item => item.key === 'freshBagCount100')).toBe(false);
        expect(reloaded.find(item => item.key === 'freshBagCount200')).toBeDefined();
        expect(reloaded.find(item => item.key === 'freshBagCount')).toMatchObject({
            isVisible: false,
            isLegacyCompatibilityOnly: true
        });
    });

    test('프레시백 항목이 없는 설정은 그대로 둔다', () => {
        const config = [{ key: 'deliveryCount', label: '배송', isVisible: true }];
        expect(normalizeFreshBagIncomeConfig(config)).toBe(config);
    });
});
