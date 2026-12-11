import React from 'react';

// 동기화 알림은 하단 내비게이션을 가리지 않도록 메뉴 바로 위 왼쪽에 배치합니다.
const PENDING_SYNC_NOTICE_BOTTOM = 'calc(76px + env(safe-area-inset-bottom))';

/**
 * 로그인 계정에 서버 미전송 데이터가 남아 있을 때 좌측 하단에 표시되는 동기화 안내 팝오버입니다.
 */
export function PendingSyncPopover({
    isLoggedIn,
    pendingSyncCount,
    showPendingSyncNotice,
    isPendingSyncDetailsOpen,
    setIsPendingSyncDetailsOpen,
    isPendingSyncRunning,
    setIsPendingSyncRunning,
    syncPendingData,
    showMessage,
    isDarkMode
}) {
    if (!isLoggedIn || pendingSyncCount <= 0 || !showPendingSyncNotice) {
        return null;
    }

    return (
        <>
            {isPendingSyncDetailsOpen && (
                <button
                    type="button"
                    aria-label="동기화 안내 닫기"
                    onClick={() => setIsPendingSyncDetailsOpen(false)}
                    className="fixed inset-0 z-[9997] cursor-default bg-transparent"
                />
            )}
            <div
                className="fixed left-3 z-[9998]"
                style={{ bottom: PENDING_SYNC_NOTICE_BOTTOM }}
            >
                <button
                    type="button"
                    aria-label={`미전송 데이터 ${pendingSyncCount}건, 동기화 안내 열기`}
                    aria-expanded={isPendingSyncDetailsOpen}
                    onClick={() => setIsPendingSyncDetailsOpen((open) => !open)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-yellow-500 bg-yellow-400 text-base font-black leading-none text-gray-900 shadow-md transition-transform active:scale-95"
                >
                    <span className="pending-sync-alert-mark" aria-hidden="true">
                        <span className="pending-sync-alert-stem" />
                        <span className="pending-sync-alert-dot" />
                    </span>
                </button>

                {isPendingSyncDetailsOpen && (
                    <div
                        role="dialog"
                        aria-label="데이터 동기화 안내"
                        className={`absolute left-0 bottom-10 w-72 max-w-[calc(100vw_-_24px)] rounded-2xl border p-4 shadow-xl ${
                            isDarkMode
                                ? 'border-gray-700 bg-gray-900 text-gray-100'
                                : 'border-gray-200 bg-white text-gray-900'
                        }`}
                    >
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <p className="text-sm font-bold">동기화 확인</p>
                            <button
                                type="button"
                                aria-label="닫기"
                                onClick={() => setIsPendingSyncDetailsOpen(false)}
                                className={`flex h-6 w-6 items-center justify-center rounded-full text-lg leading-none ${
                                    isDarkMode ? 'text-gray-400 hover:bg-gray-800' : 'text-gray-500 hover:bg-gray-100'
                                }`}
                            >
                                ×
                            </button>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-xs font-semibold">서버 전송 대기</p>
                                <p className={`mt-1 text-[11px] leading-relaxed ${
                                    isDarkMode ? 'text-gray-400' : 'text-gray-500'
                                }`}
                                >
                                    아직 서버에 저장되지 않은 데이터가 있습니다.
                                </p>
                            </div>
                            <span className="shrink-0 rounded-lg bg-yellow-400 px-2.5 py-1.5 text-sm font-black tabular-nums text-gray-900">
                                {pendingSyncCount.toLocaleString()}건
                            </span>
                        </div>

                        <button
                            type="button"
                            disabled={isPendingSyncRunning}
                            onClick={async () => {
                                if (isPendingSyncRunning) return;
                                setIsPendingSyncRunning(true);
                                try {
                                    const result = await syncPendingData();
                                    showMessage(result.message);
                                    setIsPendingSyncDetailsOpen(false);
                                } finally {
                                    setIsPendingSyncRunning(false);
                                }
                            }}
                            className="mt-4 w-full rounded-xl bg-gray-900 px-3 py-2.5 text-xs font-bold text-yellow-400 transition-colors hover:bg-gray-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-yellow-400 dark:text-gray-900 dark:hover:bg-yellow-300"
                        >
                            {isPendingSyncRunning ? '동기화 중...' : '지금 동기화'}
                        </button>
                    </div>
                )}
            </div>
        </>
    );
}
