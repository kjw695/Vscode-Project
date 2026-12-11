import { useEffect, useCallback } from 'react';
import { Preferences } from '@capacitor/preferences';
import { showToast } from '../utils/toast';
import { triggerHaptic } from '../utils/haptics';
import { parseCsvData } from '../utils/dataHandlers';
import { hasIncomeQuantityItems } from '../utils/entryValidation';
import { resolveHomeSummaryLayout } from '../utils/homeSummaryLayout';
import { getAvailableGuestEntries, deleteAvailableGuestEntries } from '../utils/guestLedgerImport';
import { getAppSettingsStorageKey } from '../utils/accountDataStorage';
import { flushPendingIndexedDbWrites } from '../utils/indexedDbStorage';
import { getTodayLocal } from '../utils/appCalendarUtils';
import {
    clearDailyInspectionLocalRecords,
    getDailyInspectionStoragePrefix
} from '../services/dailyInspectionService';
import { getCampReturnNumberingStoragePrefix } from '../services/campReturnNumberingService';
import { supabase } from '../lib/supabaseClient';

/**
 * 장부 입력·수정·삭제, CSV 복원, 달력 날짜 클릭 이동,
 * 앱 설정 초기화, 미가져온 게스트 장부 삭제 및 본인 전체 기록 삭제 액션을 관리하는 커스텀 훅입니다.
 */
