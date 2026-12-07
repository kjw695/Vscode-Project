import React from 'react';
// The feature under test is the summary layout, not the third-party holiday dataset.
// Mock the package to keep Jest independent from its ESM-only transitive astronomia data file.
jest.mock('date-holidays', () => jest.fn().mockImplementation(() => ({
    getHolidays: () => [],
    isHoliday: () => false
})));
import { fireEvent, render, screen } from '@testing-library/react';
import BluecoinsDailySummaryPreview from './BluecoinsDailySummaryPreview';
import { DEFAULT_HOME_SUMMARY_LAYOUT } from '../utils/homeSummaryLayout';

jest.mock('../hooks/useWeather', () => ({
    useWeather: () => ({
        weatherData: { temp: 12, icon: '☀️' },
        locationName: '청주'
    })
}));

describe('BluecoinsDailySummaryPreview', () => {
    const baseProps = {
        entries: [],
        monthlyProfit: {
            totalRevenue: 4000000,
            totalWorkingDays: 20,
            revenueDetails: {
                배송: { count: 2000, amount: 3600000 },
                반품: { count: 100, amount: 400000 }
            }
        },
        previousMonthlyProfit: {
            totalRevenue: 3000000,
            totalWorkingDays: 20,
            revenueDetails: {
                배송: { count: 1500, amount: 2800000 },
                반품: { count: 100, amount: 200000 }
            }
        },
        selectedMonth: '2026-12',
        monthlyEndDay: 25,
        goal: 7000000,
        selectedItemsForAverage: ['배송', '반품'],
        isDarkMode: false,
        dailyInspectionScheduleStatus: 'work',
        dailyInspectionComplete: true,
        currentCalendarDate: new Date(2026, 11, 1),
        calendarDays: []
    };

    test('기본 배치에서는 윗줄과 아랫줄 모두 4칸을 표시한다', () => {
        render(
            <BluecoinsDailySummaryPreview
                {...baseProps}
                homeSummaryLayout={DEFAULT_HOME_SUMMARY_LAYOUT}
            />
        );

        const topRow = screen.getByTestId('home-summary-topRow');
        const bottomRow = screen.getByTestId('home-summary-bottomRow');
        expect(topRow.firstChild).toHaveStyle({ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' });
        expect(bottomRow.firstChild).toHaveStyle({ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' });
        expect(screen.getByText('출근일')).toBeInTheDocument();
        expect(screen.getByText('휴무일')).toBeInTheDocument();
        expect(screen.getByText('남은 출근일')).toBeInTheDocument();
        expect(screen.getByText('일상점검표')).toBeInTheDocument();
        expect(screen.getByText('일 평균')).toBeInTheDocument();
        expect(screen.getByText('평균 물량')).toBeInTheDocument();
    });

    test('여백 유지(keep) 모드·총 물량·예상월급 배치 및 빈 줄 숨김을 정확히 적용한다', () => {
        const customLayout = {
            topRow: {
                slots: ['workingDays', 'totalVolume', null, 'estimatedSalary'],
                emptyMode: 'keep'
            },
            bottomRow: {
                slots: [null, null, null, null],
                emptyMode: 'keep'
            }
        };

        render(
            <BluecoinsDailySummaryPreview
                {...baseProps}
                homeSummaryLayout={customLayout}
            />
        );

        const topRow = screen.getByTestId('home-summary-topRow');
        expect(topRow.firstChild).toHaveStyle({ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' });
        expect(screen.getByText('총 물량')).toBeInTheDocument();
        expect(topRow).toHaveTextContent('2,100건');
        expect(screen.getByText('예상월급')).toBeInTheDocument();
        expect(screen.queryByTestId('home-summary-bottomRow')).not.toBeInTheDocument();
    });
    test('상세 내역 패널의 빈 공간 클릭은 입력·채번 버튼 표시 상태를 토글한다', () => {
        const onBlankAreaClick = jest.fn();
        const { container } = render(
            <BluecoinsDailySummaryPreview
                {...baseProps}
                onBlankAreaClick={onBlankAreaClick}
                calendarDays={[{
                    date: '2026-12-01',
                    day: 1,
                    isCurrentMonth: true,
                    isToday: false,
                    volume: 0,
                    income: 0
                }]}
                homeSummaryLayout={DEFAULT_HOME_SUMMARY_LAYOUT}
            />
        );

        const calendarDateButton = container.querySelector('[data-calendar-date="2026-12-01"]');
        expect(calendarDateButton).toBeInTheDocument();
        fireEvent.click(calendarDateButton);

        const reportPanel = screen.getByRole('region', { name: /상세 내역/ });
        fireEvent.click(reportPanel);
        expect(onBlankAreaClick).toHaveBeenCalledTimes(1);

        // 실제 조작 버튼은 빈 공간 탭으로 처리하지 않습니다.
        fireEvent.click(screen.getByRole('button', { name: '상세 내역 닫기' }));
        expect(onBlankAreaClick).toHaveBeenCalledTimes(1);
    });

});
