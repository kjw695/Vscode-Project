import { useState, useEffect, useMemo } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { supabase } from '../lib/supabaseClient';
import {
    getPersonalDayOffDates,
    getStandaloneDayOffDates,
    normalizeDayOffDate
} from '../utils/dayOffDetection';
import {
    hydrateDailyInspectionStorage,
    readDailyInspectionRecord
} from '../services/dailyInspectionService';
import { readDailyInspectionRecordFromServer } from '../services/dailyInspectionCloudService';
import { syncPendingDailyInspectionRecords } from '../services/dailyInspectionSyncService';
import { refreshDailyInspectionReminder } from '../services/dailyInspectionReminderService';
import {
    fetchMyOrganizationWeeklySchedules,
    fetchMyOrganizationScheduleSyncFrom
} from '../services/organizationScheduleService';
import {
    getTodayLocal,
    buildHomeCalendarQueryRange,
    generateHomeCalendarDays,
    mergeCalendarDaysWithDayOff
} from '../utils/appCalendarUtils';

/**
 * 회사 확정 근무표·추가휴무 신청 폴링, 데이터 탭 읽기 전용 팀 휴무 항목 생성,
 * 향후 30일 일상점검 알림 스케줄링, 오프라인 점검 기록 백그라운드 동기화 및
 * 홈 달력 날짜별 휴무/실적 병합을 담당하는 커스텀 훅입니다.
 */