export function useEntryAndDataActions({
    user,
    isLoggedIn,
    entries,
    saveEntry,
    deleteEntry,
    deletePersonalData,
    importStrictly,
    selectedMainTab,
    setSelectedMainTab,
    setActiveContentTab,
    setActiveDataTab,
    setIsFabVisible,
    setFilters,
    date,
    setDate,
    unitPrice,
    setUnitPrice,
    formData,
    setFormData,
    formType,
    setFormType,
    entryToEdit,
    setEntryToEdit,
    favoriteUnitPrices,
    setFavoriteUnitPrices,
    setAdminFavoritePricesInput,
    setIsNewCustomerPriceSetup,
    setHomeSummaryLayout,
    expenseConfig,
    markEntryDraftActive,
    releaseEntryDraft,
    showMessage,
    showConfirmation,
    setIsLoading
}) {
    const resetForm = useCallback(() => {
        setUnitPrice(favoriteUnitPrices.length === 1 ? favoriteUnitPrices[0].toString() : '');
        setFormData({});
        setFormType('income');
        releaseEntryDraft();
    }, [favoriteUnitPrices, releaseEntryDraft, setFormData, setFormType, setUnitPrice]);

    const handleInputChange = useCallback((key, value) => {
        setFormData((prev) => ({ ...prev, [key]: value }));
    }, [setFormData]);

    // 데이터 탭을 벗어날 때 수정 중이던 입력 상태를 안전하게 초기화합니다.
    useEffect(() => {
        if (selectedMainTab !== 'data' && entryToEdit) {
            setEntryToEdit(null);
            resetForm();
        }
    }, [selectedMainTab, entryToEdit, resetForm, setEntryToEdit]);

    const handleLocalCsvImport = async (file) => {
        try {
            const parsedData = await parseCsvData(file);
            const result = await importStrictly(parsedData);
            showMessage(`✅ 복원 완료!\n총 ${result.added}건이 추가되었습니다.\n(중복 제외: ${result.skipped}건)`);
        } catch (error) {
            showMessage(`❌ 불러오기 실패: ${error.message}`);
        }
    };

    const handleSubmit = async (e, round, customItems = []) => {
        e.preventDefault();

        const totalRevenue = customItems?.reduce((sum, item) => {
            const amount = Number(item.amount) || 0;
            const calculated = (Number(item.count) || 0) * (Number(item.unitPrice) || 0);
            return sum + amount + calculated;
        }, 0) || 0;

        // 공통 단가만 선택하고 수량을 입력하지 않은 수익 기록은 최종 저장 단계에서도 차단합니다.
        if (formType === 'income' && !hasIncomeQuantityItems(customItems)) {
            showMessage('❗ 수익 항목의 수량을 하나 이상 입력해주세요.');
            return;
        }

        // 공통 단가가 비어 있더라도 계산된 총 수익이 0보다 크면 통과합니다.
        if (formType === 'income' && (!unitPrice || parseFloat(unitPrice) <= 0) && totalRevenue <= 0) {
            showMessage('❗ 단가 또는 개별 항목 금액을 입력해주세요.');
            return;
        }

        const memo = formData.memo || '';
        const newEntryData = {
            id: entryToEdit?.id,
            type: formType,
            date,
            unitPrice: unitPrice ? parseFloat(unitPrice) : 0,
            memo,
            round: round || 0,
            customItems
        };

        const hasValue = customItems.length > 0 || (formType === 'income' && newEntryData.unitPrice > 0);
        if (!hasValue) {
            showMessage('❗ 입력된 정보가 없습니다.');
            return;
        }

        try {
            await saveEntry(newEntryData);
            showToast(entryToEdit ? '수정되었습니다.' : '저장되었습니다.');
            await triggerHaptic('medium');
            setEntryToEdit(null);
            resetForm();
        } catch (err) {
            // DeliveryContext 내부에서 오류 처리
        }
    };

    const handleEdit = (entry) => {
        markEntryDraftActive();
        setEntryToEdit(entry);
        setDate(entry.date);
        setUnitPrice(entry.unitPrice ? entry.unitPrice.toString() : '');

        const { id, date: entryDate, unitPrice: entryUnitPrice, timestamp, round, customItems, ...rest } = entry;
        const stringifiedData = {};

        // 1. 과거 레거시 데이터 복구
        Object.keys(rest).forEach((key) => {
            stringifiedData[key] = rest[key] ? rest[key].toString() : '';
        });

        let isExpense = false;

        // 2. 커스텀 항목(신규 방식) 개수 및 금액 복구
        if (customItems && Array.isArray(customItems)) {
            customItems.forEach((item) => {
                if (item.type === 'income') {
                    stringifiedData[item.key] = item.count > 0
                        ? item.count.toString()
                        : (item.amount > 0 ? item.amount.toString() : '');
                } else if (item.type === 'expense') {
                    stringifiedData[item.key] = item.amount > 0 ? item.amount.toString() : '';
                    isExpense = true;
                }
            });
        }

        setFormData(stringifiedData);

        if (!isExpense) {
            isExpense = expenseConfig.some((item) => rest[item.key] > 0);
        }

        setFormType(isExpense ? 'expense' : 'income');
        setSelectedMainTab('data');
        setActiveContentTab('dataEntry');
        setActiveDataTab('entry');
    };

    const handleDelete = (id) => {
        if (!id) return;
        showConfirmation('정말로 삭제하시겠습니까?', async () => {
            const result = await deleteEntry(id);
            if (result?.success !== false) {
                showMessage('✅ 삭제되었습니다.');
            }
        });
    };

    const handleResetSettingsRequest = () => {
        showConfirmation(
            '앱 설정을 최초 설치 상태로 되돌릴까요?\n\n단가, 수익·지출 항목, 월별 집계 기간, 목표 금액, 보험사, 홈 화면 구성, 선호 휴무일, 테마 및 반품 채번 프로필 설정이 초기화됩니다.\n\n배송·수익 기록, 일상점검표 기록과 서명, 반품 채번 이력, 계정 정보와 회사 공용 자료는 삭제되지 않습니다.',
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

                    if (
                        localStorage.getItem(accountSettingsKey) !== null ||
                        localStorage.getItem('appSettings') !== null
                    ) {
                        throw new Error('저장된 단가 및 앱 설정을 초기화하지 못했습니다.');
                    }

                    // 공통 즐겨찾기 단가와 입력값은 모두 비웁니다.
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
            '본인의 배송·수익 장부, 일상점검표 기록과 저장된 서명, 반품 채번 요청 이력 및 본인이 등록한 채번 양식을 삭제할까요?\n\n로그인 상태에서는 서버와 이 기기에 저장된 본인 기록을 함께 삭제합니다. 로그아웃 상태에서는 이 기기의 게스트 기록만 삭제합니다.\n\n계정·회원 정보, 앱 설정과 단가, 반품 채번 프로필, 회사 공용 직원·근무표·업체 자료 및 다른 사람의 기록은 삭제되지 않습니다.\n\n삭제한 기록은 복구할 수 없습니다.',
            async () => {
                setIsLoading(true);
                try {
                    await deletePersonalData();

                    // 점검표의 계정별(또는 게스트) IndexedDB 카드·서명 및 localStorage 캐시를 모두 제거합니다.
                    const targetInspectionOwner = user?.id || 'guest';
                    clearDailyInspectionLocalRecords(targetInspectionOwner);
                    const inspectionPrefix = getDailyInspectionStoragePrefix(user?.id || null);
                    const inspectionKeys = [];
                    for (let index = 0; index < localStorage.length; index += 1) {
                        const key = localStorage.key(index);
                        if (key && key.startsWith(inspectionPrefix)) inspectionKeys.push(key);
                    }
                    inspectionKeys.forEach((key) => localStorage.removeItem(key));

                    // 새로고침 직전 모든 IndexedDB 비동기 삭제 트랜잭션이 디스크에 반영되도록 대기합니다.
                    await flushPendingIndexedDbWrites();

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

    const handleLogout = () => {
        showMessage('로컬 모드입니다.');
    };

    const handleCalendarDateClick = (clickedDate) => {
        const entriesForDate = entries.filter((entry) => entry.date === clickedDate);

        if (entriesForDate.length >= 1) {
            setFilters({ period: 'custom', startDate: clickedDate, endDate: clickedDate, type: 'all' });
            setSelectedMainTab('data');
            setActiveContentTab('dataEntry');
            setActiveDataTab('list');
            setDate(clickedDate);
            setIsFabVisible(true);
        } else {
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

    const handleNavigateToDataEntry = () => {
        releaseEntryDraft();
        setSelectedMainTab('data');
        setActiveContentTab('dataEntry');
        setActiveDataTab('entry');
        setEntryToEdit(null);
        setDate(getTodayLocal());
        setUnitPrice('');
        setFormData({});
        setFormType('income');
    };

    return {
        handleInputChange,
        handleLocalCsvImport,
        handleSubmit,
        handleEdit,
        handleDelete,
        handleResetSettingsRequest,
        handleDeleteGuestLedgerRequest,
        handleDeleteAllDataRequest,
        handleDateChange,
        handleLogout,
        handleCalendarDateClick,
        handleNavigateToDataEntry
    };
}
