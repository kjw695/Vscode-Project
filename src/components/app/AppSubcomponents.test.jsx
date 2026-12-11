import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PendingSyncPopover } from './PendingSyncPopover';
import { UnmigratedLedgerBanner, LegacyImportPromptModal } from './LegacyImportPromptModal';
import { FloatingActionButtons } from './FloatingActionButtons';

describe('App 분리 UI 서브컴포넌트 통합 테스트', () => {
    test('PendingSyncPopover가 미전송 건수를 표시하고 지금 동기화를 실행한다', async () => {
        let isOpen = false;
        let isRunning = false;
        const setIsOpen = jest.fn((updater) => {
            isOpen = typeof updater === 'function' ? updater(isOpen) : updater;
        });
        const setIsRunning = jest.fn((val) => {
            isRunning = val;
        });
        const syncPendingData = jest.fn().mockResolvedValue({ message: '동기화 완료' });
        const showMessage = jest.fn();

        const { rerender } = render(
            <PendingSyncPopover
                isLoggedIn={true}
                pendingSyncCount={3}
                showPendingSyncNotice={true}
                isPendingSyncDetailsOpen={false}
                setIsPendingSyncDetailsOpen={setIsOpen}
                isPendingSyncRunning={false}
                setIsPendingSyncRunning={setIsRunning}
                syncPendingData={syncPendingData}
                showMessage={showMessage}
                isDarkMode={false}
            />
        );

        fireEvent.click(screen.getByLabelText('미전송 데이터 3건, 동기화 안내 열기'));
        expect(setIsOpen).toHaveBeenCalled();

        rerender(
            <PendingSyncPopover
                isLoggedIn={true}
                pendingSyncCount={3}
                showPendingSyncNotice={true}
                isPendingSyncDetailsOpen={true}
                setIsPendingSyncDetailsOpen={setIsOpen}
                isPendingSyncRunning={isRunning}
                setIsPendingSyncRunning={setIsRunning}
                syncPendingData={syncPendingData}
                showMessage={showMessage}
                isDarkMode={false}
            />
        );

        expect(screen.getByText('3건')).toBeInTheDocument();
        fireEvent.click(screen.getByText('지금 동기화'));

        await waitFor(() => {
            expect(syncPendingData).toHaveBeenCalledTimes(1);
        });
        expect(showMessage).toHaveBeenCalledWith('동기화 완료');
    });

    test('UnmigratedLedgerBanner와 LegacyImportPromptModal이 미병합 장부 요약을 표시하고 계정 관리로 연결한다', () => {
        const onGoToAccount = jest.fn();
        const onClose = jest.fn();

        render(
            <>
                <UnmigratedLedgerBanner
                    isLoggedIn={true}
                    unmigratedLedgerCount={12}
                    selectedMainTab="home"
                    isDarkMode={false}
                    onGoToAccount={onGoToAccount}
                />
                <LegacyImportPromptModal
                    showLegacyImportPrompt={true}
                    isLoggedIn={true}
                    user={{ id: 'u-1', email: 'driver@example.com' }}
                    isDarkMode={false}
                    legacyImportPromptSummary={{
                        guestCount: 7,
                        unclassifiedCount: 5,
                        hasUnclassifiedSettings: true,
                        deviceArchiveCount: 2,
                        hasDeviceArchiveSettings: false
                    }}
                    onClose={onClose}
                    onConfirmGoToAccount={onGoToAccount}
                />
            </>
        );

        expect(screen.getByText(/이 기기에 계정에 합치지 않은 기존 장부 12건이 있습니다/)).toBeInTheDocument();
        expect(screen.getByText('게스트 장부 7건')).toBeInTheDocument();
        expect(screen.getByText('미분류 장부 5건')).toBeInTheDocument();
        expect(screen.getByText('미분류 앱 설정 포함')).toBeInTheDocument();
        expect(screen.getByText('기기 보관함 2건')).toBeInTheDocument();

        fireEvent.click(screen.getByText('계정 관리에서 확인'));
        expect(onGoToAccount).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByText('나중에'));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('FloatingActionButtons가 홈 화면에서 입력·채번 이동을 정확히 트리거한다', () => {
        const releaseEntryDraft = jest.fn();
        const setSelectedMainTab = jest.fn();
        const setActiveContentTab = jest.fn();
        const setActiveDataTab = jest.fn();
        const setMoreSubView = jest.fn();
        const setIsFabVisible = jest.fn();
        const setEntryToEdit = jest.fn();
        const setDate = jest.fn();
        const setUnitPrice = jest.fn();
        const setFormData = jest.fn();
        const setFormType = jest.fn();

        render(
            <FloatingActionButtons
                activeContentTab="bluecoinsDailySummary"
                activeDataTab="entry"
                filters={{ period: 'all', startDate: '', endDate: '', type: 'all' }}
                isFabVisible={true}
                setIsFabVisible={setIsFabVisible}
                isDarkMode={false}
                bluecoinsSelectedDate="2026-05-14"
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
                handleNavigateToDataEntry={jest.fn()}
            />
        );

        fireEvent.click(screen.getByText('입력'));
        expect(releaseEntryDraft).toHaveBeenCalledTimes(1);
        expect(setSelectedMainTab).toHaveBeenCalledWith('data');
        expect(setActiveContentTab).toHaveBeenCalledWith('dataEntry');
        expect(setDate).toHaveBeenCalledWith('2026-05-14');

        fireEvent.click(screen.getByLabelText('채번 화면 열기'));
        expect(setSelectedMainTab).toHaveBeenCalledWith('more');
        expect(setMoreSubView).toHaveBeenCalledWith('camp_return_numbering');
        expect(setIsFabVisible).toHaveBeenCalledWith(false);
    });
});