export function useOrganizationAndInspectionSchedule({
    user,
    profile,
    isAuthReady,
    isDataLoaded,
    activeContentTab,
    entries,
    filters,
    currentCalendarDate,
    monthlyStartDay,
    monthlyEndDay,
    monthlyProfit,
    incomeConfig,
    itemLabels,
    selectedItemsForAverage,
    homeCalendarVolumeItems
}) {
    const userId = user?.id;
    const organizationId = profile?.organization_id;

    // 홈 달력은 기존 배송 실적을 유지하면서 휴무 페이지와 같은 회사 일정/신청 상태를 읽습니다.
    const [homePublishedSchedules, setHomePublishedSchedules] = useState([]);
    const [homeScheduleSyncFrom, setHomeScheduleSyncFrom] = useState(null);
    const [reminderPublishedSchedules, setReminderPublishedSchedules] = useState([]);
    const [reminderScheduleSyncFrom, setReminderScheduleSyncFrom] = useState(null);
    const [reminderScheduleReady, setReminderScheduleReady] = useState(false);
    const [homeExtraDayOffRequests, setHomeExtraDayOffRequests] = useState([]);
    const [todayInspectionRecord, setTodayInspectionRecord] = useState(null);

    const todayInspectionDate = getTodayLocal();
    const personalDayOffDates = useMemo(() => getPersonalDayOffDates(entries), [entries]);
    const standalonePersonalDayOffDates = useMemo(() => getStandaloneDayOffDates(entries), [entries]);

    // 휴무 데이터 조회 기간은 실적 달력 생성 전에 독립적으로 계산합니다.
    const homeCalendarQueryRange = buildHomeCalendarQueryRange({
        currentCalendarDate,
        monthlyStartDay,
        monthlyEndDay
    });
    const homeCalendarStartDate = homeCalendarQueryRange.startDate;
    const homeCalendarEndDate = homeCalendarQueryRange.endDate;

    useEffect(() => {
        if (!organizationId || !userId || !homeCalendarStartDate || !homeCalendarEndDate) {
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
    }, [organizationId, userId, homeCalendarStartDate, homeCalendarEndDate]);

    // 직원 본인에게 해당하는 관리자 확정 근무표 상태를 날짜별로 정리합니다.
    const homeMyPublishedScheduleByDate = useMemo(() => {
        const result = {};
        const currentUserId = String(userId || '');
        if (!organizationId || !currentUserId) return result;

        homePublishedSchedules.forEach((published) => {
            const ownDetails = published.employee_details?.[currentUserId];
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
                        return String(id) === currentUserId;
                    });
                    const assignment = dayRecord?.assignment ||
                        (Array.isArray(dayRecord?.subs)
                            ? dayRecord.subs.find((item) => String(item.subId) === currentUserId) || null
                            : null);
                    status = isOff ? 'off' : assignment ? 'backup' : 'work';
                }

                result[dateKey] = { status };
            });
        });

        return result;
    }, [homePublishedSchedules, userId, organizationId, homeScheduleSyncFrom]);

    // 데이터 목록에는 오늘 이후 관리자 확정 팀 휴무를 읽기 전용 항목으로만 표시합니다.
    // 개인 장부(entries)를 생성하거나 수익·지출 합계에 포함하지 않습니다.
    const organizationDayOffEntriesForData = useMemo(() => {
        if (!organizationId || filters.type !== 'all') return [];

        const todayDate = getTodayLocal();
        const personalDayOffDatesForData = standalonePersonalDayOffDates;

        return Object.entries(homeMyPublishedScheduleByDate)
            .filter(([dateKey, schedule]) => (
                dateKey >= todayDate &&
                schedule?.status === 'off' &&
                (!filters.startDate || dateKey >= filters.startDate) &&
                (!filters.endDate || dateKey <= filters.endDate) &&
                !personalDayOffDatesForData.has(normalizeDayOffDate(dateKey))
            ))
            .map(([dateKey]) => ({
                id: `organization-day-off:${userId}:${dateKey}`,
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
        organizationId,
        userId,
        homeMyPublishedScheduleByDate,
        standalonePersonalDayOffDates,
        filters.type,
        filters.startDate,
        filters.endDate
    ]);

    // 일상점검 알림은 앞으로 30일의 확정 근무표와 개인 휴무일을 기준으로 예약합니다.
    useEffect(() => {
        if (!organizationId || !userId) {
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
    }, [userId, organizationId]);

    const reminderOffDates = useMemo(() => {
        const offDates = [];
        const now = new Date();
        const hasOrganization = Boolean(organizationId);
        const currentUserId = String(userId || '');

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
        userId,
        organizationId,
        reminderScheduleSyncFrom,
        reminderPublishedSchedules
    ]);

    useEffect(() => {
        if (!isAuthReady || !isDataLoaded) return;
        if (organizationId && !reminderScheduleReady) return;

        refreshDailyInspectionReminder(userId || 'guest', reminderOffDates).catch((error) => {
            console.warn('[DailyInspectionReminder] 근무일 기준 알림 갱신 실패:', error);
        });
    }, [
        userId,
        organizationId,
        isAuthReady,
        isDataLoaded,
        reminderScheduleReady,
        reminderOffDates
    ]);

    // 화면을 벗어나 있더라도 온라인 복구 또는 앱 재실행 시 오프라인 점검 기록을 동기화합니다.
    useEffect(() => {
        if (!userId) return undefined;

        let disposed = false;
        let appStateListener = null;
        const syncPendingRecords = () => {
            if (disposed || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
            syncPendingDailyInspectionRecords(userId, userId).catch((error) => {
                console.warn('[DailyInspection] 앱 전역 대기 기록 동기화 실패:', error);
            });
        };

        syncPendingRecords();
        window.addEventListener('online', syncPendingRecords);
        const retryInterval = window.setInterval(syncPendingRecords, 15 * 60 * 1000);

        if (typeof CapacitorApp?.addListener === 'function') {
            CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                if (isActive) syncPendingRecords();
            }).then((handle) => {
                if (disposed) handle.remove();
                else appStateListener = handle;
            }).catch((error) => {
                console.warn('[DailyInspection] 앱 전역 복귀 감지 연결 실패:', error);
            });
        }

        return () => {
            disposed = true;
            window.removeEventListener('online', syncPendingRecords);
            window.clearInterval(retryInterval);
            if (appStateListener) appStateListener.remove();
        };
    }, [userId, activeContentTab]);

    const dailyInspectionScheduleStatus = useMemo(() => {
        const personalIsDayOff = personalDayOffDates.has(normalizeDayOffDate(todayInspectionDate));
        const hasOrganization = Boolean(organizationId);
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
        organizationId,
        homeScheduleSyncFrom,
        homeMyPublishedScheduleByDate,
        todayInspectionDate
    ]);

    useEffect(() => {
        let isActive = true;
        const refreshTodayInspectionRecord = async () => {
            if (userId) {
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
            await hydrateDailyInspectionStorage(userId);
            if (isActive) {
                setTodayInspectionRecord(readDailyInspectionRecord(userId, todayInspectionDate));
            }
        };
        refreshTodayInspectionRecord();
        return () => {
            isActive = false;
        };
    }, [userId, todayInspectionDate]);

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

    const calendarDays = generateHomeCalendarDays({
        currentCalendarDate,
        monthlyStartDay,
        monthlyEndDay,
        monthlyProfit,
        entries,
        incomeConfig,
        itemLabels,
        selectedItemsForAverage
    });

    // 서버의 휴무/신청 상태는 기본 배송 실적 달력이 만들어진 다음 별도로 합칩니다.
    const calendarDaysWithDayOff = mergeCalendarDaysWithDayOff({
        calendarDays,
        personalDayOffDates,
        hasOrganization: Boolean(organizationId),
        homeScheduleSyncFrom,
        homeMyPublishedScheduleByDate,
        homeExtraDayOffRequestStatusByDate,
        homeCalendarVolumeItems
    });

    return {
        todayInspectionDate,
        todayInspectionRecord,
        setTodayInspectionRecord,
        organizationDayOffEntriesForData,
        reminderOffDates,
        dailyInspectionScheduleStatus,
        calendarDaysWithDayOff
    };
}
