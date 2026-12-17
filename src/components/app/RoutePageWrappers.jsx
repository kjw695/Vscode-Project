import React, { lazy, Suspense, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useDelivery } from '../../contexts/DeliveryContext';
import { triggerHaptic } from '../../utils/haptics';
import { ScreenLoading } from './ScreenLoading';

const CalculatorPage = lazy(() => import('../../CalculatorPage'));
const InstallmentPage = lazy(() => import('../../InstallmentPage'));
const AdminMain = lazy(() => import('../../admin/Main'));

/**
 * 관리자 홈페이지(delivery-mate-admin.pages.dev 및 /admin) 직접 URL 접속을 지원하는 독립 라우트 래퍼 컴포넌트입니다.
 */
export function AdminPageWrapper() {
    useEffect(() => {
        const previousTitle = document.title;
        document.title = '택배메이트 관리자 | 근무표 · 배차 운영 플랫폼';
        return () => {
            document.title = previousTitle;
        };
    }, []);

    return (
        <Suspense fallback={<ScreenLoading />}>
            <AdminMain />
        </Suspense>
    );
}

/**
 * 계산기(/calculator) 라우트 페이지를 감싸 계산 결과를 장부에 저장하는 래퍼 컴포넌트입니다.
 */
export function CalculatorPageWrapper() {
    const navigate = useNavigate();
    const location = useLocation();

    const { date, currentRound, incomeConfig, isDarkMode } = location.state || {};
    const { entries, saveEntry } = useDelivery();

    const handleApply = (results) => {
        saveEntry({
            type: 'income',
            date,
            round: currentRound || 0,
            ...results
        });
        triggerHaptic('success');
        navigate(-1);
    };

    return (
        <Suspense fallback={<ScreenLoading />}>
            <CalculatorPage
                date={date}
                currentRound={currentRound}
                entries={entries}
                incomeConfig={incomeConfig || []}
                isDarkMode={isDarkMode}
                onBack={() => navigate(-1)}
                onApply={handleApply}
            />
        </Suspense>
    );
}

/**
 * 할부(/installment) 라우트 페이지를 감싸 생성된 회차 전체를 일괄 저장하는 래퍼 컴포넌트입니다.
 */
export function InstallmentPageWrapper() {
    const navigate = useNavigate();
    const location = useLocation();
    const { expenseConfig, isDarkMode } = location.state || {};
    const { saveInstallmentEntriesBatch } = useDelivery();

    const handleApply = async (entriesToSave) => {
        const result = await saveInstallmentEntriesBatch(entriesToSave);
        if (!result?.success) {
            alert(result?.message || '일정 저장에 실패했습니다.');
            return result;
        }
        if (!result.synced && result.message) {
            alert(`${result.count}건은 기기에 저장했습니다. ${result.message}`);
        }
        triggerHaptic('success');
        navigate(-1);
        return result;
    };

    return (
        <Suspense fallback={<ScreenLoading />}>
            <InstallmentPage
                expenseConfig={expenseConfig || []}
                isDarkMode={isDarkMode}
                onBack={() => navigate(-1)}
                onApply={handleApply}
            />
        </Suspense>
    );
}
