import { useState, useEffect } from 'react';
import { LocalNotifications } from '@capacitor/local-notifications';
import { applyDevDemoSeed, clearDevDemoSeed } from '../utils/devDemoSeed';
import {
    getAvailableGuestEntries,
    isGuestLedgerImportCardHidden
} from '../utils/guestLedgerImport';
import {
    getUnclassifiedLegacyData,
    getUnclassifiedLegacySettings,
    getDeviceArchivedLegacyData,
    getDeviceArchivedLegacySettings
} from '../utils/migration';

/**
 * 개발용 데모 시드 URL 처리, 첫 로그인 미가져온 기존·게스트 장부 감지,
 * 미전송 동기화 알림 지연 표시, 로컬 점검 알림 클릭 이동,
 * 팀 초대 링크(?code= / 커스텀 이벤트) 및 계정 복귀(returnToAccount)를 관리하는 커스텀 훅입니다.
 */
export function useLegacyAndInviteLifecycle({
    user,
    isLoggedIn,
    isAuthLoading,
    pendingSyncCount,
    onOpenDailyInspection,
    onOpenTeamInvite,
    onOpenAccount
}) {
    const userId = user?.id;

    // 빠르게 완료되는 자동 동기화는 미전송 경고를 깜빡이지 않도록 2초 대기 후 표시합니다.
    const [showPendingSyncNotice, setShowPendingSyncNotice] = useState(false);
    const [isPendingSyncDetailsOpen, setIsPendingSyncDetailsOpen] = useState(false);
    const [isPendingSyncRunning, setIsPendingSyncRunning] = useState(false);

    useEffect(() => {
        if (!isLoggedIn || pendingSyncCount <= 0) {
            setShowPendingSyncNotice(false);
            setIsPendingSyncDetailsOpen(false);
            return undefined;
        }

        const timeoutId = window.setTimeout(() => setShowPendingSyncNotice(true), 2000);
        return () => window.clearTimeout(timeoutId);
    }, [isLoggedIn, pendingSyncCount]);

    // 개발 환경에서만 URL 쿼리(?seedDemo=1 / ?clearDemo=1)로 임시 게스트·미분류 장부를 넣고 지울 수 있습니다.
    useEffect(() => {
        if (process.env.NODE_ENV !== 'development' || isAuthLoading) return;
        const params = new URLSearchParams(window.location.search);
        const shouldSeed = params.get('seedDemo') === '1';
        const shouldClear = params.get('clearDemo') === '1';
        if (!shouldSeed && !shouldClear) return;

        if (shouldSeed) applyDevDemoSeed(userId || null);
        if (shouldClear) clearDevDemoSeed();

        params.delete('seedDemo');
        params.delete('clearDemo');
        const nextQuery = params.toString();
        const nextUrl = window.location.pathname + (nextQuery ? `?${nextQuery}` : '') + window.location.hash;
        window.history.replaceState({}, document.title, nextUrl);
        window.location.reload();
    }, [isAuthLoading, userId]);

    const [showLegacyImportPrompt, setShowLegacyImportPrompt] = useState(false);
    const [unmigratedLedgerCount, setUnmigratedLedgerCount] = useState(0);
    const [legacyImportPromptSummary, setLegacyImportPromptSummary] = useState({
        guestCount: 0,
        unclassifiedCount: 0,
        hasUnclassifiedSettings: false,
        deviceArchiveCount: 0,
        hasDeviceArchiveSettings: false
    });

    // 첫 로그인 시 기기에 남아 있는 게스트·미분류·기기 보관함 자료를 앱 전역에서 안내합니다.
    useEffect(() => {
        if (isAuthLoading || !isLoggedIn || !userId) {
            setShowLegacyImportPrompt(false);
            setUnmigratedLedgerCount(0);
            return undefined;
        }

        const checkLegacyData = () => {
            const summary = {
                guestCount: getAvailableGuestEntries(userId).length,
                unclassifiedCount: getUnclassifiedLegacyData(userId).length,
                hasUnclassifiedSettings: Boolean(getUnclassifiedLegacySettings(userId)),
                deviceArchiveCount: getDeviceArchivedLegacyData().length,
                hasDeviceArchiveSettings: Boolean(getDeviceArchivedLegacySettings())
            };
            const totalPendingImportCount = summary.guestCount + summary.unclassifiedCount;
            const isHidden = isGuestLedgerImportCardHidden(userId);
            setUnmigratedLedgerCount(!isHidden && totalPendingImportCount > 0 ? totalPendingImportCount : 0);

            const hasData = summary.guestCount > 0 ||
                summary.unclassifiedCount > 0 ||
                summary.hasUnclassifiedSettings ||
                summary.deviceArchiveCount > 0 ||
                summary.hasDeviceArchiveSettings;
            if (!hasData) return;

            const promptKey = `deliverytracker:legacy-data-prompt:v2:${userId}`;
            try {
                if (localStorage.getItem(promptKey) === 'shown') {
                    // 이미 팝업이 열려 있는 동안 IndexedDB 게스트 장부가 뒤이어 적재되면 요약 건수만 최신화합니다.
                    setLegacyImportPromptSummary((prev) => (prev ? summary : prev));
                    return;
                }
                localStorage.setItem(promptKey, 'shown');
            } catch (error) {
                console.warn('[GuestImport] 첫 로그인 안내 상태 저장 실패:', error);
            }

            setLegacyImportPromptSummary(summary);
            setShowLegacyImportPrompt(true);
        };

        checkLegacyData();
        window.addEventListener('deliverytracker:legacy-data-prepared', checkLegacyData);
        window.addEventListener('deliverytracker:device-archive-updated', checkLegacyData);
        window.addEventListener('deliverytracker:guest-ledger-updated', checkLegacyData);
        window.addEventListener('deliverytracker:guest-ledger-visibility-changed', checkLegacyData);
        return () => {
            window.removeEventListener('deliverytracker:legacy-data-prepared', checkLegacyData);
            window.removeEventListener('deliverytracker:device-archive-updated', checkLegacyData);
            window.removeEventListener('deliverytracker:guest-ledger-updated', checkLegacyData);
            window.removeEventListener('deliverytracker:guest-ledger-visibility-changed', checkLegacyData);
        };
    }, [isAuthLoading, isLoggedIn, userId]);

    // 업무 전 점검 알림을 누르면 바로 일상점검표 입력 화면을 엽니다.
    useEffect(() => {
        let listener;
        let disposed = false;
        LocalNotifications.addListener('localNotificationActionPerformed', () => {
            onOpenDailyInspection();
        }).then((handle) => {
            if (disposed) handle.remove();
            else listener = handle;
        }).catch((error) => {
            console.warn('[DailyInspectionReminder] 알림 클릭 이벤트 연결 실패:', error);
        });
        return () => {
            disposed = true;
            listener?.remove();
        };
    }, [onOpenDailyInspection]);

    // 초대 링크를 열면 팀 관리 화면으로 이동하고 코드를 전달합니다.
    useEffect(() => {
        const openInviteScreen = (rawCode) => {
            const code = String(rawCode || '').trim();
            if (!code) return;

            try {
                localStorage.setItem('pendingInviteCode', code);
            } catch (error) {
                console.error('[Invite] 초대코드 저장 실패:', error);
                return;
            }

            if (user) {
                onOpenTeamInvite();
            }
        };

        const handleInviteEvent = (event) => {
            const code = event.detail?.code || localStorage.getItem('pendingInviteCode');
            openInviteScreen(code);
        };

        window.addEventListener('deliverytracker:invite-link', handleInviteEvent);

        // 기존 ?code= 형식의 링크도 지원합니다.
        const params = new URLSearchParams(window.location.search);
        const queryCode = params.get('code');

        if (queryCode) {
            openInviteScreen(queryCode);
            window.history.replaceState({}, document.title, window.location.pathname);
        } else if (user) {
            // 로그인 전에 받은 초대코드가 있으면 로그인 후 처리합니다.
            const pendingCode = localStorage.getItem('pendingInviteCode');
            if (pendingCode) {
                openInviteScreen(pendingCode);
            }
        }

        return () => {
            window.removeEventListener('deliverytracker:invite-link', handleInviteEvent);
        };
    }, [user, onOpenTeamInvite]);

    // 로그인/프로필 작업 후 계정 관리 화면 복귀 플래그를 확인합니다.
    useEffect(() => {
        if (localStorage.getItem('returnToAccount') === 'true') {
            onOpenAccount();
            localStorage.removeItem('returnToAccount');
        }
    }, [onOpenAccount]);

    return {
        showPendingSyncNotice,
        isPendingSyncDetailsOpen,
        setIsPendingSyncDetailsOpen,
        isPendingSyncRunning,
        setIsPendingSyncRunning,
        showLegacyImportPrompt,
        setShowLegacyImportPrompt,
        unmigratedLedgerCount,
        legacyImportPromptSummary
    };
}
