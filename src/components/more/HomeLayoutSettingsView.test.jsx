import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import HomeLayoutSettingsView from './HomeLayoutSettingsView';
import { DEFAULT_HOME_SUMMARY_LAYOUT } from '../../utils/homeSummaryLayout';

describe('HomeLayoutSettingsView', () => {
    test('칸 맞바꾸기·비우기·빈칸 방식 선택 후 저장하면 정규화된 배치를 전달한다', () => {
        const handleSave = jest.fn();
        render(
            <HomeLayoutSettingsView
                isDarkMode={false}
                onBack={jest.fn()}
                layout={{
                    ...DEFAULT_HOME_SUMMARY_LAYOUT,
                    bottomRow: { slots: ['dailyAvgIncome', 'avgVolume', null, null], emptyMode: 'fill' }
                }}
                onSave={handleSave}
            />
        );

        // 1) 윗줄 3번 칸(남은 출근일) 비우기
        fireEvent.click(screen.getByRole('button', { name: '윗줄 3번 칸 남은 출근일 비우기' }));

        // 2) 윗줄 빈칸 방식을 '여백 유지'로 변경
        const topRowGroup = screen.getByRole('group', { name: '윗줄 빈칸 표시 방식' });
        const keepButton = topRowGroup.querySelector('button');
        fireEvent.click(keepButton);

        // 3) 아랫줄 3번 빈 칸 선택 후 팔레트에서 '예상월급' 배치
        fireEvent.click(screen.getByRole('button', { name: '아랫줄 3번 칸 빈 칸' }));
        fireEvent.click(screen.getByRole('button', { name: /예상월급.*현재 수익/ }));

        // 4) 저장 클릭 시 반영된 배치 객체 확인 (하단 고정 바 포함)
        expect(screen.getByTestId('home-layout-sticky-actions')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /저장/ }));
        expect(handleSave).toHaveBeenCalledTimes(1);
        expect(handleSave).toHaveBeenCalledWith({
            topRow: {
                slots: ['workingDays', 'dayOff', null, 'inspection'],
                emptyMode: 'keep'
            },
            bottomRow: {
                slots: ['dailyAvgIncome', 'avgVolume', 'estimatedSalary', null],
                emptyMode: 'fill'
            },
            pullDownPanel: {
                enabled: true
            }
        });
    });

    test('초기화는 회원 구분 없이 최신 기본 배치로 돌아간다', () => {
        const handleSave = jest.fn();
        render(
            <HomeLayoutSettingsView
                isDarkMode={false}
                onBack={jest.fn()}
                layout={{
                    ...DEFAULT_HOME_SUMMARY_LAYOUT,
                    bottomRow: { slots: ['dailyAvgIncome', 'avgVolume', null, null], emptyMode: 'fill' }
                }}
                onSave={handleSave}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: '기본 배치로 초기화' }));
        fireEvent.click(screen.getByRole('button', { name: /저장/ }));

        expect(handleSave).toHaveBeenCalledWith(DEFAULT_HOME_SUMMARY_LAYOUT);
    });

    test('당겨서 보기 패널의 사용 여부를 변경해 저장할 수 있다', () => {
        const handleSave = jest.fn();
        render(
            <HomeLayoutSettingsView
                isDarkMode={false}
                onBack={jest.fn()}
                layout={DEFAULT_HOME_SUMMARY_LAYOUT}
                onSave={handleSave}
            />
        );

        // 스위치 끄기
        fireEvent.click(screen.getByRole('switch', { name: '당겨서 보기 패널 사용' }));
        fireEvent.click(screen.getByRole('button', { name: /저장/ }));

        expect(handleSave).toHaveBeenCalledWith({
            ...DEFAULT_HOME_SUMMARY_LAYOUT,
            pullDownPanel: {
                enabled: false
            }
        });
    });

    test('초기화 버튼은 최신 기본 배치로 되돌린다', () => {
        const handleSave = jest.fn();
        render(
            <HomeLayoutSettingsView
                isDarkMode={false}
                onBack={jest.fn()}
                layout={{
                    topRow: { slots: ['totalVolume', null, null, null], emptyMode: 'keep' },
                    bottomRow: { slots: [null, null, null, null], emptyMode: 'keep' }
                }}
                onSave={handleSave}
            />
        );

        expect(screen.getByText('아랫줄 숨김 (4칸 모두 비어 있음)')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '기본 배치로 초기화' }));
        fireEvent.click(screen.getByRole('button', { name: /저장/ }));

        expect(handleSave).toHaveBeenCalledWith(DEFAULT_HOME_SUMMARY_LAYOUT);
    });
});
