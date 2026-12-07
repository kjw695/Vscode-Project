//주방장(DeliveryContext): 요리(데이터 저장/삭제)만 전문으로 함.
//도구(dataHandlers): 재료 손질(CSV 변환)만 함.
//사장님(App.js): 손님 응대(화면 표시)만 함.

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ArrowUp, ArrowDown, Home, BarChart2, List, MoreHorizontal, FileText } from 'lucide-react';
import { Preferences } from '@capacitor/preferences';
import { showToast } from './utils/toast';
import { triggerHaptic } from './utils/haptics';
import MessageModal from './components/common/MessageModal';
import StatsDisplay from './StatsDisplay';
import StatisticsComparePage from './components/statistics/StatisticsComparePage';
import FilterModal from './components/DataScreen/FilterModal';
import EntriesList from './components/DataScreen/EntriesList';
import DataEntryForm from './DataEntryForm';
import PrivacyPolicy from './components/more/PrivacyPolicy';
import OpenSourceLicenses from './components/more/OpenSourceLicenses';
import CalculatorPage from './CalculatorPage';
import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import MoreView from './components/more/MoreView';
import AccountView from './components/more/AccountView';
import UnitPriceView from './components/more/UnitPriceView';
import PeriodView from './components/more/PeriodView';
import DataSettingsView from './components/more/DataSettingsView';
import UserGuideView from './components/more/UserGuideView';
import LegalInfoView from './components/more/LegalInfoView';
import ContactView from './components/more/ContactView';
import { useProfitCalculations } from './hooks/useProfitCalculations';
import ExpenseSettingsView from './components/more/ExpenseSettingsView';
import useAppBackButton from './hooks/useAppBackButton';
import useKeyboardInset from './hooks/useKeyboardInset';
import SystemThemeManager from './components/common/SystemThemeManager';
import GoalSettingsView from './components/more/GoalSettingsView';
import { useDelivery } from './contexts/DeliveryContext';
import { useMigrationOnLogin } from './hooks/useMigrationOnLogin';
import { exportDataAsCsv, parseCsvData } from './utils/dataHandlers'; 
import { calculateData } from './utils/calculator';
import { hasIncomeQuantityItems } from './utils/entryValidation';
import {
    getPersonalDayOffDates,
    getStandaloneDayOffDates,
    normalizeDayOffDate,
} from './utils/dayOffDetection';
import InstallmentPage from './InstallmentPage'; // 👈 할부
// [추가] 로고 이미지 (경로는 실제 로고 경로에 맞게 조정 필요, 없으면 텍스트만 표시됨)
import logoImage from './logo.png'; 
import AdBanner from './AdBanner';
import { initializeAdMobWithConsent } from './services/adMobConsentService';
import { AdMob } from '@capacitor-community/admob';
import LoadingOverlay from './components/common/LoadingOverlay';
import { useAdReward } from './hooks/useAdReward';
//검색기능
import { Search as SearchIcon } from 'lucide-react'; // Search 이름 중복 방지
import SearchView from './components/SearchView';
import InsuranceView from './components/more/InsuranceView';
// ✨ 앱 업데이트 자동 확인을 위한 플러그인 3개 추가!
import { AppUpdate } from '@capawesome/capacitor-app-update';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import BluecoinsDailySummaryPreview from './components/BluecoinsDailySummaryPreview';
import DailyInspectionView from './components/dailyInspection/DailyInspectionView';
import { getDailyInspectionStoragePrefix, readDailyInspectionRecord } from './services/dailyInspectionService';
import { readDailyInspectionRecordFromServer } from './services/dailyInspectionCloudService';
import { syncPendingDailyInspectionRecords } from './services/dailyInspectionSyncService';
import { getCampReturnNumberingStoragePrefix } from './services/campReturnNumberingService';
import { fetchCloudSettings, saveCloudSettings } from './services/settingsCloudService';
import { applyDevDemoSeed, clearDevDemoSeed } from './utils/devDemoSeed';
import AverageItemsView from './components/more/AverageItemsView';
import VolumeCalendarSettingsView from './components/more/VolumeCalendarSettingsView';
import HomeLayoutSettingsView from './components/more/HomeLayoutSettingsView';
import { normalizeVolumeCalendarGroups, createDefaultVolumeCalendarGroups, resolveVolumeCalendarDisplayMode } from './utils/volumeCalendarGroups';
import { getSelectedVolume } from './utils/volumeAverage';
import { DEFAULT_HOME_SUMMARY_LAYOUT, normalizeHomeSummaryLayout, resolveHomeSummaryLayout } from './utils/homeSummaryLayout';
import { createDefaultExpenseConfig, createDefaultIncomeConfig, normalizeFreshBagIncomeConfig } from './utils/freshBagIncomeConfig';
import CampReturnNumberingView from './components/more/CampReturnNumberingView';
import { getAvailableGuestEntries, deleteAvailableGuestEntries, isGuestLedgerImportCardHidden } from './utils/guestLedgerImport';
import {
    getUnclassifiedLegacyData,
    getUnclassifiedLegacySettings,
    getDeviceArchivedLegacyData,
    getDeviceArchivedLegacySettings
} from './utils/migration';
// ✨ 휴무관리 모달 추가
import { DayOffModal } from './components/dayOff/DayOffModal';
import { supabase } from './lib/supabaseClient';
import { refreshDailyInspectionReminder } from './services/dailyInspectionReminderService';
import {
    fetchMyOrganizationWeeklySchedules,
    fetchMyOrganizationScheduleSyncFrom
} from './services/organizationScheduleService';
//로그인
import { useAuth } from './contexts/AuthContext';
import { getAppSettingsStorageKey } from './utils/accountDataStorage';
//팀관리
import TeamManagementView from './components/team/TeamManagementView';
//관리자페이지
import Main from './admin/Main';

console.log("▶️ DayOffModal의 타입:", typeof DayOffModal);
console.log("▶️ DayOffModal의 실제 값:", DayOffModal);
console.log("🚨 용의자 명단 확인:", { SearchView, AverageItemsView });
const NativeWindowInsets = registerPlugin('WindowInsets');

const getTodayLocal = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};
const getSmartCurrentMonth = (startDay = 26) => {
    const now = new Date(); // 핸드폰 시간
    const currentDay = now.getDate();
    
    let year = now.getFullYear();
    let month = now.getMonth() + 1;

    // 오늘이 26일 이상이면 다음 달 장부로 인식
    if (currentDay >= startDay) {
        month += 1;
        if (month > 12) {
            month = 1;
            year += 1;
        }
    }
    return `${year}-${String(month).padStart(2, '0')}`;
};

const HOME_CALENDAR_VOLUME_METRICS = [
    { key: 'deliveryCount', label: '배송', shortLabel: '배' },
    { key: 'deliveryInterruptionAmount', label: '중단', shortLabel: '중' },
    { key: 'returnCount', label: '반품', shortLabel: '반' },
    { key: 'freshBagCount', label: '프레시백', shortLabel: '프' }
];

const DEFAULT_HOME_CALENDAR_VOLUME_ITEMS = {
    deliveryCount: true,
    deliveryInterruptionAmount: true,
    returnCount: true,
    freshBagCount: true
};




