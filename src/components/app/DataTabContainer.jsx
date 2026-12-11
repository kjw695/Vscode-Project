import React, { lazy, Suspense, useRef } from 'react';
import { calculateData } from '../../utils/calculator';
import { ScreenLoading } from './ScreenLoading';

const DataEntryForm = lazy(() => import('../../DataEntryForm'));
const EntriesList = lazy(() => import('../DataScreen/EntriesList'));

/**
 * 데이터 탭의 [입력] / [데이터] 서브탭 전환, 좌우 스와이프 제스처,
 * 입력 폼(DataEntryForm) 및 내역 리스트(EntriesList)를 렌더링하는 컨테이너 컴포넌트입니다.
 */
export function DataTabContainer({
    activeDataTab,
    setActiveDataTab,
    formType,
    setFormType,
    setFilters,
    filters,
    isDarkMode,
    entries,
    handleSubmit,
    date,
    setDate,
    handleDateChange,
    dateInputRef,
    entryToEdit,
    unitPrice,
    setUnitPrice,
    formData,
    setFormData,
    handleInputChange,
    incomeConfig,
    expenseConfig,
    favoriteUnitPrices,
    unitPriceSettingsRevision,
    markEntryDraftActive,
    isEntryDraftActive,
    isNewCustomerPriceSetup,
    onOpenUnitPriceSettings,
    onGoToExpenseSettings,
    finalFilteredEntries,
    organizationDayOffEntriesForData,
    itemLabels,
    handleEdit,
    handleDelete,
    onOpenFilter
}) {
    const touchStartX = useRef(null);
    const touchEndX = useRef(null);
    const touchStartY = useRef(null);
    const touchEndY = useRef(null);

    const handleTouchStart = (e) => {
        touchStartX.current = e.targetTouches[0].clientX;
        touchStartY.current = e.targetTouches[0].clientY;
        touchEndX.current = null;
        touchEndY.current = null;
    };

    const handleTouchMove = (e) => {
        touchEndX.current = e.targetTouches[0].clientX;
        touchEndY.current = e.targetTouches[0].clientY;
    };

    const handleTouchEnd = () => {
        if (!touchStartX.current || !touchEndX.current || !touchStartY.current || !touchEndY.current) return;
        const deltaX = touchStartX.current - touchEndX.current;
        const deltaY = touchStartY.current - touchEndY.current;

        if (Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
            const isRightSwipe = deltaX < -120; // 오른쪽으로 밀기 (이전 화면)
            const isLeftSwipe = deltaX > 120;   // 왼쪽으로 밀기 (다음 화면)

            if (isRightSwipe) {
                if (activeDataTab === 'list') {
                    setActiveDataTab('entry');
                    setFormType('expense');
                } else if (activeDataTab === 'entry' && formType === 'expense') {
                    setFormType('income');
                }
            } else if (isLeftSwipe) {
                if (activeDataTab === 'entry' && formType === 'income') {
                    setFormType('expense');
                } else if (activeDataTab === 'entry' && formType === 'expense') {
                    setActiveDataTab('list');
                    setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' });
                }
            }
        }
        touchStartX.current = null;
        touchEndX.current = null;
        touchStartY.current = null;
        touchEndY.current = null;
    };

    const filteredStats = calculateData(finalFilteredEntries, itemLabels);

    return (
        <div
            className="w-full h-full flex flex-col pt-2"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
        >
            <div className="flex justify-center border-b mb-2 px-4">
                <button
                    onClick={() => setActiveDataTab('entry')}
                    className={`py-2 px-4 font-semibold ${
                        activeDataTab === 'entry'
                            ? (isDarkMode ? 'border-amber-400 text-amber-400' : 'border-amber-600 text-amber-700')
                            : (isDarkMode ? 'border-transparent text-gray-400' : 'border-transparent text-gray-500')
                    } border-b-2`}
                >
                    입력
                </button>

                <button
                    onClick={() => {
                        setActiveDataTab('list');
                        setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' });
                    }}
                    className={`py-2 px-4 font-semibold ${
                        activeDataTab === 'list'
                            ? (isDarkMode ? 'border-amber-400 text-amber-400' : 'border-amber-600 text-amber-700')
                            : (isDarkMode ? 'border-transparent text-gray-400' : 'border-transparent text-gray-500')
                    } border-b-2`}
                >
                    데이터
                </button>
            </div>

            <div className={activeDataTab === 'entry' ? 'w-full block' : 'hidden'}>
                <Suspense fallback={<ScreenLoading />}>
                    <DataEntryForm
                        entries={entries}
                        handleSubmit={handleSubmit}
                        date={date}
                        setDate={setDate}
                        handleDateChange={handleDateChange}
                        dateInputRef={dateInputRef}
                        formType={formType}
                        setFormType={setFormType}
                        isDarkMode={isDarkMode}
                        entryToEdit={entryToEdit}
                        unitPrice={unitPrice}
                        setUnitPrice={setUnitPrice}
                        formData={formData}
                        setFormData={setFormData}
                        handleInputChange={handleInputChange}
                        incomeConfig={incomeConfig}
                        expenseConfig={expenseConfig}
                        favoriteUnitPrices={isNewCustomerPriceSetup ? [] : favoriteUnitPrices}
                        unitPriceSettingsRevision={unitPriceSettingsRevision}
                        onDraftActivity={markEntryDraftActive}
                        isDraftActive={isEntryDraftActive}
                        isNewCustomerPriceSetup={isNewCustomerPriceSetup}
                        onOpenUnitPriceSettings={onOpenUnitPriceSettings}
                        onNavigate={(tab) => {
                            setActiveDataTab(tab);
                            if (tab === 'list') {
                                setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' });
                            }
                        }}
                        onGoToExpenseSettings={onGoToExpenseSettings}
                    />
                </Suspense>
            </div>

            <div className={activeDataTab === 'list' ? 'w-full block' : 'hidden'}>
                <Suspense fallback={<ScreenLoading />}>
                    <EntriesList
                        entries={finalFilteredEntries}
                        organizationDayOffEntries={organizationDayOffEntriesForData}
                        summary={{
                            totalRevenue: filteredStats.totalRevenue,
                            totalExpenses: filteredStats.totalExpenses,
                            entryNetProfit: Object.fromEntries(finalFilteredEntries.map((entry) => [entry.id, 0])),
                            filterLabel: filters.label || '전체'
                        }}
                        handleEdit={handleEdit}
                        handleDelete={handleDelete}
                        isDarkMode={isDarkMode}
                        onOpenFilter={onOpenFilter}
                        filterType={filters.type}
                    />
                </Suspense>
            </div>
        </div>
    );
}
