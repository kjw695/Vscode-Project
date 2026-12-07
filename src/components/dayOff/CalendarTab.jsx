/* src/
└── components/
  └── dayOff/
       ├── DayOffModal.jsx    (메인 컨테이너: 탭 전환 및 공통 껍데기)
       ├── CalendarTab.jsx    (1탭: 휴무 지정 달력 화면)
    ├── PreferredTab.jsx   (2탭: 선호 휴무일 설정 화면)
       ├── ExchangeTab.jsx    (3탭: 휴무 교환 마켓 메인 화면)
       │
       │   --- 아래는 ExchangeTab.jsx 내부에서만 사용되는 하위 컴포넌트 --- 
       ├── MyExchange.jsx     (3탭 상단 영역: 내 교환 현황 및 등록)
      ├── ExchangeFeed.jsx   (3탭 하단 영역: 팀원들의 휴무 교환 마켓 피드)
      └── RequestModal.jsx   (3탭 기능: 교환 신청 시 띄우는 모달)*/
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Keyboard } from '@capacitor/keyboard';
import { Capacitor } from '@capacitor/core';
import { useDelivery } from '../../contexts/DeliveryContext';
import { supabase } from '../../lib/supabaseClient'; // 기존 휴무 교환 RPC
import {
    fetchMyOrganizationWeeklySchedules,
    fetchMyOrganizationScheduleSyncFrom,
    fetchMyOrganizationWeeklyScheduleChangeNotices
} from '../../services/organizationScheduleService';
import Holidays from 'date-holidays';
import { getAverageVolumeColorClass } from '../../utils/volumeAverage';
import { getDailyTopVolumeCalendarGroups, getVolumeCalendarGroupCount } from '../../utils/volumeCalendarGroups';

const getUserCountryCode = () => {
    try {
        const locale = navigator.language || 'ko-KR';
        return locale.split('-')[1] || 'KR';
    } catch (error) {
        return 'KR';
    }
};

const hd = new Holidays(getUserCountryCode());

const checkIsHoliday = (dateStr) => {
    return hd.isHoliday(new Date(dateStr)) ? true : false;
};



const formatLocalDate = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const isDayOffCustomItem = (item) => {
    const key = String(item?.key ?? '').trim().toLowerCase();
    const label = String(item?.name ?? item?.label ?? '').trim();
    return ['dayoff', 'day_off', '휴무'].includes(key) ||
        ['휴무', '휴무일'].includes(label);
};

const isStandaloneDayOffEntry = (entry) => {
    if (!entry || typeof entry !== 'object') return false;

    const items = Array.isArray(entry.customItems)
        ? entry.customItems
        : Array.isArray(entry.custom_items)
            ? entry.custom_items
            : [];
    const memo = String(entry.memo ?? '').trim();
    const hasDayOffMarker = memo === '[휴무]' || memo === '휴무' ||
        items.some(isDayOffCustomItem);
    const hasOnlyDayOffItems = items.every(isDayOffCustomItem);

    const unitPrice = Number(String(entry.unitPrice ?? entry.unit_price ?? 0).replace(/[\\s,원]/g, ''));
    const round = Number(String(entry.round ?? 0).replace(/[^0-9.-]/g, ''));

    return entry.type === 'income' &&
        Number.isFinite(unitPrice) && unitPrice === 0 &&
        Number.isFinite(round) && round === 0 &&
        hasDayOffMarker &&
        hasOnlyDayOffItems;
};

