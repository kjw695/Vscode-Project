import React from 'react';
import { Home, BarChart2, List, MoreHorizontal, Search as SearchIcon } from 'lucide-react';
import { getTodayLocal } from '../../utils/appCalendarUtils';

/**
 * 앱 하단 5개 주요 메뉴(데이터, 통계, 홈, 검색, 더보기) 내비게이션 바 컴포넌트입니다.
 */
export function BottomNavigationBar({
    isAuthReady,
    keyboardVisible,
    isDarkMode,
    selectedMainTab,
    setSelectedMainTab,
    setActiveContentTab,
    setActiveDataTab,
    setMoreSubView,
    setFilters,
    setEntryToEdit,
    setFormType,
    setDate,
    setIsStatisticsCompareOpen,
    setStatisticsView,
    setMonthlyStatsSubTab,
    setHomeVisitKey,
    setIsFabVisible,
    handleResetToCurrentMonth,
    mainScrollContainerRef
}) {
    if (!isAuthReady || keyboardVisible) {
        return null;
    }

    const getTabClassName = (tabKey) => (
        `flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${
            selectedMainTab === tabKey
                ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50')
                : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')
        }`
    );

    return (
        <div
            id="main-bottom-nav"
            className={`fixed bottom-0 left-0 right-0 w-full ${isDarkMode ? 'bg-gray-800 border-t border-gray-700' : 'bg-white border-t border-gray-200'} shadow-lg flex justify-around py-2 px-4 pb-[env(safe-area-inset-bottom)] z-50 select-none`}
            style={{ WebkitTouchCallout: 'none' }}
        >
            <button
                className={getTabClassName('data')}
                onClick={() => {
                    // 하단 메뉴의 [데이터] 진입 시 전체 기간으로 필터를 초기화합니다.
                    setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' });

                    if (selectedMainTab === 'data') {
                        setEntryToEdit(null);
                        setActiveDataTab('entry');
                        setFormType('income');
                        setDate(getTodayLocal());
                    } else {
                        setSelectedMainTab('data');
                        setActiveContentTab('dataEntry');
                        setActiveDataTab('entry');
                        setFormType('income');
                        setEntryToEdit(null);
                        setDate(getTodayLocal());
                    }
                }}
            >
                <List size={24} /> <span>데이터</span>
            </button>

            <button
                className={getTabClassName('statistics')}
                onClick={() => {
                    setSelectedMainTab('statistics');
                    setActiveContentTab('statistics');
                    setIsStatisticsCompareOpen(false);
                    setStatisticsView('monthly');
                    setMonthlyStatsSubTab('overview');
                    handleResetToCurrentMonth();
                }}
            >
                <BarChart2 size={24} /> <span>통계</span>
            </button>

            <button
                className={getTabClassName('home')}
                onClick={() => {
                    setSelectedMainTab('home');
                    setActiveContentTab('bluecoinsDailySummary');
                    setHomeVisitKey((key) => key + 1);
                    setIsFabVisible(false);
                    handleResetToCurrentMonth();
                }}
            >
                <Home size={24} /> <span>홈</span>
            </button>

            <button
                className={getTabClassName('search')}
                onClick={() => {
                    setSelectedMainTab('search');
                    setActiveContentTab('search');
                }}
            >
                <SearchIcon size={24} /> <span>검색</span>
            </button>

            <button
                className={getTabClassName('more')}
                onClick={() => {
                    mainScrollContainerRef.current?.scrollTo(0, 0);
                    setSelectedMainTab('more');
                    setActiveContentTab('adminSettings');
                    setMoreSubView('main');
                }}
            >
                <MoreHorizontal size={24} /> <span>더보기</span>
            </button>
        </div>
    );
}
