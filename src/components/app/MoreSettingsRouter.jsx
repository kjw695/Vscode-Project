import React, { lazy, Suspense } from 'react';
import { showToast } from '../../utils/toast';
import { triggerHaptic } from '../../utils/haptics';
import { exportDataAsCsv } from '../../utils/dataHandlers';
import { normalizeVolumeCalendarGroups } from '../../utils/volumeCalendarGroups';
import {
    normalizeHomeSummaryLayout,
    resolveHomeSummaryLayout
} from '../../utils/homeSummaryLayout';
import { getTodayLocal } from '../../utils/appCalendarUtils';
import { DayOffModal } from '../dayOff/DayOffModal';
import { ScreenLoading } from './ScreenLoading';

const MoreView = lazy(() => import('../more/MoreView'));
const AccountView = lazy(() => import('../more/AccountView'));
const TeamManagementView = lazy(() => import('../team/TeamManagementView'));
const UnitPriceView = lazy(() => import('../more/UnitPriceView'));
const PeriodView = lazy(() => import('../more/PeriodView'));
const DataSettingsView = lazy(() => import('../more/DataSettingsView'));
const ExpenseSettingsView = lazy(() => import('../more/ExpenseSettingsView'));
const HomeLayoutSettingsView = lazy(() => import('../more/HomeLayoutSettingsView'));
const VolumeCalendarSettingsView = lazy(() => import('../more/VolumeCalendarSettingsView'));
const UserGuideView = lazy(() => import('../more/UserGuideView'));
const LegalInfoView = lazy(() => import('../more/LegalInfoView'));
const PrivacyPolicy = lazy(() => import('../more/PrivacyPolicy'));
const OpenSourceLicenses = lazy(() => import('../more/OpenSourceLicenses'));
const ContactView = lazy(() => import('../more/ContactView'));
const GoalSettingsView = lazy(() => import('../more/GoalSettingsView'));
const InsuranceView = lazy(() => import('../more/InsuranceView'));
const CampReturnNumberingView = lazy(() => import('../more/CampReturnNumberingView'));
const AverageItemsView = lazy(() => import('../more/AverageItemsView'));

/**
 * 더보기(adminSettings) 탭의 모든 세부 설정 화면(19개 서브뷰) 라우팅을 담당하는 컴포넌트입니다.
 */