function AppContent() {
    // 임시 진단: 앱/React 화면이 백그라운드 복귀 중 재생성되는지 확인합니다.
    const appContentDiagnosticIdRef = useRef(`app-${Date.now()}`);
    useEffect(() => {
        const instanceId = appContentDiagnosticIdRef.current;
        console.info('[EntryDiagnostic][AppContent] MOUNT ' + JSON.stringify({
            instanceId,
            at: new Date().toISOString()
        }));
        return () => {
            console.info('[EntryDiagnostic][AppContent] UNMOUNT ' + JSON.stringify({
                instanceId,
                at: new Date().toISOString()
            }));
        };
    }, []);

    useMigrationOnLogin();
const { isLoggedIn, user, profile } = useAuth();

// Start consent checks and Mobile Ads SDK initialization while app data loads.
// Actual ad requests remain gated by UMP consent in AdBanner.
useEffect(() => {
    if (Capacitor.getPlatform() === 'web') return;

    initializeAdMobWithConsent().catch(error => {
        console.warn('[AdMob] 앱 시작 시 사전 초기화 실패:', error);
    });
}, []);

// ✨ 추가: 관리자 센터 수동 오픈 상태
    const [showAdminCenter, setShowAdminCenter] = useState(false);
    const [isDailyInspectionPreviewOpen, setIsDailyInspectionPreviewOpen] = useState(false);

    useEffect(() => {
        const handlePreviewOpen = () => setIsDailyInspectionPreviewOpen(true);
        const handlePreviewClose = () => setIsDailyInspectionPreviewOpen(false);
        window.addEventListener('deliverytracker:daily-inspection-preview-open', handlePreviewOpen);
        window.addEventListener('deliverytracker:daily-inspection-preview-close', handlePreviewClose);
        return () => {
            window.removeEventListener('deliverytracker:daily-inspection-preview-open', handlePreviewOpen);
            window.removeEventListener('deliverytracker:daily-inspection-preview-close', handlePreviewClose);
        };
    }, []);

    // ✨ [추가] 현재 폰이 아이폰(iOS)인지 안드로이드인지 확인하는 마법!
    const isIOS = Capacitor.getPlatform() === 'ios';
    const isAndroid = Capacitor.getPlatform() === 'android';
    const [androidWindowInsets, setAndroidWindowInsets] = useState({
        statusBarTop: 0,
        bannerTopMargin: 0
    });
    const [androidWindowInsetsReady, setAndroidWindowInsetsReady] = useState(() => !isAndroid);

    useEffect(() => {
        if (!isAndroid) {
            setAndroidWindowInsetsReady(true);
            return undefined;
        }

        let disposed = false;
        let requestInProgress = false;
        const refreshWindowInsets = async () => {
            if (requestInProgress) return;
            requestInProgress = true;
            try {
                const result = await NativeWindowInsets.getWindowInsets();
                if (disposed) return;
                setAndroidWindowInsets({
                    statusBarTop: Math.max(0, Number(result?.statusBarTop) || 0),
                    bannerTopMargin: Math.max(0, Number(result?.bannerTopMargin) || 0)
                });
            } catch (error) {
                console.warn('[WindowInsets] 실제 상태 표시줄 높이를 읽지 못했습니다:', error);
                if (!disposed) setAndroidWindowInsets({ statusBarTop: 0, bannerTopMargin: 0 });
            } finally {
                requestInProgress = false;
                if (!disposed) setAndroidWindowInsetsReady(true);
            }
        };

        refreshWindowInsets();
        window.addEventListener('resize', refreshWindowInsets);
        return () => {
            disposed = true;
            window.removeEventListener('resize', refreshWindowInsets);
        };
    }, [isAndroid]);

    const { keyboardVisible } = useKeyboardInset();

    // [수정] isDataLoaded 상태 가져오기
 const { entries, saveEntry, deleteEntry, deletePersonalData, importStrictly, isDataLoaded, pendingSyncCount, syncPendingData } = useDelivery();

    // 빠르게 완료되는 자동 동기화는 미전송 경고를 깜빡이지 않도록 잠시 기다린 뒤 표시합니다.
    const [showPendingSyncNotice, setShowPendingSyncNotice] = useState(false);
    useEffect(() => {
        if (!isLoggedIn || pendingSyncCount <= 0) {
            setShowPendingSyncNotice(false);
            return undefined;
        }

        const timeoutId = window.setTimeout(() => setShowPendingSyncNotice(true), 2000);
        return () => window.clearTimeout(timeoutId);
    }, [isLoggedIn, pendingSyncCount]);

    // --- 목표 관리 ---
    const [targetItemKey, setTargetItemKey] = useState(null);
    const [goalAmount, setGoalAmount] = useState(7000000);
    const [selectedInsurance, setSelectedInsurance] = useState(null);
    const [selectedItemsForAverage, setSelectedItemsForAverage] = useState(['배송', '반품']);
    const [isEditingGoal, setIsEditingGoal] = useState(false);
    const [newGoalAmountInput, setNewGoalAmountInput] = useState('');

    const { isAuthLoading } = useAuth();
    const isAuthReady = !isAuthLoading;

    // 개발 환경에서만 URL 쿼리(?seedDemo=1 / ?clearDemo=1)로 임시 게스트·미분류 장부를 넣고 지울 수 있습니다.
    useEffect(() => {
        if (process.env.NODE_ENV !== 'development' || isAuthLoading) return;
        const params = new URLSearchParams(window.location.search);
        const shouldSeed = params.get('seedDemo') === '1';
        const shouldClear = params.get('clearDemo') === '1';
        if (!shouldSeed && !shouldClear) return;

        if (shouldSeed) applyDevDemoSeed(user?.id || null);
        if (shouldClear) clearDevDemoSeed();

        params.delete('seedDemo');
        params.delete('clearDemo');
        const nextQuery = params.toString();
        const nextUrl = window.location.pathname + (nextQuery ? `?${nextQuery}` : '') + window.location.hash;
        window.history.replaceState({}, document.title, nextUrl);
        window.location.reload();
    }, [isAuthLoading, user?.id]);
    const [showLegacyImportPrompt, setShowLegacyImportPrompt] = useState(false);
    const [unmigratedLedgerCount, setUnmigratedLedgerCount] = useState(0);
    const [legacyImportPromptSummary, setLegacyImportPromptSummary] = useState({
        guestCount: 0,
        unclassifiedCount: 0,
        hasUnclassifiedSettings: false,
        deviceArchiveCount: 0,
        hasDeviceArchiveSettings: false
    });

    // First-login legacy-data notice belongs at app level, not only inside AccountView.
    // "Later" dismisses the one-time prompt, while AccountView keeps all data-access cards.
    useEffect(() => {
        if (isAuthLoading || !isLoggedIn || !user?.id) {
            setShowLegacyImportPrompt(false);
            setUnmigratedLedgerCount(0);
            return undefined;
        }

        const checkLegacyData = () => {
            const summary = {
                guestCount: getAvailableGuestEntries(user.id).length,
                unclassifiedCount: getUnclassifiedLegacyData(user.id).length,
                hasUnclassifiedSettings: !!getUnclassifiedLegacySettings(user.id),
                deviceArchiveCount: getDeviceArchivedLegacyData().length,
                hasDeviceArchiveSettings: !!getDeviceArchivedLegacySettings()
            };
            const totalPendingImportCount = summary.guestCount + summary.unclassifiedCount;
            const isHidden = isGuestLedgerImportCardHidden(user.id);
            setUnmigratedLedgerCount(!isHidden && totalPendingImportCount > 0 ? totalPendingImportCount : 0);

            const hasData = summary.guestCount > 0 ||
                summary.unclassifiedCount > 0 ||
                summary.hasUnclassifiedSettings ||
                summary.deviceArchiveCount > 0 ||
                summary.hasDeviceArchiveSettings;
            if (!hasData) return;

            const promptKey = `deliverytracker:legacy-data-prompt:v2:${user.id}`;
            try {
                if (localStorage.getItem(promptKey) === 'shown') return;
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
    }, [isAuthLoading, isLoggedIn, user?.id]);

    // --- UI 테마 및 화면 제어 ---
    const [isDarkMode, setIsDarkMode] = useState(() => {
        // 최초 앱 로드 시 핸드폰 기계의 다크모드/라이트모드 설정을 확인합니다.
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    });
    const [isFabVisible, setIsFabVisible] = useState(false);
    const [isEstimatedSalaryVisible, setIsEstimatedSalaryVisible] = useState(false);

    const [activeDataTab, setActiveDataTab] = useState('entry');

    const [initialExpenseTab, setInitialExpenseTab] = useState('income');
    const [bluecoinsSelectedDate, setBluecoinsSelectedDate] = useState('');
    const [isExpenseSettingsModalOpen, setIsExpenseSettingsModalOpen] = useState(false); // ✨ 항목 관리 팝업 상태

    // --- 데이터 입력 폼 상태 ---
    const [date, setDate] = useState(getTodayLocal());
    
    const [unitPrice, setUnitPrice] = useState('');
    const [formData, setFormData] = useState({});
    const [formType, setFormType] = useState('income');
    const [entryToEdit, setEntryToEdit] = useState(null);

    // 단가 서버 동기화 중 사용자가 작성 중인 입력값을 보호합니다.
    const entryDraftActiveRef = useRef(false);
    const settingsLocalChangeVersionRef = useRef(0);
    const markEntryDraftActive = useCallback(() => {
        entryDraftActiveRef.current = true;
    }, []);
    const releaseEntryDraft = useCallback(() => {
        entryDraftActiveRef.current = false;
        window.dispatchEvent(new Event('deliverytracker:settings-refresh'));
    }, []);

    // --- 통계용 상태 ---
const [selectedMonth, setSelectedMonth] = useState(() => {
        // 저장된 설정(시작일)을 확인하고, 없으면 기본값 26일 사용
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(user?.id));
        const parsed = savedSettings ? JSON.parse(savedSettings) : {};
        const startDay = parsed.monthlyPeriod?.startDay || 26;
        return getSmartCurrentMonth(startDay);
    });
    
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
    const [calendarMode, setCalendarMode] = useState('money');
    const [homeCalendarDesign, setHomeCalendarDesign] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(user?.id)) || '{}');
            return settings.homeCalendarDesign === 'classic' ? 'classic' : 'current';
        } catch (error) {
            console.warn('홈 달력 디자인 설정을 읽지 못했습니다:', error);
            return 'current';
        }
    });
    const [homeCalendarVolumeItems, setHomeCalendarVolumeItems] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(user?.id)) || '{}');
            return {
                ...DEFAULT_HOME_CALENDAR_VOLUME_ITEMS,
                ...(settings.homeCalendarVolumeItems || {})
            };
        } catch (error) {
            console.warn('홈 달력 물량 항목 설정을 읽지 못했습니다:', error);
            return DEFAULT_HOME_CALENDAR_VOLUME_ITEMS;
        }
    });
    const [homeCalendarVolumeDisplayMode, setHomeCalendarVolumeDisplayMode] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(user?.id)) || '{}');
            return resolveVolumeCalendarDisplayMode(settings);
        } catch (error) {
            console.warn('홈 달력 물량 표시 방식을 읽지 못했습니다:', error);
            return 'dailyTop4';
        }
    });
    const [homeCalendarVolumeGroups, setHomeCalendarVolumeGroups] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(user?.id)) || '{}');
            return Array.isArray(settings.homeCalendarVolumeGroups)
                ? normalizeVolumeCalendarGroups(
                    settings.homeCalendarVolumeGroups,
                    settings.incomeConfig || createDefaultIncomeConfig(true)
                )
                : createDefaultVolumeCalendarGroups(
                    settings.incomeConfig || createDefaultIncomeConfig(true),
                    settings.homeCalendarVolumeItems || DEFAULT_HOME_CALENDAR_VOLUME_ITEMS
                );
        } catch (error) {
            console.warn('홈 달력 물량 그룹 설정을 읽지 못했습니다:', error);
            return createDefaultVolumeCalendarGroups(createDefaultIncomeConfig(true));
        }
    });
    const [homeSummaryLayout, setHomeSummaryLayout] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(user?.id)) || '{}');
            return normalizeHomeSummaryLayout(settings.homeSummaryLayout);
        } catch (error) {
            console.warn('홈 화면 배치 설정을 읽지 못했습니다:', error);
            return normalizeHomeSummaryLayout(DEFAULT_HOME_SUMMARY_LAYOUT);
        }
    });

    const [statisticsView, setStatisticsView] = useState('monthly');
    const [monthlyStatsSubTab, setMonthlyStatsSubTab] = useState('overview');
    const [isStatisticsCompareOpen, setIsStatisticsCompareOpen] = useState(false);

    // --- 설정값 관리 ---
    const [favoriteUnitPrices, setFavoriteUnitPrices] = useState([]);
    const [adminFavoritePricesInput, setAdminFavoritePricesInput] = useState('');
    const [unitPriceSettingsRevision, setUnitPriceSettingsRevision] = useState(0);
    const [isNewCustomerPriceSetup, setIsNewCustomerPriceSetup] = useState(false);
    const [returnToDataEntryAfterUnitPrice, setReturnToDataEntryAfterUnitPrice] = useState(false);
    const [monthlyStartDay, setMonthlyStartDay] = useState(26);
    const [monthlyEndDay, setMonthlyEndDay] = useState(25);
    const [adminMonthlyStartDayInput, setAdminMonthlyStartDayInput] = useState('26');
    const [adminMonthlyEndDayInput, setAdminMonthlyEndDayInput] = useState('25');

    // --- 항목 설정 (지출/수익) ---
    const [expenseConfig, setExpenseConfig] = useState(() => {
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(user?.id));
        const parsedSettings = savedSettings ? JSON.parse(savedSettings) : {};
        return parsedSettings.expenseConfig || createDefaultExpenseConfig(true);
    });

    const [incomeConfig, setIncomeConfig] = useState(() => {
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(user?.id));
        const parsedSettings = savedSettings ? JSON.parse(savedSettings) : {};
        return normalizeFreshBagIncomeConfig(parsedSettings.incomeConfig || createDefaultIncomeConfig(true));
    });

    // --- 정렬 및 필터 ---
    const [sortColumn, setSortColumn] = useState('date');
    const [sortDirection, setSortDirection] = useState('desc');
    const [currentCalendarDate, setCurrentCalendarDate] = useState(new Date());
    const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
    const [isDayOffModalOpen, setIsDayOffModalOpen] = useState(false); // ✨ 휴무 모달 상태 추가
    // 홈 달력은 기존 배송 실적을 유지하면서 휴무 페이지와 같은 회사 일정/신청 상태를 읽습니다.
    const [homePublishedSchedules, setHomePublishedSchedules] = useState([]);
    const [homeScheduleSyncFrom, setHomeScheduleSyncFrom] = useState(null);
    const [reminderPublishedSchedules, setReminderPublishedSchedules] = useState([]);
    const [reminderScheduleSyncFrom, setReminderScheduleSyncFrom] = useState(null);
    const [reminderScheduleReady, setReminderScheduleReady] = useState(false);
    const [homeExtraDayOffRequests, setHomeExtraDayOffRequests] = useState([]);
    const [todayInspectionRecord, setTodayInspectionRecord] = useState(null);
    const todayInspectionDate = getTodayLocal();
    const [filters, setFilters] = useState({ period: 'all', startDate: '', endDate: '', type: 'all' });
    const personalDayOffDates = useMemo(() => getPersonalDayOffDates(entries), [entries]);
    const standalonePersonalDayOffDates = useMemo(() => getStandaloneDayOffDates(entries), [entries]);

    // --- 팝업 및 로딩 ---
    const [modalState, setModalState] = useState({ isOpen: false, content: '', type: 'info', onConfirm: null });
    const [isLoading, setIsLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState('');

    const dateInputRef = useRef(null);
    const touchStartX = useRef(null);
    const touchEndX = useRef(null);
    const touchStartY = useRef(null);
    const touchEndY = useRef(null);
    const mainTouchStartX = useRef(null); // ✨ [추가] 바탕화면 스와이프 전용
    const mainTouchStartY = useRef(null);
    const mainTouchStartScrollTop = useRef(0);
    const mainScrollContainerRef = useRef(null);
    const [selectedMainTab, setSelectedMainTab] = useState('home');
    const [activeContentTab, setActiveContentTab] = useState('bluecoinsDailySummary');
    const [homeVisitKey, setHomeVisitKey] = useState(0);

    // 임시 진단: 앱 복귀 시 수익/지출 입력 상태가 비워지는 시점을 기록합니다.
    const entryDiagnosticSnapshotRef = useRef(null);
    const previousEntryDiagnosticSnapshotRef = useRef(null);
    const previousEntryDiagnosticAuthUserRef = useRef(user);

    useEffect(() => {
        const previousUser = previousEntryDiagnosticAuthUserRef.current;
        if (previousUser !== user) {
            console.info('[EntryDiagnostic][AppContent] AUTH_USER_REFERENCE_CHANGED ' + JSON.stringify({
                at: new Date().toISOString(),
                previousHadUser: Boolean(previousUser),
                nextHasUser: Boolean(user),
                userIdChanged: (previousUser?.id ?? null) !== (user?.id ?? null)
            }));
        }
        previousEntryDiagnosticAuthUserRef.current = user;
    }, [user]);

    entryDiagnosticSnapshotRef.current = {
        selectedMainTab,
        activeContentTab,
        activeDataTab,
        isAuthReady,
        isLoggedIn,
        isDataLoaded,
        isAuthLoading,
        androidWindowInsetsReady,
        showAdminCenter,
        loadingGateActive: !isDataLoaded || isAuthLoading || (isAndroid && !androidWindowInsetsReady),
        dataEntryFormVisible: isAuthReady && activeContentTab === 'dataEntry',
        formType,
        entryToEdit: Boolean(entryToEdit),
        unitPriceHasValue: String(unitPrice ?? '').trim() !== '',
        populatedQuantityKeys: Object.keys(formData || {}).filter((key) => {
            const value = formData[key];
            return value !== null && value !== undefined && String(value).trim() !== '';
        })
    };

    useEffect(() => {
        const next = entryDiagnosticSnapshotRef.current;
        const previous = previousEntryDiagnosticSnapshotRef.current;
        if (previous) {
            const navigationStateChanged =
                previous.selectedMainTab !== next.selectedMainTab ||
                previous.activeContentTab !== next.activeContentTab ||
                previous.activeDataTab !== next.activeDataTab ||
                previous.isAuthReady !== next.isAuthReady ||
                previous.isLoggedIn !== next.isLoggedIn ||
                previous.isDataLoaded !== next.isDataLoaded ||
                previous.isAuthLoading !== next.isAuthLoading ||
                previous.androidWindowInsetsReady !== next.androidWindowInsetsReady ||
                previous.showAdminCenter !== next.showAdminCenter;

            if (navigationStateChanged) {
                console.info('[EntryDiagnostic][AppContent] VIEW_STATE_CHANGED ' + JSON.stringify({
                    at: new Date().toISOString(),
                    instanceId: appContentDiagnosticIdRef.current,
                    previous,
                    next
                }));
            }

            const lostQuantityKeys = previous.populatedQuantityKeys.filter(
                (key) => !next.populatedQuantityKeys.includes(key)
            );
            const unitPriceWasCleared = previous.unitPriceHasValue && !next.unitPriceHasValue;
            if (lostQuantityKeys.length > 0 || unitPriceWasCleared) {
                console.warn('[EntryDiagnostic][AppContent] INPUT_STATE_CLEARED ' + JSON.stringify({
                    at: new Date().toISOString(),
                    instanceId: appContentDiagnosticIdRef.current,
                    lostQuantityKeys,
                    unitPriceWasCleared,
                    previous,
                    next
                }));
            }
        }
        previousEntryDiagnosticSnapshotRef.current = {
            ...next,
            populatedQuantityKeys: [...next.populatedQuantityKeys]
        };
    }, [unitPrice, formData, formType, entryToEdit, selectedMainTab, activeContentTab, activeDataTab, isAuthReady, isLoggedIn, isDataLoaded, isAuthLoading, androidWindowInsetsReady, showAdminCenter]);

    useEffect(() => {
        const logAppLifecycle = (event, details = {}) => {
            console.info('[EntryDiagnostic][AppLifecycle] ' + JSON.stringify({
                event,
                at: new Date().toISOString(),
                instanceId: appContentDiagnosticIdRef.current,
                visibilityState: document.visibilityState,
                ...details,
                inputState: entryDiagnosticSnapshotRef.current
            }));
        };

        const handleVisibilityChange = () => {
            logAppLifecycle('visibilitychange');
        };
        const handlePageHide = (event) => {
            logAppLifecycle('pagehide', { persisted: Boolean(event.persisted) });
        };
        const handlePageShow = (event) => {
            logAppLifecycle('pageshow', { persisted: Boolean(event.persisted) });
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', handlePageHide);
        window.addEventListener('pageshow', handlePageShow);

        let disposed = false;
        let appStateHandle = null;
        Promise.resolve(
            CapacitorApp.addListener('appStateChange', (state) => {
                logAppLifecycle('capacitor-appStateChange', state);
            })
        ).then((handle) => {
            if (disposed) handle?.remove?.();
            else appStateHandle = handle;
        }).catch((error) => {
            console.warn('[EntryDiagnostic][AppLifecycle] listener registration failed', error);
        });

        logAppLifecycle('diagnostic-listeners-ready');
        return () => {
            disposed = true;
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handlePageHide);
            window.removeEventListener('pageshow', handlePageShow);
            appStateHandle?.remove?.();
        };
    }, []);

    useEffect(() => {
        if (selectedMainTab !== 'home' || activeContentTab !== 'bluecoinsDailySummary') {
            setIsEstimatedSalaryVisible(false);
        }
    }, [selectedMainTab, activeContentTab]);

    // 업무 전 점검 알림을 누르면 바로 일상점검표 입력 화면을 엽니다.
    useEffect(() => {
        let listener;
        let disposed = false;
        LocalNotifications.addListener('localNotificationActionPerformed', () => {
            setSelectedMainTab('home');
            setActiveContentTab('dailyInspection');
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
    }, []);
        const [moreSubView, setMoreSubView] = useState('main');

    // 데이터관리 진입 시 더보기 화면에서 유지된 바깥 스크롤 위치를 초기화합니다.
    useEffect(() => {
        if (activeContentTab === 'adminSettings' && moreSubView === 'data') {
            mainScrollContainerRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        }
    }, [activeContentTab, moreSubView]);
    const [autoEditAccountProfile, setAutoEditAccountProfile] = useState(false);
    const [returnToCampNumbering, setReturnToCampNumbering] = useState(false);

    // 광고 화면은 실제 상태 표시줄 인셋과 광고 배너 실측 높이를 공통으로 사용합니다.
    const isTopBannerVisible = !isDailyInspectionPreviewOpen && (
        selectedMainTab === 'more' ||
        selectedMainTab === 'search' ||
        activeContentTab === 'dailyInspection'
    );

    // 휴무 화면도 공통 앱 콘텐츠와 같은 실제 상단 인셋을 사용합니다.
    const androidMainContentTopInset = isAndroid
        ? (isTopBannerVisible
            ? `calc(${androidWindowInsets.statusBarTop}px + var(--deliverytracker-banner-height, 50px))`
            : `${androidWindowInsets.statusBarTop}px`)
        : undefined;


// 초대 링크를 열면 팀 관리 화면으로 이동하고 코드를 전달합니다.
// 실제 가입은 사용자가 '팀 가입하기'를 눌렀을 때 실행합니다.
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
            setSelectedMainTab('more');
            setActiveContentTab('adminSettings');
            setMoreSubView('team');
        }
    };

    const handleInviteEvent = (event) => {
        const code =
            event.detail?.code ||
            localStorage.getItem('pendingInviteCode');

        openInviteScreen(code);
    };

    window.addEventListener(
        'deliverytracker:invite-link',
        handleInviteEvent
    );

    // 기존 ?code= 형식의 링크도 지원합니다.
    const params = new URLSearchParams(window.location.search);
    const queryCode = params.get('code');

    if (queryCode) {
        openInviteScreen(queryCode);

        window.history.replaceState(
            {},
            document.title,
            window.location.pathname
        );
    } else if (user) {
        // 로그인 전에 받은 초대코드가 있으면 로그인 후 처리합니다.
        const pendingCode = localStorage.getItem('pendingInviteCode');

        if (pendingCode) {
            openInviteScreen(pendingCode);
        }
    }

    return () => {
        window.removeEventListener(
            'deliverytracker:invite-link',
            handleInviteEvent
        );
    };
}, [user]);


   useEffect(() => {
        if (localStorage.getItem('returnToAccount') === 'true') {
            setSelectedMainTab('more');
            setActiveContentTab('adminSettings');
            setMoreSubView('account');
            // 사용했으니 메모(스티커) 떼기
            localStorage.removeItem('returnToAccount');
        }
    }, []);

   // ✨ 앱 업데이트 자동 확인 로직 (버전 차이에 따른 강제/선택 업데이트)
    useEffect(() => {
        const checkForUpdate = async () => {
            if (Capacitor.getPlatform() === 'android') {
                try {
                    const result = await AppUpdate.getAppUpdateInfo();
                    
                    if (result.updateAvailability === 2) { 
                        const appInfo = await CapacitorApp.getInfo();
                        const currentVersionCode = parseInt(appInfo.build, 10);
                        const storeVersionCode = result.availableVersionCode;

                        const versionDiff = storeVersionCode - currentVersionCode;

                        // 👇 여기 조건문이 원하시는 대로 수정되었습니다!
                        if (versionDiff >= 3) {
                            // 차이가 3 이상이면: 뒤로가기 불가능한 강제 업데이트 화면 표시
                            await AppUpdate.performImmediateUpdate();
                        } else if (versionDiff >= 1) {
                            // 차이가 1 또는 2이면: 업데이트할지 묻는 팝업 표시 (취소하고 앱 이용 가능)
                            await AppUpdate.startFlexibleUpdate(); 
                        }
                    }
                } catch (err) {
                    console.log('업데이트 확인 중 오류 발생:', err);
                }
            }
        };

        checkForUpdate();
    }, []);

    // 로그인 계정의 설정을 로컬 우선으로 표시하고, 공통·개별 단가만 서버 최신값과 동기화합니다.
    useEffect(() => {
        if (isAuthLoading) return undefined;

        let isMounted = true;
        const settingsKey = getAppSettingsStorageKey(user?.id);

        const defaultExpenseConfig = createDefaultExpenseConfig(true);
        const defaultIncomeConfig = createDefaultIncomeConfig(true);

        const applySettings = (settings = {}) => {
            const startDay = settings.monthlyPeriod?.startDay || 26;
            const endDay = settings.monthlyPeriod?.endDay || 25;
            const favoritePrices = Array.isArray(settings.favoriteUnitPrices) ? settings.favoriteUnitPrices : [];

            setFavoriteUnitPrices(favoritePrices);
            setAdminFavoritePricesInput(favoritePrices.join(', '));
            setUnitPrice(favoritePrices.length === 1 ? favoritePrices[0].toString() : '');
            setMonthlyStartDay(startDay);
            setMonthlyEndDay(endDay);
            setAdminMonthlyStartDayInput(String(startDay));
            setAdminMonthlyEndDayInput(String(endDay));
            setGoalAmount(settings.goalAmount || 7000000);
            setSelectedInsurance(settings.selectedInsurance || null);
            setSelectedItemsForAverage(settings.selectedItemsForAverage || ['배송', '반품']);
            setExpenseConfig(settings.expenseConfig || defaultExpenseConfig);
            const normalizedIncomeConfig = normalizeFreshBagIncomeConfig(settings.incomeConfig || defaultIncomeConfig);
            setIncomeConfig(normalizedIncomeConfig);
            setUnitPriceSettingsRevision(previous => previous + 1);
            if (settings.incomeConfig && JSON.stringify(settings.incomeConfig) !== JSON.stringify(normalizedIncomeConfig)) {
                localStorage.setItem(
                    settingsKey,
                    JSON.stringify({ ...settings, incomeConfig: normalizedIncomeConfig })
                );
            }
            setHomeCalendarDesign(settings.homeCalendarDesign === 'classic' ? 'classic' : 'current');
            setHomeCalendarVolumeItems({
                ...DEFAULT_HOME_CALENDAR_VOLUME_ITEMS,
                ...(settings.homeCalendarVolumeItems || {})
            });
            setHomeCalendarVolumeDisplayMode(resolveVolumeCalendarDisplayMode(settings));
            setHomeCalendarVolumeGroups(
                Array.isArray(settings.homeCalendarVolumeGroups)
                    ? normalizeVolumeCalendarGroups(settings.homeCalendarVolumeGroups, normalizedIncomeConfig)
                    : createDefaultVolumeCalendarGroups(
                        normalizedIncomeConfig,
                        settings.homeCalendarVolumeItems || DEFAULT_HOME_CALENDAR_VOLUME_ITEMS
                    )
            );
            setHomeSummaryLayout(resolveHomeSummaryLayout(settings.homeSummaryLayout));
            setSelectedMonth(getSmartCurrentMonth(startDay));
        };

        const readLatestLocalSettings = () => {
            try {
                return JSON.parse(localStorage.getItem(settingsKey) || '{}');
            } catch (error) {
                console.warn('[Settings] 로컬 설정 읽기 실패:', error);
                return {};
            }
        };

        // 기존 로컬 설정의 다른 항목은 유지하고, 단가 관련 필드만 서버 값으로 갱신합니다.
        const applyCloudUnitPriceSettings = (cloudSettings, localSettings) => {
            const hasCloudFavorites = Array.isArray(cloudSettings.favoriteUnitPrices);
            const hasCloudIncomeConfig = Array.isArray(cloudSettings.incomeConfig);
            if (!hasCloudFavorites && !hasCloudIncomeConfig) return;

            const nextSettings = { ...localSettings };

            if (hasCloudFavorites) {
                nextSettings.favoriteUnitPrices = cloudSettings.favoriteUnitPrices;
                setFavoriteUnitPrices(cloudSettings.favoriteUnitPrices);
                setAdminFavoritePricesInput(cloudSettings.favoriteUnitPrices.join(', '));
                setUnitPrice(
                    cloudSettings.favoriteUnitPrices.length === 1
                        ? String(cloudSettings.favoriteUnitPrices[0])
                        : ''
                );
            }

            if (hasCloudIncomeConfig) {
                const localIncomeConfig = Array.isArray(localSettings.incomeConfig)
                    ? localSettings.incomeConfig
                    : incomeConfig;
                const cloudItemsByKey = new Map(
                    cloudSettings.incomeConfig
                        .filter(item => item?.key)
                        .map(item => [item.key, item])
                );

                const mergedIncomeConfig = normalizeFreshBagIncomeConfig(
                    localIncomeConfig.map(localItem => {
                        const cloudItem = cloudItemsByKey.get(localItem.key);
                        if (!cloudItem) return localItem;

                        const mergedItem = { ...localItem };
                        if (Object.prototype.hasOwnProperty.call(cloudItem, 'useCustomPrice')) {
                            mergedItem.useCustomPrice = cloudItem.useCustomPrice;
                        }
                        if (Object.prototype.hasOwnProperty.call(cloudItem, 'customPrice')) {
                            mergedItem.customPrice = cloudItem.customPrice;
                        }
                        return mergedItem;
                    })
                );

                nextSettings.incomeConfig = mergedIncomeConfig;
                setIncomeConfig(mergedIncomeConfig);
                setUnitPriceSettingsRevision(previous => previous + 1);
            }

            localStorage.setItem(settingsKey, JSON.stringify(nextSettings));
        };

        // 이 기기에 저장된 설정을 서버 요청보다 먼저 화면에 적용합니다.
        let initialLocalSettings = {};
        try {
            initialLocalSettings = readLatestLocalSettings();
            if (Object.keys(initialLocalSettings).length > 0) {
                applySettings(initialLocalSettings);
            } else {
                // 설정이 없는 계정은 앱 최초 설치와 동일한 기본 홈 배치와 달력 물량 표시 방식을 적용합니다.
                setHomeSummaryLayout(resolveHomeSummaryLayout(null));
                setHomeCalendarVolumeDisplayMode(resolveVolumeCalendarDisplayMode({}));
            }
        } catch (error) {
            console.error('계정별 설정 로드 실패:', error);
        }

        if (!user?.id || activeContentTab === 'dailyInspection') return undefined;

        const pendingSyncKey = `delivery_settings_pending_sync_${user.id}`;

        const syncCloudSettings = async () => {
            if (!isMounted || entryDraftActiveRef.current) return;

            const localChangeVersionAtStart = settingsLocalChangeVersionRef.current;

            try {
                let localSettings = readLatestLocalSettings();
                const hasPendingSettings = localStorage.getItem(pendingSyncKey) === '1';

                // 오프라인에서 변경한 설정은 서버로 먼저 전송하고, 실패하면 로컬 값을 보존합니다.
                if (hasPendingSettings && Object.keys(localSettings).length > 0) {
                    const pushResult = await saveCloudSettings(user.id, localSettings);
                    if (!pushResult?.success) {
                        console.warn('[Settings] 오프라인 변경 설정의 서버 전송 실패. 로컬 값을 유지합니다.');
                        return;
                    }
                    localStorage.removeItem(pendingSyncKey);
                }

                const { data: cloudSettings, error } = await fetchCloudSettings(user.id);
                if (!isMounted || error) return;

                // 조회 중 사용자가 입력을 시작했거나 설정을 직접 수정했다면 서버 응답으로 덮어쓰지 않습니다.
                if (
                    entryDraftActiveRef.current ||
                    settingsLocalChangeVersionRef.current !== localChangeVersionAtStart ||
                    localStorage.getItem(pendingSyncKey) === '1'
                ) {
                    return;
                }

                localSettings = readLatestLocalSettings();
                const hasLocalSettings = Object.keys(localSettings).length > 0;

                if (cloudSettings && !hasLocalSettings) {
                    // 새 기기·재설치처럼 로컬 설정이 비어 있을 때만 기존 전체 설정 복원 동작을 유지합니다.
                    localStorage.setItem(settingsKey, JSON.stringify(cloudSettings));
                    applySettings(cloudSettings);
                } else if (cloudSettings && hasLocalSettings) {
                    // 기존 기기에서는 공통 단가와 개별 항목 단가만 서버 최신값으로 갱신합니다.
                    applyCloudUnitPriceSettings(cloudSettings, localSettings);
                } else if (!cloudSettings && hasLocalSettings) {
                    // 서버 설정이 아직 없으면 기존 로컬 설정을 최초 백업합니다.
                    const backupResult = await saveCloudSettings(user.id, localSettings);
                    if (!backupResult?.success) {
                        localStorage.setItem(pendingSyncKey, '1');
                    }
                }
            } catch (error) {
                console.warn('[Settings] 서버 설정 동기화 실패. 기존 로컬 설정을 유지합니다:', error);
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                syncCloudSettings();
            }
        };

        const handleSettingsRefresh = () => {
            syncCloudSettings();
        };

        // 앱 시작, 인터넷 복구, 앱 복귀, 입력 완료 시 서버의 최신 단가를 확인합니다.
        syncCloudSettings();
        window.addEventListener('online', syncCloudSettings);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('deliverytracker:settings-refresh', handleSettingsRefresh);

        let appStateHandle = null;
        let disposed = false;
        if (typeof CapacitorApp?.addListener === 'function') {
            Promise.resolve(
                CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) syncCloudSettings();
                })
            )
                .then(handle => {
                    if (disposed) handle?.remove?.();
                    else appStateHandle = handle;
                })
                .catch(() => {});
        }

        return () => {
            isMounted = false;
            disposed = true;
            window.removeEventListener('online', syncCloudSettings);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('deliverytracker:settings-refresh', handleSettingsRefresh);
            appStateHandle?.remove?.();
        };
    }, [user?.id, user?.created_at, isAuthLoading]);

    useEffect(() => {
        if (isAuthLoading || !isDataLoaded) return;
        try {
            const savedSettings = localStorage.getItem(getAppSettingsStorageKey(user?.id));
            const settings = savedSettings ? JSON.parse(savedSettings) : {};
            const savedFavoritePrices = Array.isArray(settings.favoriteUnitPrices)
                ? settings.favoriteUnitPrices
                : [];
            // 공통 즐겨찾기 단가가 없으면 신규 계정/기존 계정 구분 없이 단가설정 바로가기를 보여줍니다.
            const needsUnitPriceSetup = savedFavoritePrices.length === 0;
            setIsNewCustomerPriceSetup(needsUnitPriceSetup);
            if (needsUnitPriceSetup) setUnitPrice('');
        } catch (error) {
            console.warn('신규 고객 단가 설정 상태 확인 실패:', error);
            setIsNewCustomerPriceSetup(false);
        }
    }, [user?.id, isAuthLoading, isDataLoaded, entries.length]);

    useEffect(() => {
        const now = new Date();
        // 오늘 날짜가 마감일(예: 25일)을 지났으면 다음 달 장부로 넘김
        if (now.getDate() > monthlyEndDay) {
            const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            setCurrentCalendarDate(nextMonth);
            // ✨ UTC 시차 버그 수정: 영국 시간이 아닌 스마트폰(로컬) 시간 기준으로 글자 생성!
            const y = nextMonth.getFullYear();
            const m = String(nextMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        } else {
            // 마감일 이전이면 이번 달 장부 유지 (달력과 데이터를 완벽하게 동기화)
            const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            setCurrentCalendarDate(currentMonth);
            const y = currentMonth.getFullYear();
            const m = String(currentMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        }
    }, [monthlyEndDay]);

    const saveSettingsToLocal = (newSettings) => {
        settingsLocalChangeVersionRef.current += 1;
        const settingsKey = getAppSettingsStorageKey(user?.id);
        const currentSettings = JSON.parse(localStorage.getItem(settingsKey) || '{}');
        const updatedSettings = { ...currentSettings, ...newSettings };
        localStorage.setItem(settingsKey, JSON.stringify(updatedSettings));
        if (user?.id) {
            const pendingSyncKey = `delivery_settings_pending_sync_${user.id}`;
            localStorage.setItem(pendingSyncKey, '1');
            saveCloudSettings(user.id, updatedSettings)
                .then((res) => {
                    if (!res?.error) {
                        localStorage.removeItem(pendingSyncKey);
                    }
                })
                .catch(() => {});
        }
    };

    const handleUpdateIncomeConfig = (nextIncomeConfig) => {
        setIncomeConfig(nextIncomeConfig);
        saveSettingsToLocal({ incomeConfig: nextIncomeConfig });
    };

    const handleUpdateExpenseConfig = (nextExpenseConfig) => {
        setExpenseConfig(nextExpenseConfig);
        saveSettingsToLocal({ expenseConfig: nextExpenseConfig });
    };
    const handleLocalCsvImport = async (file) => {
        try {
            const parsedData = await parseCsvData(file);
            const result = await importStrictly(parsedData);
            showMessage(`✅ 복원 완료!\n총 ${result.added}건이 추가되었습니다.\n(중복 제외: ${result.skipped}건)`);
        } catch (error) {
            showMessage(`❌ 불러오기 실패: ${error.message}`);
        }
    };

    useEffect(() => {
        const loadDarkModeSetting = async () => {
            const { value } = await Preferences.get({ key: 'isDarkMode' });
            if (value !== null) {
                // 1. 두 번째 실행부터: 사용자가 마지막으로 설정한 모드로 기억
                setIsDarkMode(JSON.parse(value));
            } else {
                // 2. 최초 실행 시: 핸드폰 기계가 다크/라이트인지 확인 후 적용
                const systemPrefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
                setIsDarkMode(systemPrefersDark);
            }
        };
        loadDarkModeSetting();
    }, []);
    useEffect(() => {
        const saveAndApplyTheme = async () => {
            await Preferences.set({ key: 'isDarkMode', value: JSON.stringify(isDarkMode) });
            if (isDarkMode) document.documentElement.classList.add('dark');
            else document.documentElement.classList.remove('dark');
        };
        saveAndApplyTheme();
    }, [isDarkMode]);

    useEffect(() => {
        if (selectedMainTab !== 'data' && entryToEdit) {
            setEntryToEdit(null);
            resetForm();
        }
    }, [selectedMainTab, entryToEdit]);

    // 탭 이동·로그인 상태 전환 시 광고 비노출 화면(홈/데이터/통계)에서는 Android/iOS 모두 배너를 확실히 숨깁니다.
    useEffect(() => {
        if (Capacitor.getPlatform() === 'web') return undefined;

        if (isTopBannerVisible) return undefined;

        const hideBannerNow = async () => {
            try { await AdMob.hideBanner(); } catch (error) {}
        };
        hideBannerNow();
        const timerId = window.setTimeout(hideBannerNow, 400);
        return () => window.clearTimeout(timerId);
    }, [selectedMainTab, activeContentTab, isDailyInspectionPreviewOpen, isLoggedIn, isTopBannerVisible]);

    const resetForm = () => {
        
        setUnitPrice(favoriteUnitPrices.length === 1 ? favoriteUnitPrices[0].toString() : '');
        setFormData({});
        setFormType('income');
        releaseEntryDraft();
    };

    const handleInputChange = (key, value) => {
        setFormData(prev => ({ ...prev, [key]: value }));
    };

    const showMessage = (msg) => setModalState({ isOpen: true, content: msg, type: 'info', onConfirm: null });
    const showConfirmation = (msg, onConfirmAction) => setModalState({ isOpen: true, content: msg, type: 'confirm', onConfirm: onConfirmAction });
    const closeModal = () => setModalState({ isOpen: false, content: '', type: 'info', onConfirm: null });
    const handleConfirm = () => { if (modalState.onConfirm) modalState.onConfirm(); closeModal(); };
    const handleApplyFilters = (newFilters) => { setFilters(newFilters); setIsFilterModalOpen(false); };

     const { handleProtectedTabClick } = useAdReward({
        showConfirmation,
        showMessage,
        setIsLoading,
        setLoadingMessage,
        setStatisticsView
    });

    const handleSaveGoal = () => {
        const newGoal = parseInt(newGoalAmountInput);
        if (!isNaN(newGoal) && newGoal > 0) {
            setGoalAmount(newGoal);
            setIsEditingGoal(false);
            saveSettingsToLocal({ goalAmount: newGoal });
        } else { showMessage("올바른 금액을 숫자로 입력해주세요."); }
    };

    // src/App.js 내부 handleSubmit 함수 수정 제안
    const handleSubmit = async (e, round, customItems = []) => {
        e.preventDefault();
        
       const totalRevenue = customItems?.reduce((sum, item) => {
            const amount = Number(item.amount) || 0;     // 직접 입력한 금액 (지출 등)
            const calculated = (Number(item.count) || 0) * (Number(item.unitPrice) || 0); // 수량 * 단가
            return sum + amount + calculated;
        }, 0) || 0;

        // 공통 단가만 선택하고 수량을 입력하지 않은 수익 기록은 최종 저장 단계에서도 차단합니다.
        if (formType === 'income' && !hasIncomeQuantityItems(customItems)) {
            showMessage("❗ 수익 항목의 수량을 하나 이상 입력해주세요.");
            return;
        }

        // 규칙 변경: "공통 단가가 비어있더라도(0원), 계산된 총 수익(totalRevenue)이 0보다 크면 통과시켜라"
        if (formType === 'income' && (!unitPrice || parseFloat(unitPrice) <= 0) && totalRevenue <= 0) {
            showMessage("❗ 단가 또는 개별 항목 금액을 입력해주세요.");
            return;
        }

       // ✅ 변경됨: 이전 데이터 형식을 복사하지 않고 필요한 정보만 추출합니다.
       const memo = formData['memo'] || '';

        const newEntryData = {
            id: entryToEdit?.id,
            type: formType,
            date,
            unitPrice: unitPrice ? parseFloat(unitPrice) : 0,
            memo: memo, // 메모 저장
            round: round || 0,
            customItems // ✅ 새로운 방식의 데이터만 저장합니다.
        };

        const hasValue = customItems.length > 0 || (formType === 'income' && newEntryData.unitPrice > 0);
        
        if (!hasValue) {
            showMessage("❗ 입력된 정보가 없습니다.");
            return;
        }

        try {
            await saveEntry(newEntryData);
            showToast(entryToEdit ? "수정되었습니다." : "저장되었습니다.");
            await triggerHaptic('medium'); 
            setEntryToEdit(null);
            resetForm();
        } catch (err) {
            // Context handles errors
        }
    };
    
    const handleEdit = (entry) => {
        markEntryDraftActive();
        setEntryToEdit(entry); 
        setDate(entry.date);
        setUnitPrice(entry.unitPrice ? entry.unitPrice.toString() : '');
        
        const { id, date, unitPrice, timestamp, round, customItems, ...rest } = entry;
        const stringifiedData = {};
        
        // 1. 과거 레거시 데이터 복구
        Object.keys(rest).forEach(key => {
            stringifiedData[key] = rest[key] ? rest[key].toString() : '';
        });
        
        let isExpense = false;

        // 2. ✨ 커스텀 항목(신규 방식) 개수 및 금액 복구 추가!
        if (customItems && Array.isArray(customItems)) {
            customItems.forEach(item => {
                if (item.type === 'income') {
                    // 수량이 있으면 수량 칸에, 없으면 고정금액 칸에 복구
                    stringifiedData[item.key] = item.count > 0 ? item.count.toString() : (item.amount > 0 ? item.amount.toString() : '');
                } else if (item.type === 'expense') {
                    stringifiedData[item.key] = item.amount > 0 ? item.amount.toString() : '';
                    isExpense = true;
                }
            });
        }
        
        setFormData(stringifiedData);
        
        if (!isExpense) {
            isExpense = expenseConfig.some(item => rest[item.key] > 0);
        }
        
        setFormType(isExpense ? 'expense' : 'income');
        setSelectedMainTab('data');
        setActiveContentTab('dataEntry');
        setActiveDataTab('entry'); 
    };

    const handleDelete = (id) => {
        if (!id) return;
        showConfirmation("정말로 삭제하시겠습니까?", async () => {
            const result = await deleteEntry(id);
            if (result?.success !== false) {
                showMessage("✅ 삭제되었습니다.");
            }
        });
    };

    const handleResetSettingsRequest = () => {
        showConfirmation(
            "앱 설정을 최초 설치 상태로 되돌릴까요?\n\n단가, 수익·지출 항목, 월별 집계 기간, 목표 금액, 보험사, 홈 화면 구성, 선호 휴무일, 테마 및 반품 채번 프로필 설정이 초기화됩니다.\n\n배송·수익 기록, 일상점검표 기록과 서명, 반품 채번 이력, 계정 정보와 회사 공용 자료는 삭제되지 않습니다.",
            async () => {
                setIsLoading(true);
                try {
                    if (isLoggedIn && user?.id) {
                        const { error } = await supabase.rpc('reset_my_app_settings');
                        if (error) throw error;
                    }

                    // 현재 계정의 앱 설정만 초기화하고, 다른 계정/게스트 설정은 보존합니다.
                    const accountSettingsKey = getAppSettingsStorageKey(user?.id);
                    localStorage.removeItem(accountSettingsKey);

                    // 이전 버전에서 사용하던 공용 설정 키와 단가 화면 펼침 상태도 정리합니다.
                    [
                        'appSettings',
                        'dashboardSettings_v2',
                        'unitPrice_favExpanded',
                        'unitPrice_individualExpanded',
                        'preferredDayOffs'
                    ].forEach((key) => localStorage.removeItem(key));

                    // 저장소가 정상적으로 비워졌는지 확인해 잔존 설정을 조용히 남기지 않습니다.
                    if (localStorage.getItem(accountSettingsKey) !== null ||
                        localStorage.getItem('appSettings') !== null) {
                        throw new Error('저장된 단가 및 앱 설정을 초기화하지 못했습니다.');
                    }

                    // 공통 즐겨찾기 단가와 입력값은 모두 비웁니다. 기본 700원은 자동 등록하지 않습니다.
                    setFavoriteUnitPrices([]);
                    setAdminFavoritePricesInput('');
                    setUnitPrice('');
                    setIsNewCustomerPriceSetup(true);
                    setHomeSummaryLayout(resolveHomeSummaryLayout(null));

                    // 채번 프로필은 설정에 해당하므로 초기화하되, 기존 채번 이력은 보존합니다.
                    const campPrefix = getCampReturnNumberingStoragePrefix(user?.id || null);
                    localStorage.removeItem(`${campPrefix}profile`);
                    localStorage.removeItem(`${campPrefix}driverId`);

                    await Preferences.remove({ key: 'isDarkMode' });
                    window.alert('앱 설정이 초기화되었습니다. 공통 단가와 즐겨찾기 목록은 비어 있으며, 단가설정에서 직접 등록할 수 있습니다.');
                    window.location.reload();
                } catch (error) {
                    console.error('[Settings reset] 초기화 실패:', error);
                    showMessage(error?.message || '설정을 초기화하지 못했습니다. 네트워크 연결을 확인해주세요.');
                } finally {
                    setIsLoading(false);
                }
            }
        );
    };

    const handleDeleteGuestLedgerRequest = () => {
        if (!isLoggedIn || !user?.id) {
            showMessage('게스트 장부 관리를 위해 로그인해주세요.');
            return;
        }
        const targetCount = getAvailableGuestEntries(user.id).length;
        if (targetCount === 0) {
            showMessage('삭제할 수 있는 게스트 장부가 없습니다.');
            return;
        }

        showConfirmation(
            `아직 현재 계정으로 가져오지 않은 게스트 장부 ${targetCount.toLocaleString()}건을 삭제할까요?\n\n이 작업은 기기에 남아 있는 미가져온 게스트 원본만 삭제합니다. 이미 계정으로 가져온 기록과 로그인 장부는 삭제하지 않습니다.\n\n삭제한 게스트 장부는 복구할 수 없습니다.`,
            () => {
                try {
                    const deletedCount = deleteAvailableGuestEntries(user.id);
                    window.alert(`${deletedCount.toLocaleString()}건의 미가져온 게스트 장부를 삭제했습니다. 로그인 장부는 유지됩니다.`);
                } catch (error) {
                    console.error('[GuestLedger] 게스트 장부 삭제 실패:', error);
                    window.alert(error?.message || '게스트 장부 삭제에 실패했습니다.');
                }
            }
        );
    };

    const handleDeleteAllDataRequest = () => {
        showConfirmation(
            "본인의 배송·수익 장부, 일상점검표 기록과 저장된 서명, 반품 채번 요청 이력 및 본인이 등록한 채번 양식을 삭제할까요?\n\n로그인 상태에서는 서버와 이 기기에 저장된 본인 기록을 함께 삭제합니다. 로그아웃 상태에서는 이 기기의 게스트 기록만 삭제합니다.\n\n계정·회원 정보, 앱 설정과 단가, 반품 채번 프로필, 회사 공용 직원·근무표·업체 자료 및 다른 사람의 기록은 삭제되지 않습니다.\n\n삭제한 기록은 복구할 수 없습니다.",
            async () => {
                setIsLoading(true);
                try {
                    await deletePersonalData();

                    // 점검표의 계정별 오프라인 기록과 저장된 서명/회사명 캐시를 함께 제거합니다.
                    const inspectionPrefix = getDailyInspectionStoragePrefix(user?.id || null);
                    const inspectionKeys = [];
                    for (let index = 0; index < localStorage.length; index += 1) {
                        const key = localStorage.key(index);
                        if (key && key.startsWith(inspectionPrefix)) inspectionKeys.push(key);
                    }
                    inspectionKeys.forEach((key) => localStorage.removeItem(key));

                    // 반품 채번은 기록만 삭제하고, 사용자 프로필과 기사 정보는 유지합니다.
                    const campPrefix = getCampReturnNumberingStoragePrefix(user?.id || null);
                    localStorage.removeItem(`${campPrefix}records`);

                    window.alert('본인의 기록이 삭제되었습니다. 계정과 앱 설정은 유지됩니다.');
                    window.location.reload();
                } catch (error) {
                    console.error('[Personal data deletion] 삭제 실패:', error);
                    showMessage(error?.message || '데이터 삭제에 실패했습니다. 네트워크 연결과 계정 권한을 확인해주세요.');
                } finally {
                    setIsLoading(false);
                }
            }
        );
    };

    const handleDateChange = (days) => {
        if (!date) return;
        const [y, m, d] = date.split('-').map(Number);
        const currentDate = new Date(y, m - 1, d); 
        currentDate.setDate(currentDate.getDate() + days);
        
        const nextY = currentDate.getFullYear();
        const nextM = String(currentDate.getMonth() + 1).padStart(2, '0');
        const nextD = String(currentDate.getDate()).padStart(2, '0');
        setDate(`${nextY}-${nextM}-${nextD}`);
    };

    // 안전 장치 포함된 통계 계산
    // [수정] 기본 항목은 번역을 따르고, 추가한 항목만 이름표를 붙입니다.
   // [수정] 기본 항목은 앱의 자동 번역에 맡기고, 커스텀 항목만 이름표를 전달합니다.
    const itemLabels = useMemo(() => {
        const labels = {};
        
        // 수익 설정의 모든 이름표 저장 (시스템 키 여부 상관없이 덮어씀)
        if (incomeConfig) {
            incomeConfig.forEach(item => {
                labels[item.key] = item.label;
            });
        }

        // 지출 설정의 모든 이름표 저장
        if (expenseConfig) {
            expenseConfig.forEach(item => {
                labels[item.key] = item.label;
            });
        }
        return labels;
    }, [incomeConfig, expenseConfig]);

    // [수정] 안전 장치 포함된 통계 계산 (마지막에 itemLabels 추가)
    const profitData = useProfitCalculations(
        entries, selectedMonth, selectedYear, monthlyStartDay, monthlyEndDay, "local-user",
        itemLabels 
    ) || {};

    const { 
        monthlyProfit = { netProfit: 0, totalWorkingDays: 0, totalVolume: 0, totalFreshBag: 0, dailyAverageVolume: 0, dailyBreakdown: {} },
        yearlyProfit = {}, 
        cumulativeProfit = {}, 
        previousMonthlyProfit = { totalWorkingDays: 0, totalVolume: 0, totalFreshBag: 0, dailyAverageVolume: 0 }
    } = profitData;

    // 평균 설정에서 선택한 항목과 월 실제 근무일을 기준으로 한 정확한 일평균입니다.
    const averageDailyVolumeForCalendar = Number(monthlyProfit.totalWorkingDays) > 0
        ? getSelectedVolume(monthlyProfit, selectedItemsForAverage) / Number(monthlyProfit.totalWorkingDays)
        : 0;

    const renderComparison = (currentValue, previousValue, isCurrency = false) => {
        if ((previousValue || 0) === 0 && (currentValue || 0) === 0) return <span className="text-gray-500">-</span>;
        if ((previousValue || 0) === 0) return <span className="text-red-500 flex items-center text-xs sm:text-sm">{currentValue.toLocaleString()} {isCurrency ? '원' : ''} <ArrowUp size={14} className="ml-1" /></span>;
        const diff = currentValue - previousValue;
        const colorClass = diff > 0 ? 'text-red-500' : (diff < 0 ? 'text-blue-500' : 'text-gray-500');
        const arrow = diff > 0 ? <ArrowUp size={14} className="ml-1" /> : (diff < 0 ? <ArrowDown size={14} className="ml-1" /> : null);
        return <span className={`${colorClass} flex items-center text-xs sm:text-sm`}>{Math.abs(diff).toLocaleString()} {isCurrency ? '원' : ''} {arrow}</span>;
    };

    const finalFilteredEntries = useMemo(() => {
        const filtered = entries.filter(entry => {
            // ✨ 하드코딩 완전 삭제! 단일 계산기 사용
            const stats = calculateData([entry], itemLabels);
            
            const typeMatch = filters.type === 'all' || 
                              (filters.type === 'income' && stats.totalRevenue > 0) || 
                              (filters.type === 'expense' && stats.totalExpenses > 0);
            if (!typeMatch) return false;
            if (filters.period === 'all' || !filters.startDate || !filters.endDate) return true;
            return entry.date >= filters.startDate && entry.date <= filters.endDate;
        });
        return filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
    }, [entries, filters, sortColumn, sortDirection, itemLabels]);

    const handleSaveFavoritePrices = async () => {
        const pricesArray = adminFavoritePricesInput.split(',').map(s => parseFloat(s.trim())).filter(n => !isNaN(n));
        if (pricesArray.length === 0) { showMessage("유효한 단가를 입력해주세요."); return; }
        setFavoriteUnitPrices(pricesArray);
        setIsNewCustomerPriceSetup(false);
        saveSettingsToLocal({ favoriteUnitPrices: pricesArray });
        // 입력 화면에서 단가 설정을 열어 수정한 경우, 현재 작성 중인 공통 단가는 보존합니다.
        if (!entryDraftActiveRef.current) {
            if (pricesArray.length === 1) setUnitPrice(pricesArray[0].toString());
            else setUnitPrice('');
        }
        showToast("즐겨찾는 단가가 저장되었습니다."); triggerHaptic('light');
    };

    const handleSaveMonthlyPeriodSettings = async () => {
        const startDay = parseInt(adminMonthlyStartDayInput);
        const endDay = parseInt(adminMonthlyEndDayInput);
        if (isNaN(startDay) || isNaN(endDay) || startDay < 1 || startDay > 31 || endDay < 1 || endDay > 31) { showMessage("유효한 날짜를 입력해주세요."); return; }
        setMonthlyStartDay(startDay);
        setMonthlyEndDay(endDay);
        saveSettingsToLocal({ monthlyPeriod: { startDay, endDay } });
        showToast("월별 집계 기간이 저장되었습니다."); triggerHaptic('light');
    };

    const handleLogout = () => { showMessage("로컬 모드입니다."); };
   const toggleDarkMode = () => { setIsDarkMode(prevMode => !prevMode); };
    
    // [수정] 시차 문제 없는 월 변경 함수 (문자열 계산 방식)
    const handleMonthChange = (direction) => {
        const [yearStr, monthStr] = selectedMonth.split('-');
        let year = parseInt(yearStr, 10);
        let month = parseInt(monthStr, 10);

        month += direction;

        // 연도 변경 처리
        if (month > 12) {
            month = 1;
            year += 1;
        } else if (month < 1) {
            month = 12;
            year -= 1;
        }

        const newMonthStr = `${year}-${String(month).padStart(2, '0')}`;
        setSelectedMonth(newMonthStr);
        setCurrentCalendarDate(new Date(year, month - 1, 1));
    };
    
const handleTodayClick = () => { 
        const now = new Date(); // 💡 무조건 폰(기기)의 로컬 시간 기준!
        
        // 💡 마감일(monthlyEndDay)을 넘겼으면 다음 달 장부로, 아니면 이번 달 장부로 정확히 안내합니다.
        if (now.getDate() > monthlyEndDay) {
            const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            setCurrentCalendarDate(nextMonth);
            const y = nextMonth.getFullYear();
            const m = String(nextMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        } else {
            const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            setCurrentCalendarDate(currentMonth);
            const y = currentMonth.getFullYear();
            const m = String(currentMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        }
    };
   
    const handleCalendarDateClick = (clickedDate) => {
        const entriesForDate = entries.filter(entry => entry.date === clickedDate);
        
        // ✨ 1. 데이터가 1개 이상(1, 2, 3...) 있으면 무조건 해당 날짜의 [데이터-리스트] 화면으로 이동
        if (entriesForDate.length >= 1) { 
            setFilters({ period: 'custom', startDate: clickedDate, endDate: clickedDate, type: 'all' }); 
            setSelectedMainTab('data'); 
            setActiveContentTab('dataEntry'); 
            setActiveDataTab('list'); 
            setDate(clickedDate); // 리스트에서 [입력]을 누르면 선택한 날짜를 유지합니다.
            setIsFabVisible(true); // 날짜별 목록 진입 시 입력·채번 버튼을 처음 표시합니다.
        } 
        // ✨ 2. 데이터가 아예 없으면 기존처럼 바로 텅 빈 새 [입력창]으로 이동
        else { 
            releaseEntryDraft();
            setSelectedMainTab('data'); 
            setActiveContentTab('dataEntry'); 
            setActiveDataTab('entry'); 
            setDate(clickedDate); 
            setUnitPrice(''); 
            setFormData({}); 
            setEntryToEdit(null); 
        }
    };
    const handleTouchStart = (e) => { touchStartX.current = e.targetTouches[0].clientX; touchStartY.current = e.targetTouches[0].clientY; touchEndX.current = null; touchEndY.current = null; };
    const handleTouchMove = (e) => { touchEndX.current = e.targetTouches[0].clientX; touchEndY.current = e.targetTouches[0].clientY; };
  const handleTouchEnd = () => {
        if (!touchStartX.current || !touchEndX.current || !touchStartY.current || !touchEndY.current) return;
        const deltaX = touchStartX.current - touchEndX.current;
        const deltaY = touchStartY.current - touchEndY.current;
        
        if (Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
            const isRightSwipe = deltaX < -120; // 오른쪽으로 밀기 (이전 화면)
            const isLeftSwipe = deltaX > 120;  // 왼쪽으로 밀기 (다음 화면)
            
            if (isRightSwipe) {
                if (activeDataTab === 'list') {
                    // ✨ 딜레이 없이 즉시 지출로 이동! (아래 2번 작업 덕분에 이제 깜빡이지 않습니다)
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
        touchStartX.current = null; touchEndX.current = null; touchStartY.current = null; touchEndY.current = null;
    };
        
     

    const generateCalendarDays = () => {
        const year = currentCalendarDate.getFullYear();
        const month = currentCalendarDate.getMonth();
        let periodStartDate, periodEndDate;

        if (monthlyStartDay > monthlyEndDay) { 
            periodStartDate = new Date(year, month - 1, monthlyStartDay); 
            periodEndDate = new Date(year, month, monthlyEndDay); 
        } else { 
            periodStartDate = new Date(year, month, monthlyStartDay); 
            periodEndDate = new Date(year, month, monthlyEndDay); 
        }

        const toDateStr = (d) => {
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        const pStartStr = toDateStr(periodStartDate);
        const pEndStr = toDateStr(periodEndDate);

        const calendarStartDate = new Date(periodStartDate);
        calendarStartDate.setDate(calendarStartDate.getDate() - calendarStartDate.getDay());
        
        const calendarEndDate = new Date(periodEndDate);
        if (calendarEndDate.getDay() !== 6) {
            calendarEndDate.setDate(calendarEndDate.getDate() + (6 - calendarEndDate.getDay()));
        }

        const days = [];
        let dayIterator = new Date(calendarStartDate);
        const todayStr = toDateStr(new Date());

        const breakdown = monthlyProfit.dailyBreakdown || {};

        while (dayIterator <= calendarEndDate) {
            const formattedDate = toDateStr(dayIterator);
            
            const isWithinPeriod = formattedDate >= pStartStr && formattedDate <= pEndStr;
            const isToday = formattedDate === todayStr;
            
            const dailyData = breakdown[formattedDate] || { revenue: 0, expenses: 0 };
            

            // 기존 평균 물량 계산은 유지하고, 달력 표시용 항목별 건수만 별도로 집계합니다.
            let dailyVolume = 0;
            const dailyVolumeKeys = new Set([
                ...HOME_CALENDAR_VOLUME_METRICS.map((item) => item.key),
                ...(Array.isArray(incomeConfig) ? incomeConfig.map((item) => item?.key).filter(Boolean) : [])
            ]);
            const dailyVolumeBreakdown = Array.from(dailyVolumeKeys).reduce((result, key) => {
                result[key] = 0;
                return result;
            }, {});

            if (isWithinPeriod) {
                const dailyEntries = entries.filter(e => e.date === formattedDate && e.type === 'income');
                dailyEntries.forEach(entry => {
                    if (entry.customItems && entry.customItems.length > 0) {
                        entry.customItems.forEach(item => {
                            if (item?.type === 'expense') return;
                            const count = Number(item.count || 0);
                            const label = itemLabels[item.key] || item.key;
                            const isFreshBagItem = String(item.key || '').startsWith('freshBagCount');
                            if (
                                selectedItemsForAverage.includes(label) ||
                                (isFreshBagItem && selectedItemsForAverage.includes('프레시백'))
                            ) {
                                dailyVolume += count;
                            }
                            if (item.key) {
                                dailyVolumeBreakdown[item.key] = (Number(dailyVolumeBreakdown[item.key]) || 0) + count;
                            }
                            if (isFreshBagItem && item.key === 'freshBagCount') {
                                dailyVolumeBreakdown.freshBagCountLegacy = (Number(dailyVolumeBreakdown.freshBagCountLegacy) || 0) + count;
                            }
                            if (isFreshBagItem && item.key !== 'freshBagCount') {
                                dailyVolumeBreakdown.freshBagCount = (Number(dailyVolumeBreakdown.freshBagCount) || 0) + count;
                            }
                        });
                    } else {
                        incomeConfig.forEach(config => {
                            const label = itemLabels[config.key] || config.label;
                            if (selectedItemsForAverage.includes(label)) {
                                dailyVolume += Number(entry[config.key] || 0);
                            }
                        });
                        const configuredVolumeKeys = new Set();
                        incomeConfig.forEach((config) => {
                            if (!config?.key) return;
                            const count = Number(entry[config.key] || 0);
                            dailyVolumeBreakdown[config.key] = (Number(dailyVolumeBreakdown[config.key]) || 0) + count;
                            configuredVolumeKeys.add(config.key);
                            if (config.key === 'freshBagCount') {
                                dailyVolumeBreakdown.freshBagCountLegacy = (Number(dailyVolumeBreakdown.freshBagCountLegacy) || 0) + count;
                            }
                            if (String(config.key).startsWith('freshBagCount') && config.key !== 'freshBagCount') {
                                dailyVolumeBreakdown.freshBagCount = (Number(dailyVolumeBreakdown.freshBagCount) || 0) + count;
                            }
                        });
                        HOME_CALENDAR_VOLUME_METRICS.forEach((item) => {
                            if (configuredVolumeKeys.has(item.key)) return;
                            dailyVolumeBreakdown[item.key] = (Number(dailyVolumeBreakdown[item.key]) || 0) + Number(entry[item.key] || 0);
                        });
                    }
                });
            }

            days.push({ 
                date: formattedDate, 
                day: dayIterator.getDate(), 
                isCurrentMonth: isWithinPeriod, 
                isToday: isToday, 
                revenue: isWithinPeriod ? dailyData.revenue : 0, 
                expenses: isWithinPeriod ? dailyData.expenses : 0 ,
                volume: dailyVolume,
                volumeBreakdown: dailyVolumeBreakdown
            });

            dayIterator.setDate(dayIterator.getDate() + 1);
        }
        return days;
    };


    // 휴무 데이터 조회 기간은 실적 달력 생성 전에 독립적으로 계산합니다.
    const homeCalendarQueryRange = (() => {
        const year = currentCalendarDate.getFullYear();
        const month = currentCalendarDate.getMonth();
        const startDay = Number(monthlyStartDay) || 26;
        const endDay = Number(monthlyEndDay) || 25;
        const periodStart = startDay > endDay
            ? new Date(year, month - 1, startDay)
            : new Date(year, month, startDay);
        const periodEnd = new Date(year, month, endDay);
        const calendarStart = new Date(periodStart);
        calendarStart.setDate(calendarStart.getDate() - calendarStart.getDay());
        const calendarEnd = new Date(periodEnd);
        if (calendarEnd.getDay() !== 6) {
            calendarEnd.setDate(calendarEnd.getDate() + (6 - calendarEnd.getDay()));
        }
        const toDateString = (date) =>
            `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        return { startDate: toDateString(calendarStart), endDate: toDateString(calendarEnd) };
    })();
    const homeCalendarStartDate = homeCalendarQueryRange.startDate;
    const homeCalendarEndDate = homeCalendarQueryRange.endDate;

    useEffect(() => {
        const organizationId = profile?.organization_id;
        if (!organizationId || !user?.id || !homeCalendarStartDate || !homeCalendarEndDate) {
            setHomePublishedSchedules([]);
            setHomeScheduleSyncFrom(null);
            setHomeExtraDayOffRequests([]);
            return undefined;
        }

        let isActive = true;
        const loadHomeDayOffData = async () => {
            try {
                const [rows, syncFrom] = await Promise.all([
                    fetchMyOrganizationWeeklySchedules(homeCalendarStartDate, homeCalendarEndDate),
                    fetchMyOrganizationScheduleSyncFrom()
                ]);
                if (isActive) {
                    setHomePublishedSchedules(Array.isArray(rows) ? rows : []);
                    setHomeScheduleSyncFrom(syncFrom || null);
                }
            } catch (error) {
                console.error('홈 달력의 관리자 확정 근무표 조회 실패:', error);
                if (isActive) {
                    setHomePublishedSchedules([]);
                    setHomeScheduleSyncFrom(null);
                }
            }

            // 추가휴무 신청 상태는 근무표 조회와 분리해 읽어, 한쪽 오류가 다른 쪽 표시를 막지 않게 합니다.
            try {
                const { data, error } = await supabase.rpc('list_my_extra_day_off_requests');
                if (error) throw error;
                if (isActive) {
                    setHomeExtraDayOffRequests(Array.isArray(data) ? data : []);
                }
            } catch (error) {
                console.error('홈 달력의 추가휴무 신청 상태 조회 실패:', error);
            }
        };

        loadHomeDayOffData();
        const timer = window.setInterval(loadHomeDayOffData, 15000);
        return () => {
            isActive = false;
            window.clearInterval(timer);
        };
    }, [
        profile?.organization_id,
        user?.id,
        homeCalendarStartDate,
        homeCalendarEndDate
    ]);

    // 직원 본인에게 해당하는 관리자 확정 근무표 상태를 날짜별로 정리합니다.
    const homeMyPublishedScheduleByDate = useMemo(() => {
        const result = {};
        const userId = String(user?.id || '');
        if (!profile?.organization_id || !userId) return result;

        homePublishedSchedules.forEach((published) => {
            const ownDetails = published.employee_details?.[userId];
            if (!ownDetails) return;

            if (published.status !== 'confirmed') {
                const weekStart = new Date(`${published.week_start}T12:00:00`);
                for (let offset = 0; offset < 7; offset += 1) {
                    const date = new Date(weekStart);
                    date.setDate(weekStart.getDate() + offset);
                    const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                    if (homeScheduleSyncFrom && dateKey < homeScheduleSyncFrom) continue;
                    result[dateKey] = { status: 'pending' };
                }
                return;
            }

            Object.entries(published.schedule || {}).forEach(([dateKey, dayRecord]) => {
                if (homeScheduleSyncFrom && dateKey < homeScheduleSyncFrom) return;

                let status = ['off', 'backup', 'work', 'pending'].includes(dayRecord?.status)
                    ? dayRecord.status
                    : null;

                if (!status) {
                    const offIds = Array.isArray(dayRecord?.offEmployeeIds)
                        ? dayRecord.offEmployeeIds
                        : [];
                    const isOff = offIds.some((item) => {
                        const id = item && typeof item === 'object'
                            ? (item.employeeId || item.employee_id || item.id)
                            : item;
                        return String(id) === userId;
                    });
                    const assignment = dayRecord?.assignment ||
                        (Array.isArray(dayRecord?.subs)
                            ? dayRecord.subs.find((item) => String(item.subId) === userId) || null
                            : null);
                    status = isOff ? 'off' : assignment ? 'backup' : 'work';
                }

                result[dateKey] = { status };
            });
        });

        return result;
    }, [
        homePublishedSchedules,
        user?.id,
        profile?.organization_id,
        homeScheduleSyncFrom
    ]);

    // 데이터 목록에는 오늘 이후 관리자 확정 팀 휴무를 읽기 전용 항목으로만 표시합니다.
    // 개인 장부(entries)를 생성하거나 수익·지출 합계에 포함하지 않습니다.
    const organizationDayOffEntriesForData = useMemo(() => {
        if (!profile?.organization_id || filters.type !== 'all') return [];

        const todayDate = getTodayLocal();
        const personalDayOffDatesForData = standalonePersonalDayOffDates;

        return Object.entries(homeMyPublishedScheduleByDate)
            .filter(([dateKey, schedule]) =>
                dateKey >= todayDate &&
                schedule?.status === 'off' &&
                (!filters.startDate || dateKey >= filters.startDate) &&
                (!filters.endDate || dateKey <= filters.endDate) &&
                !personalDayOffDatesForData.has(normalizeDayOffDate(dateKey))
            )
            .map(([dateKey]) => ({
                id: `organization-day-off:${user.id}:${dateKey}`,
                date: dateKey,
                type: 'income',
                unitPrice: 0,
                round: 0,
                memo: '[휴무]',
                customItems: [{
                    key: 'dayOff',
                    name: '팀 휴무',
                    amount: 0,
                    count: 1,
                    type: 'income',
                    unitPrice: 0
                }],
                isOrganizationDayOff: true,
                isReadOnly: true,
                isSynced: true
            }));
    }, [
        profile?.organization_id,
        user?.id,
        homeMyPublishedScheduleByDate,
        standalonePersonalDayOffDates,
        filters.type,
        filters.startDate,
        filters.endDate
    ]);


    // 일상점검 알림은 앞으로 30일의 확정 근무표와 개인 휴무일을 기준으로 예약합니다.
    useEffect(() => {
        const organizationId = profile?.organization_id;
        if (!organizationId || !user?.id) {
            setReminderPublishedSchedules([]);
            setReminderScheduleSyncFrom(null);
            setReminderScheduleReady(true);
            return undefined;
        }

        let isActive = true;
        let isDisposed = false;
        let appStateListener = null;

        const loadReminderSchedule = async () => {
            const startDate = getTodayLocal();
            const endDateObject = new Date();
            endDateObject.setDate(endDateObject.getDate() + 29);
            const endDate = `${endDateObject.getFullYear()}-${String(endDateObject.getMonth() + 1).padStart(2, '0')}-${String(endDateObject.getDate()).padStart(2, '0')}`;

            try {
                const [rows, syncFrom] = await Promise.all([
                    fetchMyOrganizationWeeklySchedules(startDate, endDate),
                    fetchMyOrganizationScheduleSyncFrom()
                ]);
                if (!isActive) return;
                setReminderPublishedSchedules(Array.isArray(rows) ? rows : []);
                setReminderScheduleSyncFrom(syncFrom || null);
                setReminderScheduleReady(true);
            } catch (error) {
                console.warn('[DailyInspectionReminder] 향후 근무표 조회 실패. 기존 예약을 유지합니다.', error);
                if (isActive) setReminderScheduleReady(false);
            }
        };

        setReminderScheduleReady(false);
        loadReminderSchedule();
        const interval = window.setInterval(loadReminderSchedule, 15 * 60 * 1000);

        if (typeof CapacitorApp?.addListener === 'function') {
            CapacitorApp.addListener('appStateChange', ({ isActive: appIsActive }) => {
                if (appIsActive) loadReminderSchedule();
            }).then((handle) => {
                if (isDisposed) handle.remove();
                else appStateListener = handle;
            }).catch((error) => {
                console.warn('[DailyInspectionReminder] 앱 복귀 감지 연결 실패:', error);
            });
        }

        return () => {
            isActive = false;
            isDisposed = true;
            window.clearInterval(interval);
            if (appStateListener) appStateListener.remove();
        };
    }, [user?.id, profile?.organization_id]);

    const reminderOffDates = useMemo(() => {
        const offDates = [];
        const now = new Date();
        const hasOrganization = Boolean(profile?.organization_id);
        const currentUserId = String(user?.id || '');

        const isPersonalDayOff = (dateKey) => personalDayOffDates.has(normalizeDayOffDate(dateKey));

        for (let offset = 0; offset < 30; offset += 1) {
            const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
            const dateKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
            const isBeforeScheduleSync = Boolean(
                hasOrganization &&
                reminderScheduleSyncFrom &&
                dateKey < reminderScheduleSyncFrom
            );

            if (!hasOrganization || isBeforeScheduleSync) {
                if (isPersonalDayOff(dateKey)) offDates.push(dateKey);
                continue;
            }

            let managerStatus = null;
            reminderPublishedSchedules.forEach((published) => {
                if (!published.employee_details?.[currentUserId]) return;
                if (published.status !== 'confirmed') return;

                const dayRecord = published.schedule?.[dateKey];
                if (!dayRecord) return;

                let status = ['off', 'backup', 'work', 'pending'].includes(dayRecord?.status)
                    ? dayRecord.status
                    : null;

                if (!status) {
                    const offIds = Array.isArray(dayRecord?.offEmployeeIds)
                        ? dayRecord.offEmployeeIds
                        : [];
                    const isOff = offIds.some((item) => {
                        const id = item && typeof item === 'object'
                            ? (item.employeeId || item.employee_id || item.id)
                            : item;
                        return String(id) === currentUserId;
                    });
                    const assignment = dayRecord?.assignment ||
                        (Array.isArray(dayRecord?.subs)
                            ? dayRecord.subs.find((item) => String(item.subId) === currentUserId) || null
                            : null);
                    status = isOff ? 'off' : assignment ? 'backup' : 'work';
                }

                managerStatus = status;
            });

            if (managerStatus === 'off') offDates.push(dateKey);
        }

        return offDates;
    }, [
        personalDayOffDates,
        user?.id,
        profile?.organization_id,
        reminderScheduleSyncFrom,
        reminderPublishedSchedules
    ]);

    useEffect(() => {
        if (!isAuthReady || !isDataLoaded) return;
        if (profile?.organization_id && !reminderScheduleReady) return;

        refreshDailyInspectionReminder(user?.id || 'guest', reminderOffDates).catch((error) => {
            console.warn('[DailyInspectionReminder] 근무일 기준 알림 갱신 실패:', error);
        });
    }, [
        user?.id,
        profile?.organization_id,
        isAuthReady,
        isDataLoaded,
        reminderScheduleReady,
        reminderOffDates
    ]);

    // 화면을 벗어나 있더라도 온라인 복구 또는 앱 재실행 시 오프라인 점검 기록을 동기화합니다.
    useEffect(() => {
        if (!user?.id) return undefined;

        let disposed = false;
        let appStateListener = null;
        const syncPendingRecords = () => {
            if (disposed || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
            syncPendingDailyInspectionRecords(user.id, user.id).catch((error) => {
                console.warn('[DailyInspection] 앱 전역 대기 기록 동기화 실패:', error);
            });
        };

        syncPendingRecords();
        window.addEventListener('online', syncPendingRecords);
        const retryInterval = window.setInterval(syncPendingRecords, 15 * 60 * 1000);

        CapacitorApp.addListener('appStateChange', ({ isActive }) => {
            if (isActive) syncPendingRecords();
        }).then((handle) => {
            if (disposed) handle.remove();
            else appStateListener = handle;
        }).catch((error) => {
            console.warn('[DailyInspection] 앱 전역 복귀 감지 연결 실패:', error);
        });

        return () => {
            disposed = true;
            window.removeEventListener('online', syncPendingRecords);
            window.clearInterval(retryInterval);
            if (appStateListener) appStateListener.remove();
        };
    }, [user?.id, activeContentTab]);

    const dailyInspectionScheduleStatus = useMemo(() => {
        const personalIsDayOff = personalDayOffDates.has(normalizeDayOffDate(todayInspectionDate));

        const hasOrganization = Boolean(profile?.organization_id);
        const isBeforeScheduleSync = Boolean(
            hasOrganization &&
            homeScheduleSyncFrom &&
            todayInspectionDate < homeScheduleSyncFrom
        );

        // 회사 연동 전 기록 또는 회사 미소속 사용자는 기존 개인 휴무 기록을 기준으로 판단합니다.
        if (!hasOrganization || isBeforeScheduleSync) {
            return personalIsDayOff ? 'off' : 'work';
        }

        const managerStatus = homeMyPublishedScheduleByDate[todayInspectionDate]?.status;
        if (managerStatus === 'off') return 'off';
        if (managerStatus === 'work' || managerStatus === 'backup') return 'work';

        // 회사 근무표가 아직 확정되지 않은 날은 미완료 깜빡임을 표시하지 않습니다.
        return 'pending';
    }, [
        personalDayOffDates,
        profile?.organization_id,
        homeScheduleSyncFrom,
        homeMyPublishedScheduleByDate,
        todayInspectionDate
    ]);

    useEffect(() => {
        let isActive = true;
        const refreshTodayInspectionRecord = async () => {
            if (user?.id) {
                try {
                    const serverRecord = await readDailyInspectionRecordFromServer(todayInspectionDate);
                    if (serverRecord) {
                        if (isActive) setTodayInspectionRecord({ ...serverRecord, completed: true });
                        return;
                    }
                } catch (error) {
                    console.warn('[DailyInspection] 오늘 서버 점검 기록 조회 실패. 기기 기록을 확인합니다.', error);
                }
            }
            if (isActive) {
                setTodayInspectionRecord(readDailyInspectionRecord(user?.id, todayInspectionDate));
            }
        };
        refreshTodayInspectionRecord();
        return () => { isActive = false; };
    }, [user?.id, todayInspectionDate]);

    // 날짜별로 가장 최근 추가휴무 신청 상태 하나만 표시합니다.
    const homeExtraDayOffRequestStatusByDate = useMemo(() => {
        const statusByDate = {};
        [...homeExtraDayOffRequests]
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
            .forEach((request) => {
                if (!request.requested_date) return;
                const dateKey = String(request.requested_date).slice(0, 10);
                if (!Object.prototype.hasOwnProperty.call(statusByDate, dateKey)) {
                    statusByDate[dateKey] = request.status;
                }
            });
        return statusByDate;
    }, [homeExtraDayOffRequests]);

    const calendarDays = generateCalendarDays();

    // 서버의 휴무/신청 상태는 기본 배송 실적 달력이 만들어진 다음 별도로 합칩니다.
    // 초기 렌더링에서 아직 로딩되지 않은 상태 맵을 참조하지 않도록 순서를 분리합니다.
    const calendarDaysWithDayOff = calendarDays.map((dayInfo) => {
        const dateKey = dayInfo.date;
        const personalIsDayOff = personalDayOffDates.has(normalizeDayOffDate(dateKey));
        const hasOrganization = Boolean(profile?.organization_id);
        const isBeforeScheduleSync = Boolean(
            hasOrganization &&
            homeScheduleSyncFrom &&
            dateKey < homeScheduleSyncFrom
        );
        const isHistoricalDate = dateKey < getTodayLocal();
        const managerDayStatus = homeMyPublishedScheduleByDate[dateKey]?.status || null;
        const isDayOff = hasOrganization
            ? (
                isBeforeScheduleSync
                    ? personalIsDayOff
                    : isHistoricalDate
                        ? personalIsDayOff || managerDayStatus === 'off'
                        : managerDayStatus === 'off'
            )
            : personalIsDayOff;
        const extraDayOffRequestStatus = hasOrganization
            ? homeExtraDayOffRequestStatusByDate[dateKey] || null
            : null;
        // 휴무 관리 달력은 기존 표시 설정을 그대로 유지합니다.
        const volumeDisplayTotal = HOME_CALENDAR_VOLUME_METRICS.reduce((total, metric) => {
            return total + (homeCalendarVolumeItems[metric.key]
                ? Number(dayInfo.volumeBreakdown?.[metric.key] || 0)
                : 0);
        }, 0);
        // 금액 달력의 전체 건수는 표시 항목 선택과 무관하게 모든 물량 항목을 합산합니다.
        // freshBagCount는 가격별 프레시백 건수의 합계 별칭이므로 중복 합산하지 않습니다.
        const homeCalendarVolumeGroupTotal = Object.entries(dayInfo.volumeBreakdown || {}).reduce(
            (total, [key, value]) => (
                key === 'freshBagCount' ? total : total + (Number(value) || 0)
            ),
            0
        );

        return {
            ...dayInfo,
            isDayOff,
            extraDayOffRequestStatus,
            volumeDisplayTotal,
            homeCalendarVolumeGroupTotal
        };
    });

    const yearlyPeriod = useMemo(() => {
        const year = parseInt(selectedYear); let startDate, endDate;
        if (monthlyStartDay > monthlyEndDay) { startDate = new Date(year - 1, 11, monthlyStartDay); endDate = new Date(year, 11, monthlyEndDay); }
        else { startDate = new Date(year, 0, 1); endDate = new Date(year, 11, 31); }
        return { startDate: startDate.toLocaleDateString('ko-KR'), endDate: endDate.toLocaleDateString('ko-KR') };
    }, [selectedYear, monthlyStartDay, monthlyEndDay]);
    const cumulativePeriod = null;

    const handleNavigateToDataEntry = () => {
        releaseEntryDraft();
        setSelectedMainTab('data'); setActiveContentTab('dataEntry'); setActiveDataTab('entry'); setEntryToEdit(null);
        setDate(getTodayLocal()); setUnitPrice(''); setFormData({}); setFormType('income');
    };

    // ✨ 추가됨: 통계/홈 탭 재진입 시 기기 월(마감일) 기준으로 날짜를 리셋하는 함수
    const handleResetToCurrentMonth = useCallback(() => {
        const now = new Date();
        if (now.getDate() > monthlyEndDay) {
            const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
            setCurrentCalendarDate(nextMonth);
            const y = nextMonth.getFullYear();
            const m = String(nextMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        } else {
            const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            setCurrentCalendarDate(currentMonth);
            const y = currentMonth.getFullYear();
            const m = String(currentMonth.getMonth() + 1).padStart(2, '0');
            setSelectedMonth(`${y}-${m}`);
        }
    }, [monthlyEndDay]);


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
        modalState, closeModal, showConfirmation, isFilterModalOpen, setIsFilterModalOpen,
        isExpenseSettingsModalOpen, setIsExpenseSettingsModalOpen,
        moreSubView, setMoreSubView, selectedMainTab, setSelectedMainTab, activeContentTab, setActiveContentTab,
        isStatisticsCompareOpen, setIsStatisticsCompareOpen,
        
        // ✨ 추가: 수정 중 상태와 경고 팝업 로직 전달
        isEditing: !!entryToEdit,
        closeEditMode: () => {
            showConfirmation("수정 중입니다.\n 저장하지 않고 나가시겠습니까?", () => {
                releaseEntryDraft();
                setEntryToEdit(null);
                setUnitPrice('');
                setFormData({});
                setFormType('income');
                setActiveDataTab('list'); // 저장 안 하고 리스트 화면으로 안전하게 복귀
            });
        }
    });

    // [핵심] 데이터 로딩 중이면 스플래시 스크린(로딩 화면) 표시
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
      // ✨ 2. 데이터가 완벽하게 불러와진 상태에서, 이 사람이 관리자인지 판별합니다!
   if (showAdminCenter) {
        return <Main onBack={() => setShowAdminCenter(false)} />;
    }

console.log("🚨 [로딩 완료 후] 현재 유저 ID:", user?.id);
    console.log("🚨 [로딩 완료 후] 가져온 프로필:", profile);
    console.log("🚨 [로딩 완료 후] 조직 ID(organization_id):", profile?.organization_id);
    return (
        <div 
            className={`fixed inset-0 w-full h-full font-sans flex flex-col items-center 
                ${isDarkMode ? 'bg-[#111827] text-gray-100' : 'bg-white text-gray-800'}`}
            style={{ 
                position: 'fixed',
                top: 0, left: 0, right: 0, bottom: 0,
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
{/* ✨ 로그인(연동)된 상태에서만 미전송 데이터 경고 배지가 보이도록 조건 추가 */}
{isLoggedIn && pendingSyncCount > 0 && showPendingSyncNotice && (
    <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-[9999]">
        <button 
            onClick={async () => {
                const result = await syncPendingData();
                showMessage(result.message);
            }}
            className="bg-red-500 hover:bg-red-600 text-white px-5 py-2.5 rounded-full shadow-lg font-bold text-sm flex items-center justify-center gap-2 animate-bounce active:scale-95 transition-transform whitespace-nowrap"
        >
            ⚠️ 미전송 데이터 {pendingSyncCount}건 (터치하여 동기화)
        </button>
    </div>
)}

          <div 
            ref={mainScrollContainerRef}
            className={`w-full h-full overflow-y-auto ${keyboardVisible ? 'pb-4' : 'pb-20'}`}
            onClick={(e) => {
                // 다른 버튼이나 입력창을 눌렀을 때는 무시하고, 진짜 바탕화면일 때만 반응
                if (e.target.closest('button') || e.target.closest('input')) return;
                setIsFabVisible(prev => !prev);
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

                // 세로 스와이프만 처리합니다. 홈 최상단에서 아래로 당기면 예상 월급만 표시합니다.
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
                        {isLoggedIn && unmigratedLedgerCount > 0 && (selectedMainTab === 'home' || selectedMainTab === 'data') && (
                            <div className="mx-auto mb-2 w-full max-w-4xl px-3 pt-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedMainTab('more');
                                        setActiveContentTab('adminSettings');
                                        setMoreSubView('account');
                                        setIsFabVisible(false);
                                        mainScrollContainerRef.current?.scrollTo(0, 0);
                                    }}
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
                        )}
                        {activeContentTab === 'dailyInspection' && (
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
                            <div className="w-full h-full flex flex-col pt-2" onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}>
                                <div className="flex justify-center border-b mb-2 px-4">
                                    <button onClick={() => setActiveDataTab('entry')} className={`py-2 px-4 font-semibold ${activeDataTab === 'entry' ? (isDarkMode ? 'border-amber-400 text-amber-400' : 'border-amber-600 text-amber-700') : (isDarkMode ? 'border-transparent text-gray-400' : 'border-transparent text-gray-500')} border-b-2`}>입력</button>
                                    

                                    <button 
                                        onClick={() => { 
                                            setActiveDataTab('list');
                                            setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' }); 
                                        }} 
                                        className={`py-2 px-4 font-semibold ${activeDataTab === 'list' ? (isDarkMode ? 'border-amber-400 text-amber-400' : 'border-amber-600 text-amber-700') : (isDarkMode ? 'border-transparent text-gray-400' : 'border-transparent text-gray-500')} border-b-2`}
                                    >
                                        데이터
                                    </button>
                                </div>
                                <div className={activeDataTab === 'entry' ? 'w-full block' : 'hidden'}>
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
    isNewCustomerPriceSetup={isNewCustomerPriceSetup}
    onOpenUnitPriceSettings={() => {
        setReturnToDataEntryAfterUnitPrice(true);
        mainScrollContainerRef.current?.scrollTo(0, 0);
        setSelectedMainTab('more');
        setActiveContentTab('adminSettings');
        setMoreSubView('unitPrice');
        setIsFabVisible(false);
    }}
    
    onNavigate={(tab) => { 
        setActiveDataTab(tab); 
        if (tab === 'list') {
            setFilters({ period: 'all', startDate: '', endDate: '', type: 'all' });
        }
    }}
   onGoToExpenseSettings={() => {
        setInitialExpenseTab('expense'); 
        setIsExpenseSettingsModalOpen(true); // ✨ 탭 이동이 아니라 팝업으로 열어줍니다!
    }}
                                    />
                                </div>
                                
                              <div className={activeDataTab === 'list' ? 'w-full block' : 'hidden'}>
                                
                                    <EntriesList
                                        entries={finalFilteredEntries}
                                        organizationDayOffEntries={organizationDayOffEntriesForData}
                                        summary={{
                                            totalRevenue: calculateData(finalFilteredEntries, itemLabels).totalRevenue,
                                            totalExpenses: calculateData(finalFilteredEntries, itemLabels).totalExpenses,
                                            entryNetProfit: Object.fromEntries(finalFilteredEntries.map(entry => [entry.id, 0])),
                                            filterLabel: filters.label || '전체'
                                        }}
                                        handleEdit={handleEdit} 
                                        handleDelete={handleDelete} 
                                        isDarkMode={isDarkMode} 
                                        onOpenFilter={() => setIsFilterModalOpen(true)} 
                                        filterType={filters.type}
                                    />
                                </div>
                            </div>
                        )}

                        {activeContentTab === 'statistics' && (
    isStatisticsCompareOpen ? (
        <StatisticsComparePage
            entries={entries}
            itemLabels={itemLabels}
            monthlyStartDay={monthlyStartDay}
            monthlyEndDay={monthlyEndDay}
            isDarkMode={isDarkMode}
            initialView={statisticsView}
            initialYear={statisticsView === 'monthly' ? (Number(String(selectedMonth).slice(0, 4)) || currentCalendarDate.getFullYear()) : selectedYear}
            initialMonth={Number(String(selectedMonth).slice(5, 7)) || (currentCalendarDate.getMonth() + 1)}
            onUnlockYearly={(onUnlocked) => handleProtectedTabClick('yearly', onUnlocked)}
            onClose={() => setIsStatisticsCompareOpen(false)}
        />
    ) : (
        <StatsDisplay statisticsView={statisticsView} setStatisticsView={setStatisticsView} handleMonthChange={handleMonthChange} selectedYear={selectedYear} currentCalendarDate={currentCalendarDate} monthlyProfit={monthlyProfit} yearlyProfit={yearlyProfit} cumulativeProfit={cumulativeProfit} previousMonthlyProfit={previousMonthlyProfit} isDarkMode={isDarkMode} showMessage={showMessage} monthlyStatsSubTab={monthlyStatsSubTab} setMonthlyStatsSubTab={setMonthlyStatsSubTab} setSelectedYear={setSelectedYear} yearlyPeriod={yearlyPeriod} cumulativePeriod={cumulativePeriod} setSelectedMonth={setSelectedMonth} setCurrentCalendarDate={setCurrentCalendarDate} onProtectedTabClick={handleProtectedTabClick} selectedItemsForAverage={selectedItemsForAverage} onOpenCompare={() => handleProtectedTabClick('compare', () => setIsStatisticsCompareOpen(true))} />
    )
)}

{activeContentTab === 'search' && (
    <SearchView 
        entries={entries} 
        itemLabels={itemLabels} 
        isDarkMode={isDarkMode}
        isAndroid={isAndroid} 
        onEdit={handleEdit} 
        onDelete={handleDelete} 
    />
)}

                        {activeContentTab === 'adminSettings' && (
                            <div className={`${isAndroid
                                ? (moreSubView === 'userGuide'
                                    ? 'px-1.5 pb-1.5 pt-1 sm:px-4 sm:pb-4 sm:pt-1'
                                    : 'px-4 pb-4 pt-1 sm:px-6 sm:pb-6 sm:pt-1')
                                : (moreSubView === 'userGuide' ? 'p-1.5 sm:p-4' : 'p-4 sm:p-6')
                            } rounded-lg shadow-md ${isDarkMode ? 'bg-gray-800' : 'bg-white'}`}>
                                {moreSubView === 'main' && <MoreView onNavigate={setMoreSubView} isDarkMode={isDarkMode} toggleDarkMode={toggleDarkMode} />}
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
                                {moreSubView === 'unitPrice' && <UnitPriceView onBack={() => {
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
                                }} isDarkMode={isDarkMode} adminFavoritePricesInput={adminFavoritePricesInput} setAdminFavoritePricesInput={setAdminFavoritePricesInput} handleSaveFavoritePrices={handleSaveFavoritePrices} favoriteUnitPrices={favoriteUnitPrices} targetItemKey={targetItemKey} incomeConfig={incomeConfig} setIncomeConfig={handleUpdateIncomeConfig} />}
                                {moreSubView === 'period' && <PeriodView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} adminMonthlyStartDayInput={adminMonthlyStartDayInput} setAdminMonthlyStartDayInput={setAdminMonthlyStartDayInput} adminMonthlyEndDayInput={adminMonthlyEndDayInput} setAdminMonthlyEndDayInput={setAdminMonthlyEndDayInput} handleSaveMonthlyPeriodSettings={handleSaveMonthlyPeriodSettings} monthlyStartDay={monthlyStartDay} monthlyEndDay={monthlyEndDay} />}
                                {moreSubView === 'data' && <DataSettingsView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} isLoggedIn={isLoggedIn} userId={user?.id || null} handleExportCsv={() => exportDataAsCsv(entries, showMessage)} handleImportCsv={(e) => handleLocalCsvImport(e.target.files[0])} handleResetSettings={handleResetSettingsRequest} handleDeleteAllData={handleDeleteAllDataRequest} handleDeleteGuestLedger={handleDeleteGuestLedgerRequest} />}
                            {/* ✨ 더보기 메뉴에서 진입할 때는 무조건 '수익(income)' 탭으로 고정! */}
                                {moreSubView === 'expenseSettings' && <ExpenseSettingsView initialTab="income" onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} expenseConfig={expenseConfig} setExpenseConfig={handleUpdateExpenseConfig} incomeConfig={incomeConfig} setIncomeConfig={handleUpdateIncomeConfig} onNavigate={(view, key) => { setMoreSubView(view); if (key) setTargetItemKey(key); }} />}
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
            showToast("홈 화면 배치가 저장되었습니다."); triggerHaptic('light');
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
            showToast("달력 물량 표시 설정이 저장되었습니다."); triggerHaptic('light');
        }}
    />
)}
                                {moreSubView === 'userGuide' && <UserGuideView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} />}
                                {moreSubView === 'legalInfo' && <LegalInfoView onBack={() => setMoreSubView('main')} onNavigate={setMoreSubView} isDarkMode={isDarkMode} />}
                                {moreSubView === 'privacyPolicy' && <PrivacyPolicy onBack={() => setMoreSubView('legalInfo')} isDarkMode={isDarkMode} />}
                                {moreSubView === 'openSource' && <OpenSourceLicenses onBack={() => setMoreSubView('legalInfo')} isDarkMode={isDarkMode} />}
                                {moreSubView === 'contact' && <ContactView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} />}
                                {moreSubView === 'goal' && <GoalSettingsView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} goalAmount={goalAmount} onSaveGoal={(amount) => { setGoalAmount(amount); saveSettingsToLocal({ goalAmount: amount }); showToast("목표 금액이 변경되었습니다."); triggerHaptic('light'); }} />}
                                {moreSubView === 'insurance' && <InsuranceView onBack={() => setMoreSubView('main')} isDarkMode={isDarkMode} selectedInsurance={selectedInsurance} onSelect={(ins) => { setSelectedInsurance(ins); saveSettingsToLocal({ selectedInsurance: ins }); showToast("보험사가 변경되었습니다."); triggerHaptic('light'); }} />}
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
      saveSettingsToLocal({ selectedItemsForAverage: newList }); // 저장
      showToast("평균 계산 항목이 저장되었습니다."); triggerHaptic('light');
    }}
  />
)}
                            </div>
                        )}
                    </>
                )}
            </div>

      {/* 👇 홈 화면이거나, 달력에서 특정 날짜를 콕 짚어서 들어온 경우(custom)에만 [입력] 버튼 표시 */}
      {(activeContentTab === 'bluecoinsDailySummary' || (activeContentTab === 'dataEntry' && activeDataTab === 'list' && filters.period === 'custom')) && (
                <>
                <button 
                    onClick={(e) => {
                        e.stopPropagation();
                        if (activeContentTab === 'dataEntry' && activeDataTab === 'list') {
                            // 리스트 화면에서 새 입력을 시작하므로 이전 작성 보호를 해제합니다.
                            releaseEntryDraft();
                            // 현재 보고 있던 날짜를 유지한 채로 입력창을 띄웁니다.
                            setActiveDataTab('entry');
                            setEntryToEdit(null);
                            setUnitPrice('');
                            setFormData({});
                            setFormType('income');
                            // 달력에서 눌러서 들어왔다면(특정 날짜 필터링 상태) 그 날짜를, 아니면 오늘 날짜를 세팅
                            if (filters.period === 'custom' && filters.startDate === filters.endDate) {
                                setDate(filters.startDate);
                            } else {
                                setDate(getTodayLocal());
                            }
                        } else if (activeContentTab === 'bluecoinsDailySummary') {
                            // 장부형에서 누른 경우: 현재 선택한 날짜로 새 입력창을 엽니다.
                            if (isFabVisible) {
                                releaseEntryDraft();
                                setSelectedMainTab('data');
                                setActiveContentTab('dataEntry');
                                setActiveDataTab('entry');
                                setEntryToEdit(null);
                                setDate(bluecoinsSelectedDate || getTodayLocal());
                                setUnitPrice('');
                                setFormData({});
                                setFormType('income');
                            } else {
                                setIsFabVisible(true);
                            }
                        } else {
                            // 홈 화면에서 누른 경우 (기존과 동일)
                            if (isFabVisible) handleNavigateToDataEntry();
                            else setIsFabVisible(true);
                        }
                    }} 
                    className={`fixed ${activeContentTab === 'bluecoinsDailySummary' && isFabVisible ? 'z-[90]' : 'z-40'} right-2 px-6 py-2.5 rounded-full shadow-lg transition-all duration-300 flex justify-center items-center font-bold tracking-widest border-2 ${
                        isDarkMode ? 'bg-gray-900 border-yellow-500 text-yellow-400' : 'bg-gray-800 border-gray-700 text-yellow-400'
                    } ${isFabVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`} 
                    style={{ bottom: 'calc(70px + env(safe-area-inset-bottom))' }}
                >
                    <span>입력</span>
                </button>
                <button
                    type="button"
                    aria-label="채번 화면 열기"
                    onClick={(e) => {
                        e.stopPropagation();
                        setSelectedMainTab('more');
                        setActiveContentTab('adminSettings');
                        setMoreSubView('camp_return_numbering');
                        setIsFabVisible(false);
                    }}
                    className={`fixed ${activeContentTab === 'bluecoinsDailySummary' && isFabVisible ? 'z-[90]' : 'z-40'} right-2 px-6 py-2.5 rounded-full shadow-lg transition-all duration-300 flex justify-center items-center font-bold tracking-widest border-2 ${
                        isDarkMode ? 'bg-blue-700 border-blue-500 text-white' : 'bg-blue-600 border-blue-700 text-white'
                    } ${isFabVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}
                    style={{ bottom: 'calc(132px + env(safe-area-inset-bottom))' }}
                >
                    <span>채번</span>
                </button>
                </>
            )}
            {isAuthReady && !keyboardVisible && (
                   <div 
                    id="main-bottom-nav" // ✨ 여기에 이름표를 달아줍니다!
                    className={`fixed bottom-0 left-0 right-0 w-full ${isDarkMode ? 'bg-gray-800 border-t border-gray-700' : 'bg-white border-t border-gray-200'} shadow-lg flex justify-around py-2 px-4 pb-[env(safe-area-inset-bottom)] z-50 select-none`}
                    style={{ WebkitTouchCallout: 'none' }}
                >

                    <button 
                        className={`flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${selectedMainTab === 'data' ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50') : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')}`} 
                        onClick={() => { 
                            // ✨ 하단 메뉴의 [데이터]를 누를 때도 무조건 '전체'로 필터 초기화!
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

                   <button className={`flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${selectedMainTab === 'statistics' ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50') : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')}`} onClick={() => { setSelectedMainTab('statistics'); setActiveContentTab('statistics'); setIsStatisticsCompareOpen(false); setStatisticsView('monthly'); setMonthlyStatsSubTab('overview'); handleResetToCurrentMonth(); }}>
                        <BarChart2 size={24} /> <span>통계</span>
                    </button>

                    {/* ✨ 홈 버튼 클릭 시 handleResetToCurrentMonth() 추가 */}
                    <button className={`flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${selectedMainTab === 'home' ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50') : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')}`} onClick={() => {
                        setSelectedMainTab('home');
                        setActiveContentTab('bluecoinsDailySummary');
                        setHomeVisitKey((key) => key + 1);
                        setIsFabVisible(false);
                        handleResetToCurrentMonth();
                    }}>
                        <Home size={24} /> <span>홈</span>
                    </button>
                    <button className={`flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${selectedMainTab === 'search' ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50') : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')}`} 
    onClick={() => { 
        setSelectedMainTab('search'); 
        setActiveContentTab('search'); 
    }}
>
    <SearchIcon size={24} /> <span>검색</span>
</button>

                    <button className={`flex flex-col items-center text-sm font-medium px-2 py-1 rounded-md transition duration-150 ease-in-out ${selectedMainTab === 'more' ? (isDarkMode ? 'text-blue-400 bg-gray-700' : 'text-blue-600 bg-blue-50') : (isDarkMode ? 'text-gray-300 hover:text-gray-100' : 'text-gray-600 hover:text-gray-800')}`} onClick={() => { mainScrollContainerRef.current?.scrollTo(0, 0); setSelectedMainTab('more'); setActiveContentTab('adminSettings'); setMoreSubView('main'); }}>
                        <MoreHorizontal size={24} /> <span>더보기</span>
                    </button>
                </div>
            )}

            <FilterModal isOpen={isFilterModalOpen} onClose={() => setIsFilterModalOpen(false)} onApply={handleApplyFilters} initialFilters={filters} isDarkMode={isDarkMode} entries={entries} />
            
            {/* ✨ 입력창 위에 전체화면으로 덮어씌워지는 항목 관리 팝업 */}
            {isExpenseSettingsModalOpen && (
                <div 
                    className={`fixed inset-0 z-[9999] w-full h-full ${isDarkMode ? 'bg-[#111827]' : 'bg-gray-50'}`}
                    style={{ paddingTop: '25.5px' }} /* ✨ 알림바(상태바) 겹침 방지용 보호 구역 추가! */
                >
                    <ExpenseSettingsView 
                        initialTab={initialExpenseTab} 
                        onBack={() => setIsExpenseSettingsModalOpen(false)}
                        isDarkMode={isDarkMode} 
                        expenseConfig={expenseConfig} 
                        setExpenseConfig={handleUpdateExpenseConfig} 
                        incomeConfig={incomeConfig} 
                        setIncomeConfig={handleUpdateIncomeConfig} 
                        onNavigate={(view, key) => { 
                            setIsExpenseSettingsModalOpen(false);
                            setSelectedMainTab('more'); 
                            setActiveContentTab('adminSettings'); 
                            setMoreSubView(view); 
                            if (key) setTargetItemKey(key); 
                        }} 
                    />
                </div>
            )}

            <LoadingOverlay 
    isLoading={isLoading} 
    loadingMessage={loadingMessage} 
    logoImage={logoImage} 
/>
            {/* 더보기, 검색, 일상점검표 화면에서 상단 배너 광고 표시 */}
            {showLegacyImportPrompt && isLoggedIn && (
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
                                onClick={() => setShowLegacyImportPrompt(false)}
                                className={`flex-1 rounded-lg py-3 text-sm font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}
                            >
                                나중에
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowLegacyImportPrompt(false);
                                    setSelectedMainTab('more');
                                    setActiveContentTab('adminSettings');
                                    setMoreSubView('account');
                                    setIsFabVisible(false);
                                    mainScrollContainerRef.current?.scrollTo(0, 0);
                                }}
                                className="flex-1 rounded-lg bg-blue-600 py-3 text-sm font-semibold text-white"
                            >
                                계정 관리에서 확인
                            </button>
                        </div>
                    </div>
                </div>
            )}
            <AdBanner
                isVisible={isTopBannerVisible}
                activeTab={activeContentTab === 'dailyInspection' ? 'dailyInspection' : selectedMainTab}
                androidWindowInsets={androidWindowInsets}
                androidWindowInsetsReady={androidWindowInsetsReady}
            />

            <MessageModal isOpen={modalState.isOpen} content={modalState.content} type={modalState.type} onConfirm={handleConfirm} onClose={closeModal} isDarkMode={isDarkMode} />
            
            {/* ✨ 휴무 등록 모달 연결 */}
             <DayOffModal 
                topInset={androidMainContentTopInset}
                isOpen={isDayOffModalOpen} 
                onClose={() => setIsDayOffModalOpen(false)} 
                saveEntry={saveEntry} 
                isDarkMode={isDarkMode} 
                showMessage={showMessage} 
                selectedMonth={selectedMonth}
                monthlyStartDay={monthlyStartDay} // 👈 이거 꼭 넣어주셔야 해요! (시작일)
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
    return (
        <Router>
            <Routes>
                <Route path="/" element={<AppContent />} />
                <Route path="/calculator" element={<CalculatorPageWrapper />} />
                <Route path="/installment" element={<InstallmentPageWrapper />} />
            </Routes>
        </Router>
    );
}

function CalculatorPageWrapper() {
    const navigate = useNavigate();
    const location = useLocation();
    
    const { date, currentRound, incomeConfig, isDarkMode } = location.state || {};
    const { entries, saveEntry } = useDelivery(); 

    const handleApply = (results) => {
        saveEntry({
            type: 'income',
            date: date,
            round: currentRound || 0,
            ...results
        });
        triggerHaptic('success');
        navigate(-1);
    };

    return (
        <CalculatorPage 
            date={date}
            currentRound={currentRound}
            entries={entries}
            incomeConfig={incomeConfig || []}
            isDarkMode={isDarkMode}
            onBack={() => navigate(-1)} 
            onApply={handleApply} 
        />
    );
}

// 할부 페이지를 감싸서 데이터를 저장해주는 가벼운 껍데기
function InstallmentPageWrapper() {
    const navigate = useNavigate();
    const location = useLocation();
    const { expenseConfig, isDarkMode } = location.state || {};
    const { saveInstallmentEntriesBatch } = useDelivery(); 
     
    // InstallmentPage가 생성한 회차 전체를 한 번에 저장합니다.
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
        <InstallmentPage 
            expenseConfig={expenseConfig || []}
            isDarkMode={isDarkMode}
            onBack={() => navigate(-1)} 
            onApply={handleApply} 
        />
    );
}

export default App;