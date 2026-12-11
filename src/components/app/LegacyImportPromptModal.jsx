import React from 'react';
import { FileText } from 'lucide-react';

/**
 * 홈/데이터 탭 상단에 미병합 기존 장부 건수를 알리고 계정 관리로 안내하는 배너 컴포넌트입니다.
 */
export function UnmigratedLedgerBanner({
    isLoggedIn,
    unmigratedLedgerCount,
    selectedMainTab,
    isDarkMode,
    onGoToAccount
}) {
    if (!isLoggedIn || unmigratedLedgerCount <= 0 || (selectedMainTab !== 'home' && selectedMainTab !== 'data')) {
        return null;
    }

    return (
        <div className="mx-auto mb-2 w-full max-w-4xl px-3 pt-1">
            <button
                type="button"
                onClick={onGoToAccount}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold shadow-sm transition-colors ${
                    isDarkMode
                        ? 'border-blue-800 bg-blue-950/60 text-blue-200 hover:bg-blue-900/60'
                        : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                }`}
            >
                <span className="flex items-center gap-2 min-w-0">
                    <FileText size={16} className="shrink-0 text-blue-500" />
                    <span className="truncate">
                        이 기기에 계정에 합치지 않은 기존 장부 {unmigratedLedgerCount.toLocaleString()}건이 있습니다
                    </span>
                </span>
                <span className="shrink-0 font-bold underline">가져오기</span>
            </button>
        </div>
    );
}

/**
 * 첫 로그인 시 기기에 계정과 연결되지 않은 기존·게스트 장부가 있을 때 안내하는 모달입니다.
 */
export function LegacyImportPromptModal({
    showLegacyImportPrompt,
    isLoggedIn,
    user,
    isDarkMode,
    legacyImportPromptSummary,
    onClose,
    onConfirmGoToAccount
}) {
    if (!showLegacyImportPrompt || !isLoggedIn) {
        return null;
    }

    return (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="legacy-import-prompt-title"
                className={`w-full max-w-sm rounded-2xl p-5 shadow-2xl ${isDarkMode ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'}`}
            >
                <div className="flex items-center gap-2">
                    <FileText size={22} className="text-blue-500" />
                    <h3 id="legacy-import-prompt-title" className="text-lg font-bold">
                        이 기기에 기존 장부가 있습니다
                    </h3>
                </div>
                <p className="mt-3 text-sm leading-6 text-gray-500">
                    이 기기에 계정과 연결되지 않은 자료가 있습니다. 현재 로그인 계정이 본인 계정인지 먼저 확인해주세요.
                </p>
                <div className={`mt-3 rounded-lg p-3 text-sm ${isDarkMode ? 'bg-gray-700' : 'bg-gray-50'}`}>
                    <p className="font-bold break-all">대상 계정: {user?.email || user?.id}</p>
                    {legacyImportPromptSummary.guestCount > 0 && (
                        <p className="mt-1">게스트 장부 {legacyImportPromptSummary.guestCount.toLocaleString()}건</p>
                    )}
                    {legacyImportPromptSummary.unclassifiedCount > 0 && (
                        <p className="mt-1">미분류 장부 {legacyImportPromptSummary.unclassifiedCount.toLocaleString()}건</p>
                    )}
                    {legacyImportPromptSummary.hasUnclassifiedSettings && <p className="mt-1">미분류 앱 설정 포함</p>}
                    {legacyImportPromptSummary.deviceArchiveCount > 0 && (
                        <p className="mt-1">기기 보관함 {legacyImportPromptSummary.deviceArchiveCount.toLocaleString()}건</p>
                    )}
                    {legacyImportPromptSummary.hasDeviceArchiveSettings && <p className="mt-1">기기 보관함 앱 설정 포함</p>}
                </div>
                <p className="mt-2 text-xs leading-5 text-gray-500">
                    자료는 자동으로 계정에 합쳐지지 않습니다. 계정 관리에서 내용을 확인하고 직접 선택할 수 있습니다.
                </p>
                <div className="mt-5 flex gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className={`flex-1 rounded-lg py-3 text-sm font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}
                    >
                        나중에
                    </button>
                    <button
                        type="button"
                        onClick={onConfirmGoToAccount}
                        className="flex-1 rounded-lg bg-blue-600 py-3 text-sm font-semibold text-white"
                    >
                        계정 관리에서 확인
                    </button>
                </div>
            </div>
        </div>
    );
}
