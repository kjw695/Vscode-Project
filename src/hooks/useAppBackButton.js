// src/hooks/useAppBackButton.js
import { useEffect } from 'react';
import { App as CapacitorApp } from '@capacitor/app';

const useAppBackButton = ({
    modalState, closeModal, 
    showConfirmation, 
    isFilterModalOpen, setIsFilterModalOpen,
    isExpenseSettingsModalOpen, setIsExpenseSettingsModalOpen,
    moreSubView, setMoreSubView,
    selectedMainTab, setSelectedMainTab,
    activeContentTab, setActiveContentTab,
    isStatisticsCompareOpen = false, setIsStatisticsCompareOpen = () => {},
    isEditing = false, closeEditMode = () => {}, handleDayOffBack,
    isDayOffModalOpen = false, setIsDayOffModalOpen = () => {}
}) => {
    useEffect(() => {
        let backButtonListener;

        const setupListener = async () => {
            backButtonListener = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {

                // PDF 미리보기 위에서는 앱 종료 확인보다 미리보기 닫기를 먼저 처리합니다.
                const inspectionPrintFrame = document.getElementById('daily-inspection-print-frame');
                if (inspectionPrintFrame) {
                    inspectionPrintFrame.remove();
                    return;
                }

                // ✨ 1. 공통 팝업/경고창 닫기 (최우선)
                if (modalState && modalState.isOpen) {
                    closeModal();
                    return;
                }

                // ✨ 2. 항목 관리 팝업 닫기 (주소 해시보다 무조건 먼저 검사하도록 순서를 위로 올렸습니다!)
                if (isExpenseSettingsModalOpen) {
                    setIsExpenseSettingsModalOpen(false);
                    return;
                }

                // ✨ 3. 필터 모달 닫기
                if (isFilterModalOpen) {
                    setIsFilterModalOpen(false);
                    return;
                }
// ✨ 4. 수정 중일 때 뒤로가기 방지 및 팝업 띄우기
                if (isEditing) {
                    closeEditMode();
                    return;
                }

                // 휴무 달력에서 진행 중인 교환/추가휴무 선택을 먼저 취소합니다.
                if (handleDayOffBack && handleDayOffBack()) {
                    return;
                }

                // 메인 달력에서 연 휴무 창이면 현재 창만 닫고 이전 화면으로 돌아갑니다.
                if (isDayOffModalOpen) {
                    setIsDayOffModalOpen(false);
                    return;
                }

                // 홈의 일상점검표 화면에서는 앱 종료 대신 홈 요약 화면으로 돌아갑니다.
                if (selectedMainTab === 'home' && activeContentTab === 'dailyInspection') {
                    setActiveContentTab('bluecoinsDailySummary');
                    return;
                }

                // 통계 비교 화면에서는 탭 이탈 대신 기존 통계 화면으로 돌아갑니다.
                if (activeContentTab === 'statistics' && isStatisticsCompareOpen) {
                    setIsStatisticsCompareOpen(false);
                    return;
                }

                // ✨ 4. 주소(Hash) 확인 및 뒤로 가기 (할부 창, 계산기 창 등)
                // 이제 팝업이 모두 닫힌 상태에서만 할부 창이 닫힙니다.
                if (window.location.hash) {
                    window.history.back();
                    return;
                }

                // 5. '더보기' 안의 하위 화면이면 -> 더보기 메인으로
                if (selectedMainTab === 'more' && moreSubView !== 'main') {
                    setMoreSubView('main');
                    return;
                }

                // 6. 다른 메인 탭이면 -> 홈으로 이동
                if (selectedMainTab !== 'home') {
                    setSelectedMainTab('home');
                    setActiveContentTab('bluecoinsDailySummary');
                    return;
                }

                // 7. 홈 화면이면 -> 종료 확인 팝업 띄우기
                if (selectedMainTab === 'home') {
                    showConfirmation("앱을 종료하시겠습니까?", () => {
                        CapacitorApp.exitApp();
                    });
                }
            });
        };

        setupListener();

        return () => {
            if (backButtonListener) {
                backButtonListener.remove();
            }
        };
    }, [
        modalState, closeModal, isFilterModalOpen, setIsFilterModalOpen,
        isExpenseSettingsModalOpen, setIsExpenseSettingsModalOpen,
        moreSubView, setMoreSubView, selectedMainTab, setSelectedMainTab,
        activeContentTab, setActiveContentTab, showConfirmation,
        isStatisticsCompareOpen, setIsStatisticsCompareOpen,
        isEditing, closeEditMode, handleDayOffBack, isDayOffModalOpen, setIsDayOffModalOpen
    ]);
};

export default useAppBackButton;