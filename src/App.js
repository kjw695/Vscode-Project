// 주방장(DeliveryContext): 데이터 저장/삭제 및 동기화 전담
// 도구(dataHandlers / utils): CSV 변환 및 달력·수익 계산 전담
// 사장님(App.js): 도메인 커스텀 훅과 화면 서브컴포넌트 조율 전담

import React, { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom';
import MessageModal from './components/common/MessageModal';
import FilterModal from './components/DataScreen/FilterModal';
import SystemThemeManager from './components/common/SystemThemeManager';
import LoadingOverlay from './components/common/LoadingOverlay';
import BluecoinsDailySummaryPreview from './components/BluecoinsDailySummaryPreview';
import AdBanner from './AdBanner';
import { DayOffModal } from './components/dayOff/DayOffModal';
import logoImage from './logo.png';

import { useAuth } from './contexts/AuthContext';
import { useDelivery } from './contexts/DeliveryContext';
import { useProfitCalculations } from './hooks/useProfitCalculations';
import useAppBackButton from './hooks/useAppBackButton';
import useKeyboardInset from './hooks/useKeyboardInset';
import { useMigrationOnLogin } from './hooks/useMigrationOnLogin';
import { useAdReward } from './hooks/useAdReward';
import { useNativePlatformAndTheme } from './hooks/useNativePlatformAndTheme';
import { useCloudSettingsSync } from './hooks/useCloudSettingsSync';
import { useOrganizationAndInspectionSchedule } from './hooks/useOrganizationAndInspectionSchedule';
import { useLegacyAndInviteLifecycle } from './hooks/useLegacyAndInviteLifecycle';
import { useEntryAndDataActions } from './hooks/useEntryAndDataActions';

import { calculateData } from './utils/calculator';
import { getSelectedVolume } from './utils/volumeAverage';
import { getTodayLocal, computeYearlyPeriod } from './utils/appCalendarUtils';

import { ScreenLoading } from './components/app/ScreenLoading';
import {
    AdminPageWrapper,
    CalculatorPageWrapper,
    InstallmentPageWrapper
} from './components/app/RoutePageWrappers';
import { isStandaloneAdminHost } from './utils/adminHost';
import { PendingSyncPopover } from './components/app/PendingSyncPopover';
import { UnmigratedLedgerBanner, LegacyImportPromptModal } from './components/app/LegacyImportPromptModal';
import { DataTabContainer } from './components/app/DataTabContainer';
import { MoreSettingsRouter, ExpenseSettingsOverlayModal } from './components/app/MoreSettingsRouter';
import { FloatingActionButtons } from './components/app/FloatingActionButtons';
import { BottomNavigationBar } from './components/app/BottomNavigationBar';

const StatsDisplay = lazy(() => import('./StatsDisplay'));
const StatisticsComparePage = lazy(() => import('./components/statistics/StatisticsComparePage'));
const SearchView = lazy(() => import('./components/SearchView'));
const DailyInspectionView = lazy(() => import('./components/dailyInspection/DailyInspectionView'));
const Main = lazy(() => import('./admin/Main'));

function AppContent() {
    useMigrationOnLogin();
    const navigate = useNavigate();
    const { isLoggedIn, user, profile, isAuthLoading } = useAuth();
    const isAuthReady = !isAuthLoading;
    const { keyboardVisible } = useKeyboardInset();

    // 관리자 홈페이지(/admin)에서 소셜 OAuth 로그인을 시작한 경우 세션 확인 직후 /admin으로 복귀합니다.
    useEffect(() => {
        if (isAuthLoading || !isLoggedIn) return;
        try {
            if (localStorage.getItem('returnToAdminHomepage') === 'true') {
                localStorage.removeItem('returnToAdminHomepage');
                navigate('/admin', { replace: true });
            }
        } catch (error) {
            // 저장소 접근 제한 환경 무시
        }
    }, [isAuthLoading, isLoggedIn, navigate]);

    const {
        entries,
        saveEntry,
        deleteEntry,
        deletePersonalData,
        importStrictly,
        isDataLoaded,
        pendingSyncCount,
        syncPendingData
    } = useDelivery();

    // --- 화면 탭 및 모달 상태 ---
    const [showAdminCenter, setShowAdminCenter] = useState(false);
    const [selectedMainTab, setSelectedMainTab] = useState('home');
    const [activeContentTab, setActiveContentTab] = useState('bluecoinsDailySummary');
    const [homeVisitKey, setHomeVisitKey] = useState(0);
    const [moreSubView, setMoreSubView] = useState('main');
    const [autoEditAccountProfile, setAutoEditAccountProfile] = useState(false);
    const [returnToCampNumbering, setReturnToCampNumbering] = useState(false);
    const [returnToDataEntryAfterUnitPrice, setReturnToDataEntryAfterUnitPrice] = useState(false);

    const [isFabVisible, setIsFabVisible] = useState(false);
    const [isEstimatedSalaryVisible, setIsEstimatedSalaryVisible] = useState(false);
    const [activeDataTab, setActiveDataTab] = useState('entry');
    const [initialExpenseTab, setInitialExpenseTab] = useState('income');
    const [bluecoinsSelectedDate, setBluecoinsSelectedDate] = useState('');
    const [isExpenseSettingsModalOpen, setIsExpenseSettingsModalOpen] = useState(false);

    // --- 데이터 입력 폼 및 필터 상태 ---
    const [date, setDate] = useState(getTodayLocal());
    const [formData, setFormData] = useState({});
    const [formType, setFormType] = useState('income');
    const [entryToEdit, setEntryToEdit] = useState(null);

    const [statisticsView, setStatisticsView] = useState('monthly');
    const [monthlyStatsSubTab, setMonthlyStatsSubTab] = useState('overview');
    const [isStatisticsCompareOpen, setIsStatisticsCompareOpen] = useState(false);

    const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
    const [isDayOffModalOpen, setIsDayOffModalOpen] = useState(false);
    const [filters, setFilters] = useState({ period: 'all', startDate: '', endDate: '', type: 'all' });

    // --- 공통 메시지 모달 및 로딩 오버레이 상태 ---
    const [modalState, setModalState] = useState({ isOpen: false, content: '', type: 'info', onConfirm: null });
    const [isLoading, setIsLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState('');

    const showMessage = useCallback((msg) => {
        setModalState({ isOpen: true, content: msg, type: 'info', onConfirm: null });
    }, []);
    const showConfirmation = useCallback((msg, onConfirmAction) => {
        setModalState({ isOpen: true, content: msg, type: 'confirm', onConfirm: onConfirmAction });
    }, []);
    const closeModal = useCallback(() => {
        setModalState({ isOpen: false, content: '', type: 'info', onConfirm: null });
    }, []);
    const handleConfirm = () => {
        if (modalState.onConfirm) modalState.onConfirm();
        closeModal();
    };
    const handleApplyFilters = (newFilters) => {
        setFilters(newFilters);
        setIsFilterModalOpen(false);
    };

    const dateInputRef = useRef(null);
    const mainTouchStartX = useRef(null);
    const mainTouchStartY = useRef(null);
    const mainTouchStartScrollTop = useRef(0);
    const mainScrollContainerRef = useRef(null);

    // --- 1. 네이티브 플랫폼, 광고 인셋, 다크모드 및 앱 업데이트 훅 ---
    const {
        isIOS,
        isAndroid,
        androidWindowInsets,
        androidWindowInsetsReady,
        isDarkMode,
        toggleDarkMode,
        isTopBannerVisible,
        androidMainContentTopInset
    } = useNativePlatformAndTheme({
        selectedMainTab,
        activeContentTab,
        isLoggedIn
    });

    // --- 2. 계정 설정 로컬/클라우드 동기화 및 단가·기간 관리 훅 ---
    const {
        unitPrice,
        setUnitPrice,
        targetItemKey,
        setTargetItemKey,
        goalAmount,
        setGoalAmount,
        selectedInsurance,
        setSelectedInsurance,
        selectedItemsForAverage,
        setSelectedItemsForAverage,
        selectedMonth,
        setSelectedMonth,
        selectedYear,
        setSelectedYear,
        calendarMode,
        setCalendarMode,
        homeCalendarDesign,
        homeCalendarVolumeItems,
        homeCalendarVolumeDisplayMode,
        setHomeCalendarVolumeDisplayMode,
        homeCalendarVolumeGroups,
        setHomeCalendarVolumeGroups,
        homeSummaryLayout,
        setHomeSummaryLayout,
        favoriteUnitPrices,
        setFavoriteUnitPrices,
        adminFavoritePricesInput,
        setAdminFavoritePricesInput,
        unitPriceSettingsRevision,
        isNewCustomerPriceSetup,
        setIsNewCustomerPriceSetup,
        monthlyStartDay,
        monthlyEndDay,
        adminMonthlyStartDayInput,
        setAdminMonthlyStartDayInput,
        adminMonthlyEndDayInput,
        setAdminMonthlyEndDayInput,
        expenseConfig,
        incomeConfig,
        currentCalendarDate,
        setCurrentCalendarDate,
        markEntryDraftActive,
        isEntryDraftActive,
        releaseEntryDraft,
        saveSettingsToLocal,
        handleUpdateIncomeConfig,
        handleUpdateExpenseConfig,
        handleSaveFavoritePrices,
        handleSaveMonthlyPeriodSettings,
        handleMonthChange,
        handleTodayClick,
        handleResetToCurrentMonth
    } = useCloudSettingsSync({
        user,
        isAuthLoading,
        isDataLoaded,
        entriesLength: entries.length,
        activeContentTab,
        showMessage
    });

    // --- 3. 미병합 기존 장부 안내, 알림 클릭, 초대코드 및 계정 복귀 라이프사이클 훅 ---
    const handleOpenDailyInspectionFromNotification = useCallback(() => {
        setSelectedMainTab('home');
        setActiveContentTab('dailyInspection');
    }, []);
    const handleOpenTeamInviteScreen = useCallback(() => {
        setSelectedMainTab('more');
        setActiveContentTab('adminSettings');
        setMoreSubView('team');
    }, []);
    const handleOpenReturnToAccountScreen = useCallback(() => {
        setSelectedMainTab('more');
        setActiveContentTab('adminSettings');
        setMoreSubView('account');
    }, []);

    const {
        showPendingSyncNotice,
        isPendingSyncDetailsOpen,
        setIsPendingSyncDetailsOpen,
        isPendingSyncRunning,
        setIsPendingSyncRunning,
        showLegacyImportPrompt,
        setShowLegacyImportPrompt,
        unmigratedLedgerCount,
        legacyImportPromptSummary
    } = useLegacyAndInviteLifecycle({
        user,
        isLoggedIn,
        isAuthLoading,
        pendingSyncCount,
        onOpenDailyInspection: handleOpenDailyInspectionFromNotification,
        onOpenTeamInvite: handleOpenTeamInviteScreen,
        onOpenAccount: handleOpenReturnToAccountScreen
    });

    // --- 4. 데이터 입출력(입력·수정·삭제·CSV) 및 설정 초기화·데이터 삭제 액션 훅 ---
    const {
        handleInputChange,
        handleLocalCsvImport,
        handleSubmit,
        handleEdit,
        handleDelete,
        handleResetSettingsRequest,
        handleDeleteGuestLedgerRequest,
        handleDeleteAllDataRequest,
        handleDateChange,
        handleLogout,
        handleCalendarDateClick,
        handleNavigateToDataEntry
    } = useEntryAndDataActions({
        user,
        isLoggedIn,
        entries,
        saveEntry,
        deleteEntry,
        deletePersonalData,
        importStrictly,
        selectedMainTab,
        setSelectedMainTab,
        setActiveContentTab,
        setActiveDataTab,
        setIsFabVisible,
        setFilters,
        date,
        setDate,
        unitPrice,
        setUnitPrice,
        formData,
        setFormData,
        formType,
        setFormType,
        entryToEdit,
        setEntryToEdit,
        favoriteUnitPrices,
        setFavoriteUnitPrices,
        setAdminFavoritePricesInput,
        setIsNewCustomerPriceSetup,
        setHomeSummaryLayout,
        expenseConfig,
        markEntryDraftActive,
        releaseEntryDraft,
        showMessage,
        showConfirmation,
        setIsLoading
    });

    // 홈 요약 화면을 벗어나면 당겨서 보는 예상 월급 패널을 닫습니다.
    useEffect(() => {
        if (selectedMainTab !== 'home' || activeContentTab !== 'bluecoinsDailySummary') {
            setIsEstimatedSalaryVisible(false);
        }
    }, [selectedMainTab, activeContentTab]);

    // 데이터관리 진입 시 더보기 화면에서 유지된 바깥 스크롤 위치를 초기화합니다.
    useEffect(() => {
        if (activeContentTab === 'adminSettings' && moreSubView === 'data') {
            mainScrollContainerRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        }
    }, [activeContentTab, moreSubView]);

    const { handleProtectedTabClick } = useAdReward({
        showConfirmation,
        showMessage,
        setIsLoading,
        setLoadingMessage,
        setStatisticsView
    });

    // --- 통계 및 필터링 계산 ---
    const itemLabels = useMemo(() => {
        const labels = {};
        if (incomeConfig) {
            incomeConfig.forEach((item) => {
                labels[item.key] = item.label;
            });
        }
        if (expenseConfig) {
            expenseConfig.forEach((item) => {
                labels[item.key] = item.label;
            });
        }
        return labels;
    }, [incomeConfig, expenseConfig]);

    const profitData = useProfitCalculations(
        entries,
        selectedMonth,
        selectedYear,
        monthlyStartDay,
        monthlyEndDay,
        'local-user',
        itemLabels
    ) || {};

    const {
        monthlyProfit = {
            netProfit: 0,
            totalWorkingDays: 0,
            totalVolume: 0,
            totalFreshBag: 0,
            dailyAverageVolume: 0,
            dailyBreakdown: {}
        },
        yearlyProfit = {},
        cumulativeProfit = {},
        previousMonthlyProfit = {
            totalWorkingDays: 0,
            totalVolume: 0,
            totalFreshBag: 0,
            dailyAverageVolume: 0
        }
    } = profitData;

    const averageDailyVolumeForCalendar = Number(monthlyProfit.totalWorkingDays) > 0
        ? getSelectedVolume(monthlyProfit, selectedItemsForAverage) / Number(monthlyProfit.totalWorkingDays)
        : 0;

    const finalFilteredEntries = useMemo(() => {
        const filtered = entries.filter((entry) => {
            const stats = calculateData([entry], itemLabels);
            const typeMatch = filters.type === 'all' ||
                (filters.type === 'income' && stats.totalRevenue > 0) ||
                (filters.type === 'expense' && stats.totalExpenses > 0);
            if (!typeMatch) return false;
            if (filters.period === 'all' || !filters.startDate || !filters.endDate) return true;
            return entry.date >= filters.startDate && entry.date <= filters.endDate;
        });
        return filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
    }, [entries, filters, itemLabels]);

    // --- 5. 회사 근무표, 휴무 신청 상태, 일상점검 알림 및 달력 날짜 병합 훅 ---
    const {
        todayInspectionDate,
        todayInspectionRecord,
        setTodayInspectionRecord,
        organizationDayOffEntriesForData,
        reminderOffDates,
        dailyInspectionScheduleStatus,
        calendarDaysWithDayOff
    } = useOrganizationAndInspectionSchedule({
        user,
        profile,
        isAuthReady,
        isDataLoaded,
        activeContentTab,
        entries,
        filters,
        currentCalendarDate,
        monthlyStartDay,
        monthlyEndDay,
        monthlyProfit,
        incomeConfig,
        itemLabels,
        selectedItemsForAverage,
        homeCalendarVolumeItems
    });

    const yearlyPeriod = useMemo(
        () => computeYearlyPeriod({ selectedYear, monthlyStartDay, monthlyEndDay }),
        [selectedYear, monthlyStartDay, monthlyEndDay]
    );
    const cumulativePeriod = null;

    // 휴무 달력에서 현재 진행 중인 작업을 Android 뒤로가기로 취소할 수 있게 연결합니다.
    const dayOffBackHandlerRef = useRef(null);
    const registerDayOffBackHandler = useCallback((handler) => {
        dayOffBackHandlerRef.current = handler;
        return () => {
            if (dayOffBackHandlerRef.current === handler) {
                dayOffBackHandlerRef.current = null;
            }
        };
    }, []);
    const handleDayOffBack = useCallback(() => {
        const handler = dayOffBackHandlerRef.current;
        return typeof handler === 'function' ? handler() : false;
    }, []);

    useAppBackButton({
        handleDayOffBack,
        isDayOffModalOpen,
        setIsDayOffModalOpen,
        modalState,
        closeModal,
        showConfirmation,
        isFilterModalOpen,
        setIsFilterModalOpen,
        isExpenseSettingsModalOpen,
        setIsExpenseSettingsModalOpen,
        moreSubView,
        setMoreSubView,
        selectedMainTab,
        setSelectedMainTab,
        activeContentTab,
        setActiveContentTab,
        isStatisticsCompareOpen,
        setIsStatisticsCompareOpen,
        isEditing: Boolean(entryToEdit),
        closeEditMode: () => {
            showConfirmation('수정 중입니다.\n 저장하지 않고 나가시겠습니까?', () => {
                releaseEntryDraft();
                setEntryToEdit(null);
                setUnitPrice('');
                setFormData({});
                setFormType('income');
                setActiveDataTab('list');
            });
        }
    });

    const navigateToAccountWithScrollReset = () => {
        setSelectedMainTab('more');
        setActiveContentTab('adminSettings');
        setMoreSubView('account');
        setIsFabVisible(false);
        mainScrollContainerRef.current?.scrollTo(0, 0);
    };

    // 데이터 로딩 중이면 스플래시 스크린(로딩 화면)을 표시합니다.
    if (!isDataLoaded || isAuthLoading || (isAndroid && !androidWindowInsetsReady)) {
        return (
            <div className={`fixed inset-0 w-full h-full flex flex-col items-center justify-center ${isDarkMode ? 'bg-[#111827]' : 'bg-white'}`}>
                <div className="animate-pulse flex flex-col items-center">
                    <img src={logoImage} alt="Loading..." className="w-24 h-24 mb-4" />
                    <p className={`text-lg font-semibold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                        데이터 불러오는 중...
                    </p>
                </div>
            </div>
        );
    }

    // 관리자 센터 수동 오픈 시 전체화면으로 전환합니다.
    if (showAdminCenter) {
        return (
            <Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white text-sm text-gray-500">관리자 화면을 불러오는 중...</div>}>
                <Main onBack={() => setShowAdminCenter(false)} />
            </Suspense>
        );
    }

    return (
        <div
            className={`fixed inset-0 w-full h-full font-sans flex flex-col items-center ${
                isDarkMode ? 'bg-[#111827] text-gray-100' : 'bg-white text-gray-800'
            }`}
            style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                paddingTop: isIOS
                    ? (selectedMainTab === 'more' || activeContentTab === 'dailyInspection'
                        ? 'calc(env(safe-area-inset-top) + 60px)'
                        : selectedMainTab === 'search'
                            ? 'calc(env(safe-area-inset-top) + 30px)'
                            : 'calc(env(safe-area-inset-top) + 10px)')
                    : isAndroid
                        ? androidMainContentTopInset
                        : (selectedMainTab === 'more' || selectedMainTab === 'search' || activeContentTab === 'dailyInspection'
                            ? 'var(--deliverytracker-top-banner-inset, 70px)'
                            : '25.5px'),
                paddingBottom: isIOS ? 'env(safe-area-inset-bottom)' : '0px',
                marginTop: '0px !important',
                marginBottom: '0px !important',
                backgroundColor: isDarkMode ? '#111827' : '#ffffff',
                zIndex: 0
            }}
        >
            <SystemThemeManager isDarkMode={isDarkMode} />

            <PendingSyncPopover
                isLoggedIn={isLoggedIn}
                pendingSyncCount={pendingSyncCount}
                showPendingSyncNotice={showPendingSyncNotice}
                isPendingSyncDetailsOpen={isPendingSyncDetailsOpen}
                setIsPendingSyncDetailsOpen={setIsPendingSyncDetailsOpen}
                isPendingSyncRunning={isPendingSyncRunning}
                setIsPendingSyncRunning={setIsPendingSyncRunning}
                syncPendingData={syncPendingData}
                showMessage={showMessage}
                isDarkMode={isDarkMode}
            />

            <div
                ref={mainScrollContainerRef}
                className={`w-full h-full overflow-y-auto ${keyboardVisible ? 'pb-4' : 'pb-20'}`}
                onClick={(e) => {
                    if (e.target.closest('button') || e.target.closest('input')) return;
                    setIsFabVisible((prev) => !prev);
                }}
                onTouchStart={(e) => {
                    mainTouchStartX.current = e.targetTouches[0].clientX;
                    mainTouchStartY.current = e.targetTouches[0].clientY;
                    mainTouchStartScrollTop.current = mainScrollContainerRef.current?.scrollTop || 0;
                }}
                onTouchEnd={(e) => {
                    if (mainTouchStartY.current === null || mainTouchStartX.current === null) return;
                    const endX = e.changedTouches[0].clientX;
                    const endY = e.changedTouches[0].clientY;

                    const deltaX = mainTouchStartX.current - endX;
                    const deltaY = mainTouchStartY.current - endY;
                    const startedAtTop = mainTouchStartScrollTop.current <= 2;
                    const isHomeSummary = selectedMainTab === 'home' && activeContentTab === 'bluecoinsDailySummary';

                    // 세로 스와이프만 처리합니다. 홈 최상단에서 아래로 당기면 예상 월급 패널을 표시합니다.
                    if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 40) {
                        if (deltaY > 0) {
                            if (isEstimatedSalaryVisible) {
                                setIsEstimatedSalaryVisible(false);
                            } else {
                                setIsFabVisible(true);
                            }
                        } else if (isHomeSummary && startedAtTop && homeSummaryLayout?.pullDownPanel?.enabled !== false) {
                            setIsEstimatedSalaryVisible(true);
                            setIsFabVisible(false);
                        } else {
                            setIsFabVisible(false);
                        }
                    }

                    mainTouchStartX.current = null;
                    mainTouchStartY.current = null;
                    mainTouchStartScrollTop.current = 0;
                }}
            >
                {isAuthReady && (
                    <>
                        <UnmigratedLedgerBanner
                            isLoggedIn={isLoggedIn}
                            unmigratedLedgerCount={unmigratedLedgerCount}
                            selectedMainTab={selectedMainTab}
                            isDarkMode={isDarkMode}
                            onGoToAccount={navigateToAccountWithScrollReset}
                        />

                        {activeContentTab === 'dailyInspection' && (
                            <Suspense fallback={<ScreenLoading />}>
                                <DailyInspectionView
                                    date={todayInspectionDate}
                                    userId={user?.id}
                                    profile={profile}
                                    isDarkMode={isDarkMode}
                                    isAndroid={isAndroid}
                                    scheduleStatus={dailyInspectionScheduleStatus}
                                    reminderOffDates={reminderOffDates}
                                    onSaved={(record) => setTodayInspectionRecord(record ? { ...record, completed: true } : null)}
                                    onBack={() => setActiveContentTab('bluecoinsDailySummary')}
                                />
                            </Suspense>
                        )}

                        {activeContentTab === 'bluecoinsDailySummary' && (
                            <BluecoinsDailySummaryPreview
                                entries={entries}
                                showEstimatedSalary={isEstimatedSalaryVisible}
                                onCloseEstimatedSalary={() => setIsEstimatedSalaryVisible(false)}
                                onBlankAreaClick={() => setIsFabVisible((visible) => !visible)}
                                monthlyProfit={monthlyProfit}
                                previousMonthlyProfit={previousMonthlyProfit}
                                selectedMonth={selectedMonth}
                                monthlyEndDay={monthlyEndDay}
                                goal={goalAmount}
                                selectedItemsForAverage={selectedItemsForAverage}
                                itemLabels={itemLabels}
                                isDarkMode={isDarkMode}
                                dailyInspectionScheduleStatus={dailyInspectionScheduleStatus}
                                dailyInspectionComplete={Boolean(todayInspectionRecord?.completed)}
                                onOpenDailyInspection={() => setActiveContentTab('dailyInspection')}
                                currentCalendarDate={currentCalendarDate}
                                calendarDays={calendarDaysWithDayOff}
                                calendarMode={calendarMode}
                                onToggleCalendarMode={(mode) => setCalendarMode(mode)}
                                onMonthChange={handleMonthChange}
                                onToday={handleTodayClick}
                                onOpenDayOff={() => setIsDayOffModalOpen(true)}
                                onSelectedDateChange={setBluecoinsSelectedDate}
                                resetToTodayKey={homeVisitKey}
                                onCalendarDateSelect={(dateKey, isSameDate) => {
                                    setBluecoinsSelectedDate(dateKey);
                                    setIsFabVisible((visible) => (isSameDate ? !visible : true));
                                }}
                                onRequestEditDate={(dateKey) => {
                                    const [, month, day] = dateKey.split('-');
                                    showConfirmation(`${Number(month)}월 ${Number(day)}일 수정하시겠습니까?`, () => {
                                        setIsFabVisible(false);
                                        handleCalendarDateClick(dateKey);
                                    });
                                }}
                                onEditEntry={(entry) => {
                                    setIsFabVisible(false);
                                    handleEdit(entry);
                                }}
                                onDeleteEntry={handleDelete}
                                homeCalendarDesign={homeCalendarDesign}
                                homeCalendarVolumeItems={homeCalendarVolumeItems}
                                homeCalendarVolumeGroups={homeCalendarVolumeGroups}
                                homeCalendarVolumeDisplayMode={homeCalendarVolumeDisplayMode}
                                homeSummaryLayout={homeSummaryLayout}
                                incomeConfig={incomeConfig}
                            />
                        )}

                        {activeContentTab === 'dataEntry' && (
                            <DataTabContainer
                                activeDataTab={activeDataTab}
                                setActiveDataTab={setActiveDataTab}
                                formType={formType}
                                setFormType={setFormType}
                                setFilters={setFilters}
                                filters={filters}
                                isDarkMode={isDarkMode}
                                entries={entries}
                                handleSubmit={handleSubmit}
                                date={date}
                                setDate={setDate}
                                handleDateChange={handleDateChange}
                                dateInputRef={dateInputRef}
                                entryToEdit={entryToEdit}
                                unitPrice={unitPrice}
                                setUnitPrice={setUnitPrice}
                                formData={formData}
                                setFormData={setFormData}
                                handleInputChange={handleInputChange}
                                incomeConfig={incomeConfig}
                                expenseConfig={expenseConfig}
                                favoriteUnitPrices={favoriteUnitPrices}
                                unitPriceSettingsRevision={unitPriceSettingsRevision}
                                markEntryDraftActive={markEntryDraftActive}
                                isEntryDraftActive={isEntryDraftActive}
                                isNewCustomerPriceSetup={isNewCustomerPriceSetup}
                                onOpenUnitPriceSettings={() => {
                                    setReturnToDataEntryAfterUnitPrice(true);
                                    mainScrollContainerRef.current?.scrollTo(0, 0);
                                    setSelectedMainTab('more');
                                    setActiveContentTab('adminSettings');
                                    setMoreSubView('unitPrice');
                                    setIsFabVisible(false);
                                }}
                                onGoToExpenseSettings={() => {
                                    setInitialExpenseTab('expense');
                                    setIsExpenseSettingsModalOpen(true);
                                }}
                                finalFilteredEntries={finalFilteredEntries}
                                organizationDayOffEntriesForData={organizationDayOffEntriesForData}
                                itemLabels={itemLabels}
                                handleEdit={handleEdit}
                                handleDelete={handleDelete}
                                onOpenFilter={() => setIsFilterModalOpen(true)}
                            />
                        )}

                        {activeContentTab === 'statistics' && (
                            <Suspense fallback={<ScreenLoading />}>
                                {isStatisticsCompareOpen ? (
                                    <StatisticsComparePage
                                        entries={entries}
                                        itemLabels={itemLabels}
                                        monthlyStartDay={monthlyStartDay}
                                        monthlyEndDay={monthlyEndDay}
                                        isDarkMode={isDarkMode}
                                        initialView={statisticsView}
                                        initialYear={
                                            statisticsView === 'monthly'
                                                ? (Number(String(selectedMonth).slice(0, 4)) || currentCalendarDate.getFullYear())
                                                : selectedYear
                                        }
                                        initialMonth={Number(String(selectedMonth).slice(5, 7)) || (currentCalendarDate.getMonth() + 1)}
                                        onUnlockYearly={(onUnlocked) => handleProtectedTabClick('yearly', onUnlocked)}
                                        onClose={() => setIsStatisticsCompareOpen(false)}
                                    />
                                ) : (
                                    <StatsDisplay
                                        statisticsView={statisticsView}
                                        setStatisticsView={setStatisticsView}
                                        handleMonthChange={handleMonthChange}
                                        selectedYear={selectedYear}
                                        currentCalendarDate={currentCalendarDate}
                                        monthlyProfit={monthlyProfit}
                                        yearlyProfit={yearlyProfit}
                                        cumulativeProfit={cumulativeProfit}
                                        previousMonthlyProfit={previousMonthlyProfit}
                                        isDarkMode={isDarkMode}
                                        showMessage={showMessage}
                                        monthlyStatsSubTab={monthlyStatsSubTab}
                                        setMonthlyStatsSubTab={setMonthlyStatsSubTab}
                                        setSelectedYear={setSelectedYear}
                                        yearlyPeriod={yearlyPeriod}
                                        cumulativePeriod={cumulativePeriod}
                                        setSelectedMonth={setSelectedMonth}
                                        setCurrentCalendarDate={setCurrentCalendarDate}
                                        onProtectedTabClick={handleProtectedTabClick}
                                        selectedItemsForAverage={selectedItemsForAverage}
                                        onOpenCompare={() => handleProtectedTabClick('compare', () => setIsStatisticsCompareOpen(true))}
                                    />
                                )}
                            </Suspense>
                        )}

                        {activeContentTab === 'search' && (
                            <Suspense fallback={<ScreenLoading />}>
                                <SearchView
                                    entries={entries}
                                    itemLabels={itemLabels}
                                    isDarkMode={isDarkMode}
                                    isAndroid={isAndroid}
                                    onEdit={handleEdit}
                                    onDelete={handleDelete}
                                />
                            </Suspense>
                        )}

                        {activeContentTab === 'adminSettings' && (
                            <MoreSettingsRouter
                                isAndroid={isAndroid}
                                isDarkMode={isDarkMode}
                                toggleDarkMode={toggleDarkMode}
                                moreSubView={moreSubView}
                                setMoreSubView={setMoreSubView}
                                setSelectedMainTab={setSelectedMainTab}
                                setActiveContentTab={setActiveContentTab}
                                setActiveDataTab={setActiveDataTab}
                                setShowAdminCenter={setShowAdminCenter}
                                autoEditAccountProfile={autoEditAccountProfile}
                                setAutoEditAccountProfile={setAutoEditAccountProfile}
                                returnToCampNumbering={returnToCampNumbering}
                                setReturnToCampNumbering={setReturnToCampNumbering}
                                returnToDataEntryAfterUnitPrice={returnToDataEntryAfterUnitPrice}
                                setReturnToDataEntryAfterUnitPrice={setReturnToDataEntryAfterUnitPrice}
                                handleLogout={handleLogout}
                                showMessage={showMessage}
                                androidMainContentTopInset={androidMainContentTopInset}
                                monthlyStartDay={monthlyStartDay}
                                monthlyEndDay={monthlyEndDay}
                                selectedMonth={selectedMonth}
                                user={user}
                                profile={profile}
                                homeCalendarDesign={homeCalendarDesign}
                                currentCalendarDate={currentCalendarDate}
                                calendarDaysWithDayOff={calendarDaysWithDayOff}
                                calendarMode={calendarMode}
                                setCalendarMode={setCalendarMode}
                                handleMonthChange={handleMonthChange}
                                handleTodayClick={handleTodayClick}
                                homeCalendarVolumeGroups={homeCalendarVolumeGroups}
                                setHomeCalendarVolumeGroups={setHomeCalendarVolumeGroups}
                                homeCalendarVolumeDisplayMode={homeCalendarVolumeDisplayMode}
                                setHomeCalendarVolumeDisplayMode={setHomeCalendarVolumeDisplayMode}
                                incomeConfig={incomeConfig}
                                expenseConfig={expenseConfig}
                                handleUpdateIncomeConfig={handleUpdateIncomeConfig}
                                handleUpdateExpenseConfig={handleUpdateExpenseConfig}
                                averageDailyVolumeForCalendar={averageDailyVolumeForCalendar}
                                registerDayOffBackHandler={registerDayOffBackHandler}
                                adminFavoritePricesInput={adminFavoritePricesInput}
                                setAdminFavoritePricesInput={setAdminFavoritePricesInput}
                                handleSaveFavoritePrices={handleSaveFavoritePrices}
                                favoriteUnitPrices={favoriteUnitPrices}
                                targetItemKey={targetItemKey}
                                setTargetItemKey={setTargetItemKey}
                                adminMonthlyStartDayInput={adminMonthlyStartDayInput}
                                setAdminMonthlyStartDayInput={setAdminMonthlyStartDayInput}
                                adminMonthlyEndDayInput={adminMonthlyEndDayInput}
                                setAdminMonthlyEndDayInput={setAdminMonthlyEndDayInput}
                                handleSaveMonthlyPeriodSettings={handleSaveMonthlyPeriodSettings}
                                isLoggedIn={isLoggedIn}
                                entries={entries}
                                handleLocalCsvImport={handleLocalCsvImport}
                                handleResetSettingsRequest={handleResetSettingsRequest}
                                handleDeleteAllDataRequest={handleDeleteAllDataRequest}
                                handleDeleteGuestLedgerRequest={handleDeleteGuestLedgerRequest}
                                homeSummaryLayout={homeSummaryLayout}
                                setHomeSummaryLayout={setHomeSummaryLayout}
                                saveSettingsToLocal={saveSettingsToLocal}
                                goalAmount={goalAmount}
                                setGoalAmount={setGoalAmount}
                                selectedInsurance={selectedInsurance}
                                setSelectedInsurance={setSelectedInsurance}
                                bluecoinsSelectedDate={bluecoinsSelectedDate}
                                selectedItemsForAverage={selectedItemsForAverage}
                                setSelectedItemsForAverage={setSelectedItemsForAverage}
                            />
                        )}
                    </>
                )}
            </div>

            <FloatingActionButtons
                activeContentTab={activeContentTab}
                activeDataTab={activeDataTab}
                filters={filters}
                isFabVisible={isFabVisible}
                setIsFabVisible={setIsFabVisible}
                isDarkMode={isDarkMode}
                bluecoinsSelectedDate={bluecoinsSelectedDate}
                releaseEntryDraft={releaseEntryDraft}
                setSelectedMainTab={setSelectedMainTab}
                setActiveContentTab={setActiveContentTab}
                setActiveDataTab={setActiveDataTab}
                setMoreSubView={setMoreSubView}
                setEntryToEdit={setEntryToEdit}
                setDate={setDate}
                setUnitPrice={setUnitPrice}
                setFormData={setFormData}
                setFormType={setFormType}
                handleNavigateToDataEntry={handleNavigateToDataEntry}
            />

            <BottomNavigationBar
                isAuthReady={isAuthReady}
                keyboardVisible={keyboardVisible}
                isDarkMode={isDarkMode}
                selectedMainTab={selectedMainTab}
                setSelectedMainTab={setSelectedMainTab}
                setActiveContentTab={setActiveContentTab}
                setActiveDataTab={setActiveDataTab}
                setMoreSubView={setMoreSubView}
                setFilters={setFilters}
                setEntryToEdit={setEntryToEdit}
                setFormType={setFormType}
                setDate={setDate}
                setIsStatisticsCompareOpen={setIsStatisticsCompareOpen}
                setStatisticsView={setStatisticsView}
                setMonthlyStatsSubTab={setMonthlyStatsSubTab}
                setHomeVisitKey={setHomeVisitKey}
                setIsFabVisible={setIsFabVisible}
                handleResetToCurrentMonth={handleResetToCurrentMonth}
                mainScrollContainerRef={mainScrollContainerRef}
            />

            <FilterModal
                isOpen={isFilterModalOpen}
                onClose={() => setIsFilterModalOpen(false)}
                onApply={handleApplyFilters}
                initialFilters={filters}
                isDarkMode={isDarkMode}
                entries={entries}
            />

            <ExpenseSettingsOverlayModal
                isOpen={isExpenseSettingsModalOpen}
                initialTab={initialExpenseTab}
                onClose={() => setIsExpenseSettingsModalOpen(false)}
                isDarkMode={isDarkMode}
                expenseConfig={expenseConfig}
                handleUpdateExpenseConfig={handleUpdateExpenseConfig}
                incomeConfig={incomeConfig}
                handleUpdateIncomeConfig={handleUpdateIncomeConfig}
                onNavigateToMoreView={(view, key) => {
                    setIsExpenseSettingsModalOpen(false);
                    setSelectedMainTab('more');
                    setActiveContentTab('adminSettings');
                    setMoreSubView(view);
                    if (key) setTargetItemKey(key);
                }}
            />

            <LoadingOverlay
                isLoading={isLoading}
                loadingMessage={loadingMessage}
                logoImage={logoImage}
            />

            <LegacyImportPromptModal
                showLegacyImportPrompt={showLegacyImportPrompt}
                isLoggedIn={isLoggedIn}
                user={user}
                isDarkMode={isDarkMode}
                legacyImportPromptSummary={legacyImportPromptSummary}
                onClose={() => setShowLegacyImportPrompt(false)}
                onConfirmGoToAccount={() => {
                    setShowLegacyImportPrompt(false);
                    navigateToAccountWithScrollReset();
                }}
            />

            <AdBanner
                isVisible={isTopBannerVisible}
                activeTab={activeContentTab === 'dailyInspection' ? 'dailyInspection' : selectedMainTab}
                androidWindowInsets={androidWindowInsets}
                androidWindowInsetsReady={androidWindowInsetsReady}
            />

            <MessageModal
                isOpen={modalState.isOpen}
                content={modalState.content}
                type={modalState.type}
                onConfirm={handleConfirm}
                onClose={closeModal}
                isDarkMode={isDarkMode}
            />

            <DayOffModal
                topInset={androidMainContentTopInset}
                isOpen={isDayOffModalOpen}
                onClose={() => setIsDayOffModalOpen(false)}
                saveEntry={saveEntry}
                isDarkMode={isDarkMode}
                showMessage={showMessage}
                selectedMonth={selectedMonth}
                monthlyStartDay={monthlyStartDay}
                monthlyEndDay={monthlyEndDay}
                entries={entries}
                handleDelete={handleDelete}
                currentUser={user}
                teamId={profile?.organization_id}
                homeCalendarDesign={homeCalendarDesign}
                currentCalendarDate={currentCalendarDate}
                homeCalendarDays={calendarDaysWithDayOff}
                calendarMode={calendarMode}
                onToggleCalendarMode={(mode) => setCalendarMode(mode)}
                onMonthChange={handleMonthChange}
                onToday={handleTodayClick}
                homeCalendarVolumeGroups={homeCalendarVolumeGroups}
                homeCalendarVolumeDisplayMode={homeCalendarVolumeDisplayMode}
                incomeConfig={incomeConfig}
                averageDailyVolume={averageDailyVolumeForCalendar}
                registerBackHandler={registerDayOffBackHandler}
            />
        </div>
    );
}

function App() {
    const standaloneAdmin = isStandaloneAdminHost();

    return (
        <Router>
            <Routes>
                <Route path="/" element={standaloneAdmin ? <AdminPageWrapper /> : <AppContent />} />
                <Route path="/admin" element={<AdminPageWrapper />} />
                <Route path="/admin/*" element={<AdminPageWrapper />} />
                <Route path="/calculator" element={<CalculatorPageWrapper />} />
                <Route path="/installment" element={<InstallmentPageWrapper />} />
                {standaloneAdmin && <Route path="*" element={<AdminPageWrapper />} />}
            </Routes>
        </Router>
    );
}

export default App;
