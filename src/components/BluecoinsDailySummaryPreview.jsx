import React, { useEffect, useMemo, useRef, useState } from 'react';
import Holidays from 'date-holidays';
import {
    ArrowRightLeft,
    BarChart3,
    ChevronLeft,
    ChevronRight,
    Layers,
    ListFilter,
    X
} from 'lucide-react';
import { calculateData } from '../utils/calculator';
import { getAverageRevenueColorClass, getSelectedVolume } from '../utils/volumeAverage';
import { getDailyTopVolumeCalendarGroups, getVolumeCalendarGroupCount } from '../utils/volumeCalendarGroups';
import GoalProgressBar from './GoalProgressBar';
import { useWeather } from '../hooks/useWeather';
import DailyInspectionCard from './dailyInspection/DailyInspectionCard';
import {
    normalizeHomeSummaryLayout,
    resolveVisibleRowCells
} from '../utils/homeSummaryLayout';

const SHOW_HOME_WEEKLY_PERFORMANCE = false; // 홈 주간 실적 임시 숨김
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const getUserCountryCode = () => {
    try {
        const locale = navigator.language || 'ko-KR';
        return locale.split('-')[1] || 'KR';
    } catch (error) {
        return 'KR';
    }
};

const homeHolidayCalendar = new Holidays(getUserCountryCode());

const isPublicHoliday = (dateKey) => {
    if (!dateKey) return false;
    return Boolean(homeHolidayCalendar.isHoliday(parseLocalDate(dateKey)));
};


const VOLUME_METRICS = [
    { key: 'deliveryCount', label: '배송', shortLabel: '배' },
    { key: 'deliveryInterruptionAmount', label: '중단', shortLabel: '중' },
    { key: 'returnCount', label: '반품', shortLabel: '반' },
    { key: 'freshBagCount', label: '프레시백', shortLabel: '프' }
];
const CATEGORY_BAR_CLASSES = [
    'bg-cyan-500',
    'bg-pink-500',
    'bg-amber-500',
    'bg-purple-500',
    'bg-emerald-500',
    'bg-rose-500',
    'bg-orange-500'
];

const toDateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
};

const parseLocalDate = (dateKey) => {
    const parts = String(dateKey || '').split('-').map(Number);
    if (parts.length !== 3 || !parts.every(Number.isFinite)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2]);
};

const formatCompactManWon = (amount) => {
    const value = Number(amount) || 0;
    if (value <= 0) return '-';
    const man = Math.round((value / 10000) * 10) / 10;
    return (Number.isInteger(man) ? String(man) : man.toFixed(1)) + '만';
};

const formatLargeManWon = (amount) => {
    const man = Math.round(((Number(amount) || 0) / 10000) * 10) / 10;
    return man.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '만원';
};

const getDayVolume = (profit, selectedItems) => getSelectedVolume(profit, selectedItems);

const buildChartDays = (startDate, endDate, dailyMap, selectedItems) => {
    const days = [];
    const cursor = parseLocalDate(startDate);
    const end = parseLocalDate(endDate);

    while (cursor <= end && days.length < 10000) {
        const dateKey = toDateKey(cursor);
        const daily = dailyMap[dateKey] || {};
        days.push({
            date: dateKey,
            day: WEEKDAYS[cursor.getDay()],
            dayNumber: cursor.getDate(),
            weekdayIndex: cursor.getDay(),
            income: Number(daily.totalRevenue) || 0,
            expense: Number(daily.totalExpenses) || 0,
            volume: getDayVolume(daily, selectedItems)
        });
        cursor.setDate(cursor.getDate() + 1);
    }

    return days;
};

const getShiftedDateKey = (dateKey, amount) => {
    const date = parseLocalDate(dateKey);
    date.setDate(date.getDate() + amount);
    return toDateKey(date);
};

