import React, { useMemo, useState } from 'react';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import { calculateData, getMonthlyDateRange } from '../../utils/calculator';

const formatNumber = (value) => (Number(value) || 0).toLocaleString('ko-KR');
const formatMoney = (value) => `${formatNumber(value)}원`;
const pad = (value) => String(value).padStart(2, '0');

const toDateKey = (date) => (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
);

const parseLocalDate = (value) => {
    if (!value) return null;
    const parts = String(value).split('-').map(Number);
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return toDateKey(date) === value ? date : null;
};

const shiftDate = (value, amount) => {
    const date = parseLocalDate(value);
    if (!date) return '';
    date.setDate(date.getDate() + amount);
    return toDateKey(date);
};

const inclusiveDays = (start, end) => {
    const first = parseLocalDate(start);
    const last = parseLocalDate(end);
    if (!first || !last || first > last) return 0;
    return Math.round((last.getTime() - first.getTime()) / 86400000) + 1;
};

const shiftMonth = (year, month, delta) => {
    const date = new Date(year, month - 1 + delta, 1);
    return { year: date.getFullYear(), month: date.getMonth() + 1 };
};

const formatYearMonthKey = (year, month) => `${year}-${pad(month)}`;

const parseYearMonthKey = (key) => {
    const [year, month] = String(key).split('-').map(Number);
    return { year, month };
};

const formatShortDate = (dateString) => {
    const date = parseLocalDate(dateString);
    return date ? `${date.getMonth() + 1}/${date.getDate()}` : (dateString || '-');
};

const formatRangeText = (range) => {
    if (!range?.start || !range?.end) return '-';
    const days = inclusiveDays(range.start, range.end);
    return `${formatShortDate(range.start)} ~ ${formatShortDate(range.end)}${days > 0 ? ` (${days}일)` : ''}`;
};

// 기존 통계 화면(StatsDisplay)과 동일하게 증가=빨강, 감소=파랑 색상을 적용합니다.
const getTrend = (current, previous) => {
    const difference = (Number(current) || 0) - (Number(previous) || 0);
    if (difference === 0) {
        return {
            text: '변동 없음',
            className: 'bg-gray-100 text-gray-600 dark:bg-gray-600 dark:text-gray-200'
        };
    }

    const isIncrease = difference > 0;
    const amountText = `${isIncrease ? '+' : '-'}${formatMoney(Math.abs(difference))}`;
    const percentText = previous > 0
        ? ` (${isIncrease ? '+' : ''}${((difference / previous) * 100).toFixed(1)}%)`
        : ' (비교 기간 기록 없음)';

    return {
        text: `${isIncrease ? '▲ 증가 ' : '▼ 감소 '}${amountText}${percentText}`,
        className: isIncrease
            ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300'
            : 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
    };
};

// 정산 주기(startDay ~ endDay)를 반영해 장부 기록이 속한 정산 연·월 목록을 추출합니다.
const getAvailableMonthOptions = (entries, baseYear, baseMonth, startDay, endDay) => {
    const prev = shiftMonth(baseYear, baseMonth, -1);
    const monthSet = new Set([
        formatYearMonthKey(baseYear, baseMonth),
        formatYearMonthKey(prev.year, prev.month)
    ]);

    entries.forEach((entry) => {
        const date = parseLocalDate(entry?.date);
        if (!date) return;

        let targetYear = date.getFullYear();
        let targetMonth = date.getMonth() + 1;

        // 시작일이 종료일보다 큰 정산 주기(예: 26일~25일)는 시작일 이후 날짜를 다음 정산월로 귀속합니다.
        if (startDay > endDay && date.getDate() >= startDay) {
            const next = shiftMonth(targetYear, targetMonth, 1);
            targetYear = next.year;
            targetMonth = next.month;
        }
        monthSet.add(formatYearMonthKey(targetYear, targetMonth));
    });

    return Array.from(monthSet).sort((a, b) => b.localeCompare(a));
};

