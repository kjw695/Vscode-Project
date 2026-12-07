import {
    DEFAULT_HOME_SUMMARY_LAYOUT,
    NEW_MEMBER_DEFAULT_HOME_SUMMARY_LAYOUT,
    NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM,
    getUnusedHomeWidgets,
    resolveHomeSummaryLayoutForMember,
    normalizeHomeSummaryLayout,
    placeHomeSummaryWidget,
    resolveVisibleRowCells,
    setHomePullDownEnabled,
    setHomeRowEmptyMode,
    swapHomeSummarySlots
} from './homeSummaryLayout';

describe('homeSummaryLayout', () => {
    test('기본값 정규화 시 윗줄 4칸과 아랫줄 일 평균·평균 물량 배치를 유지한다', () => {
        const layout = normalizeHomeSummaryLayout(null);
        expect(layout).toEqual(DEFAULT_HOME_SUMMARY_LAYOUT);
        expect(resolveVisibleRowCells(layout.topRow)).toEqual([
            'workingDays',
            'dayOff',
            'remainingWork',
            'inspection'
        ]);
        expect(resolveVisibleRowCells(layout.bottomRow)).toEqual([
            'dailyAvgIncome',
            'avgVolume'
        ]);
        expect(getUnusedHomeWidgets(layout)).toEqual(['totalVolume', 'estimatedSalary']);
    });

    test('신규 회원은 일 평균·평균 물량·총 물량·예상월급 순으로 기본 배치된다', () => {
        const createdAt = new Date(
            new Date(NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM).getTime() + 1000
        ).toISOString();
        const layout = resolveHomeSummaryLayoutForMember(null, createdAt);

        expect(layout).toEqual(NEW_MEMBER_DEFAULT_HOME_SUMMARY_LAYOUT);
        expect(layout.bottomRow.slots).toEqual([
            'dailyAvgIncome',
            'avgVolume',
            'totalVolume',
            'estimatedSalary'
        ]);
    });

    test('기존 회원은 저장한 배치가 없어도 기존 기본 배치를 유지한다', () => {
        const createdAt = new Date(
            new Date(NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM).getTime() - 1000
        ).toISOString();
        const layout = resolveHomeSummaryLayoutForMember(null, createdAt);

        expect(layout).toEqual(DEFAULT_HOME_SUMMARY_LAYOUT);
        expect(layout.bottomRow.slots).toEqual([
            'dailyAvgIncome',
            'avgVolume',
            null,
            null
        ]);
    });

    test('가입 시점을 확인할 수 없으면 기존 기본 배치를 유지한다', () => {
        expect(resolveHomeSummaryLayoutForMember(null, null)).toEqual(DEFAULT_HOME_SUMMARY_LAYOUT);
    });

    test('저장된 배치는 신규 회원 기본값보다 우선한다', () => {
        const savedLayout = {
            ...DEFAULT_HOME_SUMMARY_LAYOUT,
            bottomRow: {
                slots: ['avgVolume', 'dailyAvgIncome', null, null],
                emptyMode: 'keep'
            }
        };
        const createdAt = new Date(
            new Date(NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM).getTime() + 1000
        ).toISOString();

        expect(resolveHomeSummaryLayoutForMember(savedLayout, createdAt)).toEqual(savedLayout);
    });

    test('이미 배치된 항목을 다른 칸에 놓으면 기존 칸과 자동으로 맞교환되고 중복되지 않는다', () => {
        const start = normalizeHomeSummaryLayout(DEFAULT_HOME_SUMMARY_LAYOUT);
        const swapped = placeHomeSummaryWidget(start, 'topRow', 0, 'estimatedSalary');
        expect(swapped.topRow.slots[0]).toBe('estimatedSalary');

        // 윗줄 0번('estimatedSalary')과 아랫줄 1번('avgVolume') 맞교환
        const crossSwapped = swapHomeSummarySlots(
            swapped,
            { rowKey: 'topRow', index: 0 },
            { rowKey: 'bottomRow', index: 1 }
        );
        expect(crossSwapped.topRow.slots[0]).toBe('avgVolume');
        expect(crossSwapped.bottomRow.slots[1]).toBe('estimatedSalary');

        // 이미 윗줄 3번에 있는 'inspection'을 윗줄 0번에 넣으면 맞바꿈
        const deduped = placeHomeSummaryWidget(crossSwapped, 'topRow', 0, 'inspection');
        expect(deduped.topRow.slots[0]).toBe('inspection');
        expect(deduped.topRow.slots[3]).toBe('avgVolume');
    });

    test('빈칸 유지(keep)와 자동 맞춤(fill), 그리고 전체 비우기 숨김을 정확히 처리한다', () => {
        let layout = normalizeHomeSummaryLayout(DEFAULT_HOME_SUMMARY_LAYOUT);
        layout = placeHomeSummaryWidget(layout, 'topRow', 2, null);

        // fill 모드면 빈 3번째 칸을 빼고 3칸만 반환
        expect(resolveVisibleRowCells(layout.topRow)).toEqual([
            'workingDays',
            'dayOff',
            'inspection'
        ]);

        // keep 모드면 빈 자리(null)를 포함한 4칸 그대로 유지
        layout = setHomeRowEmptyMode(layout, 'topRow', 'keep');
        expect(resolveVisibleRowCells(layout.topRow)).toEqual([
            'workingDays',
            'dayOff',
            null,
            'inspection'
        ]);

        // 4칸이 모두 비어 있으면 keep/fill 모두 빈 배열을 반환해 줄 자체를 숨김
        let clearedBottom = placeHomeSummaryWidget(layout, 'bottomRow', 0, null);
        clearedBottom = placeHomeSummaryWidget(clearedBottom, 'bottomRow', 1, null);
        clearedBottom = setHomeRowEmptyMode(clearedBottom, 'bottomRow', 'keep');
        expect(resolveVisibleRowCells(clearedBottom.bottomRow)).toEqual([]);
    });

    test('잘못된 위젯 ID나 중복 데이터가 들어와도 안전하게 걸러낸다', () => {
        const cleaned = normalizeHomeSummaryLayout({
            topRow: {
                slots: ['workingDays', 'workingDays', 'unknownId', 'dayOff'],
                emptyMode: 'invalid'
            },
            bottomRow: {
                slots: ['dayOff', 'totalVolume', null, null],
                emptyMode: 'keep'
            }
        });

        expect(cleaned.topRow.slots).toEqual(['workingDays', null, null, 'dayOff']);
        expect(cleaned.topRow.emptyMode).toBe('fill');
        expect(cleaned.bottomRow.slots).toEqual([null, 'totalVolume', null, null]);
        expect(cleaned.bottomRow.emptyMode).toBe('keep');
        expect(cleaned.pullDownPanel).toEqual({ enabled: true });
    });

    test('당겨서 보기 패널 활성화 여부를 전환할 수 있다', () => {
        const base = normalizeHomeSummaryLayout(DEFAULT_HOME_SUMMARY_LAYOUT);
        const disabled = setHomePullDownEnabled(base, false);
        expect(disabled.pullDownPanel).toEqual({ enabled: false });

        const enabled = setHomePullDownEnabled(disabled, true);
        expect(enabled.pullDownPanel).toEqual({ enabled: true });
    });
});
