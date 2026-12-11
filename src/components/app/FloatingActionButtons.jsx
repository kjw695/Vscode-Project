import React from 'react';
import { getTodayLocal } from '../../utils/appCalendarUtils';

/**
 * 홈 화면 또는 달력 특정 날짜 목록(custom) 화면에서 우측 하단에 표시되는 [입력] 및 [채번] 플로팅 버튼입니다.
 */
export function FloatingActionButtons({
    activeContentTab,
    activeDataTab,
    filters,
    isFabVisible,
    setIsFabVisible,
    isDarkMode,
    bluecoinsSelectedDate,
    releaseEntryDraft,
    setSelectedMainTab,
    setActiveContentTab,
    setActiveDataTab,
    setMoreSubView,
    setEntryToEdit,
    setDate,
    setUnitPrice,
    setFormData,
    setFormType,
    handleNavigateToDataEntry
}) {
    const shouldRenderFabs = (
        activeContentTab === 'bluecoinsDailySummary' ||
        (activeContentTab === 'dataEntry' && activeDataTab === 'list' && filters.period === 'custom')
    );

    if (!shouldRenderFabs) {
        return null;
    }

    return (
        <>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    if (activeContentTab === 'dataEntry' && activeDataTab === 'list') {
                        // 리스트 화면에서 새 입력을 시작하므로 이전 작성 보호를 해제합니다.
                        releaseEntryDraft();
                        // 현재 보고 있던 날짜를 유지한 채로 입력창을 띄웁니다.
                        setActiveDataTab('entry');
                        setEntryToEdit(null);
                        setUnitPrice('');
                        setFormData({});
                        setFormType('income');
                        // 달력에서 눌러서 들어왔다면(특정 날짜 필터링 상태) 그 날짜를, 아니면 오늘 날짜를 세팅합니다.
                        if (filters.period === 'custom' && filters.startDate === filters.endDate) {
                            setDate(filters.startDate);
                        } else {
                            setDate(getTodayLocal());
                        }
                    } else if (activeContentTab === 'bluecoinsDailySummary') {
                        // 홈 장부형 화면에서 누른 경우 현재 선택한 날짜로 새 입력창을 엽니다.
                        if (isFabVisible) {
                            releaseEntryDraft();
                            setSelectedMainTab('data');
                            setActiveContentTab('dataEntry');
                            setActiveDataTab('entry');
                            setEntryToEdit(null);
                            setDate(bluecoinsSelectedDate || getTodayLocal());
                            setUnitPrice('');
                            setFormData({});
                            setFormType('income');
                        } else {
                            setIsFabVisible(true);
                        }
                    } else if (isFabVisible) {
                        handleNavigateToDataEntry();
                    } else {
                        setIsFabVisible(true);
                    }
                }}
                className={`fixed ${activeContentTab === 'bluecoinsDailySummary' && isFabVisible ? 'z-[90]' : 'z-40'} right-2 px-6 py-2.5 rounded-full shadow-lg transition-all duration-300 flex justify-center items-center font-bold tracking-widest border-2 ${
                    isDarkMode ? 'bg-gray-900 border-yellow-500 text-yellow-400' : 'bg-gray-800 border-gray-700 text-yellow-400'
                } ${isFabVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}
                style={{ bottom: 'calc(70px + env(safe-area-inset-bottom))' }}
            >
                <span>입력</span>
            </button>
            <button
                type="button"
                aria-label="채번 화면 열기"
                onClick={(e) => {
                    e.stopPropagation();
                    setSelectedMainTab('more');
                    setActiveContentTab('adminSettings');
                    setMoreSubView('camp_return_numbering');
                    setIsFabVisible(false);
                }}
                className={`fixed ${activeContentTab === 'bluecoinsDailySummary' && isFabVisible ? 'z-[90]' : 'z-40'} right-2 px-6 py-2.5 rounded-full shadow-lg transition-all duration-300 flex justify-center items-center font-bold tracking-widest border-2 ${
                    isDarkMode ? 'bg-blue-700 border-blue-500 text-white' : 'bg-blue-600 border-blue-700 text-white'
                } ${isFabVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}
                style={{ bottom: 'calc(132px + env(safe-area-inset-bottom))' }}
            >
                <span>채번</span>
            </button>
        </>
    );
}