// 매출 또는 지출 기록이 있는 정산 연도 목록을 내림차순으로 반환합니다.
const getAvailableYearOptions = (entries, itemLabels, startDay, endDay) => {
    const candidateYears = new Set();

    entries.forEach((entry) => {
        const date = parseLocalDate(entry?.date);
        if (!date) return;

        const calendarYear = date.getFullYear();
        candidateYears.add(calendarYear);

        if (startDay > endDay && date.getMonth() === 11 && date.getDate() >= startDay) {
            candidateYears.add(calendarYear + 1);
        }
    });

    return Array.from(candidateYears)
        .filter((year) => {
            const firstRange = getMonthlyDateRange(year, 1, startDay, endDay);
            const lastRange = getMonthlyDateRange(year, 12, startDay, endDay);
            const yearEntries = entries.filter(
                (entry) => entry && entry.date >= firstRange.startStr && entry.date <= lastRange.endStr
            );
            if (yearEntries.length === 0) return false;

            const totals = calculateData(yearEntries, itemLabels);
            return (Number(totals.totalRevenue) || 0) > 0 || (Number(totals.totalExpenses) || 0) > 0;
        })
        .sort((a, b) => b - a);
};

// 현재 선택된 프리셋에 따라 기준 기간과 비교 기간의 날짜 범위를 계산합니다.
const buildComparisonRanges = ({
    preset,
    today,
    startDay,
    endDay,
    firstMonthKey,
    secondMonthKey,
    firstYear,
    secondYear,
    customStart,
    customEnd,
    autoPreviousPeriod,
    manualCompareStart,
    manualCompareEnd
}) => {
    if (preset === 'month') {
        const firstYm = parseYearMonthKey(firstMonthKey);
        const secondYm = parseYearMonthKey(secondMonthKey);
        const first = getMonthlyDateRange(firstYm.year, firstYm.month, startDay, endDay);
        const second = getMonthlyDateRange(secondYm.year, secondYm.month, startDay, endDay);

        return {
            valid: true,
            first: {
                start: first.startStr,
                end: first.endStr,
                title: `${firstYm.year}년 ${firstYm.month}월`
            },
            second: {
                start: second.startStr,
                end: second.endStr,
                title: `${secondYm.year}년 ${secondYm.month}월`
            }
        };
    }

    if (preset === 'week') {
        const todayDate = parseLocalDate(today);
        const weekdayOffset = (todayDate.getDay() + 6) % 7;
        const firstStart = shiftDate(today, -weekdayOffset);
        return {
            valid: true,
            first: { start: firstStart, end: today, title: '이번 주' },
            second: { start: shiftDate(firstStart, -7), end: shiftDate(today, -7), title: '지난주' }
        };
    }

    if (preset === 'day') {
        return {
            valid: true,
            first: { start: today, end: today, title: '오늘' },
            second: { start: shiftDate(today, -1), end: shiftDate(today, -1), title: '어제' }
        };
    }

    if (preset === 'year') {
        const firstStart = getMonthlyDateRange(firstYear, 1, startDay, endDay).startStr;
        const firstEnd = getMonthlyDateRange(firstYear, 12, startDay, endDay).endStr;
        const secondStart = getMonthlyDateRange(secondYear, 1, startDay, endDay).startStr;
        const secondEnd = getMonthlyDateRange(secondYear, 12, startDay, endDay).endStr;
        return {
            valid: true,
            first: { start: firstStart, end: firstEnd, title: `${firstYear}년` },
            second: { start: secondStart, end: secondEnd, title: `${secondYear}년` }
        };
    }

    const firstValid = Boolean(parseLocalDate(customStart) && parseLocalDate(customEnd) && customStart <= customEnd);
    if (!firstValid) {
        return { valid: false, message: '기준 기간의 시작일과 종료일을 올바르게 입력해 주세요.' };
    }

    const duration = inclusiveDays(customStart, customEnd);
    const autoEnd = shiftDate(customStart, -1);
    const autoStart = shiftDate(autoEnd, -(duration - 1));
    const secondStart = autoPreviousPeriod ? autoStart : manualCompareStart;
    const secondEnd = autoPreviousPeriod ? autoEnd : manualCompareEnd;
    const secondValid = Boolean(parseLocalDate(secondStart) && parseLocalDate(secondEnd) && secondStart <= secondEnd);

    if (!secondValid) {
        return { valid: false, message: '비교 기간의 시작일과 종료일을 올바르게 입력해 주세요.' };
    }

    return {
        valid: true,
        first: { start: customStart, end: customEnd, title: '기준 기간' },
        second: { start: secondStart, end: secondEnd, title: '비교 기간' }
    };
};

