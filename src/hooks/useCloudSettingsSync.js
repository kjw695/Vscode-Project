import { useState, useEffect, useCallback, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { showToast } from '../utils/toast';
import { triggerHaptic } from '../utils/haptics';
import { fetchCloudSettings, saveCloudSettings } from '../services/settingsCloudService';
import { getAppSettingsStorageKey } from '../utils/accountDataStorage';
import {
    normalizeVolumeCalendarGroups,
    createDefaultVolumeCalendarGroups,
    resolveVolumeCalendarDisplayMode
} from '../utils/volumeCalendarGroups';
import {
    DEFAULT_HOME_SUMMARY_LAYOUT,
    normalizeHomeSummaryLayout,
    resolveHomeSummaryLayout
} from '../utils/homeSummaryLayout';
import {
    createDefaultExpenseConfig,
    createDefaultIncomeConfig,
    normalizeFreshBagIncomeConfig
} from '../utils/freshBagIncomeConfig';
import {
    DEFAULT_HOME_CALENDAR_VOLUME_ITEMS,
    getSmartCurrentMonth
} from '../utils/appCalendarUtils';

/**
 * 계정별 로컬 설정 우선 적용, 클라우드 단가 동기화, 작성 중(draft) 입력값 보호,
 * 월별 마감일·달력 기준월 계산 및 주요 설정 저장 핸들러를 관리하는 커스텀 훅입니다.
 */
export function useCloudSettingsSync({
    user,
    isAuthLoading,
    isDataLoaded,
    entriesLength,
    activeContentTab,
    showMessage
}) {
    const userId = user?.id;
    const userCreatedAt = user?.created_at;

    // 공통 단가 입력값 (단가 설정 및 클라우드 단가 동기화와 연동)
    const [unitPrice, setUnitPrice] = useState('');

    // --- 목표 및 평균 항목 설정 ---
    const [targetItemKey, setTargetItemKey] = useState(null);
    const [goalAmount, setGoalAmount] = useState(7000000);
    const [selectedInsurance, setSelectedInsurance] = useState(null);
    const [selectedItemsForAverage, setSelectedItemsForAverage] = useState(['배송', '반품']);

    // --- 단가 서버 동기화 중 사용자가 작성 중인 입력값 보호 ---
    const entryDraftActiveRef = useRef(false);
    const settingsLocalChangeVersionRef = useRef(0);
    const markEntryDraftActive = useCallback(() => {
        entryDraftActiveRef.current = true;
    }, []);
    const isEntryDraftActive = useCallback(() => entryDraftActiveRef.current, []);
    const releaseEntryDraft = useCallback(() => {
        entryDraftActiveRef.current = false;
        window.dispatchEvent(new Event('deliverytracker:settings-refresh'));
    }, []);

    // --- 통계 및 홈 달력 표시 설정 ---
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(userId));
        const parsed = savedSettings ? JSON.parse(savedSettings) : {};
        const startDay = parsed.monthlyPeriod?.startDay || 26;
        return getSmartCurrentMonth(startDay);
    });

    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
    const [calendarMode, setCalendarMode] = useState('money');
    const [homeCalendarDesign, setHomeCalendarDesign] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(userId)) || '{}');
            return settings.homeCalendarDesign === 'classic' ? 'classic' : 'current';
        } catch (error) {
            console.warn('홈 달력 디자인 설정을 읽지 못했습니다:', error);
            return 'current';
        }
    });
    const [homeCalendarVolumeItems, setHomeCalendarVolumeItems] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(userId)) || '{}');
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
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(userId)) || '{}');
            return resolveVolumeCalendarDisplayMode(settings);
        } catch (error) {
            console.warn('홈 달력 물량 표시 방식을 읽지 못했습니다:', error);
            return 'dailyTop4';
        }
    });
    const [homeCalendarVolumeGroups, setHomeCalendarVolumeGroups] = useState(() => {
        try {
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(userId)) || '{}');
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
            const settings = JSON.parse(localStorage.getItem(getAppSettingsStorageKey(userId)) || '{}');
            return normalizeHomeSummaryLayout(settings.homeSummaryLayout);
        } catch (error) {
            console.warn('홈 화면 배치 설정을 읽지 못했습니다:', error);
            return normalizeHomeSummaryLayout(DEFAULT_HOME_SUMMARY_LAYOUT);
        }
    });

    // --- 단가 및 월별 집계 기간 설정 ---
    const [favoriteUnitPrices, setFavoriteUnitPrices] = useState([]);
    const [adminFavoritePricesInput, setAdminFavoritePricesInput] = useState('');
    const [unitPriceSettingsRevision, setUnitPriceSettingsRevision] = useState(0);
    const [isNewCustomerPriceSetup, setIsNewCustomerPriceSetup] = useState(false);
    const [monthlyStartDay, setMonthlyStartDay] = useState(26);
    const [monthlyEndDay, setMonthlyEndDay] = useState(25);
    const [adminMonthlyStartDayInput, setAdminMonthlyStartDayInput] = useState('26');
    const [adminMonthlyEndDayInput, setAdminMonthlyEndDayInput] = useState('25');

    // --- 수익/지출 항목 설정 ---
    const [expenseConfig, setExpenseConfig] = useState(() => {
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(userId));
        const parsedSettings = savedSettings ? JSON.parse(savedSettings) : {};
        return parsedSettings.expenseConfig || createDefaultExpenseConfig(true);
    });

    const [incomeConfig, setIncomeConfig] = useState(() => {
        const savedSettings = localStorage.getItem(getAppSettingsStorageKey(userId));
        const parsedSettings = savedSettings ? JSON.parse(savedSettings) : {};
        return normalizeFreshBagIncomeConfig(parsedSettings.incomeConfig || createDefaultIncomeConfig(true));
    });

    const [currentCalendarDate, setCurrentCalendarDate] = useState(new Date());

    // 계정 설정 동기화 효과를 재실행하지 않고도 최신 탭·항목 설정을 참조합니다.
    const activeContentTabRef = useRef(activeContentTab);
    activeContentTabRef.current = activeContentTab;
    const incomeConfigRef = useRef(incomeConfig);
    incomeConfigRef.current = incomeConfig;

    // 로그인 계정의 설정을 로컬 우선으로 표시하고, 공통·개별 단가만 서버 최신값과 동기화합니다.
    useEffect(() => {
        if (isAuthLoading) return undefined;

        let isMounted = true;
        const settingsKey = getAppSettingsStorageKey(userId);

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
            setUnitPriceSettingsRevision((previous) => previous + 1);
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
                    : incomeConfigRef.current;
                const cloudItemsByKey = new Map(
                    cloudSettings.incomeConfig
                        .filter((item) => item?.key)
                        .map((item) => [item.key, item])
                );

                const mergedIncomeConfig = normalizeFreshBagIncomeConfig(
                    localIncomeConfig.map((localItem) => {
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
                setUnitPriceSettingsRevision((previous) => previous + 1);
            }

            localStorage.setItem(settingsKey, JSON.stringify(nextSettings));
        };

        // 이 기기에 저장된 설정을 서버 요청보다 먼저 화면에 적용합니다.
        try {
            const initialLocalSettings = readLatestLocalSettings();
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

        if (!userId || activeContentTabRef.current === 'dailyInspection') return undefined;

        const pendingSyncKey = `delivery_settings_pending_sync_${userId}`;

        const syncCloudSettings = async () => {
            if (!isMounted || entryDraftActiveRef.current) return;

            const localChangeVersionAtStart = settingsLocalChangeVersionRef.current;

            try {
                let localSettings = readLatestLocalSettings();
                const hasPendingSettings = localStorage.getItem(pendingSyncKey) === '1';

                // 오프라인에서 변경한 설정은 서버로 먼저 전송하고, 실패하면 로컬 값을 보존합니다.
                if (hasPendingSettings && Object.keys(localSettings).length > 0) {
                    const pushResult = await saveCloudSettings(userId, localSettings);
                    if (!pushResult?.success) {
                        console.warn('[Settings] 오프라인 변경 설정의 서버 전송 실패. 로컬 값을 유지합니다.');
                        return;
                    }
                    localStorage.removeItem(pendingSyncKey);
                }

                const { data: cloudSettings, error } = await fetchCloudSettings(userId);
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
                    const backupResult = await saveCloudSettings(userId, localSettings);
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
                .then((handle) => {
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
    }, [userId, userCreatedAt, isAuthLoading]);

    // 공통 즐겨찾기 단가가 비어 있으면 단가설정 바로가기를 노출합니다.
    useEffect(() => {
        if (isAuthLoading || !isDataLoaded) return;
        try {
            const savedSettings = localStorage.getItem(getAppSettingsStorageKey(userId));
            const settings = savedSettings ? JSON.parse(savedSettings) : {};
            const savedFavoritePrices = Array.isArray(settings.favoriteUnitPrices)
                ? settings.favoriteUnitPrices
                : [];
            const needsUnitPriceSetup = savedFavoritePrices.length === 0;
            setIsNewCustomerPriceSetup(needsUnitPriceSetup);
            if (needsUnitPriceSetup) setUnitPrice('');
        } catch (error) {
            console.warn('신규 고객 단가 설정 상태 확인 실패:', error);
            setIsNewCustomerPriceSetup(false);
        }
    }, [userId, isAuthLoading, isDataLoaded, entriesLength]);

    // 오늘 날짜와 마감일(monthlyEndDay)을 비교해 현재 장부 기준 월과 달력 날짜를 동기화합니다.
    useEffect(() => {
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

    const saveSettingsToLocal = useCallback((newSettings) => {
        settingsLocalChangeVersionRef.current += 1;
        const settingsKey = getAppSettingsStorageKey(userId);
        const currentSettings = JSON.parse(localStorage.getItem(settingsKey) || '{}');
        const updatedSettings = { ...currentSettings, ...newSettings };
        localStorage.setItem(settingsKey, JSON.stringify(updatedSettings));
        if (userId) {
            const pendingSyncKey = `delivery_settings_pending_sync_${userId}`;
            localStorage.setItem(pendingSyncKey, '1');
            saveCloudSettings(userId, updatedSettings)
                .then((res) => {
                    if (!res?.error) {
                        localStorage.removeItem(pendingSyncKey);
                    }
                })
                .catch(() => {});
        }
    }, [userId]);

    const handleUpdateIncomeConfig = useCallback((nextIncomeConfig) => {
        setIncomeConfig(nextIncomeConfig);
        saveSettingsToLocal({ incomeConfig: nextIncomeConfig });
    }, [saveSettingsToLocal]);

    const handleUpdateExpenseConfig = useCallback((nextExpenseConfig) => {
        setExpenseConfig(nextExpenseConfig);
        saveSettingsToLocal({ expenseConfig: nextExpenseConfig });
    }, [saveSettingsToLocal]);

    const handleSaveFavoritePrices = async () => {
        const pricesArray = adminFavoritePricesInput
            .split(',')
            .map((s) => parseFloat(s.trim()))
            .filter((n) => !isNaN(n));
        if (pricesArray.length === 0) {
            showMessage('유효한 단가를 입력해주세요.');
            return;
        }
        setFavoriteUnitPrices(pricesArray);
        setIsNewCustomerPriceSetup(false);
        saveSettingsToLocal({ favoriteUnitPrices: pricesArray });
        // 입력 화면에서 단가 설정을 열어 수정한 경우, 현재 작성 중인 공통 단가는 보존합니다.
        if (!entryDraftActiveRef.current) {
            if (pricesArray.length === 1) setUnitPrice(pricesArray[0].toString());
            else setUnitPrice('');
        }
        showToast('즐겨찾는 단가가 저장되었습니다.');
        triggerHaptic('light');
    };

    const handleSaveMonthlyPeriodSettings = async () => {
        const startDay = parseInt(adminMonthlyStartDayInput, 10);
        const endDay = parseInt(adminMonthlyEndDayInput, 10);
        if (isNaN(startDay) || isNaN(endDay) || startDay < 1 || startDay > 31 || endDay < 1 || endDay > 31) {
            showMessage('유효한 날짜를 입력해주세요.');
            return;
        }
        setMonthlyStartDay(startDay);
        setMonthlyEndDay(endDay);
        saveSettingsToLocal({ monthlyPeriod: { startDay, endDay } });
        showToast('월별 집계 기간이 저장되었습니다.');
        triggerHaptic('light');
    };

    // 시차 문제 없는 월 변경 함수 (문자열 계산 방식)
    const handleMonthChange = useCallback((direction) => {
        const [yearStr, monthStr] = selectedMonth.split('-');
        let year = parseInt(yearStr, 10);
        let month = parseInt(monthStr, 10);

        month += direction;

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
    }, [selectedMonth]);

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

    const handleTodayClick = handleResetToCurrentMonth;

    return {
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
    };
}
