import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import StatisticsComparePage from './StatisticsComparePage';

const sampleEntries = [
    {
        date: '2026-12-01',
        customItems: [
            { key: 'deliveryCount', type: 'income', count: 100, unitPrice: 1000, amount: 100000 },
            { key: 'fuel', type: 'expense', amount: 20000 }
        ]
    },
    {
        date: '2026-11-10',
        customItems: [
            { key: 'deliveryCount', type: 'income', count: 80, unitPrice: 1000, amount: 80000 },
            { key: 'fuel', type: 'expense', amount: 30000 }
        ]
    },
    {
        date: '2025-10-05',
        customItems: [
            { key: 'deliveryCount', type: 'income', count: 50, unitPrice: 1000, amount: 50000 }
        ]
    }
];

const itemLabels = {
    deliveryCount: '배송',
    fuel: '유류비'
};

describe('StatisticsComparePage', () => {
    test('월간 정산 주기 기준으로 매출과 지출을 비교하고 항목 차이를 표시한다', () => {
        render(
            <StatisticsComparePage
                entries={sampleEntries}
                itemLabels={itemLabels}
                monthlyStartDay={26}
                monthlyEndDay={25}
                initialView="monthly"
                initialYear={2026}
                initialMonth={12}
            />
        );

        expect(screen.getByText('2026년 12월 총 매출')).toBeInTheDocument();
        expect(screen.getAllByText('100,000원').length).toBeGreaterThanOrEqual(1);
        const revTrendBadge = screen.getByText('▲ 증가 +20,000원 (+25.0%)');
        expect(revTrendBadge).toBeInTheDocument();
        expect(revTrendBadge.className).toContain('text-red-600');
        const revItemDiff = screen.getByText('차이 +20,000원');
        expect(revItemDiff.className).toContain('text-red-500');

        fireEvent.click(screen.getByRole('button', { name: '지출' }));
        expect(screen.getByText('2026년 12월 총 지출')).toBeInTheDocument();
        const expTrendBadge = screen.getByText('▼ 감소 -10,000원 (-33.3%)');
        expect(expTrendBadge).toBeInTheDocument();
        expect(expTrendBadge.className).toContain('text-blue-600');
        const expItemDiff = screen.getByText('차이 -10,000원');
        expect(expItemDiff.className).toContain('text-blue-500');
        expect(screen.getByText('유류비')).toBeInTheDocument();
    });

    test('직접 설정에서 직전 같은 기간 체크 해제 시 자동 계산된 직전 날짜를 유지한다', () => {
        render(
            <StatisticsComparePage
                entries={sampleEntries}
                itemLabels={itemLabels}
                initialView="monthly"
                initialYear={2026}
                initialMonth={12}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: '직접 설정' }));

        const dateInputs = document.querySelectorAll('input[type="date"]');
        expect(dateInputs).toHaveLength(4);

        fireEvent.change(dateInputs[0], { target: { value: '2026-12-01' } });
        fireEvent.change(dateInputs[1], { target: { value: '2026-12-05' } });

        // 기준 기간 5일(12/1~12/5)의 직전 기간은 11/26~11/30이어야 한다.
        expect(dateInputs[2].value).toBe('2026-11-26');
        expect(dateInputs[3].value).toBe('2026-11-30');

        fireEvent.click(screen.getByLabelText('직전 같은 기간'));
        expect(dateInputs[2]).not.toBeDisabled();
        expect(dateInputs[2].value).toBe('2026-11-26');
        expect(dateInputs[3].value).toBe('2026-11-30');

        // 기준 기간 시작일이 종료일보다 늦으면 오류 안내를 표시한다.
        fireEvent.change(dateInputs[0], { target: { value: '2026-12-10' } });
        expect(screen.getByText('기준 기간의 시작일과 종료일을 올바르게 입력해 주세요.')).toBeInTheDocument();
    });

    test('연간 비교 클릭 시 잠금 해제 콜백을 호출하고, 1개 연도만 있으면 비교 불가 안내를 보여준다', () => {
        const singleYearEntries = [sampleEntries[0]];
        const onUnlockYearly = jest.fn((unlock) => unlock());

        render(
            <StatisticsComparePage
                entries={singleYearEntries}
                itemLabels={itemLabels}
                monthlyStartDay={26}
                monthlyEndDay={25}
                initialView="monthly"
                initialYear={2026}
                initialMonth={12}
                onUnlockYearly={onUnlockYearly}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: '연간' }));
        expect(onUnlockYearly).toHaveBeenCalledTimes(1);
        expect(screen.getByText('기록이 있는 연도가 1개(2026년)뿐이라 다른 연도와 비교할 수 없습니다.')).toBeInTheDocument();
    });
});