export function MoreSettingsRouter({
    isAndroid,
    isDarkMode,
    toggleDarkMode,
    moreSubView,
    setMoreSubView,
    setSelectedMainTab,
    setActiveContentTab,
    setActiveDataTab,
    setShowAdminCenter,
    autoEditAccountProfile,
    setAutoEditAccountProfile,
    returnToCampNumbering,
    setReturnToCampNumbering,
    returnToDataEntryAfterUnitPrice,
    setReturnToDataEntryAfterUnitPrice,
    handleLogout,
    showMessage,
    androidMainContentTopInset,
    monthlyStartDay,
    monthlyEndDay,
    selectedMonth,
    user,
    profile,
    homeCalendarDesign,
    currentCalendarDate,
    calendarDaysWithDayOff,
    calendarMode,
    setCalendarMode,
    handleMonthChange,
    handleTodayClick,
    homeCalendarVolumeGroups,
    setHomeCalendarVolumeGroups,
    homeCalendarVolumeDisplayMode,
    setHomeCalendarVolumeDisplayMode,
    incomeConfig,
    expenseConfig,
    handleUpdateIncomeConfig,
    handleUpdateExpenseConfig,
    averageDailyVolumeForCalendar,
    registerDayOffBackHandler,
    adminFavoritePricesInput,
    setAdminFavoritePricesInput,
    handleSaveFavoritePrices,
    favoriteUnitPrices,
    targetItemKey,
    setTargetItemKey,
    adminMonthlyStartDayInput,
    setAdminMonthlyStartDayInput,
    adminMonthlyEndDayInput,
    setAdminMonthlyEndDayInput,
    handleSaveMonthlyPeriodSettings,
    isLoggedIn,
    entries,
    handleLocalCsvImport,
    handleResetSettingsRequest,
    handleDeleteAllDataRequest,
    handleDeleteGuestLedgerRequest,
    homeSummaryLayout,
    setHomeSummaryLayout,
    saveSettingsToLocal,
    goalAmount,
    setGoalAmount,
    selectedInsurance,
    setSelectedInsurance,
    bluecoinsSelectedDate,
    selectedItemsForAverage,
    setSelectedItemsForAverage
}) {
    const containerPaddingClass = isAndroid
        ? (moreSubView === 'userGuide'
            ? 'px-1.5 pb-1.5 pt-1 sm:px-4 sm:pb-4 sm:pt-1'
            : 'px-4 pb-4 pt-1 sm:px-6 sm:pb-6 sm:pt-1')
        : (moreSubView === 'userGuide' ? 'p-1.5 sm:p-4' : 'p-4 sm:p-6');

    return (
        <Suspense fallback={<ScreenLoading />}>
            <div className={`${containerPaddingClass} rounded-lg shadow-md ${isDarkMode ? 'bg-gray-800' : 'bg-white'}`}>
                {moreSubView === 'main' && (
                    <MoreView
                        onNavigate={setMoreSubView}
                        isDarkMode={isDarkMode}
                        toggleDarkMode={toggleDarkMode}
                    />
                )}

                {moreSubView === 'account' && (
                    <AccountView
                        onBack={() => {
                            setAutoEditAccountProfile(false);
                            let returnToTeam = false;
                            try {
                                returnToTeam = localStorage.getItem('returnToTeamAfterProfile') === 'true';
                                if (returnToTeam) {
                                    localStorage.removeItem('returnToTeamAfterProfile');
                                }
                            } catch (error) {
                                console.warn('[Invite] 가입 재개 상태 확인 실패:', error);
                            }
                            if (returnToCampNumbering) {
                                setReturnToCampNumbering(false);
                                setMoreSubView('camp_return_numbering');
                            } else {
                                setMoreSubView(returnToTeam ? 'team' : 'main');
                            }
                        }}
                        isDarkMode={isDarkMode}
                        handleLogout={handleLogout}
                        autoEdit={autoEditAccountProfile}
                    />
                )}

                {moreSubView === 'team' && (
                    <TeamManagementView
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        showMessage={showMessage}
                        onGoToAdmin={() => setShowAdminCenter(true)}
                        onGoToAccount={() => {
                            setSelectedMainTab('more');
                            setActiveContentTab('adminSettings');
                            setAutoEditAccountProfile(true);
                            setMoreSubView('account');
                        }}
                    />
                )}

                {moreSubView === 'dayOff' && (
                    <DayOffModal
                        topInset={androidMainContentTopInset}
                        isOpen={true}
                        onClose={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        showMessage={showMessage}
                        monthlyStartDay={monthlyStartDay}
                        monthlyEndDay={monthlyEndDay}
                        selectedMonth={selectedMonth}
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
                )}

                {moreSubView === 'unitPrice' && (
                    <UnitPriceView
                        onBack={() => {
                            if (returnToDataEntryAfterUnitPrice) {
                                setReturnToDataEntryAfterUnitPrice(false);
                                setMoreSubView('main');
                                setSelectedMainTab('data');
                                setActiveContentTab('dataEntry');
                                setActiveDataTab('entry');
                            } else {
                                setMoreSubView('main');
                                setTargetItemKey(null);
                            }
                        }}
                        isDarkMode={isDarkMode}
                        adminFavoritePricesInput={adminFavoritePricesInput}
                        setAdminFavoritePricesInput={setAdminFavoritePricesInput}
                        handleSaveFavoritePrices={handleSaveFavoritePrices}
                        favoriteUnitPrices={favoriteUnitPrices}
                        targetItemKey={targetItemKey}
                        incomeConfig={incomeConfig}
                        setIncomeConfig={handleUpdateIncomeConfig}
                    />
                )}

                {moreSubView === 'period' && (
                    <PeriodView
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        adminMonthlyStartDayInput={adminMonthlyStartDayInput}
                        setAdminMonthlyStartDayInput={setAdminMonthlyStartDayInput}
                        adminMonthlyEndDayInput={adminMonthlyEndDayInput}
                        setAdminMonthlyEndDayInput={setAdminMonthlyEndDayInput}
                        handleSaveMonthlyPeriodSettings={handleSaveMonthlyPeriodSettings}
                        monthlyStartDay={monthlyStartDay}
                        monthlyEndDay={monthlyEndDay}
                    />
                )}

                {moreSubView === 'data' && (
                    <DataSettingsView
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        isLoggedIn={isLoggedIn}
                        userId={user?.id || null}
                        handleExportCsv={() => exportDataAsCsv(entries, showMessage)}
                        handleImportCsv={(e) => handleLocalCsvImport(e.target.files[0])}
                        handleResetSettings={handleResetSettingsRequest}
                        handleDeleteAllData={handleDeleteAllDataRequest}
                        handleDeleteGuestLedger={handleDeleteGuestLedgerRequest}
                    />
                )}

                {/* 더보기 메뉴에서 진입할 때는 수익(income) 탭을 기본으로 엽니다. */}
                {moreSubView === 'expenseSettings' && (
                    <ExpenseSettingsView
                        initialTab="income"
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        expenseConfig={expenseConfig}
                        setExpenseConfig={handleUpdateExpenseConfig}
                        incomeConfig={incomeConfig}
                        setIncomeConfig={handleUpdateIncomeConfig}
                        onNavigate={(view, key) => {
                            setMoreSubView(view);
                            if (key) setTargetItemKey(key);
                        }}
                    />
                )}

                {moreSubView === 'home_layout_settings' && (
                    <HomeLayoutSettingsView
                        isDarkMode={isDarkMode}
                        onBack={() => setMoreSubView('main')}
                        layout={homeSummaryLayout}
                        defaultLayout={resolveHomeSummaryLayout(null)}
                        onSave={(nextLayout) => {
                            const normalized = normalizeHomeSummaryLayout(nextLayout);
                            setHomeSummaryLayout(normalized);
                            saveSettingsToLocal({ homeSummaryLayout: normalized });
                            showToast('홈 화면 배치가 저장되었습니다.');
                            triggerHaptic('light');
                        }}
                    />
                )}

                {moreSubView === 'calendar_volume_settings' && (
                    <VolumeCalendarSettingsView
                        isDarkMode={isDarkMode}
                        onBack={() => setMoreSubView('main')}
                        volumeGroups={homeCalendarVolumeGroups}
                        displayMode={homeCalendarVolumeDisplayMode}
                        incomeConfig={incomeConfig}
                        onSave={({ displayMode, groups }) => {
                            const nextDisplayMode = displayMode === 'fixed' ? 'fixed' : 'dailyTop4';
                            const nextVolumeGroups = normalizeVolumeCalendarGroups(groups, incomeConfig);
                            if (nextDisplayMode === 'fixed' && nextVolumeGroups.length === 0) {
                                showToast('고정 표시 항목을 1개 이상 선택해주세요.');
                                return;
                            }
                            setHomeCalendarVolumeDisplayMode(nextDisplayMode);
                            setHomeCalendarVolumeGroups(nextVolumeGroups);
                            saveSettingsToLocal({
                                homeCalendarVolumeDisplayMode: nextDisplayMode,
                                homeCalendarVolumeGroups: nextVolumeGroups
                            });
                            showToast('달력 물량 표시 설정이 저장되었습니다.');
                            triggerHaptic('light');
                        }}
                    />
                )}

                {moreSubView === 'userGuide' && (
                    <UserGuideView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} />
                )}

                {moreSubView === 'legalInfo' && (
                    <LegalInfoView
                        onBack={() => setMoreSubView('main')}
                        onNavigate={setMoreSubView}
                        isDarkMode={isDarkMode}
                    />
                )}

                {moreSubView === 'privacyPolicy' && (
                    <PrivacyPolicy onBack={() => setMoreSubView('legalInfo')} isDarkMode={isDarkMode} />
                )}

                {moreSubView === 'openSource' && (
                    <OpenSourceLicenses onBack={() => setMoreSubView('legalInfo')} isDarkMode={isDarkMode} />
                )}

                {moreSubView === 'contact' && (
                    <ContactView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} />
                )}

                {moreSubView === 'goal' && (
                    <GoalSettingsView
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        goalAmount={goalAmount}
                        onSaveGoal={(amount) => {
                            setGoalAmount(amount);
                            saveSettingsToLocal({ goalAmount: amount });
                            showToast('목표 금액이 변경되었습니다.');
                            triggerHaptic('light');
                        }}
                    />
                )}

                {moreSubView === 'insurance' && (
                    <InsuranceView
                        onBack={() => setMoreSubView('main')}
                        isDarkMode={isDarkMode}
                        selectedInsurance={selectedInsurance}
                        onSelect={(ins) => {
                            setSelectedInsurance(ins);
                            saveSettingsToLocal({ selectedInsurance: ins });
                            showToast('보험사가 변경되었습니다.');
                            triggerHaptic('light');
                        }}
                    />
                )}

                {moreSubView === 'camp_return_numbering' && (
                    <CampReturnNumberingView
                        onBack={() => setMoreSubView('main')}
                        onGoToProfile={() => {
                            setReturnToCampNumbering(true);
                            setAutoEditAccountProfile(true);
                            setMoreSubView('account');
                        }}
                        isDarkMode={isDarkMode}
                        user={user}
                        showMessage={showMessage}
                        monthlyStartDay={monthlyStartDay}
                        monthlyEndDay={monthlyEndDay}
                        targetDate={bluecoinsSelectedDate || getTodayLocal()}
                    />
                )}

                {moreSubView === 'average_settings' && (
                    <AverageItemsView
                        isDarkMode={isDarkMode}
                        onBack={() => setMoreSubView('main')}
                        incomeConfig={incomeConfig}
                        selectedItems={selectedItemsForAverage}
                        onSelect={(newList) => {
                            setSelectedItemsForAverage(newList);
                            saveSettingsToLocal({ selectedItemsForAverage: newList });
                            showToast('평균 계산 항목이 저장되었습니다.');
                            triggerHaptic('light');
                        }}
                    />
                )}
            </div>
        </Suspense>
    );
}

/**
 * 데이터 입력 폼 위에서 전체화면으로 덮어씌워 열리는 수익·지출 항목 관리 모달 컴포넌트입니다.
 */
export function ExpenseSettingsOverlayModal({
    isOpen,
    initialTab,
    onClose,
    isDarkMode,
    expenseConfig,
    handleUpdateExpenseConfig,
    incomeConfig,
    handleUpdateIncomeConfig,
    onNavigateToMoreView
}) {
    if (!isOpen) {
        return null;
    }

    return (
        <Suspense fallback={<ScreenLoading />}>
            <div
                className={`fixed inset-0 z-[9999] w-full h-full ${isDarkMode ? 'bg-[#111827]' : 'bg-gray-50'}`}
                style={{ paddingTop: '25.5px' }}
            >
                <ExpenseSettingsView
                    initialTab={initialTab}
                    onBack={onClose}
                    isDarkMode={isDarkMode}
                    expenseConfig={expenseConfig}
                    setExpenseConfig={handleUpdateExpenseConfig}
                    incomeConfig={incomeConfig}
                    setIncomeConfig={handleUpdateIncomeConfig}
                    onNavigate={onNavigateToMoreView}
                />
            </div>
        </Suspense>
    );
}
