import { normalizeDayOffDate } from './dayOffDetection';

// 홈 달력 물량 기본 지표 정의
export const HOME_CALENDAR_VOLUME_METRICS = [
    { key: 'deliveryCount', label: '배송', shortLabel: '배' },
    { key: 'deliveryInterruptionAmount', label: '중단', shortLabel: '중' },
    { key: 'returnCount', label: '반품', shortLabel: '반' },
    { key: 'freshBagCount', label: '프레시백', shortLabel: '프' }
];

// 홈 달력 물량 항목 기본 활성화 상태
export const DEFAULT_HOME_CALENDAR_VOLUME_ITEMS = {
    deliveryCount: true,
    deliveryInterruptionAmount: true,
    returnCount: true,
    freshBagCount: true
};

/**
 * 기기 로컬 시간 기준 오늘 날짜(YYYY-MM-DD)를 반환합니다.
 */
export const getTodayLocal = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

/**
 * 월별 집계 시작일(기본 26일)을 기준으로 현재 장부 기준 월(YYYY-MM)을 계산합니다.
 */
export const getSmartCurrentMonth = (startDay = 26) => {
    const now = new Date();
    const currentDay = now.getDate();

    let year = now.getFullYear();
    let month = now.getMonth() + 1;

    // 오늘이 시작일 이상이면 다음 달 장부로 인식합니다.
    if (currentDay >= startDay) {
        month += 1;
        if (month > 12) {
            month = 1;
            year += 1;
        }
    }
    return `${year}-${String(month).padStart(2, '0')}`;
};

/**
 * Date 객체를 로컬 YYYY-MM-DD 문자열로 변환합니다.
 */
const formatLocalDateString = (dateObj) => (
    `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`
);

/**
 * 홈 달력에 표시될 주간 경계(일요일 시작 ~ 토요일 종료) 조회 기간을 독립적으로 계산합니다.
 */
export const buildHomeCalendarQueryRange = ({
    currentCalendarDate,
    monthlyStartDay,
    monthlyEndDay
}) => {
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
    return {
        startDate: formatLocalDateString(calendarStart),
        endDate: formatLocalDateString(calendarEnd)
    };
};

/**
 * 월별 집계 기간과 일별 수익/지출/물량 내역을 기반으로 홈 달력의 날짜 배열을 생성합니다.
 */
export const generateHomeCalendarDays = ({
    currentCalendarDate,
    monthlyStartDay,
    monthlyEndDay,
    monthlyProfit,
    entries,
    incomeConfig,
    itemLabels,
    selectedItemsForAverage
}) => {
    const year = currentCalendarDate.getFullYear();
    const month = currentCalendarDate.getMonth();
    let periodStartDate;
    let periodEndDate;

    if (monthlyStartDay > monthlyEndDay) {
        periodStartDate = new Date(year, month - 1, monthlyStartDay);
        periodEndDate = new Date(year, month, monthlyEndDay);
    } else {
        periodStartDate = new Date(year, month, monthlyStartDay);
        periodEndDate = new Date(year, month, monthlyEndDay);
    }

    const pStartStr = formatLocalDateString(periodStartDate);
    const pEndStr = formatLocalDateString(periodEndDate);

    const calendarStartDate = new Date(periodStartDate);
    calendarStartDate.setDate(calendarStartDate.getDate() - calendarStartDate.getDay());

    const calendarEndDate = new Date(periodEndDate);
    if (calendarEndDate.getDay() !== 6) {
        calendarEndDate.setDate(calendarEndDate.getDate() + (6 - calendarEndDate.getDay()));
    }

    const days = [];
    const dayIterator = new Date(calendarStartDate);
    const todayStr = formatLocalDateString(new Date());
    const breakdown = monthlyProfit?.dailyBreakdown || {};

    while (dayIterator <= calendarEndDate) {
        const formattedDate = formatLocalDateString(dayIterator);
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
            const dailyEntries = entries.filter((e) => e.date === formattedDate && e.type === 'income');
            dailyEntries.forEach((entry) => {
                if (entry.customItems && entry.customItems.length > 0) {
                    entry.customItems.forEach((item) => {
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
                    incomeConfig.forEach((config) => {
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
            isToday,
            revenue: isWithinPeriod ? dailyData.revenue : 0,
            expenses: isWithinPeriod ? dailyData.expenses : 0,
            volume: dailyVolume,
            volumeBreakdown: dailyVolumeBreakdown
        });

        dayIterator.setDate(dayIterator.getDate() + 1);
    }

    return days;
};

/**
 * 기본 배송 실적 달력에 개인 휴무, 회사 확정 근무표 휴무 및 추가휴무 신청 상태를 병합합니다.
 */
export const mergeCalendarDaysWithDayOff = ({
    calendarDays,
    personalDayOffDates,
    hasOrganization,
    homeScheduleSyncFrom,
    homeMyPublishedScheduleByDate,
    homeExtraDayOffRequestStatusByDate,
    homeCalendarVolumeItems
}) => {
    const todayDate = getTodayLocal();

    return calendarDays.map((dayInfo) => {
        const dateKey = dayInfo.date;
        const personalIsDayOff = personalDayOffDates.has(normalizeDayOffDate(dateKey));
        const isBeforeScheduleSync = Boolean(
            hasOrganization &&
            homeScheduleSyncFrom &&
            dateKey < homeScheduleSyncFrom
        );
        const isHistoricalDate = dateKey < todayDate;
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
        const volumeDisplayTotal = HOME_CALENDAR_VOLUME_METRICS.reduce((total, metric) => (
            total + (homeCalendarVolumeItems[metric.key]
                ? Number(dayInfo.volumeBreakdown?.[metric.key] || 0)
                : 0)
        ), 0);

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
};

/**
 * 연간 통계 화면에 표시할 집계 시작일/종료일 문자열을 계산합니다.
 */
export const computeYearlyPeriod = ({
    selectedYear,
    monthlyStartDay,
    monthlyEndDay
}) => {
    const year = parseInt(selectedYear, 10);
    let startDate;
    let endDate;
    if (monthlyStartDay > monthlyEndDay) {
        startDate = new Date(year - 1, 11, monthlyStartDay);
        endDate = new Date(year, 11, monthlyEndDay);
    } else {
        startDate = new Date(year, 0, 1);
        endDate = new Date(year, 11, 31);
    }
    return {
        startDate: startDate.toLocaleDateString('ko-KR'),
        endDate: endDate.toLocaleDateString('ko-KR')
    };
};
