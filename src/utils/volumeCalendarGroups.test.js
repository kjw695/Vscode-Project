import {
    getDailyTopVolumeCalendarGroups,
    getVolumeCalendarGroupCount
} from './volumeCalendarGroups';

const incomeConfig = [
    { key: 'deliveryCount', label: '배송' },
    { key: 'deliveryInterruptionAmount', label: '중단' },
    { key: 'returnCount', label: '반품' },
    { key: 'freshBagCount100', label: '프레시백' },
    { key: 'freshBagCount200', label: '프레시백' },
    { key: 'custom11', label: '11' },
    { key: 'custom22', label: '22' },
    { key: 'custom33', label: '33' },
    { key: 'custom44', label: '44' }
];

describe('daily top volume calendar groups', () => {
    test('날짜별 breakdown을 독립적으로 정렬해 각각 상위 4개를 반환한다', () => {
        const firstDay = getDailyTopVolumeCalendarGroups({
            deliveryCount: 8,
            deliveryInterruptionAmount: 7,
            returnCount: 6,
            custom11: 5,
            custom22: 4,
            custom33: 3,
            custom44: 2
        }, incomeConfig);

        const secondDay = getDailyTopVolumeCalendarGroups({
            deliveryCount: 1,
            deliveryInterruptionAmount: 2,
            returnCount: 3,
            custom11: 20,
            custom22: 19,
            custom33: 18,
            custom44: 17
        }, incomeConfig);

        expect(firstDay.map((item) => item.name)).toEqual(['배송', '중단', '반품', '11']);
        expect(secondDay.map((item) => item.name)).toEqual(['11', '22', '33', '44']);
    });

    test('프레시백 가격별 수량과 과거 미분류 수량을 합치고 집계 별칭은 중복 계산하지 않는다', () => {
        const breakdown = {
            freshBagCount100: 3,
            freshBagCount200: 2,
            freshBagCount: 5,
            freshBagCountLegacy: 4
        };
        const groups = getDailyTopVolumeCalendarGroups(breakdown, incomeConfig);

        expect(groups).toHaveLength(1);
        expect(groups[0].name).toBe('프레시백');
        expect(getVolumeCalendarGroupCount(breakdown, groups[0])).toBe(9);
    });

    test('휴무 마커와 호환 전용 항목은 물량 순위에서 제외한다', () => {
        const groups = getDailyTopVolumeCalendarGroups({
            dayOff: 1,
            휴무: 1,
            legacyOnly: 100,
            custom11: 5
        }, [
            ...incomeConfig,
            { key: 'legacyOnly', label: '이전 항목', isLegacyCompatibilityOnly: true }
        ]);

        expect(groups.map((item) => item.name)).toEqual(['11']);
    });
});