const PeriodLabel = ({ title, range, align = 'left', mutedClass }) => (
    <div className={align === 'right' ? 'min-w-0 text-right' : 'min-w-0'}>
        <p className="truncate text-xs font-black sm:text-sm">{title}</p>
        <p className={`mt-1 whitespace-nowrap text-[10px] leading-4 tracking-tight ${mutedClass}`}>
            {formatRangeText(range)}
        </p>
    </div>
);

const DateField = ({ label, value, onChange, disabled, isDarkMode }) => (
    <label className="min-w-0">
        <span className={`mb-1 block text-[11px] ${isDarkMode ? 'text-gray-300' : 'text-gray-500'}`}>{label}</span>
        <input
            type="date"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
            className={
                'w-full min-w-0 rounded-lg border px-2 py-2 text-xs outline-none ' +
                (isDarkMode
                    ? 'border-gray-600 bg-gray-800 text-white disabled:opacity-40'
                    : 'border-gray-200 bg-gray-50 text-gray-900 disabled:opacity-40')
            }
        />
    </label>
);

export default function StatisticsComparePage({
    entries = [],
    itemLabels = {},
    monthlyStartDay = 26,
    monthlyEndDay = 25,
    isDarkMode = false,
    initialView = 'monthly',
    initialYear,
    initialMonth,
    onUnlockYearly,
    onClose
}) {
    const safeEntries = useMemo(() => (Array.isArray(entries) ? entries : []), [entries]);
    const startDay = Number(monthlyStartDay) || 26;
    const endDay = Number(monthlyEndDay) || 25;

    const today = toDateKey(new Date());
    const baseYear = Number(initialYear) || new Date().getFullYear();
    const baseMonth = Math.min(12, Math.max(1, Number(initialMonth) || new Date().getMonth() + 1));
    const prevBase = shiftMonth(baseYear, baseMonth, -1);

    const [metric, setMetric] = useState('rev');
    const [preset, setPreset] = useState(initialView === 'yearly' ? 'year' : 'month');
    const [firstMonthKey, setFirstMonthKey] = useState(() => formatYearMonthKey(baseYear, baseMonth));
    const [secondMonthKey, setSecondMonthKey] = useState(() => formatYearMonthKey(prevBase.year, prevBase.month));
    const [firstYear, setFirstYear] = useState(baseYear);
    const [secondYear, setSecondYear] = useState(baseYear - 1);
    const [customStart, setCustomStart] = useState(() => shiftDate(today, -6));
    const [customEnd, setCustomEnd] = useState(today);
    const [autoPreviousPeriod, setAutoPreviousPeriod] = useState(true);
    const [manualCompareStart, setManualCompareStart] = useState(() => shiftDate(today, -13));
    const [manualCompareEnd, setManualCompareEnd] = useState(() => shiftDate(today, -7));

    const monthOptions = useMemo(
        () => getAvailableMonthOptions(safeEntries, baseYear, baseMonth, startDay, endDay),
        [safeEntries, baseYear, baseMonth, startDay, endDay]
    );

    const years = useMemo(
        () => getAvailableYearOptions(safeEntries, itemLabels, startDay, endDay),
        [safeEntries, itemLabels, startDay, endDay]
    );

    const selectedFirstYear = years.includes(firstYear)
        ? firstYear
        : (years.includes(baseYear) ? baseYear : (years[0] || firstYear));
    const selectedSecondYear = years.includes(secondYear) && secondYear !== selectedFirstYear
        ? secondYear
        : (years.find((year) => year !== selectedFirstYear) || selectedFirstYear);

    const ranges = useMemo(
        () => buildComparisonRanges({
            preset,
            today,
            startDay,
            endDay,
            firstMonthKey,
            secondMonthKey,
            firstYear: selectedFirstYear,
            secondYear: selectedSecondYear,
            customStart,
            customEnd,
            autoPreviousPeriod,
            manualCompareStart,
            manualCompareEnd
        }),
        [
            preset, today, startDay, endDay, firstMonthKey, secondMonthKey,
            selectedFirstYear, selectedSecondYear, customStart, customEnd,
            autoPreviousPeriod, manualCompareStart, manualCompareEnd
        ]
    );

    const firstPeriod = useMemo(() => {
        if (!ranges.valid) return null;
        const filtered = safeEntries.filter(
            (entry) => entry && entry.date >= ranges.first.start && entry.date <= ranges.first.end
        );
        return calculateData(filtered, itemLabels);
    }, [safeEntries, itemLabels, ranges]);

    const secondPeriod = useMemo(() => {
        if (!ranges.valid) return null;
        const filtered = safeEntries.filter(
            (entry) => entry && entry.date >= ranges.second.start && entry.date <= ranges.second.end
        );
        return calculateData(filtered, itemLabels);
    }, [safeEntries, itemLabels, ranges]);

    const rows = useMemo(() => {
        if (!firstPeriod || !secondPeriod) return [];
        const firstMap = metric === 'rev' ? firstPeriod.revenueDetails : firstPeriod.expenseDetails;
        const secondMap = metric === 'rev' ? secondPeriod.revenueDetails : secondPeriod.expenseDetails;
        const allNames = new Set([
            ...Object.keys(firstMap || {}),
            ...Object.keys(secondMap || {})
        ]);

        const preferredNames = [
            itemLabels.deliveryCount || '배송',
            itemLabels.deliveryInterruptionAmount || '중단',
            itemLabels.returnCount || '반품',
            itemLabels.freshBagCount100 || itemLabels.freshBagCount200 || itemLabels.freshBagCount || '프레시백'
        ];
        const order = new Map(preferredNames.map((name, index) => [name, index]));

        return Array.from(allNames)
            .sort((a, b) => {
                const aOrder = order.has(a) ? order.get(a) : 100;
                const bOrder = order.has(b) ? order.get(b) : 100;
                return aOrder === bOrder ? a.localeCompare(b, 'ko') : aOrder - bOrder;
            })
            .map((name) => {
                const first = firstMap[name] || { count: 0, amount: 0 };
                const second = secondMap[name] || { count: 0, amount: 0 };
                return {
                    name,
                    firstAmount: Number(first.amount) || 0,
                    secondAmount: Number(second.amount) || 0,
                    firstCount: Number(first.count) || 0,
                    secondCount: Number(second.count) || 0
                };
            });
    }, [firstPeriod, secondPeriod, metric, itemLabels]);

    const totalFirst = firstPeriod
        ? (metric === 'rev' ? firstPeriod.totalRevenue : firstPeriod.totalExpenses)
        : 0;
    const totalSecond = secondPeriod
        ? (metric === 'rev' ? secondPeriod.totalRevenue : secondPeriod.totalExpenses)
        : 0;
    const maxAmount = rows.reduce((max, row) => Math.max(max, row.firstAmount, row.secondAmount), 0);
    const trend = getTrend(totalFirst, totalSecond);

    // 다크모드에서도 바깥(bg-gray-800)과 카드(bg-gray-700)가 뚜렷하게 구분되도록 기존 통계 화면과 동일한 대비를 사용합니다.
    const surfaceClass = isDarkMode
        ? 'border-gray-600 bg-gray-700 text-gray-100 shadow-sm'
        : 'border-gray-200 bg-white text-gray-900 shadow-sm';
    const selectClass = 'mt-1 w-full min-w-0 rounded-lg border px-2 py-1.5 text-xs font-bold outline-none ' + (
        isDarkMode ? 'border-gray-600 bg-gray-800 text-white' : 'border-gray-200 bg-gray-50 text-gray-900'
    );
    const mutedClass = isDarkMode ? 'text-gray-300' : 'text-gray-500';
    const dividerClass = isDarkMode ? 'border-gray-600' : 'border-gray-100';

    const handleAnnualClick = () => {
        if (initialView === 'yearly' || initialView === 'cumulative') {
            setPreset('year');
        } else if (onUnlockYearly) {
            onUnlockYearly(() => setPreset('year'));
        } else {
            setPreset('year');
        }
    };

    const handleToggleAutoPrevious = (checked) => {
        // 직전 기간 자동 계산을 해제할 때는 현재 계산된 기간을 수동 입력값으로 복사해 자연스럽게 이어서 수정하도록 합니다.
        if (!checked && parseLocalDate(customStart) && parseLocalDate(customEnd) && customStart <= customEnd) {
            const duration = inclusiveDays(customStart, customEnd);
            const autoEnd = shiftDate(customStart, -1);
            const autoStart = shiftDate(autoEnd, -(duration - 1));
            setManualCompareStart(autoStart);
            setManualCompareEnd(autoEnd);
        }
        setAutoPreviousPeriod(checked);
    };

    const presets = [
        { key: 'year', label: '연간', onClick: handleAnnualClick },
        { key: 'month', label: '월간', onClick: () => setPreset('month') },
        { key: 'week', label: '주간', onClick: () => setPreset('week') },
        { key: 'day', label: '일간', onClick: () => setPreset('day') },
        { key: 'custom', label: '직접 설정', onClick: () => setPreset('custom') }
    ];

    // 직접 설정에서 기준 기간이 유효할 때만 직전 비교 기간을 미리 채워 역전 날짜 노출을 막습니다.
    const isCustomBaseValid = Boolean(
        parseLocalDate(customStart) && parseLocalDate(customEnd) && customStart <= customEnd
    );
    const autoCompareEndValue = isCustomBaseValid ? shiftDate(customStart, -1) : '';
    const autoCompareStartValue = isCustomBaseValid
        ? shiftDate(autoCompareEndValue, -(inclusiveDays(customStart, customEnd) - 1))
        : '';

    const isYearBlockedBySingleYear = preset === 'year' && years.length === 1;
    const hasInlinePeriodSelector = preset === 'month' || preset === 'year';

    return (
        <div className={`mx-auto w-full max-w-lg rounded-lg p-3 ${
            isDarkMode ? 'bg-gray-800 text-gray-100' : 'bg-stone-100 text-gray-900'
        }`}>
            <div className="mb-3 flex items-center gap-3">
                <button
                    type="button"
                    onClick={onClose}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        isDarkMode ? 'bg-gray-700 text-white' : 'bg-white text-gray-700 shadow-sm'
                    }`}
                    aria-label="통계 화면으로 돌아가기"
                >
                    <ArrowLeft size={19} />
                </button>
                <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-black">매출·지출 비교</h2>
                    <p className={`text-[11px] ${mutedClass}`}>실제 장부 기록을 기준으로 집계합니다.</p>
                </div>
            </div>

            <div className={`mb-3 flex rounded-xl p-1 ${isDarkMode ? 'bg-gray-900' : 'bg-gray-200'}`}>
                <button
                    type="button"
                    onClick={() => setMetric('rev')}
                    className={`flex-1 rounded-lg py-2 text-sm font-bold transition-colors ${
                        metric === 'rev'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    }`}
                >
                    매출
                </button>
                <button
                    type="button"
                    onClick={() => setMetric('exp')}
                    className={`flex-1 rounded-lg py-2 text-sm font-bold transition-colors ${
                        metric === 'exp'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    }`}
                >
                    지출
                </button>
            </div>

            <div className="no-scrollbar mb-3 flex flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain">
                {presets.map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        onClick={item.onClick}
                        className={
                            'shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ' +
                            (preset === item.key
                                ? 'border-yellow-500 bg-yellow-500 text-black'
                                : (isDarkMode
                                    ? 'border-gray-600 bg-gray-700 text-gray-200'
                                    : 'border-gray-200 bg-white text-gray-600'))
                        }
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {preset === 'month' && (
                <section className="mb-3 grid grid-cols-2 gap-2">
                    <label className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                        <span className={`block text-[11px] font-semibold ${mutedClass}`}>기준 월</span>
                        <select
                            aria-label="기준 월"
                            value={firstMonthKey}
                            onChange={(event) => {
                                const nextKey = event.target.value;
                                setFirstMonthKey(nextKey);
                                const parsed = parseYearMonthKey(nextKey);
                                const prev = shiftMonth(parsed.year, parsed.month, -1);
                                setSecondMonthKey(formatYearMonthKey(prev.year, prev.month));
                            }}
                            className={selectClass}
                        >
                            {monthOptions.map((key) => {
                                const { year, month } = parseYearMonthKey(key);
                                return <option key={key} value={key}>{year}년 {month}월</option>;
                            })}
                        </select>
                        {ranges.valid && (
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${mutedClass}`}>
                                {formatRangeText(ranges.first)}
                            </span>
                        )}
                    </label>
                    <label className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                        <span className={`block text-[11px] font-semibold ${mutedClass}`}>비교 월</span>
                        <select
                            aria-label="비교 월"
                            value={secondMonthKey}
                            onChange={(event) => setSecondMonthKey(event.target.value)}
                            className={selectClass}
                        >
                            {monthOptions.map((key) => {
                                const { year, month } = parseYearMonthKey(key);
                                return <option key={key} value={key}>{year}년 {month}월</option>;
                            })}
                        </select>
                        {ranges.valid && (
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${mutedClass}`}>
                                {formatRangeText(ranges.second)}
                            </span>
                        )}
                    </label>
                </section>
            )}

            {preset === 'custom' && (
                <section className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className={`min-w-0 rounded-xl border p-3 ${surfaceClass}`}>
                        <h3 className="mb-2 text-xs font-black">기준 기간</h3>
                        <div className="grid grid-cols-1 gap-2">
                            <DateField label="시작일" value={customStart} onChange={setCustomStart} isDarkMode={isDarkMode} />
                            <DateField label="종료일" value={customEnd} onChange={setCustomEnd} isDarkMode={isDarkMode} />
                        </div>
                    </div>
                    <div className={`min-w-0 rounded-xl border p-3 ${surfaceClass}`}>
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <h3 className="text-xs font-black">비교 기간</h3>
                            <label className="flex items-center gap-1 text-[10px] font-semibold">
                                <input
                                    type="checkbox"
                                    checked={autoPreviousPeriod}
                                    onChange={(event) => handleToggleAutoPrevious(event.target.checked)}
                                    className="accent-yellow-500"
                                />
                                직전 같은 기간
                            </label>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                            <DateField
                                label="시작일"
                                value={autoPreviousPeriod ? autoCompareStartValue : manualCompareStart}
                                onChange={setManualCompareStart}
                                disabled={autoPreviousPeriod}
                                isDarkMode={isDarkMode}
                            />
                            <DateField
                                label="종료일"
                                value={autoPreviousPeriod ? autoCompareEndValue : manualCompareEnd}
                                onChange={setManualCompareEnd}
                                disabled={autoPreviousPeriod}
                                isDarkMode={isDarkMode}
                            />
                        </div>
                    </div>
                </section>
            )}

            {preset === 'year' && years.length > 0 && (
                <section className="mb-3 grid grid-cols-2 gap-2">
                    <label className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                        <span className={`block whitespace-nowrap text-[11px] font-semibold ${mutedClass}`}>기준 연도</span>
                        <select
                            aria-label="기준 연도"
                            value={selectedFirstYear}
                            onChange={(event) => setFirstYear(Number(event.target.value))}
                            className={selectClass}
                        >
                            {years.map((year) => <option key={year} value={year}>{year}년</option>)}
                        </select>
                        {ranges.valid && (
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${mutedClass}`}>
                                {formatRangeText(ranges.first)}
                            </span>
                        )}
                    </label>
                    <label className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                        <span className={`block whitespace-nowrap text-[11px] font-semibold ${mutedClass}`}>비교 연도</span>
                        <select
                            aria-label="비교 연도"
                            value={selectedSecondYear}
                            onChange={(event) => setSecondYear(Number(event.target.value))}
                            disabled={years.length === 1}
                            className={`${selectClass} disabled:opacity-50`}
                        >
                            {years.map((year) => <option key={year} value={year}>{year}년</option>)}
                        </select>
                        {ranges.valid && years.length > 1 && (
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${mutedClass}`}>
                                {formatRangeText(ranges.second)}
                            </span>
                        )}
                    </label>
                </section>
            )}

            {preset === 'year' && years.length === 0 ? (
                <section className={`flex flex-col items-center rounded-2xl border px-4 py-8 text-center ${surfaceClass}`}>
                    <BarChart3 size={28} className={`mb-2 opacity-60 ${mutedClass}`} />
                    <p className="text-sm font-bold">연간 비교할 매출·지출 기록이 없습니다.</p>
                    <p className={`mt-1 text-xs ${mutedClass}`}>데이터 탭에서 장부를 입력하면 연도별 비교가 표시됩니다.</p>
                </section>
            ) : isYearBlockedBySingleYear ? (
                <section className={`flex flex-col items-center rounded-2xl border px-4 py-8 text-center ${surfaceClass}`}>
                    <BarChart3 size={28} className={`mb-2 opacity-60 ${mutedClass}`} />
                    <p className="text-sm font-bold">{selectedFirstYear}년 총 {metric === 'rev' ? '매출' : '지출'} {formatMoney(totalFirst)}</p>
                    <p className={`mt-1 text-xs ${mutedClass}`}>
                        기록이 있는 연도가 1개({selectedFirstYear}년)뿐이라 다른 연도와 비교할 수 없습니다.
                    </p>
                </section>
            ) : !ranges.valid ? (
                <section className={`rounded-2xl border p-5 text-center text-sm ${surfaceClass}`}>
                    {ranges.message}
                </section>
            ) : (
                <>
                    <section className={`mb-3 rounded-2xl border p-4 ${surfaceClass}`}>
                        {!hasInlinePeriodSelector && (
                            <div className={`mb-3 grid grid-cols-2 gap-3 border-b pb-3 ${dividerClass}`}>
                                <PeriodLabel title={ranges.first.title} range={ranges.first} mutedClass={mutedClass} />
                                <PeriodLabel title={ranges.second.title} range={ranges.second} align="right" mutedClass={mutedClass} />
                            </div>
                        )}
                        <div>
                            <p className={`text-xs font-semibold ${mutedClass}`}>
                                {ranges.first.title} 총 {metric === 'rev' ? '매출' : '지출'}
                            </p>
                            <p className="my-1 whitespace-nowrap text-[clamp(1rem,7vw,1.875rem)] font-black leading-tight tracking-tight tabular-nums">
                                {formatMoney(totalFirst)}
                            </p>
                            <span className={`inline-flex max-w-full whitespace-normal break-words rounded-full px-2.5 py-1 text-[11px] font-bold leading-tight ${trend.className}`}>
                                {trend.text}
                            </span>
                            <div className={`mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-[11px] sm:gap-3 sm:text-xs ${dividerClass}`}>
                                <div className="min-w-0">
                                    <p className={`truncate ${mutedClass}`}>{ranges.first.title}</p>
                                    <p className="mt-0.5 whitespace-nowrap text-xs font-bold tabular-nums sm:text-sm">{formatMoney(totalFirst)}</p>
                                </div>
                                <div className="min-w-0 text-right">
                                    <p className={`truncate ${mutedClass}`}>{ranges.second.title}</p>
                                    <p className="mt-0.5 whitespace-nowrap text-xs font-bold tabular-nums sm:text-sm">{formatMoney(totalSecond)}</p>
                                </div>
                            </div>
                        </div>
                    </section>

                    <section className={`rounded-2xl border p-4 ${surfaceClass}`}>
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="text-sm font-black">{metric === 'rev' ? '매출 항목 비교' : '지출 항목 비교'}</h3>
                            <div className={`flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[9px] ${mutedClass}`}>
                                <span className="flex items-center gap-1">
                                    <i className="h-2.5 w-2.5 rounded-sm bg-yellow-500" />
                                    {ranges.first.title}
                                </span>
                                <span className="flex items-center gap-1">
                                    <i className={`h-2.5 w-2.5 rounded-sm ${isDarkMode ? 'bg-gray-500' : 'bg-slate-300'}`} />
                                    {ranges.second.title}
                                </span>
                            </div>
                        </div>

                        {rows.length === 0 ? (
                            <div className="flex flex-col items-center py-7 text-center">
                                <BarChart3 size={28} className={`mb-2 opacity-60 ${mutedClass}`} />
                                <p className={`text-xs font-semibold ${mutedClass}`}>
                                    선택한 기간에 비교할 {metric === 'rev' ? '매출' : '지출'} 기록이 없습니다.
                                </p>
                                <p className={`mt-1 text-[11px] opacity-80 ${mutedClass}`}>
                                    데이터 탭에서 장부를 입력하면 항목별 비교 그래프가 표시됩니다.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {rows.map((row) => {
                                    const diff = row.firstAmount - row.secondAmount;
                                    const diffClass = diff === 0
                                        ? mutedClass
                                        : (diff > 0
                                            ? 'text-red-500 dark:text-red-400'
                                            : 'text-blue-500 dark:text-blue-400');

                                    return (
                                        <div key={row.name} className={`border-t pt-3 first:border-0 first:pt-0 ${dividerClass}`}>
                                            <div className="mb-2 flex items-center justify-between gap-2">
                                                <span className="min-w-0 truncate text-sm font-bold">{row.name}</span>
                                                <span className={`shrink-0 text-[10px] font-semibold tabular-nums ${diffClass}`}>
                                                    {diff === 0
                                                        ? '변동 없음'
                                                        : `차이 ${diff > 0 ? '+' : ''}${formatMoney(diff)}`}
                                                </span>
                                            </div>
                                            <div className="space-y-1.5">
                                                <div className="flex items-center gap-2">
                                                    <div className={`h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ${isDarkMode ? 'bg-gray-800' : 'bg-gray-100'}`}>
                                                        <div
                                                            className="h-full rounded-full bg-yellow-500 transition-all duration-300"
                                                            style={{ width: `${maxAmount > 0 ? (row.firstAmount / maxAmount) * 100 : 0}%` }}
                                                        />
                                                    </div>
                                                    <span className="w-[94px] shrink-0 text-right leading-tight tabular-nums">
                                                        <span className="block whitespace-nowrap text-[11px] font-bold">{formatMoney(row.firstAmount)}</span>
                                                        {metric === 'rev' && row.firstCount > 0 ? (
                                                            <span className={`mt-0.5 block whitespace-nowrap text-[9px] font-medium ${mutedClass}`}>
                                                                {formatNumber(row.firstCount)}건
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <div className={`h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ${isDarkMode ? 'bg-gray-800' : 'bg-gray-100'}`}>
                                                        <div
                                                            className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-gray-500' : 'bg-slate-300'}`}
                                                            style={{ width: `${maxAmount > 0 ? (row.secondAmount / maxAmount) * 100 : 0}%` }}
                                                        />
                                                    </div>
                                                    <span className="w-[94px] shrink-0 text-right leading-tight tabular-nums">
                                                        <span className="block whitespace-nowrap text-[11px] font-semibold">{formatMoney(row.secondAmount)}</span>
                                                        {metric === 'rev' && row.secondCount > 0 ? (
                                                            <span className={`mt-0.5 block whitespace-nowrap text-[9px] font-medium ${mutedClass}`}>
                                                                {formatNumber(row.secondCount)}건
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}