export default function CalendarTab({ 
    isDarkMode, showMessage, monthlyStartDay, monthlyEndDay, selectedMonth, onClose,
    teamId, currentUser, homeCalendarDesign = 'current',
    currentCalendarDate, homeCalendarDays = [], calendarMode = 'money',
    onToggleCalendarMode, onMonthChange, onToday,
    homeCalendarVolumeGroups = [], homeCalendarVolumeDisplayMode = 'dailyTop4',
    incomeConfig = [], averageDailyVolume = 0,
    onNavigateToExchange, refreshKey, registerBackHandler
}) {
    const { entries, saveEntry, deleteEntry } = useDelivery();

    // 달력 렌더링용 날짜 상태
    const [currentViewDate, setCurrentViewDate] = useState(() => {
        if (currentCalendarDate instanceof Date && !Number.isNaN(currentCalendarDate.getTime())) {
            return new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth(), 1, 12, 0, 0);
        }
        if (selectedMonth) {
            const [y, m] = selectedMonth.split('-').map(Number);
            return new Date(y, m - 1, 1, 12, 0, 0); 
        }
        return new Date();
    });

    const [selectionOverrides, setSelectionOverrides] = useState({});
    
    // ✨ 교환 프로세스 전용 상태들
    const [exchangeStep, setExchangeStep] = useState(0); 
    // 0: 내 휴무 선택 대기, 1: 바꿀 날짜(타겟) 선택 대기, 2: 대상자 선택 대기
    const [myOffDate, setMyOffDate] = useState(null);     // 내가 포기할 내 휴무
    const [targetDate, setTargetDate] = useState(null);   // 내가 받고 싶은 날짜
    const [availableMembers, setAvailableMembers] = useState([]); // 해당 날짜 휴무자 목록
    const [isFetchingMembers, setIsFetchingMembers] = useState(false);

    const [extraDayOffDate, setExtraDayOffDate] = useState(null);
    const [extraDayOffNote, setExtraDayOffNote] = useState('');
    const [isSubmittingExtraDayOff, setIsSubmittingExtraDayOff] = useState(false);
    const [keyboardOverlap, setKeyboardOverlap] = useState(0);
    const [keyboardVisible, setKeyboardVisible] = useState(false);
    const keyboardBaselineHeightRef = useRef(null);
    const [myExtraDayOffRequests, setMyExtraDayOffRequests] = useState([]);
    const [publishedSchedules, setPublishedSchedules] = useState([]);
    const [isLoadingPublishedSchedules, setIsLoadingPublishedSchedules] = useState(false);
    const [scheduleLoadError, setScheduleLoadError] = useState(false);
    const [scheduleSyncFrom, setScheduleSyncFrom] = useState(null);
    const [scheduleChangeNotices, setScheduleChangeNotices] = useState([]);
    const [pendingScheduleChangeNotices, setPendingScheduleChangeNotices] = useState([]);

    // 키보드가 화면을 덮는 모드에서는 그 높이만큼 신청창만 위로 올립니다.
    // Android adjustResize 모드에서는 WebView 자체가 줄어들기 때문에 추가 이동량은 0으로 둡니다.
    useEffect(() => {
        let isActive = true;
        const nativePlatform = Capacitor.isNativePlatform();
        const viewport = window.visualViewport;
        const listeners = [];

        const updateViewportOverlap = () => {
            const overlap = viewport
                ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
                : 0;
            setKeyboardOverlap(Math.round(overlap));

            if (overlap > 0) {
                setKeyboardVisible(true);
            } else if (!nativePlatform) {
                setKeyboardVisible(false);
            }
        };

        const addKeyboardListener = async (eventName, callback) => {
            try {
                const listener = await Keyboard.addListener(eventName, callback);
                if (isActive) {
                    listeners.push(listener);
                } else {
                    listener.remove();
                }
            } catch (error) {
                console.warn('키보드 이벤트를 연결하지 못했습니다:', error);
            }
        };

        const handleNativeKeyboardShow = (info = {}) => {
            setKeyboardVisible(true);

            const baselineHeight = keyboardBaselineHeightRef.current;
            const webViewWasResized = Number.isFinite(baselineHeight) &&
                baselineHeight - window.innerHeight > 80;
            const viewportOverlap = viewport
                ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
                : 0;

            // adjustResize가 적용된 Android에서는 WebView가 이미 키보드 위까지만 줄어듭니다.
            // WebView가 줄지 않는 모드에서만 플러그인이 알려준 키보드 높이를 추가합니다.
            const overlap = webViewWasResized
                ? viewportOverlap
                : Math.max(viewportOverlap, Number(info.keyboardHeight) || 0);
            setKeyboardOverlap(Math.round(overlap));
        };

        if (nativePlatform) {
            addKeyboardListener('keyboardWillShow', handleNativeKeyboardShow);
            addKeyboardListener('keyboardDidShow', handleNativeKeyboardShow);
            addKeyboardListener('keyboardDidHide', () => {
                keyboardBaselineHeightRef.current = null;
                setKeyboardVisible(false);
                setKeyboardOverlap(0);
            });
        }

        updateViewportOverlap();
        viewport?.addEventListener('resize', updateViewportOverlap);
        viewport?.addEventListener('scroll', updateViewportOverlap);
        window.addEventListener('resize', updateViewportOverlap);

        return () => {
            isActive = false;
            listeners.forEach((listener) => listener.remove());
            viewport?.removeEventListener('resize', updateViewportOverlap);
            viewport?.removeEventListener('scroll', updateViewportOverlap);
            window.removeEventListener('resize', updateViewportOverlap);
        };
    }, []);

    // 직원 본인의 추가휴무 요청 내역을 조회해 대기 중인 날짜를 달력에 표시합니다.
    const loadMyExtraDayOffRequests = useCallback(async () => {
        if (!teamId || !currentUser?.id) {
            setMyExtraDayOffRequests([]);
            return;
        }

        try {
            const { data, error } = await supabase.rpc('list_my_extra_day_off_requests');
            if (error) throw error;
            setMyExtraDayOffRequests(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error('달력의 추가휴무 요청 표시 조회 실패:', error);
        }
    }, [teamId, currentUser?.id]);

    useEffect(() => {
        loadMyExtraDayOffRequests();
        if (!teamId || !currentUser?.id) return undefined;

        const timer = window.setInterval(loadMyExtraDayOffRequests, 15000);
        return () => window.clearInterval(timer);
    }, [loadMyExtraDayOffRequests, teamId, currentUser?.id]);

    // 요청 목록은 최신순으로 정렬하고, 날짜별 가장 최근 상태 하나만 달력에 표시합니다.
    const extraDayOffRequestStatusByDate = useMemo(() => {
        const statusByDate = {};
        [...myExtraDayOffRequests]
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
            .forEach((request) => {
                if (!request.requested_date) return;
                const dateKey = String(request.requested_date).slice(0, 10);
                if (!Object.prototype.hasOwnProperty.call(statusByDate, dateKey)) {
                    statusByDate[dateKey] = request.status;
                }
            });
        return statusByDate;
    }, [myExtraDayOffRequests]);

    useEffect(() => {
        if (currentCalendarDate instanceof Date && !Number.isNaN(currentCalendarDate.getTime())) {
            setCurrentViewDate(new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth(), 1, 12, 0, 0));
            return;
        }
        if (selectedMonth) {
            const [y, m] = selectedMonth.split('-').map(Number);
            setCurrentViewDate(new Date(y, m - 1, 1, 12, 0, 0));
        }
    }, [currentCalendarDate, selectedMonth]);

    const todayStr = useMemo(() => {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }, []);

    const existingDayOffs = useMemo(() => {
        const map = {};
        if (Array.isArray(entries)) {
            entries.forEach((entry) => {
                const dateKey = String(entry?.date || '').slice(0, 10);
                if (!dateKey) return;

                const hasDayOffMemo = String(entry?.memo || '').includes('휴무');
                const items = Array.isArray(entry?.customItems)
                    ? entry.customItems
                    : Array.isArray(entry?.custom_items)
                        ? entry.custom_items
                        : [];
                const hasDayOffItem = items.some(isDayOffCustomItem);

                if (hasDayOffMemo || hasDayOffItem) {
                    map[dateKey] = entry.id;
                }
            });
        }
        return map;
    }, [entries]);

    // 저장된 휴무 목록이 서버 동기화로 갱신되어도 사용자가 방금 선택한 해제 상태는 유지합니다.
    const selectedDates = useMemo(() => {
        const selected = new Set(Object.keys(existingDayOffs));
        Object.entries(selectionOverrides).forEach(([dateStr, isSelected]) => {
            if (isSelected) selected.add(dateStr);
            else selected.delete(dateStr);
        });
        return Array.from(selected);
    }, [existingDayOffs, selectionOverrides]);

    const homeCalendarDayByDate = useMemo(
        () => new Map((Array.isArray(homeCalendarDays) ? homeCalendarDays : [])
            .filter((day) => day?.date)
            .map((day) => [day.date, day])),
        [homeCalendarDays]
    );

    const year = currentViewDate.getFullYear();
    const month = currentViewDate.getMonth();
    const sDay = Number(monthlyStartDay) || 26;
    const eDay = Number(monthlyEndDay) || 25;

    // 집계 기간 계산
    let periodStartDate, periodEndDate;
    if (sDay > eDay) {
        periodStartDate = new Date(year, month - 1, sDay, 12, 0, 0);
        periodEndDate = new Date(year, month, eDay, 12, 0, 0);
    } else {
        periodStartDate = new Date(year, month, sDay, 12, 0, 0);
        periodEndDate = new Date(year, month, eDay, 12, 0, 0);
    }

    // ✨ 1. 달력 칸 그리기: 빈칸을 그리지 않고 일요일부터 토요일까지 풀(Full)로 채우기 위한 날짜 계산
    const calendarStartDate = new Date(periodStartDate);
    calendarStartDate.setDate(calendarStartDate.getDate() - calendarStartDate.getDay()); // 시작주의 일요일

    const calendarEndDate = new Date(periodEndDate);
    if (calendarEndDate.getDay() !== 6) {
        calendarEndDate.setDate(calendarEndDate.getDate() + (6 - calendarEndDate.getDay())); // 마지막 주의 토요일
    }

    const scheduleQueryStart = formatLocalDate(calendarStartDate);
    const scheduleQueryEnd = formatLocalDate(calendarEndDate);

    // 회사 소속 직원은 관리자 확정 근무표만 서버에서 읽습니다.
    // 개인 사용자의 entries 기반 휴무 저장 경로는 이 조회와 분리해 그대로 둡니다.
    useEffect(() => {
        if (!teamId || !currentUser?.id) {
            setPublishedSchedules([]);
            setIsLoadingPublishedSchedules(false);
            setScheduleLoadError(false);
            setScheduleSyncFrom(null);
            setScheduleChangeNotices([]);
            setPendingScheduleChangeNotices([]);
            return undefined;
        }

        let isActive = true;
        const loadPublishedSchedules = async () => {
            try {
                setIsLoadingPublishedSchedules(true);
                const [rows, syncFrom] = await Promise.all([
                    fetchMyOrganizationWeeklySchedules(
                        scheduleQueryStart,
                        scheduleQueryEnd
                    ),
                    fetchMyOrganizationScheduleSyncFrom()
                ]);
                if (isActive) {
                    setPublishedSchedules(rows);
                    setScheduleSyncFrom(syncFrom);
                    setScheduleLoadError(false);
                }

                // Keep notice retrieval independent so a notice migration issue never
                // hides the employee's confirmed schedule.
                try {
                    const notices = await fetchMyOrganizationWeeklyScheduleChangeNotices(
                        scheduleQueryStart,
                        scheduleQueryEnd
                    );
                    if (isActive) setScheduleChangeNotices(notices);
                } catch (noticeError) {
                    console.warn('확정 근무표 변경 안내를 불러오지 못했습니다.', noticeError);
                }
            } catch (error) {
                console.error('관리자 확정 근무표를 불러오지 못했습니다.', error);
                if (isActive) {
                    setPublishedSchedules([]);
                    setScheduleSyncFrom(null);
                    setScheduleLoadError(true);
                }
            } finally {
                if (isActive) setIsLoadingPublishedSchedules(false);
            }
        };

        loadPublishedSchedules();
        const timer = window.setInterval(loadPublishedSchedules, 15000);

        return () => {
            isActive = false;
            window.clearInterval(timer);
        };
    }, [
        teamId,
        currentUser?.id,
        scheduleQueryStart,
        scheduleQueryEnd,
        refreshKey
    ]);

    useEffect(() => {
        const userId = String(currentUser?.id || '');
        if (!userId) {
            setPendingScheduleChangeNotices([]);
            return;
        }

        const unseen = scheduleChangeNotices.filter((notice) => {
            const key = 'dayoff_schedule_change_seen:' + userId + ':' + String(notice.schedule_id);
            try {
                const seenVersion = Number(localStorage.getItem(key) || 0);
                return Number(notice.version || 0) > seenVersion;
            } catch (error) {
                return true;
            }
        });
        setPendingScheduleChangeNotices(unseen);
    }, [scheduleChangeNotices, currentUser?.id]);

    const dismissScheduleChangeNotices = useCallback(() => {
        const userId = String(currentUser?.id || '');
        pendingScheduleChangeNotices.forEach((notice) => {
            const key = 'dayoff_schedule_change_seen:' + userId + ':' + String(notice.schedule_id);
            try {
                localStorage.setItem(key, String(notice.version || 0));
            } catch (error) {
                console.warn('근무표 변경 안내 확인 상태를 저장하지 못했습니다.', error);
            }
        });
        setPendingScheduleChangeNotices([]);
    }, [pendingScheduleChangeNotices, currentUser?.id]);

    // 회사 근무표 연동 후에는 오늘 및 미래의 개인 휴무만 관리자 근무표 기준으로 정리합니다.
    // 연동 기준일 이후라도 이미 지난 개인 휴무 이력은 보존해 달력에 표시합니다.
    useEffect(() => {
        if (!teamId || !scheduleSyncFrom || !Array.isArray(entries)) return;

        const syncFromDate = String(scheduleSyncFrom).slice(0, 10);
        const cleanupFrom = syncFromDate > todayStr ? syncFromDate : todayStr;
        const staleDayOffEntries = entries.filter((entry) =>
            String(entry?.date || '').slice(0, 10) >= cleanupFrom &&
            isStandaloneDayOffEntry(entry)
        );

        staleDayOffEntries.forEach((entry) => {
            if (deleteEntry) deleteEntry(entry.id, { silent: true });
        });
    }, [teamId, scheduleSyncFrom, entries, deleteEntry, todayStr]);

    const myPublishedScheduleByDate = useMemo(() => {
        const result = {};
        const userId = String(currentUser?.id || '');
        if (!teamId || !userId) return result;

        publishedSchedules.forEach((published) => {
            const ownDetails = published.employee_details?.[userId];
            if (!ownDetails) return;

            if (published.status !== 'confirmed') {
                const start = new Date(`${published.week_start}T12:00:00`);
                for (let offset = 0; offset < 7; offset += 1) {
                    const date = new Date(start);
                    date.setDate(start.getDate() + offset);
                    const dateKey = formatLocalDate(date);
                    if (scheduleSyncFrom && dateKey < scheduleSyncFrom) continue;
                    result[dateKey] = {
                        status: 'pending',
                        details: ownDetails,
                        teamLabel: published.team_label
                    };
                }
                return;
            }

            Object.entries(published.schedule || {}).forEach(([dateKey, dayRecord]) => {
                // 연동 기준일 이전은 과거 개인 휴무 및 기존 달력 표시를 그대로 유지합니다.
                if (scheduleSyncFrom && dateKey < scheduleSyncFrom) return;

                let status = ['off', 'backup', 'work', 'pending'].includes(dayRecord?.status)
                    ? dayRecord.status
                    : null;
                let assignment = dayRecord?.assignment || null;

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
                    assignment = assignment || (Array.isArray(dayRecord?.subs)
                        ? dayRecord.subs.find((item) => String(item.subId) === userId) || null
                        : null);
                    status = isOff ? 'off' : assignment ? 'backup' : 'work';
                }

                result[dateKey] = {
                    status,
                    assignment,
                    details: ownDetails,
                    teamLabel: published.team_label
                };
            });
        });

        return result;
    }, [publishedSchedules, currentUser?.id, teamId, scheduleSyncFrom]);

    // ✨ 특정 날짜가 myOffDate와 같은 주(일~토)인지 확인하는 함수
    const isSameWeek = (targetStr) => {
        if (!myOffDate) return false;
        const myDate = new Date(myOffDate);
        const tDate = new Date(targetStr);
        
        const sunday = new Date(myDate);
        sunday.setDate(sunday.getDate() - sunday.getDay()); 
        const saturday = new Date(sunday);
        saturday.setDate(saturday.getDate() + 6); 
        
        return tDate >= sunday && tDate <= saturday;
    };

    // 회사 소속 직원은 관리자 확정 근무표를 기준으로 휴무 교환을 신청합니다.
    const toggleDate = async (dateStr) => {
        if (!teamId) {
            setSelectionOverrides(prev => {
                const currentlySelected = Object.prototype.hasOwnProperty.call(prev, dateStr)
                    ? prev[dateStr]
                    : Object.prototype.hasOwnProperty.call(existingDayOffs, dateStr);
                return { ...prev, [dateStr]: !currentlySelected };
            });
            return;
        }

        const isBeforeScheduleSync = Boolean(scheduleSyncFrom && dateStr < scheduleSyncFrom);
        const managerStatus = myPublishedScheduleByDate[dateStr]?.status;

        // 날짜 상태에 따라 동작을 자동 결정합니다.
        // 휴무일을 누르면 교환 흐름, 근무일/백업일을 누르면 추가휴무 요청 흐름입니다.
        if (exchangeStep === 0) {
            if (isBeforeScheduleSync) {
                showMessage('회사 근무표 연동 시작일 이후 날짜를 선택해주세요.');
                return;
            }

            if (managerStatus === 'off') {
                setExtraDayOffDate(null);
                setExtraDayOffNote('');
                setMyOffDate(dateStr);
                setTargetDate(null);
                setAvailableMembers([]);
                return;
            }

            if (['work', 'backup'].includes(managerStatus)) {
                if (dateStr < todayStr) {
                    showMessage('지난 날짜에는 추가휴무를 요청할 수 없습니다.');
                    return;
                }
                setMyOffDate(null);
                setTargetDate(null);
                setAvailableMembers([]);
                setExtraDayOffDate(dateStr);
                return;
            }

            if (managerStatus === 'pending') {
                showMessage('관리자가 근무표를 확정한 후 휴무 신청을 이용할 수 있습니다.');
            } else {
                showMessage('관리자 확정 근무표에 있는 휴무일 또는 근무일을 선택해주세요.');
            }
            return;
        }

        if (exchangeStep === 1) {
            if (isBeforeScheduleSync) {
                showMessage('회사 연동 시작일 이전의 날짜는 교환 대상으로 선택할 수 없습니다.');
                return;
            }
            if (!isSameWeek(dateStr)) {
                showMessage('교환은 같은 주(일~토) 안에서만 가능합니다.');
                return;
            }
            if (dateStr === myOffDate) {
                showMessage('같은 날짜입니다. 다른 날짜를 선택하세요.');
                return;
            }
            if (managerStatus === 'off') {
                showMessage('이미 본인의 휴무인 날짜입니다. 다른 날짜를 선택하세요.');
                return;
            }
            if (!['work', 'backup'].includes(managerStatus)) {
                showMessage('관리자가 근무표를 확정한 날짜만 교환 대상으로 선택할 수 있습니다.');
                return;
            }

            setIsFetchingMembers(true);
            try {
                const { data, error } = await supabase.rpc(
                    'list_organization_day_off_members',
                    {
                        p_source_date: myOffDate,
                        p_target_date: dateStr
                    }
                );
                if (error) throw error;

                const members = (data || []).map(member => ({
                    id: member.member_id,
                    name: member.member_display_name || '팀원'
                }));
                if (members.length === 0) {
                    showMessage('선택한 날짜에 교환할 수 있는 휴무자가 없습니다.');
                    return;
                }

                setTargetDate(dateStr);
                setAvailableMembers(members);
                setExchangeStep(2);
            } catch (error) {
                console.error('휴무 교환 대상 조회 실패:', error);
                showMessage(error.message || '휴무 교환 대상자를 불러오지 못했습니다.');
            } finally {
                setIsFetchingMembers(false);
            }
            return;
        }
    };

    const handleSubmitExchange = async (receiverId) => {
        try {
            const { error } = await supabase.rpc('create_shift_exchange_request', {
                p_receiver_id: receiverId,
                p_source_date: myOffDate,
                p_target_date: targetDate
            });
            if (error) throw error;

            showMessage('휴무 교환 신청을 보냈습니다. 상대 직원이 수락하면 확정 근무표에 반영됩니다.');
            setExchangeStep(0);
            setMyOffDate(null);
            setTargetDate(null);
            setAvailableMembers([]);
            if (onNavigateToExchange) onNavigateToExchange();
        } catch (error) {
            console.error('휴무 교환 신청 실패:', error);
            showMessage(error.message || '휴무 교환 신청 중 오류가 발생했습니다.');
        }
    };

    const handleSubmitExtraDayOff = async () => {
        if (!extraDayOffDate || isSubmittingExtraDayOff) return;
        setIsSubmittingExtraDayOff(true);
        try {
            const { error } = await supabase.rpc('create_extra_day_off_request', {
                p_requested_date: extraDayOffDate,
                p_note: extraDayOffNote.trim() || null
            });
            if (error) throw error;

            showMessage(extraDayOffDate + ' 추가휴무 요청을 관리자에게 보냈습니다. 승인 전까지 근무표는 유지됩니다.');
            await loadMyExtraDayOffRequests();
            setExtraDayOffDate(null);
            setExtraDayOffNote('');
        } catch (error) {
            console.error('달력에서 추가휴무 요청 실패:', error);
            showMessage(error.message || '추가휴무 요청을 보내지 못했습니다.');
        } finally {
            setIsSubmittingExtraDayOff(false);
        }
    };

    // Android 시스템 뒤로가기는 현재 휴무 신청 흐름부터 취소합니다.
    const handleCalendarBack = useCallback(() => {
        if (exchangeStep === 2) {
            setExchangeStep(1);
            setTargetDate(null);
            setAvailableMembers([]);
            return true;
        }

        if (exchangeStep === 1 || myOffDate) {
            setExchangeStep(0);
            setMyOffDate(null);
            setTargetDate(null);
            setAvailableMembers([]);
            return true;
        }

        if (extraDayOffDate) {
            setExtraDayOffDate(null);
            setExtraDayOffNote('');
            return true;
        }

        return false;
    }, [exchangeStep, myOffDate, extraDayOffDate]);

    useEffect(() => {
        if (!teamId || !registerBackHandler) return undefined;
        return registerBackHandler(handleCalendarBack);
    }, [teamId, registerBackHandler, handleCalendarBack]);

    const toAdd = selectedDates.filter(date => !existingDayOffs[date]);
    const toRemove = Object.keys(existingDayOffs).filter(date => !selectedDates.includes(date));
    const hasChanges = toAdd.length > 0 || toRemove.length > 0;

    const handleProcessSave = () => {
        if (!hasChanges) return;
        toAdd.forEach(dateStr => {
            saveEntry({
                type: 'income', date: dateStr, memo: '[휴무]', round: 0,
                customItems: [{ key: 'dayOff', name: '휴무', amount: 0, count: 1, type: 'income', unitPrice: 0 }]
            });
        });
        toRemove.forEach(dateStr => {
            if (deleteEntry) deleteEntry(existingDayOffs[dateStr]);
        });
        showMessage(`✅ 휴무 업데이트 완료`);
        onClose();
    };

    // ✨ 달력 렌더링 배열 생성
    const days = [];
    let dayIterator = new Date(calendarStartDate);

    while (dayIterator <= calendarEndDate) {
        const y = dayIterator.getFullYear();
        const m = String(dayIterator.getMonth() + 1).padStart(2, '0');
        const d = String(dayIterator.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;
        
        const dayOfWeek = dayIterator.getDay();
        const isToday = dateStr === todayStr;
        const homeDayInfo = homeCalendarDayByDate.get(dateStr);
        const inPeriod = homeDayInfo
            ? Boolean(homeDayInfo.isCurrentMonth)
            : dayIterator >= periodStartDate && dayIterator <= periodEndDate;
        
        const isBeforeScheduleSync = Boolean(teamId && scheduleSyncFrom && dateStr < scheduleSyncFrom);
        // 회사 연동 이후라도 이미 지난 날짜의 개인 휴무 기록은 과거 이력으로 표시합니다.
        // 오늘 및 미래의 팀 일정은 관리자 확정 근무표를 기준으로 유지합니다.
        const isSelected = selectedDates.includes(dateStr) &&
            (!teamId || isBeforeScheduleSync || dateStr < todayStr);
        const isMyOffDate = dateStr === myOffDate;
        const isTargetDate = dateStr === targetDate;
        const isExtraDayOffDate = dateStr === extraDayOffDate;
        const extraRequestStatus = homeDayInfo?.extraDayOffRequestStatus ||
            extraDayOffRequestStatusByDate[dateStr];
        const requestDotClass = extraRequestStatus === 'pending'
            ? 'bg-orange-500'
            : extraRequestStatus === 'approved'
                ? 'bg-blue-500'
                : extraRequestStatus === 'declined'
                    ? 'bg-red-500'
                    : null;
        const requestDotLabel = extraRequestStatus === 'pending'
            ? '추가휴무 승인 대기'
            : extraRequestStatus === 'approved'
                ? '추가휴무 승인 완료'
                : extraRequestStatus === 'declined'
                    ? '추가휴무 거절'
                    : '';

        // 홈 달력과 동일하게 날짜 배경과 선택 상태를 구분합니다.
        const isActionSelected = isMyOffDate || isTargetDate || isExtraDayOffDate;

        // 교환 단계 Dim 처리 (다른 주는 비활성화)
        const inSameWeek = exchangeStep === 1 && isSameWeek(dateStr);
        const isDimmed = exchangeStep === 1 && !inSameWeek && !isMyOffDate;

        // 회사 소속 직원은 관리자 확정 근무표의 본인 일정이 최우선입니다.
        const managerDay = teamId ? myPublishedScheduleByDate[dateStr] : null;
        // 개인 휴무는 개인 모드, 연동 기준일 이전, 또는 이미 지난 날짜의 보존 이력에서 표시합니다.
        const personalIsOff = isSelected;
        const shiftType = managerDay?.details?.shift || '주간';
        const routeName = managerDay?.details?.route || (teamId ? '라우트' : '배송');
        let dayStatus = managerDay?.status || null;
        let dayDescription = routeName;

        if (teamId && dateStr < todayStr && personalIsOff) {
            // 연동 시작일 이후에 등록된 개인 휴무라도 이미 지난 날짜는 과거 이력으로 표시합니다.
            dayStatus = 'off';
            dayDescription = '휴무';
        } else if (teamId && isBeforeScheduleSync) {
            // 연동 기준일 전에는 과거 기록을 변경하지 않고 종전 달력 표시를 유지합니다.
            dayStatus = personalIsOff ? 'off' : 'legacy';
            dayDescription = personalIsOff ? '휴무' : '라우트';
        } else if (teamId) {
            if (dayStatus === 'off') {
                dayDescription = '휴무';
            } else if (dayStatus === 'backup') {
                dayDescription = managerDay.assignment?.routeName ||
                    managerDay.assignment?.targetBaseName ||
                    '백업 배정';
            } else if (dayStatus === 'pending') {
                dayDescription = '확정 대기';
            } else if (dayStatus === 'work') {
                dayDescription = routeName;
            } else {
                // 연동 기준일 이후에는 기존 개인 휴무 기록을 표시하지 않습니다.
                // 관리자 일정이 없으면 개인 기록으로 대체하지 않고 미확정 상태로 표시합니다.
                dayStatus = 'unpublished';
                dayDescription = isLoadingPublishedSchedules
                    ? '불러오는 중'
                    : scheduleLoadError
                        ? '조회 실패'
                        : '근무표 미확정';
            }
        } else {
            dayStatus = personalIsOff ? 'off' : 'work';
            dayDescription = personalIsOff ? '휴무' : '배송';
        }

        const isHoliday = checkIsHoliday(dateStr);
        const useCurrentHomeDesign = homeCalendarDesign !== 'classic';
        const isDisplayedDayOff = teamId
            ? Boolean(homeDayInfo?.isDayOff || dayStatus === 'off' ||
                (dateStr < todayStr && personalIsOff))
            : isSelected;
        const allVolumeTotal = Object.entries(homeDayInfo?.volumeBreakdown || {}).reduce(
            (total, [key, value]) => (
                key === 'freshBagCount' ? total : total + (Number(value) || 0)
            ),
            0
        );
        const volumeTotal = Number(homeDayInfo?.homeCalendarVolumeGroupTotal ?? allVolumeTotal) || 0;
        const averageVolumeColorClass = getAverageVolumeColorClass(
            homeDayInfo?.volume,
            averageDailyVolume
        );
        const dailyVolumeGroups = homeCalendarVolumeDisplayMode === 'fixed'
            ? homeCalendarVolumeGroups
            : getDailyTopVolumeCalendarGroups(homeDayInfo?.volumeBreakdown, incomeConfig);
        const cellBackgroundClass = isActionSelected
            ? (isDarkMode ? 'bg-blue-900/40 ring-1 ring-inset ring-blue-500' : 'bg-blue-50 ring-1 ring-inset ring-blue-500')
            : isToday
                ? (isDarkMode ? 'bg-green-900/50' : 'bg-green-100')
                : isDisplayedDayOff
                    ? (isDarkMode ? 'bg-slate-800' : 'bg-slate-100')
                    : (isDarkMode ? 'bg-slate-900' : 'bg-white');
        const cellOpacityClass = isDimmed ? 'opacity-20' : !inPeriod ? 'opacity-40' : '';
        const dateTextClass = useCurrentHomeDesign
            ? 'text-[clamp(11px,3.8vw,14px)] font-bold ' +
                (!inPeriod ? (isDarkMode ? 'text-slate-600' : 'text-slate-400') : '') +
                (inPeriod && (dayOfWeek === 0 || isHoliday) ? ' text-rose-500' : '') +
                (inPeriod && dayOfWeek === 6 ? ' text-blue-500' : '') +
                (isToday ? (isDarkMode ? ' text-green-200' : ' text-green-800') : '')
            : 'flex h-8 w-8 items-center justify-center rounded-full text-[clamp(11px,3.8vw,14px)] font-semibold ' +
                (!inPeriod ? (isDarkMode ? 'text-slate-600' : 'text-slate-300') : '') +
                (inPeriod && (dayOfWeek === 0 || isHoliday) ? ' text-rose-500' : '') +
                (inPeriod && dayOfWeek === 6 ? ' text-blue-500' : '') +
                (isToday ? ' border-4 border-yellow-400 shadow-sm' : '');
        const cellLayoutClass = useCurrentHomeDesign
            ? 'relative flex h-20 min-w-0 flex-col items-center justify-start border-b border-r p-1 text-left transition-colors ' +
                (isDarkMode ? 'border-slate-700' : 'border-slate-200')
            : 'relative flex h-[62px] min-w-0 flex-col items-center justify-start rounded-md transition-colors';
        const dateHeaderClass = useCurrentHomeDesign
            ? 'relative flex w-full items-center justify-between px-1'
            : 'relative flex h-[30px] w-full items-center justify-center';
        const dayInfoClass = useCurrentHomeDesign
            ? 'mt-1 flex w-full flex-col items-center justify-start gap-y-0.5'
            : 'flex w-full flex-col items-center justify-start px-0.5 -mt-0.5';

        days.push(
            <button
                type="button"
                key={dateStr}
                disabled={isDimmed}
                onClick={() => toggleDate(dateStr)}
                aria-label={`${dateStr}${isDisplayedDayOff ? ' 휴무' : ''}`}
                aria-pressed={Boolean(isSelected || isActionSelected)}
                className={`select-none ${cellLayoutClass} ${cellBackgroundClass} ${cellOpacityClass}`}
            >
                {/* 같은 주 표시용 연한 초록색 배경 (교환 2단계일 때) */}
                {inSameWeek && !isMyOffDate && !isTargetDate && (
                    <div className="absolute inset-0 bg-green-100 dark:bg-green-900 opacity-20 pointer-events-none" />
                )}

                <div className={dateHeaderClass}>
                    <span className={dateTextClass}>{dayIterator.getDate()}</span>
                    {inPeriod && requestDotClass && (
                        <span
                            className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${requestDotClass}`}
                            title={requestDotLabel}
                            aria-label={requestDotLabel}
                        />
                    )}
                </div>

                <div className={dayInfoClass}>
                    {inPeriod && isDisplayedDayOff && (
                        <span className="whitespace-nowrap text-[clamp(7px,2.35vw,10px)] font-bold leading-tight text-slate-500 dark:text-slate-400">
                            ○ 휴무
                        </span>
                    )}

                    {teamId && inPeriod && dayStatus !== 'off' && (
                        dayStatus === 'backup' ? (
                            <>
                                <span className="text-[9px] font-bold px-1.5 py-[2px] bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300 rounded-full mt-0.5">
                                    백업
                                </span>
                                <span className={`text-[10px] font-bold truncate w-full text-center ${isDarkMode ? 'text-gray-300' : 'text-gray-800'}`}>
                                    {dayDescription}
                                </span>
                            </>
                        ) : (dayStatus === 'work' || dayStatus === 'legacy') ? (
                            <>
                                <span className="text-[9px] font-bold px-1.5 py-[2px] bg-[#E5E7FF] text-[#4F46E5] dark:bg-indigo-900/50 dark:text-indigo-300 rounded-full mt-0.5">
                                    {shiftType}
                                </span>
                                <span className={`text-[10px] font-bold truncate w-full text-center ${isDarkMode ? 'text-gray-300' : 'text-gray-800'}`}>
                                    {dayDescription}
                                </span>
                            </>
                        ) : dayStatus === 'pending' || dayStatus === 'unpublished' ? (
                            <span className={`text-[9px] font-bold mt-2 ${isDarkMode ? 'text-gray-500' : 'text-gray-400'}`}>
                                {dayDescription}
                            </span>
                        ) : null
                    )}

                    {calendarMode === 'money' ? (
                        <>
                            {inPeriod && volumeTotal > 0 && (
                                <span className="whitespace-nowrap text-[clamp(7px,2.25vw,10px)] font-bold leading-tight text-slate-600 dark:text-slate-300">
                                    {volumeTotal.toLocaleString()}건
                                </span>
                            )}
                            {inPeriod && Number(homeDayInfo?.revenue) > 0 && (
                                <span className="whitespace-nowrap text-rose-500 text-[clamp(7px,2.25vw,10px)] font-semibold leading-tight">
                                    {Number(homeDayInfo.revenue).toLocaleString()}원
                                </span>
                            )}
                            {inPeriod && Number(homeDayInfo?.expenses) > 0 && (
                                <span className="whitespace-nowrap text-blue-500 text-[clamp(7px,2.25vw,10px)] font-medium leading-tight">
                                    {Number(homeDayInfo.expenses).toLocaleString()}원
                                </span>
                            )}
                        </>
                    ) : (
                        <div className={useCurrentHomeDesign
                            ? 'flex w-full flex-col items-center gap-y-0'
                            : 'grid w-full grid-cols-2 gap-x-0.5 gap-y-0'
                        }>
                            {inPeriod && (Array.isArray(dailyVolumeGroups) ? dailyVolumeGroups : []).map((group) => {
                                const itemKeys = Array.isArray(group.itemKeys) ? group.itemKeys : [];
                                const amount = getVolumeCalendarGroupCount(homeDayInfo?.volumeBreakdown, group);
                                if (amount <= 0) return null;
                                const label = String(group.name || itemKeys[0] || '물량');
                                const shortLabel = String(group.shortLabel || label.slice(0, 1));
                                return (
                                    <span
                                        key={group.id || itemKeys.join('-')}
                                        className={`min-w-0 whitespace-nowrap text-[clamp(6px,1.9vw,9px)] font-semibold leading-tight ${averageVolumeColorClass}`}
                                        title={label + ' ' + amount + '건'}
                                    >{homeCalendarDesign === 'classic' ? shortLabel : label} {amount}</span>
                                );
                            })}
                        </div>
                    )}
                </div>
            </button>
        );

        dayIterator.setDate(dayIterator.getDate() + 1); // 다음 날로 이동
    }

    return (
        <div className="flex flex-col h-full pb-4">
            {pendingScheduleChangeNotices.length > 0 && (
                <section
                    className={`mx-3 mb-2 rounded-xl border p-3 shadow-sm ${isDarkMode ? 'border-amber-800 bg-amber-950/50 text-amber-100' : 'border-amber-200 bg-amber-50 text-amber-950'}`}
                    role="status"
                    aria-live="polite"
                >
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-black">확정 근무표 변경 안내</h3>
                        <button
                            type="button"
                            onClick={dismissScheduleChangeNotices}
                            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold ${isDarkMode ? 'bg-amber-800 text-amber-50' : 'bg-amber-100 text-amber-900'}`}
                        >
                            확인
                        </button>
                    </div>
                    <div className="mt-2 space-y-2">
                        {pendingScheduleChangeNotices.map((notice) => (
                            <div
                                key={notice.schedule_id + '-' + notice.version}
                                className={`rounded-lg p-2 ${isDarkMode ? 'bg-gray-900/70' : 'bg-white/80'}`}
                            >
                                <p className="text-xs font-bold">{notice.team_label} · {notice.week_start} ~ {notice.week_end}</p>
                                <p className="mt-1 text-xs leading-5">
                                    {notice.change_type === 'reopened'
                                        ? '관리자가 확정 근무표를 다시 열어 수정 중입니다.'
                                        : notice.change_type === 'restored'
                                            ? '관리자가 이전 근무표 버전으로 복구했습니다.'
                                            : '관리자가 확정 근무표를 변경했습니다.'}
                                </p>
                                <p className="mt-1 text-xs leading-5">변경 사유: {notice.change_reason}</p>
                            </div>
                        ))}
                    </div>
                </section>
            )}
            <section className={`mt-0 overflow-hidden rounded-2xl border shadow-sm ${isDarkMode ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'}`}>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-2">
                    <button
                        type="button"
                        onClick={() => onToggleCalendarMode?.(calendarMode === 'money' ? 'volume' : 'money')}
                        className={`inline-flex items-center justify-center justify-self-start rounded-lg border px-2 py-1 text-[12px] font-bold ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'}`}
                    >
                        <span className="inline-flex items-center gap-1">
                            <span className="font-extrabold">{calendarMode === 'money' ? '금액' : '물량'}</span>
                        </span>
                    </button>
                    <div className="flex items-center justify-self-center gap-1">
                        <button type="button" onClick={() => onMonthChange ? onMonthChange(-1) : setCurrentViewDate(new Date(year, month - 1, 1, 12, 0, 0))} className="rounded-md p-0.5" aria-label="이전 달"><ChevronLeft size={19} /></button>
                        <div className="whitespace-nowrap text-base font-black">{currentCalendarDate instanceof Date ? currentCalendarDate.getFullYear() : year}년 {(currentCalendarDate instanceof Date ? currentCalendarDate.getMonth() : month) + 1}월</div>
                        <button type="button" onClick={() => onMonthChange ? onMonthChange(1) : setCurrentViewDate(new Date(year, month + 1, 1, 12, 0, 0))} className="rounded-md p-0.5" aria-label="다음 달"><ChevronRight size={19} /></button>
                    </div>
                    <div className="flex items-center justify-self-end gap-1">
                        <button type="button" onClick={() => onToday ? onToday() : setCurrentViewDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12, 0, 0))} className="whitespace-nowrap rounded-lg border border-amber-300 px-2 py-1 text-[12px] font-bold text-amber-500">오늘</button>
                    </div>
                </div>

                <div className={`grid grid-cols-7 border-y text-center text-[10px] font-black ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-50'}`}>
                    {['일', '월', '화', '수', '목', '금', '토'].map((day, index) => (
                        <div key={day} className={`py-1.5 ${index === 0 ? 'text-rose-500' : index === 6 ? 'text-blue-500' : (isDarkMode ? 'text-slate-400' : 'text-slate-500')}`}>{day}</div>
                    ))}
                </div>

                <div className={homeCalendarDesign === 'classic'
                    ? 'grid grid-cols-7 gap-x-0 gap-y-0'
                    : `grid w-full grid-cols-7 border-l ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`
                }>
                    {days}
                </div>

                <div className={`flex flex-wrap justify-center gap-x-3 gap-y-1 px-1 py-1.5 text-[9px] font-bold ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    <span><span className="text-slate-400">○</span> 휴무</span>
                    {teamId && <span><span className="text-orange-500">●</span> 대기</span>}
                    {teamId && <span><span className="text-blue-500">●</span> 승인</span>}
                    {teamId && <span><span className="text-red-500">●</span> 거절</span>}
                    {calendarMode === 'volume' && (
                        <>
                            <span><span className="text-red-500">●</span> 평균보다 10% 초과</span>
                            <span><span className="text-orange-500">●</span> 평균 ±10%</span>
                            <span><span className="text-blue-500">●</span> 평균보다 10% 이상 적음</span>
                        </>
                    )}
                </div>
            </section>

            {/* ✨ 하단 내비게이션 바 위에 항상 떠 있는 플로팅 컨트롤 패널 */}
            <div
                className="fixed left-0 right-0 px-4 py-2 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm z-[60] shadow-lg border-t border-gray-100 dark:border-gray-800 transition-[bottom] duration-150"
                style={{
                    bottom: keyboardVisible ? `${keyboardOverlap + 8}px` : '64px',
                    maxHeight: keyboardVisible
                        ? `calc(100dvh - ${keyboardOverlap + 16}px)`
                        : undefined,
                    overflowY: keyboardVisible ? 'auto' : 'visible'
                }}
            >
                {teamId ? (
            <div className="flex flex-col space-y-2">
                {extraDayOffDate ? (
                    <div className="mx-4 space-y-2 rounded-xl bg-indigo-50 p-3 shadow-md dark:bg-gray-800">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300">추가휴무를 원하는 근무일</p>
                                <p className="mt-0.5 text-[11px] text-gray-500">{extraDayOffDate}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setExtraDayOffDate(null)}
                                className="shrink-0 text-xs text-gray-500 underline"
                            >
                                날짜 해제
                            </button>
                        </div>
                        <textarea
                            value={extraDayOffNote}
                            onFocus={() => {
                                keyboardBaselineHeightRef.current = window.innerHeight;
                            }}
                            onChange={(event) => setExtraDayOffNote(event.target.value)}
                            rows={2}
                            maxLength={300}
                            placeholder="요청 사유 (선택)"
                            className="w-full resize-none rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-gray-800 outline-none focus:border-indigo-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                        />
                        <button
                            type="button"
                            onClick={handleSubmitExtraDayOff}
                            disabled={!extraDayOffDate || isSubmittingExtraDayOff}
                            className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-gray-300"
                        >
                            {isSubmittingExtraDayOff ? '요청 전송 중...' : '선택한 날짜 추가휴무 요청'}
                        </button>
                        <p className="text-[10px] leading-4 text-gray-500">
                            관리자 승인 전에는 기존 근무표가 유지됩니다.
                        </p>
                    </div>
                ) : (
                    <>
                        {exchangeStep === 0 && !myOffDate && (
                            <div className="rounded-xl bg-gray-50 px-3 py-2 text-center dark:bg-gray-800">
                                <p className="text-xs font-bold text-gray-600 dark:text-gray-300">
                                    휴무일을 누르면 교환, 근무일을 누르면 추가휴무 신청
                                </p>
                            </div>
                        )}

                        {(myOffDate || exchangeStep > 0) && (
                            <>
                                {exchangeStep === 0 && (
                                    <button
                                        onClick={() => setExchangeStep(1)}
                                        disabled={!myOffDate}
                                        className={'w-full rounded-xl py-3 text-sm font-bold shadow-md transition-all ' + (
                                            myOffDate ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                        )}
                                    >
                                        {myOffDate ? myOffDate + ' 휴무 교환하기' : '내 휴무일을 달력에서 선택해주세요'}
                                    </button>
                                )}

                                {exchangeStep === 1 && (
                                    <div className="rounded-xl bg-indigo-50 p-2.5 text-center dark:bg-gray-800">
                                        <p className="mb-1 text-xs font-bold text-indigo-600">어느 날짜로 바꾸시겠어요?</p>
                                        <p className="mb-2 text-[11px] text-gray-500">같은 주(일~토)에서 원하는 날짜에 휴무인 직원이 있어야 교환할 수 있습니다.</p>
                                        <button onClick={() => { setExchangeStep(0); setMyOffDate(null); }} className="text-xs text-gray-400 underline">처음부터 다시하기</button>
                                    </div>
                                )}

                                {exchangeStep === 2 && (
                                    <div className="rounded-xl bg-gray-50 p-3 shadow-inner dark:bg-gray-800">
                                        <div className="mb-2 flex items-center justify-between border-b pb-1.5">
                                            <span className="text-xs font-bold">{targetDate} 휴무자 목록</span>
                                            <button onClick={() => { setExchangeStep(1); setTargetDate(null); }} className="text-xs text-indigo-500">날짜 다시 선택</button>
                                        </div>

                                        {isFetchingMembers ? (
                                            <div className="py-2 text-center text-xs text-gray-500">목록을 불러오는 중...</div>
                                        ) : availableMembers.length === 0 ? (
                                            <div className="py-2 text-center text-xs text-gray-500">해당 날짜에 쉬는 팀원이 없습니다.</div>
                                        ) : (
                                            <div className="max-h-28 space-y-1.5 overflow-y-auto">
                                                {availableMembers.map(member => (
                                                    <div key={member.id} className="flex items-center justify-between rounded bg-white p-1.5 shadow-sm dark:bg-gray-700">
                                                        <span className="text-xs font-bold">{member.name}</span>
                                                        <button
                                                            onClick={() => handleSubmitExchange(member.id)}
                                                            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                                                        >
                                                            교환 신청
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </>
                        )}
                    </>
                )}
            </div>
        ) : (
                    <button 
                        onClick={handleProcessSave} 
                        disabled={!hasChanges}
                        className={`w-full py-3 rounded-lg font-bold text-sm shadow-md transition-all ${hasChanges ? 'bg-indigo-600 text-white' : 'bg-gray-300 text-gray-500'}`}
                    >
                        {toAdd.length > 0 || toRemove.length > 0 ? '변경사항 저장하기' : '변경사항 없음'}
                    </button>
                )}
            </div>
        </div>
    );
}