const BluecoinsDailySummaryPreview = ({
    entries = [],
    monthlyProfit = {},
    previousMonthlyProfit = {},
    selectedMonth,
    monthlyEndDay,
    goal = 0,
    selectedItemsForAverage = ['배송', '반품'],
    itemLabels = {},
    isDarkMode,
    dailyInspectionScheduleStatus = 'pending',
    dailyInspectionComplete = false,
    onOpenDailyInspection,
    currentCalendarDate,
    calendarDays = [],
    calendarMode = 'money',
    onToggleCalendarMode,
    onMonthChange,
    onToday,
    onCalendarDateSelect,
    onRequestEditDate,
    onEditEntry,
    onDeleteEntry,
    onOpenDayOff,
    onSelectedDateChange,
    resetToTodayKey = 0,
    homeCalendarDesign = 'current',
    homeCalendarVolumeGroups = [],
    homeCalendarVolumeDisplayMode = 'dailyTop4',
    homeSummaryLayout = null,
    incomeConfig = [],
    showEstimatedSalary = false,
    onCloseEstimatedSalary,
    onBlankAreaClick
}) => {
    const dark = Boolean(isDarkMode);
    const { weatherData, locationName } = useWeather();
    const weatherLocation = locationName && !['위치 찾는 중...', '위치 확인 불가'].includes(locationName)
        ? locationName
        : '날씨';
    const weatherTemperature = weatherData?.temp !== undefined && weatherData?.temp !== null && weatherData?.temp !== '-'
        ? String(weatherData.temp) + '°C'
        : '확인 중';
    const [activeReportTab, setActiveReportTab] = useState('categories');
    const [isDayMode, setIsDayMode] = useState(true);
    const [isReportVisible, setIsReportVisible] = useState(false);
    const [expandedTransactionKey, setExpandedTransactionKey] = useState(null);
    const chartScrollRef = useRef(null);
    const calendarSwipeStartRef = useRef(null);
    const reportSectionRef = useRef(null);
    const chartAlignmentRequestRef = useRef(null);
    const chartInitialAlignmentRef = useRef(true);
    const [chartVisibleStartIndex, setChartVisibleStartIndex] = useState(0);
    const [chartAlignmentVersion, setChartAlignmentVersion] = useState(0);
    // 주간 차트의 기본 날짜는 마지막 배송 기록일이 아니라 기기 기준 오늘입니다.
    const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));
    const selectedDateLabel = useMemo(() => {
        const [year, month, day] = String(selectedDate || '').split('-').map(Number);
        if (!year || !month || !day) return selectedDate || '';
        const date = new Date(year, month - 1, day);
        const weekday = ['일', '월', '화', '수', '목', '금', '토'][date.getDay()];
        return `${month}월 ${day}일 (${weekday})`;
    }, [selectedDate]);

    useEffect(() => {
        onSelectedDateChange?.(selectedDate);
    }, [selectedDate, onSelectedDateChange]);

    useEffect(() => {
        setExpandedTransactionKey(null);
    }, [selectedDate, isDayMode]);

    const dailyMap = useMemo(() => {
        const grouped = {};
        (Array.isArray(entries) ? entries : []).forEach((entry) => {
            if (!entry?.date) return;
            if (!grouped[entry.date]) grouped[entry.date] = [];
            grouped[entry.date].push(entry);
        });
        return Object.keys(grouped).reduce((result, dateKey) => {
            result[dateKey] = calculateData(grouped[dateKey], itemLabels);
            return result;
        }, {});
    }, [entries, itemLabels]);

    const chartDateBounds = useMemo(() => {
        const validDates = [
            ...(Array.isArray(entries) ? entries.map((entry) => entry?.date) : []),
            ...(Array.isArray(calendarDays) ? calendarDays.map((day) => day?.date) : [])
        ]
            .filter((date) => typeof date === 'string' && date.length === 10 && date[4] === '-' && date[7] === '-')
            .sort();

        const firstDate = validDates[0] || selectedDate;
        const lastDate = validDates[validDates.length - 1] || selectedDate;
        return {
            start: getShiftedDateKey(firstDate, -30),
            end: getShiftedDateKey(lastDate, 30)
        };
    }, [entries, calendarDays, selectedDate]);

    const chartDays = useMemo(
        () => buildChartDays(chartDateBounds.start, chartDateBounds.end, dailyMap, selectedItemsForAverage),
        [chartDateBounds.start, chartDateBounds.end, dailyMap, selectedItemsForAverage]
    );

    const currentVolume = getSelectedVolume(monthlyProfit, selectedItemsForAverage);
    const previousVolume = getSelectedVolume(previousMonthlyProfit, selectedItemsForAverage);
    const currentRevenue = Number(monthlyProfit?.totalRevenue) || 0;
    const workingDays = Number(monthlyProfit?.totalWorkingDays) || 0;
    const dailyAverageIncome = workingDays > 0 ? Math.round(currentRevenue / workingDays) : 0;
    const averageDailyVolumeExact = workingDays > 0 ? currentVolume / workingDays : 0;
    const averageDailyRevenueExact = useMemo(() => {
        const periodDays = (Array.isArray(calendarDays) ? calendarDays : [])
            .filter((day) => day?.isCurrentMonth && day?.date);
        const dailyRevenues = periodDays.map((day) => (
            Number(dailyMap[day.date]?.totalRevenue) || 0
        ));
        const revenueTotal = dailyRevenues.reduce((total, revenue) => total + revenue, 0);
        const revenueWorkingDays = dailyRevenues.filter((revenue) => revenue > 0).length;
        return revenueWorkingDays > 0 ? revenueTotal / revenueWorkingDays : 0;
    }, [calendarDays, dailyMap]);
    const dailyAverageVolume = Math.round(averageDailyVolumeExact);
    const todayDateKey = toDateKey(new Date());
    const todayHasRevenue = (Number(dailyMap[todayDateKey]?.totalRevenue) || 0) > 0;

    const salaryPeriodEndDate = useMemo(() => {
        if (!selectedMonth || !monthlyEndDay) return null;
        const [year, month] = selectedMonth.split('-').map(Number);
        if (!year || !month) return null;
        return new Date(year, month - 1, monthlyEndDay);
    }, [selectedMonth, monthlyEndDay]);

    const salaryRemainingCalendarDays = useMemo(() => {
        if (!salaryPeriodEndDate) return 0;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diffDays = Math.floor((salaryPeriodEndDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        const inclusiveRemainingDays = Math.max(0, diffDays + 1);
        // 오늘 매출이 이미 누적 매출·일평균에 반영되었다면 오늘을 다시 예상 근무일로 세지 않습니다.
        return Math.max(0, inclusiveRemainingDays - (todayHasRevenue ? 1 : 0));
    }, [salaryPeriodEndDate, todayHasRevenue]);

    const salaryFutureHolidays = useMemo(() => {
        if (!Array.isArray(entries) || !salaryPeriodEndDate) return 0;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const holidayDates = new Set();

        entries.forEach((entry) => {
            if (!entry || !entry.date || typeof entry.date !== 'string') return;
            const parts = entry.date.split('-');
            if (parts.length !== 3) return;

            const [year, month, day] = parts.map(Number);
            const entryDate = new Date(year, month - 1, day);
            const isStillRemaining = todayHasRevenue ? entryDate > today : entryDate >= today;
            if (!isStillRemaining || entryDate > salaryPeriodEndDate) return;

            const hasHolidayMemo = typeof entry.memo === 'string' && entry.memo.includes('휴무');
            const isDayOffType = entry.isDayOff === true;
            const hasDayOffCustomItem = Array.isArray(entry.customItems) &&
                entry.customItems.some((item) => item?.key === 'dayOff' || item?.key === '휴무');
            if (hasHolidayMemo || isDayOffType || hasDayOffCustomItem) {
                holidayDates.add(entry.date);
            }
        });

        return holidayDates.size;
    }, [entries, salaryPeriodEndDate, todayHasRevenue]);

    const salaryRemainingWorkDays = Math.max(0, salaryRemainingCalendarDays - salaryFutureHolidays);
    const estimatedSalary = currentRevenue + (dailyAverageIncome * salaryRemainingWorkDays);
    
    const holidayCount = calendarDays.filter((day) => day?.isCurrentMonth && day?.isDayOff).length;
    const totalOffDays = holidayCount;
    const previousIncome = Number(previousMonthlyProfit?.totalRevenue) || 0;
    const incomeDiff = currentRevenue - previousIncome;
    const previousWorkingDays = Number(previousMonthlyProfit?.totalWorkingDays) || 0;
    const previousAverageVolume = previousWorkingDays > 0
        ? Math.round(previousVolume / previousWorkingDays)
        : 0;
    const averageIncomeDiff = dailyAverageIncome - (previousWorkingDays > 0
        ? Math.round(previousIncome / previousWorkingDays)
        : 0);
    const averageVolumeDiff = dailyAverageVolume - previousAverageVolume;
    const totalVolumeDiff = currentVolume - previousVolume;
    const normalizedHomeSummaryLayout = useMemo(
        () => normalizeHomeSummaryLayout(homeSummaryLayout),
        [homeSummaryLayout]
    );

    const currentPeriodDates = useMemo(() => {
        return new Set(calendarDays.filter((day) => day?.isCurrentMonth && day?.date).map((day) => day.date));
    }, [calendarDays]);

    const reportEntries = useMemo(() => {
        if (isDayMode) return entries.filter((entry) => entry?.date === selectedDate);
        if (currentPeriodDates.size > 0) {
            return entries.filter((entry) => currentPeriodDates.has(entry?.date));
        }
        return entries.filter((entry) => String(entry?.date || '').startsWith(String(selectedMonth || '')));
    }, [entries, isDayMode, selectedDate, currentPeriodDates, selectedMonth]);

    const reportData = useMemo(
        () => calculateData(reportEntries, itemLabels),
        [reportEntries, itemLabels]
    );

    const categoryRows = useMemo(() => {
        const rows = [];
        Object.entries(reportData.revenueDetails || {}).forEach(([name, value]) => {
            rows.push({ name, type: 'income', amount: Number(value?.amount) || 0, count: Number(value?.count) || 0 });
        });
        Object.entries(reportData.expenseDetails || {}).forEach(([name, value]) => {
            rows.push({ name, type: 'expense', amount: Number(value?.amount) || 0, count: Number(value?.count) || 0 });
        });
        return rows.sort((a, b) => b.amount - a.amount);
    }, [reportData]);

    const unitPriceRows = reportData.unitPriceAnalysis || [];

    const transactionRows = useMemo(() => {
        const groupedByRound = new Map();
        const transactionVolumeMetrics = VOLUME_METRICS;

        reportEntries.forEach((entry) => {
            const data = calculateData([entry], itemLabels);
            const isExpenseEntry = entry?.type === 'expense' ||
                ((Number(data.totalExpenses) || 0) > 0 && (Number(data.totalRevenue) || 0) <= 0);
            const round = Number(entry?.round) || 0;
            const key = isExpenseEntry ? 'expense' : (round > 0 ? 'round-' + round : 'other');

            if (!groupedByRound.has(key)) {
                groupedByRound.set(key, {
                    key,
                    rowType: isExpenseEntry ? 'expense' : 'round',
                    round,
                    recordCount: 0,
                    records: [],
                    dates: new Set(),
                    income: 0,
                    expense: 0,
                    volumeBreakdown: transactionVolumeMetrics.reduce((result, metric) => {
                        result[metric.key] = 0;
                        return result;
                    }, {})
                });
            }

            const row = groupedByRound.get(key);
            row.recordCount += 1;
            row.records.push({ entry, data });
            if (entry?.date) row.dates.add(entry.date);
            row.income += Number(data.totalRevenue) || 0;
            row.expense += Number(data.totalExpenses) || 0;

            if (!isExpenseEntry) transactionVolumeMetrics.forEach((metric) => {
                const customItemLabels = Array.isArray(entry?.customItems)
                    ? entry.customItems
                        .filter((item) => (
                            item?.key === metric.key ||
                            (metric.key === 'freshBagCount' && String(item?.key || '').startsWith('freshBagCount'))
                        ))
                        .map((item) => itemLabels[item.key] || item.name || item.key)
                    : [];
                const labelCandidates = new Set([
                    itemLabels[metric.key],
                    metric.label,
                    metric.key,
                    ...customItemLabels
                ].filter(Boolean));
                const count = Object.entries(data.revenueDetails || {}).reduce(
                    (total, [name, value]) => (
                        labelCandidates.has(name) ? total + (Number(value?.count) || 0) : total
                    ),
                    0
                );
                row.volumeBreakdown[metric.key] += count;
            });
        });

        return Array.from(groupedByRound.values())
            .map((row) => ({
                ...row,
                dateCount: row.dates.size,
                volume: Object.values(row.volumeBreakdown).reduce((total, count) => total + count, 0)
            }))
            .sort((a, b) => {
                if (a.rowType === 'expense') return 1;
                if (b.rowType === 'expense') return -1;
                if (a.round === 0) return 1;
                if (b.round === 0) return -1;
                return a.round - b.round;
            });
    }, [reportEntries, itemLabels]);

    const transactionTotal = useMemo(() => transactionRows.reduce((total, row) => {
        total.deliveryCount += Number(row.volumeBreakdown?.deliveryCount) || 0;
        total.deliveryInterruptionAmount += Number(row.volumeBreakdown?.deliveryInterruptionAmount) || 0;
        total.returnCount += Number(row.volumeBreakdown?.returnCount) || 0;
        total.freshBagCount += Number(row.volumeBreakdown?.freshBagCount) || 0;
        total.income += Number(row.income) || 0;
        return total;
    }, {
        deliveryCount: 0,
        deliveryInterruptionAmount: 0,
        returnCount: 0,
        freshBagCount: 0,
        income: 0
    }), [transactionRows]);


    const panelClass = dark
        ? 'bg-slate-900 border-slate-800 text-slate-100'
        : 'bg-white border-slate-200 text-slate-900';
    const mutedClass = dark ? 'text-slate-400' : 'text-slate-500';
    const dividerClass = dark ? 'border-slate-800' : 'border-slate-200';
    const selectedTone = calendarMode === 'money'
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-emerald-600 dark:text-emerald-400';

    const selectDateAndAlignChart = (dateKey, behavior = 'auto') => {
        chartAlignmentRequestRef.current = { dateKey, behavior };
        setSelectedDate(dateKey);
        setChartAlignmentVersion((version) => version + 1);
    };

    // 집계 월 이동과 별개로 실제 선택 날짜와 주간 차트도 오늘로 맞춥니다.
    const handleTodayButtonClick = () => {
        const todayKey = toDateKey(new Date());
        onToday?.();
        selectDateAndAlignChart(todayKey);
    };

    // 날짜를 짧게 누르면 선택 및 입력/채번 버튼 표시를 토글하고,
    // 길게 누르면 수정 확인 팝업을 요청합니다.
    const dateLongPressTimerRef = useRef(null);
    const dateLongPressStartRef = useRef(null);
    const suppressDateClickRef = useRef(false);
    const suppressDateClickResetRef = useRef(null);

    const clearDateLongPress = () => {
        if (dateLongPressTimerRef.current) {
            clearTimeout(dateLongPressTimerRef.current);
            dateLongPressTimerRef.current = null;
        }
        dateLongPressStartRef.current = null;
    };

    const handleDatePointerDown = (dateKey, event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        clearDateLongPress();
        if (suppressDateClickResetRef.current) {
            clearTimeout(suppressDateClickResetRef.current);
            suppressDateClickResetRef.current = null;
        }
        suppressDateClickRef.current = false;
        dateLongPressStartRef.current = {
            dateKey,
            x: event.clientX,
            y: event.clientY
        };
        dateLongPressTimerRef.current = setTimeout(() => {
            dateLongPressTimerRef.current = null;
            dateLongPressStartRef.current = null;
            suppressDateClickRef.current = true;
            onRequestEditDate?.(dateKey);
            suppressDateClickResetRef.current = setTimeout(() => {
                suppressDateClickRef.current = false;
                suppressDateClickResetRef.current = null;
            }, 1200);
        }, 550);
    };

    const handleDatePointerMove = (event) => {
        const start = dateLongPressStartRef.current;
        if (!start) return;
        if (Math.abs(event.clientX - start.x) > 12 || Math.abs(event.clientY - start.y) > 12) {
            clearDateLongPress();
        }
    };

    const handleDatePointerEnd = () => {
        clearDateLongPress();
    };

    const handleDateClick = (dateKey) => {
        if (suppressDateClickRef.current) {
            suppressDateClickRef.current = false;
            if (suppressDateClickResetRef.current) {
                clearTimeout(suppressDateClickResetRef.current);
                suppressDateClickResetRef.current = null;
            }
            return;
        }

        const isSameDate = dateKey === selectedDate;
        selectDateAndAlignChart(dateKey);
        setIsReportVisible((visible) => (isSameDate ? !visible : true));
        onCalendarDateSelect?.(dateKey, isSameDate);
    };

    const moveReportDate = (amount) => {
        const nextDate = getShiftedDateKey(selectedDate, amount);
        selectDateAndAlignChart(nextDate);
    };

    useEffect(() => () => {
        if (dateLongPressTimerRef.current) clearTimeout(dateLongPressTimerRef.current);
        if (suppressDateClickResetRef.current) clearTimeout(suppressDateClickResetRef.current);
    }, []);

    // 홈 화면에 새로 진입할 때마다 주간 차트의 마지막 날짜를 오늘로 되돌립니다.
    useEffect(() => {
        const todayKey = toDateKey(new Date());
        chartAlignmentRequestRef.current = { dateKey: todayKey, behavior: 'auto' };
        setSelectedDate(todayKey);
        setIsReportVisible(false);
        setChartAlignmentVersion((version) => version + 1);
    }, [resetToTodayKey]);

    const handleCalendarTouchStart = (event) => {
        const touch = event.touches?.[0];
        if (!touch) return;
        calendarSwipeStartRef.current = {
            x: touch.clientX,
            y: touch.clientY
        };
    };

    const handleCalendarTouchEnd = (event) => {
        const start = calendarSwipeStartRef.current;
        const touch = event.changedTouches?.[0];
        calendarSwipeStartRef.current = null;
        if (!start || !touch) return;

        const deltaX = start.x - touch.clientX;
        const deltaY = start.y - touch.clientY;
        const isHorizontalSwipe =
            Math.abs(deltaX) >= 65 &&
            Math.abs(deltaX) > Math.abs(deltaY) * 1.25;

        if (!isHorizontalSwipe) return;

        // 왼쪽으로 밀면 다음 달, 오른쪽으로 밀면 이전 달로 이동합니다.
        event.preventDefault();
        event.stopPropagation();
        onMonthChange?.(deltaX > 0 ? 1 : -1);
    };

    const handleCalendarTouchCancel = () => {
        calendarSwipeStartRef.current = null;
    };

    const handleChartScroll = (event) => {
        const scrollElement = event.currentTarget;
        const dayWidth = scrollElement.clientWidth / 7;
        if (dayWidth <= 0 || chartDays.length === 0) return;

        const maxStartIndex = Math.max(0, chartDays.length - 7);
        const nextStartIndex = Math.max(
            0,
            Math.min(maxStartIndex, Math.round(scrollElement.scrollLeft / dayWidth))
        );
        const nextSelectedDate = chartDays[Math.min(chartDays.length - 1, nextStartIndex + 6)]?.date;

        setChartVisibleStartIndex((current) => (
            current === nextStartIndex ? current : nextStartIndex
        ));
        if (nextSelectedDate) {
            setSelectedDate((current) => (
                current === nextSelectedDate ? current : nextSelectedDate
            ));
        }
    };

    useEffect(() => {
        const request = chartAlignmentRequestRef.current;
        const targetDate = request?.dateKey || (chartInitialAlignmentRef.current ? selectedDate : null);
        if (!targetDate || !chartScrollRef.current || chartScrollRef.current.clientWidth <= 0) return;

        const firstVisibleDate = getShiftedDateKey(targetDate, -6);
        const startIndex = chartDays.findIndex((day) => day.date === firstVisibleDate);
        if (startIndex < 0) return;

        const dayWidth = chartScrollRef.current.clientWidth / 7;
        const targetScrollLeft = startIndex * dayWidth;
        if (request?.behavior === 'smooth') {
            chartScrollRef.current.scrollTo({
                left: targetScrollLeft,
                behavior: 'smooth'
            });
        } else {
            // 달력에서 날짜를 고르면 중간 날짜를 순서대로 거치지 않고 즉시 해당 주간으로 이동합니다.
            chartScrollRef.current.scrollLeft = targetScrollLeft;
        }
        setChartVisibleStartIndex(startIndex);
        chartAlignmentRequestRef.current = null;
        chartInitialAlignmentRef.current = false;
    }, [selectedDate, chartDays, chartAlignmentVersion]);

    const renderRecentChart = (days) => {
        const visibleDays = days.slice(chartVisibleStartIndex, chartVisibleStartIndex + 7);
        const maxValue = Math.max(
            1,
            ...visibleDays.map((day) => calendarMode === 'money' ? day.income : day.volume)
        );

        return (
            <div
                className="flex w-full items-end"
                style={{ width: (days.length / 7) * 100 + '%' }}
            >
                {days.map((day) => {
                    const value = calendarMode === 'money' ? day.income : day.volume;
                    const barHeight = value > 0 ? Math.max(7, Math.round((value / maxValue) * 58)) : 4;
                    const label = calendarMode === 'money'
                        ? formatCompactManWon(day.income)
                        : (day.volume > 0 ? day.volume.toLocaleString() + '건' : '-');
                    const isSelected = day.date === selectedDate;
                    return (
                        <button
                            key={day.date}
                            data-chart-date={day.date}
                            type="button"
                            onPointerDown={(event) => handleDatePointerDown(day.date, event)}
                            onPointerMove={handleDatePointerMove}
                            onPointerUp={handleDatePointerEnd}
                            onPointerLeave={handleDatePointerEnd}
                            onPointerCancel={handleDatePointerEnd}
                            onContextMenu={(event) => event.preventDefault()}
                            onClick={() => handleDateClick(day.date)}
                            className={'select-none flex min-w-0 flex-col items-center rounded-xl px-0.5 py-1 ' + (
                                isSelected
                                    ? (calendarMode === 'money' ? 'bg-blue-500/10 ring-1 ring-blue-500/70' : 'bg-emerald-500/10 ring-1 ring-emerald-500/70')
                                    : (dark ? 'hover:bg-slate-700/50' : 'hover:bg-slate-200/60')
                            )}
                            style={{ flex: '0 0 ' + (100 / days.length) + '%' }}
                        >
                            <div className="flex h-[76px] w-full flex-col items-center justify-end">
                                <span className={'mb-1 whitespace-nowrap text-[9px] font-black leading-none ' + (isSelected ? selectedTone : mutedClass)}>{label}</span>
                                <div
                                    style={{ height: barHeight + 'px' }}
                                    className={'w-5 rounded-t-lg ' + (
                                        value <= 0
                                            ? (dark ? 'bg-slate-700' : 'bg-slate-200')
                                            : calendarMode === 'money'
                                                ? 'bg-blue-500/80'
                                                : 'bg-emerald-500/80'
                                    )}
                                />
                            </div>
                            <span className={'mt-1 text-[11px] font-black ' + (
                                isSelected ? selectedTone : day.weekdayIndex === 0 ? 'text-rose-500' : day.weekdayIndex === 6 ? 'text-blue-500' : ''
                            )}>{day.day}</span>
                            <span className={'text-[9px] font-bold ' + mutedClass}>{day.dayNumber}일</span>
                        </button>
                    );
                })}
            </div>
        );
    };

    const reportTitle = isDayMode
        ? selectedDate + ' 하루 요약'
        : (selectedMonth || '') + ' 장부 기간 전체 요약';

    const renderComparisonDiff = (diff, formatDiffValue) => {
        if (previousWorkingDays <= 0) {
            return <p className={'mt-1 whitespace-nowrap text-[clamp(10px,2.8vw,13px)] font-bold ' + mutedClass}>전월 비교 없음</p>;
        }
        const tone = diff > 0 ? 'text-emerald-500' : diff < 0 ? 'text-rose-500' : mutedClass;
        const prefix = diff > 0 ? '▲ ' : diff < 0 ? '▼ ' : '－ ';
        return (
            <p className={'mt-1 whitespace-nowrap text-[clamp(10px,2.8vw,13px)] font-bold ' + tone}>
                {prefix + formatDiffValue(Math.abs(diff)) + ' 전월 대비'}
            </p>
        );
    };

    const renderSummaryWidgetCell = (widgetId, colCount, slotKey) => {
        const isWide = colCount <= 2;

        if (!widgetId) {
            return (
                <div
                    key={slotKey}
                    aria-hidden="true"
                    className={'min-w-0 ' + (isWide ? 'px-3 py-2' : 'px-1 py-2')}
                />
            );
        }

        if (widgetId === 'inspection') {
            return (
                <div key={slotKey} className="min-w-0">
                    <DailyInspectionCard
                        isDarkMode={dark}
                        scheduleStatus={dailyInspectionScheduleStatus}
                        isComplete={dailyInspectionComplete}
                        isWide={isWide}
                        onClick={onOpenDailyInspection}
                    />
                </div>
            );
        }

        const cellPadding = isWide
            ? 'flex min-h-[64px] min-w-0 flex-col justify-center px-3 py-2 text-center'
            : 'flex min-h-[64px] min-w-0 flex-col justify-center px-1 py-2 text-center';
        const labelClass = colCount === 1
            ? ('whitespace-nowrap text-base font-bold ' + mutedClass)
            : colCount === 2
                ? ('whitespace-nowrap text-sm font-bold ' + mutedClass)
                : colCount === 3
                    ? ('whitespace-nowrap text-xs font-bold ' + mutedClass)
                    : ('whitespace-nowrap text-xs font-semibold ' + mutedClass);

        // 칸 수(1~4칸)와 값 길이에 맞춰 빈 공간이 넓을수록 숫자 크기를 시원하게 키웁니다.
        const getValueSizeClass = (text) => {
            const len = String(text || '').length;
            if (colCount === 1) {
                return 'mt-1.5 whitespace-nowrap text-[clamp(2rem,9.5vw,2.75rem)] font-black leading-none tracking-tight tabular-nums';
            }
            if (colCount === 2) {
                return len >= 9
                    ? 'mt-1 whitespace-nowrap text-[clamp(1.55rem,7vw,2.1rem)] font-black leading-none tracking-tight tabular-nums'
                    : 'mt-1 whitespace-nowrap text-[clamp(1.65rem,7.6vw,2.25rem)] font-black leading-none tracking-tight tabular-nums';
            }
            if (colCount === 3) {
                if (len >= 9) {
                    return 'mt-0.5 whitespace-nowrap text-[clamp(1.15rem,5.2vw,1.35rem)] font-black leading-7 tracking-tight tabular-nums';
                }
                if (len >= 7) {
                    return 'mt-0.5 whitespace-nowrap text-xl font-black leading-7 tracking-tight tabular-nums';
                }
                return 'mt-0.5 whitespace-nowrap text-xl font-black leading-7 tabular-nums';
            }
            if (len >= 9) {
                return 'mt-0.5 whitespace-nowrap text-[clamp(1.02rem,4.6vw,1.125rem)] font-black leading-7 tracking-tight tabular-nums';
            }
            return 'mt-0.5 whitespace-nowrap text-lg font-black leading-7 tabular-nums';
        };

        // 금액 단위('만원'·'원')만 살짝 줄여 긴 금액도 크게 들어가게 하고, '일'·'건'은 원래 크기를 유지합니다.
        const renderMetricValue = (text) => {
            const match = String(text || '').match(/^(.*?)(만원|원)$/);
            if (!match || !match[1]) return text;
            const [, numPart, unitPart] = match;
            return (
                <>
                    {numPart}
                    <span className="ml-0.5 text-[0.72em] font-bold">{unitPart}</span>
                </>
            );
        };

        if (widgetId === 'workingDays') {
            const valueText = `${workingDays}일`;
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>출근일</div>
                    <div className={getValueSizeClass(valueText)}>{renderMetricValue(valueText)}</div>
                </div>
            );
        }

        if (widgetId === 'dayOff') {
            const valueText = `${totalOffDays}일`;
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>휴무일</div>
                    <div className={getValueSizeClass(valueText) + ' text-rose-500'}>{renderMetricValue(valueText)}</div>
                </div>
            );
        }

        if (widgetId === 'remainingWork') {
            const valueText = `${salaryRemainingWorkDays}일`;
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>남은 출근일</div>
                    <div className={getValueSizeClass(valueText) + ' text-purple-500'}>{renderMetricValue(valueText)}</div>
                </div>
            );
        }

        if (widgetId === 'estimatedSalary') {
            const valueText = formatLargeManWon(estimatedSalary);
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>예상월급</div>
                    <div className={getValueSizeClass(valueText) + ' text-blue-600 dark:text-blue-400'}>
                        {renderMetricValue(valueText)}
                    </div>
                </div>
            );
        }

        if (widgetId === 'dailyAvgIncome') {
            const valueText = formatLargeManWon(dailyAverageIncome);
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>일 평균</div>
                    <div className={getValueSizeClass(valueText)}>{renderMetricValue(valueText)}</div>
                    {isWide && renderComparisonDiff(averageIncomeDiff, formatLargeManWon)}
                </div>
            );
        }

        if (widgetId === 'avgVolume') {
            const valueText = `${dailyAverageVolume.toLocaleString('ko-KR')}건`;
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>평균 물량</div>
                    <div className={getValueSizeClass(valueText)}>{renderMetricValue(valueText)}</div>
                    {isWide && renderComparisonDiff(averageVolumeDiff, (val) => val.toLocaleString('ko-KR') + '건')}
                </div>
            );
        }

        if (widgetId === 'totalVolume') {
            const valueText = `${currentVolume.toLocaleString('ko-KR')}건`;
            return (
                <div key={slotKey} className={cellPadding}>
                    <div className={labelClass}>총 물량</div>
                    <div className={getValueSizeClass(valueText)}>{renderMetricValue(valueText)}</div>
                    {isWide && renderComparisonDiff(totalVolumeDiff, (val) => val.toLocaleString('ko-KR') + '건')}
                </div>
            );
        }

        return null;
    };

    const renderSummaryRowSection = (rowKey) => {
        const rowConfig = normalizedHomeSummaryLayout[rowKey];
        const cells = resolveVisibleRowCells(rowConfig);
        if (cells.length === 0) return null;

        return (
            <section
                data-testid={`home-summary-${rowKey}`}
                className={'overflow-hidden rounded-2xl border shadow-sm ' + panelClass}
            >
                <div
                    className={'grid divide-x ' + dividerClass}
                    style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
                >
                    {cells.map((widgetId, idx) => renderSummaryWidgetCell(widgetId, cells.length, `${rowKey}-${widgetId || 'empty'}-${idx}`))}
                </div>
            </section>
        );
    };

    const renderPullDownPanel = () => {
        const pullDownConfig = normalizedHomeSummaryLayout.pullDownPanel;
        if (!showEstimatedSalary || !pullDownConfig?.enabled) return null;

        const hourlyForecast = Array.isArray(weatherData?.hourlyForecast) ? weatherData.hourlyForecast : [];
        const hourlySummary = weatherData?.hourlySummary || {
            text: weatherData?.willRainLater ? '오늘 비·눈 예보가 있습니다' : '시간별 날씨를 불러오는 중입니다',
            hasPrecipitation: Boolean(weatherData?.willRainLater)
        };

        return (
            <section
                aria-label="시간별 날씨 패널"
                className={'flex w-full flex-col gap-2.5 rounded-2xl border px-3.5 py-3 shadow-sm ' + panelClass}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span className={'truncate text-xs font-extrabold ' + mutedClass}>{weatherLocation}</span>
                        <span className="shrink-0 text-xs font-black tabular-nums">
                            {weatherData?.icon || '🌤️'} 현재 {weatherTemperature}
                        </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                                hourlySummary.hasPrecipitation
                                    ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            }`}
                        >
                            {hourlySummary.text}
                        </span>
                        <button
                            type="button"
                            aria-label="시간별 날씨 패널 닫기"
                            onClick={onCloseEstimatedSalary}
                            className={`rounded-full p-1 transition-colors ${
                                dark ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                            }`}
                        >
                            <X size={14} />
                        </button>
                    </div>
                </div>

                {hourlyForecast.length > 0 ? (
                    <div
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        className="flex gap-1.5 overflow-x-auto pb-0.5"
                    >
                        {hourlyForecast.map((slot) => (
                            <div
                                key={slot.key}
                                className={`flex min-w-[68px] shrink-0 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-center ${
                                    slot.isWet
                                        ? (dark ? 'border-blue-500/40 bg-blue-500/15' : 'border-blue-300 bg-blue-50/90')
                                        : (dark ? 'border-slate-700/80 bg-slate-900/50' : 'border-slate-200 bg-slate-50/70')
                                }`}
                            >
                                <span className={'whitespace-nowrap text-[11px] font-bold ' + mutedClass}>
                                    {slot.timeLabel}
                                </span>
                                <span className="text-lg leading-none">{slot.icon}</span>
                                <span className="text-xs font-black tabular-nums">{slot.temp}</span>
                                <span
                                    className={`whitespace-nowrap text-[10.5px] font-extrabold tabular-nums ${
                                        slot.isWet ? 'text-blue-600 dark:text-blue-400' : mutedClass
                                    }`}
                                >
                                    {slot.pop}%{slot.amount ? `·${slot.amount}` : ''}
                                </span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className={'text-xs font-medium ' + mutedClass}>
                        위치 확인 후 시간별 비·눈 예보가 표시됩니다.
                    </p>
                )}
            </section>
        );
    };

    return (
        <>
            <div
                className="flex w-full flex-col gap-1 px-2 pb-4"
                onClick={(event) => {
                    // 버튼·입력 컨트롤이 아닌 빈 공간 탭은 이 화면에서 직접 처리합니다.
                    if (event.target?.closest?.('button, input')) return;
                    if (onBlankAreaClick) {
                        onBlankAreaClick();
                        event.stopPropagation();
                    }
                }}
            >
            {renderSummaryRowSection('topRow')}

            {renderPullDownPanel()}
            <section className={'overflow-hidden rounded-2xl border px-3 pt-3 pb-1.5 shadow-sm ' + panelClass}>
                <div className="flex min-w-0 items-center justify-between gap-1.5">
                    <h2 className={'shrink-0 whitespace-nowrap text-[clamp(12px,3.5vw,15px)] font-black ' + mutedClass}>이번 달 총 금액</h2>
                    <div className="flex min-w-0 items-center justify-end gap-1.5">
                        {previousWorkingDays > 0 ? (
                            <span className={'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0 text-[clamp(12px,3.2vw,14px)] font-black tabular-nums ' + (
                                incomeDiff > 0
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : incomeDiff < 0
                                        ? 'bg-rose-500/15 text-rose-500'
                                        : (dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600')
                            )}>
                                {incomeDiff > 0 ? '▲' : incomeDiff < 0 ? '▼' : '－'}
                                {formatLargeManWon(Math.abs(incomeDiff))}
                            </span>
                        ) : (
                            <span className={'shrink-0 text-[8px] font-semibold ' + mutedClass}>전월 비교 없음</span>
                        )}
                        <span className={'inline-flex min-w-0 shrink items-center justify-end gap-1 whitespace-nowrap py-0 text-[clamp(12px,3.2vw,14px)] font-semibold leading-none ' + mutedClass}>
                            <span className="max-w-[54px] truncate">{weatherLocation}</span>
                            <span>{weatherData?.icon || '🌤️'}</span>
                            <strong className="text-[clamp(12px,3.2vw,14px)] font-black leading-none tabular-nums">{weatherTemperature}</strong>
                        </span>
                    </div>
                </div>
                <div className="mt-2 min-w-0">
                    <div className="whitespace-nowrap text-[clamp(2rem,11.5vw,3.6rem)] font-black leading-none tracking-tight tabular-nums">
                        {formatLargeManWon(currentRevenue)}
                    </div>
                </div>
                <GoalProgressBar
                    current={monthlyProfit?.totalRevenue || 0}
                    goal={goal}
                    isDarkMode={dark}
                    revenueDistribution={monthlyProfit?.revenueDistribution}
                    weatherData={weatherData}
                />
            </section>

            {renderSummaryRowSection('bottomRow')}

            {SHOW_HOME_WEEKLY_PERFORMANCE && (
            <section className={'overflow-hidden rounded-2xl border p-3 shadow-sm ' + panelClass}>
                <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-black sm:text-sm">주간 실적</span>
                    <div className={'inline-flex shrink-0 whitespace-nowrap rounded-xl p-0.5 text-[10px] font-black ' + (dark ? 'bg-slate-800' : 'bg-slate-100')}>
                        <button
                            type="button"
                            onClick={() => onToggleCalendarMode?.('money')}
                            className={'rounded-lg px-2 py-1 whitespace-nowrap ' + (calendarMode === 'money' ? 'bg-blue-600 text-white' : mutedClass)}
                        >금액</button>
                        <button
                            type="button"
                            onClick={() => onToggleCalendarMode?.('volume')}
                            className={'rounded-lg px-2 py-1 whitespace-nowrap ' + (calendarMode === 'volume' ? 'bg-emerald-600 text-white' : mutedClass)}
                        >물량</button>
                    </div>
                </div>
                <style>{'.daily-summary-chart-scroll::-webkit-scrollbar { display: none; }'}</style>
                <div
                    ref={chartScrollRef}
                    onScroll={handleChartScroll}
                    className={'daily-summary-chart-scroll overflow-x-auto overflow-y-hidden rounded-2xl border pt-2 pb-2 ' + (dark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-100 bg-slate-50')}
                    style={{
                        scrollbarWidth: 'none',
                        msOverflowStyle: 'none',
                        WebkitOverflowScrolling: 'touch',
                        overscrollBehaviorX: 'contain',
                        touchAction: 'pan-x pan-y'
                    }}
                >
                    {renderRecentChart(chartDays)}
                </div>
            </section>
            )}

            <section
                className={'mt-0 overflow-hidden rounded-2xl border shadow-sm ' + panelClass}
                onTouchStart={handleCalendarTouchStart}
                onTouchEnd={handleCalendarTouchEnd}
                onTouchCancel={handleCalendarTouchCancel}
                style={{ touchAction: 'pan-y' }}
            >
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-2">
                    <button
                        type="button"
                        onClick={() => onToggleCalendarMode?.(calendarMode === 'money' ? 'volume' : 'money')}
                        className={'inline-flex items-center justify-center justify-self-start rounded-lg border px-2 py-1 text-[12px] font-bold ' + (dark ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700')}
                    >
                        <span className="inline-flex items-center gap-1"><ArrowRightLeft size={13} className="text-blue-500" /><span className="font-extrabold">{calendarMode === 'money' ? '금액' : '물량'}</span></span>
                    </button>
                    <div className="flex items-center justify-self-center gap-1">
                        <button type="button" onClick={() => onMonthChange?.(-1)} className="rounded-md p-0.5" aria-label="이전 달"><ChevronLeft size={19} /></button>
                        <div className="whitespace-nowrap text-base font-black">{currentCalendarDate?.getFullYear()}년 {Number(currentCalendarDate?.getMonth()) + 1}월</div>
                        <button type="button" onClick={() => onMonthChange?.(1)} className="rounded-md p-0.5" aria-label="다음 달"><ChevronRight size={19} /></button>
                    </div>
                    <div className="flex items-center justify-self-end gap-1">
                        <button type="button" onClick={onOpenDayOff} className="whitespace-nowrap rounded-lg border border-indigo-300 px-2 py-1 text-[12px] font-bold text-indigo-500">휴무</button>
                        <button type="button" onClick={handleTodayButtonClick} className="whitespace-nowrap rounded-lg border border-amber-300 px-2 py-1 text-[12px] font-bold text-amber-500">오늘</button>
                    </div>
                </div>

                <div className={'grid grid-cols-7 border-y text-center text-[10px] font-black ' + dividerClass}>
                    {WEEKDAYS.map((day, index) => (
                        <div key={day} className={'py-1.5 ' + (index === 0 ? 'text-rose-500' : index === 6 ? 'text-blue-500' : mutedClass)}>{day}</div>
                    ))}
                </div>

                <div className={homeCalendarDesign === 'current'
                    ? 'grid w-full grid-cols-7 border-l ' + dividerClass
                    : 'grid grid-cols-7 gap-x-0 gap-y-0'
                }>
                    {calendarDays.map((dayInfo, index) => {
                        const isCurrentMonth = Boolean(dayInfo?.isCurrentMonth);
                        const isHoliday = isPublicHoliday(dayInfo?.date);
                        const isSelected = dayInfo?.date === selectedDate;
                        const isToday = Boolean(dayInfo?.isToday);
                        const isPending = dayInfo?.extraDayOffRequestStatus === 'pending';
                        const isApproved = dayInfo?.extraDayOffRequestStatus === 'approved' || dayInfo?.extraDayOffRequestStatus === 'accepted';
                        const isRejected = dayInfo?.extraDayOffRequestStatus === 'rejected' || dayInfo?.extraDayOffRequestStatus === 'declined';
                        const volumeTotal = Number(
                            dayInfo?.homeCalendarVolumeGroupTotal ??
                            dayInfo?.volumeDisplayTotal ??
                            dayInfo?.volume
                        ) || 0;
                        const dailyRevenueForColor = Number(dailyMap[dayInfo?.date]?.totalRevenue) || 0;
                        const averageRevenueColorClass = getAverageRevenueColorClass(
                            dailyRevenueForColor,
                            averageDailyRevenueExact,
                            dark
                        );
                        const dailyVolumeGroups = homeCalendarVolumeDisplayMode === 'fixed'
                            ? homeCalendarVolumeGroups
                            : getDailyTopVolumeCalendarGroups(dayInfo?.volumeBreakdown, incomeConfig);

                        return (
                            <button
                                type="button"
                                key={dayInfo?.date || 'empty-' + index}
                                data-calendar-date={dayInfo?.date || undefined}
                                disabled={!dayInfo?.date}
                                onPointerDown={(event) => dayInfo?.date && handleDatePointerDown(dayInfo.date, event)}
                                onPointerMove={handleDatePointerMove}
                                onPointerUp={handleDatePointerEnd}
                                onPointerLeave={handleDatePointerEnd}
                                onPointerCancel={handleDatePointerEnd}
                                onContextMenu={(event) => event.preventDefault()}
                                onClick={() => dayInfo?.date && handleDateClick(dayInfo.date)}
                                className={'select-none ' + (homeCalendarDesign === 'current'
                                    ? 'relative flex h-20 min-w-0 flex-col items-center justify-start border-b border-r p-1 text-left transition-colors ' + dividerClass
                                    : 'relative flex h-[62px] min-w-0 flex-col items-center justify-start rounded-md transition-colors') + ' ' + (
                                    isSelected
                                        ? (dark ? 'bg-blue-900/40 ring-1 ring-inset ring-blue-500' : 'bg-blue-50 ring-1 ring-inset ring-blue-500')
                                        : isToday
                                            ? (dark ? 'bg-green-900/50' : 'bg-green-100')
                                            : dayInfo?.isDayOff
                                                ? (dark ? 'bg-slate-800' : 'bg-slate-100')
                                                : (dark ? 'bg-slate-900' : 'bg-white')
                                ) + (!isCurrentMonth ? ' opacity-40' : '')
                                }
                            >
                                <div className={homeCalendarDesign === 'current'
                                    ? 'relative flex w-full items-center justify-between px-1'
                                    : 'relative flex h-[30px] w-full items-center justify-center'
                                }>
                                    <span className={homeCalendarDesign === 'current'
                                        ? 'text-[clamp(11px,3.8vw,14px)] font-bold ' +
                                            (!isCurrentMonth ? (dark ? 'text-slate-600' : 'text-slate-400') : '') +
                                            (isCurrentMonth && (index % 7 === 0 || isHoliday) ? ' text-rose-500' : isCurrentMonth && index % 7 === 6 ? ' text-blue-500' : '') +
                                            
                                            (isToday ? (dark ? ' text-green-200' : ' text-green-800') : '')
                                        : 'flex h-8 w-8 items-center justify-center rounded-full text-[clamp(11px,3.8vw,14px)] font-semibold ' +
                                            (!isCurrentMonth ? (dark ? 'text-slate-600' : 'text-slate-300') : '') +
                                            (isCurrentMonth && (index % 7 === 0 || isHoliday) ? ' text-rose-500' : isCurrentMonth && index % 7 === 6 ? ' text-blue-500' : '') +
                                            
                                            (isToday ? ' border-4 border-yellow-400 shadow-sm' : '')
                                    }>{dayInfo?.day || ''}</span>

                                    {isCurrentMonth && dayInfo?.extraDayOffRequestStatus && (
                                        <span className={'absolute top-1 right-1 h-1.5 w-1.5 rounded-full ' + (
                                            isPending ? 'bg-orange-500' : isApproved ? 'bg-blue-500' : isRejected ? 'bg-red-500' : ''
                                        )} />
                                    )}
                                </div>

                                <div className={homeCalendarDesign === 'current'
                                    ? 'mt-1 flex w-full flex-col items-center justify-start gap-y-0.5'
                                    : 'flex w-full flex-col items-center justify-start px-0.5 -mt-0.5'
                                }>
                                    {isCurrentMonth && dayInfo?.isDayOff && (
                                        <span className="whitespace-nowrap text-[clamp(7px,2.35vw,10px)] font-bold leading-tight text-slate-500 dark:text-slate-400">○ 휴무</span>
                                    )}

                                    {calendarMode === 'money' ? (
                                        <>
                                            {isCurrentMonth && volumeTotal > 0 && (
                                                <span className="whitespace-nowrap text-[clamp(7px,2.25vw,10px)] font-bold leading-tight text-slate-600 dark:text-slate-300">{volumeTotal.toLocaleString()}건</span>
                                            )}
                                            {isCurrentMonth && Number(dayInfo?.revenue) > 0 && (
                                                <span className="whitespace-nowrap text-rose-500 text-[clamp(7px,2.25vw,10px)] font-semibold leading-tight">{Number(dayInfo.revenue).toLocaleString()}원</span>
                                            )}
                                            {isCurrentMonth && Number(dayInfo?.expenses) > 0 && (
                                                <span className="whitespace-nowrap text-blue-500 text-[clamp(7px,2.25vw,10px)] font-medium leading-tight">{Number(dayInfo.expenses).toLocaleString()}원</span>
                                            )}
                                        </>
                                    ) : (
                                        <div className={homeCalendarDesign === 'current'
                                            ? 'flex w-full flex-col items-center gap-y-0'
                                            : 'grid w-full grid-cols-2 gap-x-0.5 gap-y-0'
                                        }>
                                            {isCurrentMonth && dailyVolumeGroups.map((group) => {
                                                const itemKeys = Array.isArray(group.itemKeys) ? group.itemKeys : [];
                                                const amount = getVolumeCalendarGroupCount(dayInfo?.volumeBreakdown, group);
                                                if (amount <= 0) return null;
                                                const label = String(group.name || itemKeys[0] || '물량');
                                                const shortLabel = String(group.shortLabel || label.slice(0, 1));
                                                return (
                                                    <span
                                                        key={group.id || itemKeys.join('-')}
                                                        className={`min-w-0 whitespace-nowrap text-[clamp(6px,1.9vw,9px)] font-semibold leading-tight ${averageRevenueColorClass}`}
                                                        title={label + ' ' + amount + '건'}
                                                    >{homeCalendarDesign === 'classic' ? shortLabel : label} {amount}</span>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>

                <div className={'flex flex-wrap justify-center gap-x-3 gap-y-1 px-1 py-1.5 text-[9px] font-bold ' + mutedClass}>
                    <span><span className="text-slate-400">○</span> 휴무</span>
                    <span><span className="text-orange-500">●</span> 대기</span>
                    <span><span className="text-blue-500">●</span> 승인</span>
                    <span><span className="text-red-500">●</span> 거절</span>
                    {calendarMode === 'volume' && (
                        <>
                            <span><span className="text-red-500">●</span> 평균보다 10% 초과</span>
                            <span><span className="text-orange-500">●</span> 평균 ±10%</span>
                            <span><span className="text-blue-500">●</span> 평균보다 10% 이상 적음</span>
                        </>
                    )}
                </div>
            </section>

{isReportVisible && (
            <>
                <style>{`
                    @keyframes homeReportSheetEnter {
                        from { opacity: 0; transform: translateY(-8px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                `}</style>
                <section
                    ref={reportSectionRef}
                    role="region"
                    aria-label={`${selectedDateLabel} 상세 내역`}
                    className={`relative z-10 mx-auto mt-2 w-full max-w-2xl flex flex-col overflow-hidden rounded-2xl border p-3 shadow-lg ${dark ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900'}`}
                    style={{
                        height: '42dvh',
                        maxHeight: '42dvh',
                        minHeight: '250px',
                        paddingTop: '0.75rem',
                        paddingBottom: '0.75rem',
                        animation: 'homeReportSheetEnter 180ms ease-out'
                    }}
                >
                    <div className="mb-1 flex shrink-0 items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-1">
                            <button
                                type="button"
                                aria-label="이전 날짜"
                                onClick={() => moveReportDate(-1)}
                                className={`rounded-lg p-2 ${dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'}`}
                            >
                                <ChevronLeft size={20} />
                            </button>
                            <h3 className="min-w-[132px] text-center text-base font-black tabular-nums">{selectedDateLabel}</h3>
                            <button
                                type="button"
                                aria-label="다음 날짜"
                                onClick={() => moveReportDate(1)}
                                className={`rounded-lg p-2 ${dark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'}`}
                            >
                                <ChevronRight size={20} />
                            </button>
                        </div>
                        <button
                            type="button"
                            aria-label="상세 내역 닫기"
                            onClick={() => setIsReportVisible(false)}
                            className={`rounded-full p-2 ${dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}
                        >
                            <X size={18} />
                        </button>
                    </div>
                <div className={'grid shrink-0 grid-cols-3 rounded-xl p-1 text-[10px] font-black ' + (dark ? 'bg-slate-800' : 'bg-slate-100')}>
                    <button
                        type="button"
                        onClick={() => setActiveReportTab('categories')}
                        className={'flex items-center justify-center gap-1 rounded-lg py-2 ' + (activeReportTab === 'categories' ? (dark ? 'bg-slate-700 text-blue-300' : 'bg-white text-blue-600 shadow-sm') : mutedClass)}
                    ><BarChart3 size={13} /> 항목별 비중</button>
                    <button
                        type="button"
                        onClick={() => setActiveReportTab('unitPrice')}
                        className={'flex items-center justify-center gap-1 rounded-lg py-2 ' + (activeReportTab === 'unitPrice' ? (dark ? 'bg-slate-700 text-blue-300' : 'bg-white text-blue-600 shadow-sm') : mutedClass)}
                    ><Layers size={13} /> 단가별 집계</button>
                    <button
                        type="button"
                        onClick={() => setActiveReportTab('transactions')}
                        className={'flex items-center justify-center gap-1 rounded-lg py-2 ' + (activeReportTab === 'transactions' ? (dark ? 'bg-slate-700 text-blue-300' : 'bg-white text-blue-600 shadow-sm') : mutedClass)}
                    ><ListFilter size={13} /> 회전별 내역</button>
                </div>

                <div className="mt-3 flex shrink-0 items-center justify-between gap-2 px-1">
                    <div className="min-w-0">
                        <p className={'truncate text-[10px] font-bold ' + mutedClass}>{reportTitle} · {reportEntries.length}개 기록</p>
                        <h3 className="mt-0.5 text-base font-black">
                            순수익 <span className="text-blue-600 dark:text-blue-400">{(Number(reportData.netProfit) || 0).toLocaleString()}원</span>
                        </h3>
                    </div>
                    <div className={'inline-flex shrink-0 rounded-lg p-0.5 text-[9px] font-bold ' + (dark ? 'bg-slate-800' : 'bg-slate-100')}>
                        <button
                            type="button"
                            onClick={() => setIsDayMode(true)}
                            className={'min-h-[40px] min-w-[48px] rounded-md px-4 py-2 text-xs ' + (isDayMode ? (dark ? 'bg-slate-700 text-white' : 'bg-white text-blue-600 shadow-sm') : mutedClass)}
                        >일</button>
                        <button
                            type="button"
                            onClick={() => setIsDayMode(false)}
                            className={'min-h-[40px] min-w-[48px] rounded-md px-4 py-2 text-xs ' + (!isDayMode ? (dark ? 'bg-slate-700 text-white' : 'bg-white text-blue-600 shadow-sm') : mutedClass)}
                        >월</button>
                    </div>
                </div>

                <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {activeReportTab === 'categories' && (
                        categoryRows.length === 0 ? (
                            <p className={'py-8 text-center text-xs ' + mutedClass}>해당 기간에 기록된 데이터가 없습니다.</p>
                        ) : (
                            <div className="space-y-3">
                                {categoryRows.map((category, index) => {
                                    const base = category.type === 'income'
                                        ? Number(reportData.totalRevenue) || 0
                                        : Number(reportData.totalExpenses) || 0;
                                    const percent = base > 0 ? Math.round((category.amount / base) * 100) : 0;
                                    return (
                                        <div key={category.type + '-' + category.name} className="space-y-1.5">
                                            <div className="flex items-center justify-between gap-2 text-[10px]">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <span className={'max-w-[110px] truncate rounded-md px-2 py-0.5 font-black ' + (
                                                        category.type === 'income'
                                                            ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400'
                                                            : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                                    )}>{category.name}</span>
                                                    <span className={'whitespace-nowrap ' + mutedClass}>{category.count.toLocaleString()}건</span>
                                                </div>
                                                <span className="shrink-0 font-black">
                                                    <span className={category.type === 'income' ? 'text-emerald-500' : 'text-rose-500'}>
                                                        {category.type === 'income' ? '+' : '-'}{category.amount.toLocaleString()}원
                                                    </span>
                                                    <span className={'ml-1 ' + mutedClass}>({percent}%)</span>
                                                </span>
                                            </div>
                                            <div className={'h-2 overflow-hidden rounded-full ' + (dark ? 'bg-slate-800' : 'bg-slate-100')}>
                                                <div
                                                    className={'h-full rounded-full ' + (category.type === 'income' ? CATEGORY_BAR_CLASSES[index % CATEGORY_BAR_CLASSES.length] : 'bg-rose-500')}
                                                    style={{ width: Math.max(percent, 3) + '%' }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )
                    )}

                    {activeReportTab === 'unitPrice' && (
                        unitPriceRows.length === 0 ? (
                            <p className={'py-8 text-center text-xs ' + mutedClass}>집계할 단가 데이터가 없습니다.</p>
                        ) : (
                            <div className="space-y-2.5">
                                {unitPriceRows.map((unit) => {
                                    const count = (unit.items || []).reduce((sum, item) => sum + (Number(item.count) || 0), 0);
                                    const percent = Number(reportData.totalRevenue) > 0
                                        ? Math.round((Number(unit.totalAmount) / Number(reportData.totalRevenue)) * 100)
                                        : 0;
                                    return (
                                        <div key={unit.priceLabel} className={'rounded-xl border p-3 ' + (dark ? 'border-slate-800 bg-slate-800/50' : 'border-slate-200 bg-slate-50')}>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-black text-blue-600 dark:text-blue-400">{unit.priceLabel}</span>
                                                <span className="text-xs font-black">{Number(unit.totalAmount).toLocaleString()}원 ({percent}%)</span>
                                            </div>
                                            <div className={'mt-1.5 flex items-center justify-between gap-2 text-[10px] ' + mutedClass}>
                                                <span className="truncate">총 물량 {count.toLocaleString()}건</span>
                                                <span>{(unit.items || []).length}개 항목</span>
                                            </div>
                                            <div className={'mt-2 h-2 overflow-hidden rounded-full ' + (dark ? 'bg-slate-700' : 'bg-slate-200')}>
                                                <div className="h-full rounded-full bg-blue-500" style={{ width: Math.max(percent, 3) + '%' }} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )
                    )}

                    {activeReportTab === 'transactions' && (
                        transactionRows.length === 0 ? (
                            <p className={'py-8 text-center text-xs ' + mutedClass}>기록된 회전 내역이 없습니다.</p>
                        ) : (
                            <div className="-mx-1.5 w-[calc(100%+0.75rem)] overflow-x-auto">
                                <table className="w-[328px] min-w-[328px] table-fixed border-collapse text-[10px]">
                                    <colgroup>
                                        <col style={{ width: '40px' }} />
                                        <col style={{ width: '62px' }} />
                                        <col style={{ width: '48px' }} />
                                        <col style={{ width: '48px' }} />
                                        <col style={{ width: '56px' }} />
                                        <col style={{ width: '74px' }} />
                                    </colgroup>
                                    <thead>
                                        <tr className={dark
                                                ? 'border-b border-[#FFD500] bg-[#171717] text-white'
                                                : 'border-b border-[#FFD500] bg-[#202020] text-white'
                                            }>
                                            {['회전', '배송', '중단', '반품', '프레시백', '수익'].map((heading) => (
                                                <th key={heading} className="whitespace-nowrap px-0.5 py-1.5 text-center font-bold">{heading}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {transactionRows.map((row, index) => {
                                            const isExpanded = expandedTransactionKey === row.key;
                                            return (
                                                <React.Fragment key={row.key}>
                                                    <tr className={dark
                                                        ? (index % 2 === 0 ? 'border-b border-slate-800 bg-slate-900' : 'border-b border-slate-800 bg-slate-800/50')
                                                        : (index % 2 === 0 ? 'border-b border-slate-100 bg-white' : 'border-b border-slate-100 bg-[#F7F7F7]')
                                                    }>
                                                        <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black">
                                                            <button
                                                                type="button"
                                                                aria-expanded={isExpanded}
                                                                onClick={() => setExpandedTransactionKey((current) => current === row.key ? null : row.key)}
                                                                className="flex w-full flex-col items-center justify-center gap-0.5"
                                                            >
                                                                <span>{row.rowType === 'expense' ? '지출' : (row.round === 0 ? '기타' : row.round + '회전')}</span>
                                                                <span className={'text-[8px] font-semibold ' + mutedClass}>
                                                                    {row.recordCount.toLocaleString()}개 {isExpanded ? '▲' : '▼'}
                                                                </span>
                                                            </button>
                                                        </td>
                                                        <td className="whitespace-nowrap px-0.5 py-1.5 text-center tabular-nums">
                                                            {row.rowType === 'expense' ? '' : row.volumeBreakdown.deliveryCount.toLocaleString() + '건'}
                                                        </td>
                                                        <td className="whitespace-nowrap px-0.5 py-1.5 text-center tabular-nums">
                                                            {row.rowType === 'expense' ? '' : row.volumeBreakdown.deliveryInterruptionAmount.toLocaleString() + '건'}
                                                        </td>
                                                        <td className="whitespace-nowrap px-0.5 py-1.5 text-center tabular-nums">
                                                            {row.rowType === 'expense' ? '' : row.volumeBreakdown.returnCount.toLocaleString() + '건'}
                                                        </td>
                                                        <td className="whitespace-nowrap px-0.5 py-1.5 text-center tabular-nums">
                                                            {row.rowType === 'expense' ? '' : row.volumeBreakdown.freshBagCount.toLocaleString() + '건'}
                                                        </td>
                                                        <td className={'whitespace-nowrap px-0.5 py-1.5 text-right font-black tabular-nums ' + (dark ? 'text-white' : 'text-neutral-900')}>
                                                            {row.rowType === 'expense'
                                                                ? '-' + row.expense.toLocaleString() + '원'
                                                                : row.income.toLocaleString() + '원'}
                                                        </td>
                                                    </tr>
                                                    {isExpanded && (
                                                        <tr className={dark ? 'border-b border-slate-800 bg-slate-950/50' : 'border-b border-slate-200 bg-slate-50'}>
                                                            <td colSpan={6} className="px-2 py-2">
                                                                <div className="space-y-2">
                                                                    {row.records.map((record, recordIndex) => {
                                                                        const detailSource = row.rowType === 'expense'
                                                                            ? (record.data.expenseDetails || {})
                                                                            : (record.data.revenueDetails || {});
                                                                        const detailText = Object.entries(detailSource).map(([name, value]) => {
                                                                            const count = Number(value?.count) || 0;
                                                                            const amount = Number(value?.amount) || 0;
                                                                            return row.rowType === 'expense'
                                                                                ? name + ' ' + amount.toLocaleString() + '원'
                                                                                : name + ' ' + (count > 0 ? count.toLocaleString() + '건' : amount.toLocaleString() + '원');
                                                                        }).join(' · ');
                                                                        const recordAmount = row.rowType === 'expense'
                                                                            ? (Number(record.data.totalExpenses) || 0)
                                                                            : (Number(record.data.totalRevenue) || 0);
                                                                        const recordDateParts = String(record.entry?.date || '').split('-');
                                                                        const recordDateLabel = recordDateParts.length === 3
                                                                            ? Number(recordDateParts[1]) + '/' + Number(recordDateParts[2])
                                                                            : '';
                                                                        return (
                                                                            <div
                                                                                key={record.entry?.id || row.key + '-' + recordIndex}
                                                                                className={'flex min-w-0 items-center gap-1.5 border-b px-1 py-1.5 last:border-b-0 ' + (dark ? 'border-slate-800' : 'border-slate-200')}
                                                                            >
                                                                                {!isDayMode && recordDateLabel && (
                                                                                    <span className={'shrink-0 whitespace-nowrap text-[10px] font-bold tabular-nums ' + (dark ? 'text-amber-300' : 'text-amber-700')}>
                                                                                        {recordDateLabel}
                                                                                    </span>
                                                                                )}
                                                                                <p className={'min-w-0 flex-1 truncate text-[10px] ' + mutedClass} title={detailText || ''}>
                                                                                    {detailText || '상세 항목 정보가 없습니다.'}
                                                                                </p>
                                                                                <span className={'shrink-0 whitespace-nowrap text-[10px] font-black tabular-nums ' + (row.rowType === 'expense' ? 'text-blue-500' : (dark ? 'text-white' : 'text-neutral-900'))}>
                                                                                    {row.rowType === 'expense' ? '-' : '+'}{recordAmount.toLocaleString()}원
                                                                                </span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => onEditEntry?.(record.entry)}
                                                                                    className={'shrink-0 rounded px-1.5 py-1 text-[10px] font-bold ' + (dark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700')}
                                                                                >수정</button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => onDeleteEntry?.(record.entry?.id)}
                                                                                    className="shrink-0 rounded px-1.5 py-1 text-[10px] font-bold text-red-600 dark:text-red-400"
                                                                                >삭제</button>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        <tr className={dark
                                            ? 'border-t-2 border-[#FFD500] bg-[#2B271B] text-slate-100'
                                            : 'border-t-2 border-[#F2C94C] bg-[#FFF9E8] text-neutral-900'
                                        }>
                                            <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black">합계</td>
                                            <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black tabular-nums">
                                                {transactionTotal.deliveryCount.toLocaleString()}건
                                            </td>
                                            <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black tabular-nums">
                                                {transactionTotal.deliveryInterruptionAmount.toLocaleString()}건
                                            </td>
                                            <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black tabular-nums">
                                                {transactionTotal.returnCount.toLocaleString()}건
                                            </td>
                                            <td className="whitespace-nowrap px-0.5 py-1.5 text-center font-black tabular-nums">
                                                {transactionTotal.freshBagCount.toLocaleString()}건
                                            </td>
                                            <td className={'whitespace-nowrap px-0.5 py-1.5 text-right font-black tabular-nums ' + (dark ? 'text-white' : 'text-neutral-900')}>
                                                {transactionTotal.income.toLocaleString()}원
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        )
                    )}
                </div>


                </section>
            </>
            )}
            </div>
        </>
    );
};

export default BluecoinsDailySummaryPreview;
