import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { calculateData, getMonthlyDateRange } from '../../utils/calculator';

const formatNumber = (value) => (Number(value) || 0).toLocaleString('ko-KR');
const formatMoney = (value) => formatNumber(value) + '원';
const pad = (value) => String(value).padStart(2, '0');

const toDateKey = (date) => (
    date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
);

const parseLocalDate = (value) => {
    if (!value) return null;
    const parts = value.split('-').map(Number);
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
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

const previousMonth = (year, month) => (
    month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
);

const formatDate = (dateString) => {
    if (!dateString) return '-';
    const date = parseLocalDate(dateString);
    return date
        ? (date.getMonth() + 1) + '/' + date.getDate()
        : dateString;
};

const getTrend = (current, previous, metric) => {
    const difference = (Number(current) || 0) - (Number(previous) || 0);
    if (difference === 0) {
        return {
            text: '변동 없음',
            className: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
        };
    }

    const isFavorable = metric === 'rev' ? difference > 0 : difference < 0;
    const amountText = (difference > 0 ? '+' : '-') + formatMoney(Math.abs(difference));
    const percentText = previous > 0
        ? ' (' + (difference > 0 ? '+' : '') + ((difference / previous) * 100).toFixed(1) + '%)'
        : ' (비교 기간 기록 없음)';

    return {
        text: (difference > 0 ? '▲ 증가 ' : '▼ 감소 ') + amountText + percentText,
        className: isFavorable
            ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
            : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
    };
};

const PeriodLabel = ({ title, range, align = 'left', mutedClass }) => (
    <div className={align === 'right' ? 'min-w-0 text-right' : 'min-w-0'}>
        <p className="whitespace-nowrap text-xs font-black sm:text-sm">{title}</p>
        <p className={'mt-1 whitespace-nowrap text-[10px] leading-4 tracking-tight ' + mutedClass}>
            {formatDate(range.start)} ~ {formatDate(range.end)}
        </p>
    </div>
);

const DateField = ({ label, value, onChange, disabled, isDarkMode }) => (
    <label className="min-w-0">
        <span className="mb-1 block text-[11px] text-gray-500 dark:text-gray-400">{label}</span>
        <input
            type="date"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
            className={
                'w-full min-w-0 rounded-lg border px-2 py-2 text-xs outline-none ' +
                (isDarkMode
                    ? 'border-gray-600 bg-gray-900 text-white disabled:opacity-40'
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
    initialMode = 'monthly',
    initialYear,
    initialMonth,
    statisticsView = 'monthly',
    onProtectedTabClick,
    onClose
}) {
    const today = toDateKey(new Date());
    const baseYear = Number(initialYear) || new Date().getFullYear();
    const baseMonth = Math.min(12, Math.max(1, Number(initialMonth) || new Date().getMonth() + 1));
    const [metric, setMetric] = useState('rev');
    const [preset, setPreset] = useState(initialMode === 'yearly' ? 'year' : 'month');
    const [firstYear, setFirstYear] = useState(baseYear);
    const [secondYear, setSecondYear] = useState(baseYear - 1);
    const [customStart, setCustomStart] = useState(() => shiftDate(today, -6));
    const [customEnd, setCustomEnd] = useState(today);
    const [autoPreviousPeriod, setAutoPreviousPeriod] = useState(true);
    const [manualCompareStart, setManualCompareStart] = useState(() => shiftDate(today, -13));
    const [manualCompareEnd, setManualCompareEnd] = useState(() => shiftDate(today, -7));

    useEffect(() => {
        if (statisticsView === 'yearly' || statisticsView === 'cumulative') {
            const selected = Number(initialYear) || new Date().getFullYear();
            setPreset('year');
            setFirstYear(selected);
            setSecondYear(selected - 1);
        }
    }, [statisticsView, initialYear]);

    const years = useMemo(() => {
        const safeEntries = Array.isArray(entries) ? entries : [];
        const startDay = Number(monthlyStartDay) || 26;
        const endDay = Number(monthlyEndDay) || 25;
        const candidateYears = new Set();

        safeEntries.forEach((entry) => {
            const dateString = String((entry && entry.date) || '');
            const date = parseLocalDate(dateString);
            if (!date || toDateKey(date) !== dateString) return;

            const calendarYear = date.getFullYear();
            candidateYears.add(calendarYear);

            // 시작일이 종료일보다 늦은 정산 주기(예: 26일~25일)에서
            // 12월 시작일 이후 기록은 다음 정산 연도에 포함됩니다.
            if (
                startDay > endDay &&
                date.getMonth() === 11 &&
                date.getDate() >= startDay
            ) {
                candidateYears.add(calendarYear + 1);
            }
        });

        return Array.from(candidateYears)
            .filter((year) => {
                const firstRange = getMonthlyDateRange(year, 1, startDay, endDay);
                const lastRange = getMonthlyDateRange(year, 12, startDay, endDay);
                const yearEntries = safeEntries.filter((entry) =>
                    entry && entry.date >= firstRange.startStr && entry.date <= lastRange.endStr
                );
                if (yearEntries.length === 0) return false;

                const totals = calculateData(yearEntries, itemLabels);
                return (Number(totals.totalRevenue) || 0) > 0 ||
                    (Number(totals.totalExpenses) || 0) > 0;
            })
            .sort((a, b) => b - a);
    }, [entries, itemLabels, monthlyStartDay, monthlyEndDay]);

    const selectedFirstYear = years.includes(firstYear)
        ? firstYear
        : (years.includes(baseYear) ? baseYear : (years[0] || firstYear));
    const selectedSecondYear = years.includes(secondYear) && secondYear !== selectedFirstYear
        ? secondYear
        : (years.find((year) => year !== selectedFirstYear) || selectedFirstYear);

    const ranges = useMemo(() => {
        const startDay = Number(monthlyStartDay) || 26;
        const endDay = Number(monthlyEndDay) || 25;

        if (preset === 'month') {
            // 월간 비교는 택배메이트 정산 집계일로 계산한 전체 정산 기간을 그대로 비교합니다.
            const first = getMonthlyDateRange(baseYear, baseMonth, startDay, endDay);
            const priorMonth = previousMonth(baseYear, baseMonth);
            const second = getMonthlyDateRange(priorMonth.year, priorMonth.month, startDay, endDay);

            return {
                valid: true,
                first: { start: first.startStr, end: first.endStr, title: '이번 정산 기간' },
                second: { start: second.startStr, end: second.endStr, title: '이전 정산 기간' }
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
            const firstStart = getMonthlyDateRange(selectedFirstYear, 1, startDay, endDay).startStr;
            const firstEnd = getMonthlyDateRange(selectedFirstYear, 12, startDay, endDay).endStr;
            const secondStart = getMonthlyDateRange(selectedSecondYear, 1, startDay, endDay).startStr;
            const secondEnd = getMonthlyDateRange(selectedSecondYear, 12, startDay, endDay).endStr;
            return {
                valid: true,
                first: { start: firstStart, end: firstEnd, title: selectedFirstYear + '년' },
                second: { start: secondStart, end: secondEnd, title: selectedSecondYear + '년' }
            };
        }

        const firstValid = Boolean(customStart && customEnd && customStart <= customEnd);
        if (!firstValid) return { valid: false, message: '기준 기간을 올바르게 입력해 주세요.' };

        const duration = inclusiveDays(customStart, customEnd);
        const autoEnd = shiftDate(customStart, -1);
        const autoStart = shiftDate(autoEnd, -(duration - 1));
        const secondStart = autoPreviousPeriod ? autoStart : manualCompareStart;
        const secondEnd = autoPreviousPeriod ? autoEnd : manualCompareEnd;
        const secondValid = Boolean(secondStart && secondEnd && secondStart <= secondEnd);

        if (!secondValid) return { valid: false, message: '비교 기간을 올바르게 입력해 주세요.' };

        return {
            valid: true,
            first: { start: customStart, end: customEnd, title: '기준 기간' },
            second: { start: secondStart, end: secondEnd, title: '비교 기간' }
        };
    }, [
        preset, monthlyStartDay, monthlyEndDay, baseYear, baseMonth, today,
        selectedFirstYear, selectedSecondYear, customStart, customEnd,
        autoPreviousPeriod, manualCompareStart, manualCompareEnd
    ]);

    const firstPeriod = useMemo(() => {
        if (!ranges.valid) return null;
        const filteredEntries = (Array.isArray(entries) ? entries : []).filter((entry) =>
            entry && entry.date >= ranges.first.start && entry.date <= ranges.first.end
        );
        return calculateData(filteredEntries, itemLabels);
    }, [entries, itemLabels, ranges]);

    const secondPeriod = useMemo(() => {
        if (!ranges.valid) return null;
        const filteredEntries = (Array.isArray(entries) ? entries : []).filter((entry) =>
            entry && entry.date >= ranges.second.start && entry.date <= ranges.second.end
        );
        return calculateData(filteredEntries, itemLabels);
    }, [entries, itemLabels, ranges]);

    const names = useMemo(() => {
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
        return Array.from(allNames).sort((a, b) => {
            const aOrder = order.has(a) ? order.get(a) : 100;
            const bOrder = order.has(b) ? order.get(b) : 100;
            return aOrder === bOrder ? a.localeCompare(b, 'ko') : aOrder - bOrder;
        });
    }, [firstPeriod, secondPeriod, metric, itemLabels]);

    const rows = useMemo(() => {
        if (!firstPeriod || !secondPeriod) return [];
        const firstMap = metric === 'rev' ? firstPeriod.revenueDetails : firstPeriod.expenseDetails;
        const secondMap = metric === 'rev' ? secondPeriod.revenueDetails : secondPeriod.expenseDetails;
        return names.map((name) => {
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
    }, [firstPeriod, secondPeriod, metric, names]);

    const totalFirst = firstPeriod
        ? (metric === 'rev' ? firstPeriod.totalRevenue : firstPeriod.totalExpenses)
        : 0;
    const totalSecond = secondPeriod
        ? (metric === 'rev' ? secondPeriod.totalRevenue : secondPeriod.totalExpenses)
        : 0;
    const maxAmount = rows.reduce((maximum, row) => Math.max(
        maximum, row.firstAmount, row.secondAmount
    ), 0);
    const trend = getTrend(totalFirst, totalSecond, metric);
    const surfaceClass = isDarkMode
        ? 'border-gray-700 bg-gray-800 text-gray-100'
        : 'border-gray-200 bg-white text-gray-900';
    const mutedClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';

    const handleAnnualClick = () => {
        if (statisticsView === 'yearly' || statisticsView === 'cumulative') {
            setPreset('year');
        } else if (onProtectedTabClick) {
            onProtectedTabClick('yearly');
        } else {
            setPreset('year');
        }
    };

    const presets = [
        { key: 'month', label: '이번 달 vs 지난달', onClick: () => setPreset('month') },
        { key: 'week', label: '이번 주 vs 지난주', onClick: () => setPreset('week') },
        { key: 'day', label: '오늘 vs 어제', onClick: () => setPreset('day') },
        { key: 'custom', label: '직접 설정', onClick: () => setPreset('custom') },
        { key: 'year', label: '연간 비교', onClick: handleAnnualClick }
    ];

    return (
        <div className={'mx-auto w-full max-w-lg rounded-lg p-3 ' + (
            isDarkMode ? 'bg-gray-800 text-gray-100' : 'bg-stone-100 text-gray-900'
        )}>
            <div className="mb-3 flex items-center gap-3">
                <button
                    type="button"
                    onClick={onClose}
                    className={'flex h-9 w-9 shrink-0 items-center justify-center rounded-full ' + (
                        isDarkMode ? 'bg-gray-700 text-white' : 'bg-white text-gray-700'
                    )}
                    aria-label="통계 화면으로 돌아가기"
                >
                    <ArrowLeft size={19} />
                </button>
                <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-black">매출·지출 비교</h2>
                    <p className={'text-[11px] ' + mutedClass}>실제 장부 기록을 기준으로 집계합니다.</p>
                </div>
            </div>

            <div className={'mb-3 flex rounded-xl p-1 ' + (
                isDarkMode ? 'bg-gray-900' : 'bg-gray-200'
            )}>
                <button
                    type="button"
                    onClick={() => setMetric('rev')}
                    className={'flex-1 rounded-lg py-2.5 text-sm font-bold ' + (
                        metric === 'rev'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    )}
                >
                    매출
                </button>
                <button
                    type="button"
                    onClick={() => setMetric('exp')}
                    className={'flex-1 rounded-lg py-2.5 text-sm font-bold ' + (
                        metric === 'exp'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    )}
                >
                    지출
                </button>
            </div>

            <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
                {presets.map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        onClick={item.onClick}
                        className={
                            'shrink-0 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-bold transition-colors ' +
                            (preset === item.key
                                ? 'border-yellow-500 bg-yellow-500 text-black'
                                : (isDarkMode
                                    ? 'border-gray-600 bg-gray-800 text-gray-300'
                                    : 'border-gray-200 bg-white text-gray-600'))
                        }
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {preset === 'custom' && (
                <section className={'mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2'}>
                    <div className={'min-w-0 rounded-xl border p-3 ' + surfaceClass}>
                        <h3 className="mb-2 text-xs font-black">기준 기간</h3>
                        <div className="grid grid-cols-1 gap-2">
                            <DateField label="시작일" value={customStart} onChange={setCustomStart} isDarkMode={isDarkMode} />
                            <DateField label="종료일" value={customEnd} onChange={setCustomEnd} isDarkMode={isDarkMode} />
                        </div>
                    </div>
                    <div className={'min-w-0 rounded-xl border p-3 ' + surfaceClass}>
                        <h3 className="mb-2 text-xs font-black">비교 기간</h3>
                        <label className="mb-2 flex items-center gap-1 text-[10px] font-semibold">
                            <input
                                type="checkbox"
                                checked={autoPreviousPeriod}
                                onChange={(event) => setAutoPreviousPeriod(event.target.checked)}
                                className="accent-yellow-500"
                            />
                            직전 같은 기간
                        </label>
                        <div className="grid grid-cols-1 gap-2">
                            <DateField
                                label="시작일"
                                value={autoPreviousPeriod ? shiftDate(customStart, -inclusiveDays(customStart, customEnd)) : manualCompareStart}
                                onChange={setManualCompareStart}
                                disabled={autoPreviousPeriod}
                                isDarkMode={isDarkMode}
                            />
                            <DateField
                                label="종료일"
                                value={autoPreviousPeriod ? shiftDate(customStart, -1) : manualCompareEnd}
                                onChange={setManualCompareEnd}
                                disabled={autoPreviousPeriod}
                                isDarkMode={isDarkMode}
                            />
                        </div>
                    </div>
                </section>
            )}

            {preset === 'year' && years.length > 0 && (
                <section className={'mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2'}>
                    <div className={'min-w-0 rounded-xl border p-3 ' + surfaceClass}>
                        <label className="block whitespace-nowrap text-[11px] font-semibold text-gray-500 dark:text-gray-400">기준 연도</label>
                        <select
                            value={selectedFirstYear}
                            onChange={(event) => setFirstYear(Number(event.target.value))}
                            className={'mt-1 w-full min-w-0 rounded-lg border px-2 py-2 text-sm font-bold ' + (
                                isDarkMode ? 'border-gray-600 bg-gray-900 text-white' : 'border-gray-200 bg-gray-50'
                            )}
                        >
                            {years.map((year) => <option key={year} value={year}>{year}년</option>)}
                        </select>
                    </div>
                    <div className={'min-w-0 rounded-xl border p-3 ' + surfaceClass}>
                        <label className="block whitespace-nowrap text-[11px] font-semibold text-gray-500 dark:text-gray-400">비교 연도</label>
                        <select
                            value={selectedSecondYear}
                            onChange={(event) => setSecondYear(Number(event.target.value))}
                            className={'mt-1 w-full min-w-0 rounded-lg border px-2 py-2 text-sm font-bold ' + (
                                isDarkMode ? 'border-gray-600 bg-gray-900 text-white' : 'border-gray-200 bg-gray-50'
                            )}
                        >
                            {years.map((year) => <option key={year} value={year}>{year}년</option>)}
                        </select>
                    </div>
                    {years.length === 1 && (
                        <p className={'col-span-full text-center text-[11px] ' + mutedClass}>
                            기록이 있는 연도가 1개라 다른 연도와 비교할 수 없습니다.
                        </p>
                    )}
                </section>
            )}

            {preset === 'year' && years.length === 0 ? (
                <section className={'rounded-xl border p-4 text-center text-sm ' + surfaceClass}>
                    연간 비교할 매출·지출 기록이 없습니다.
                </section>
            ) : !ranges.valid ? (
                <section className={'rounded-xl border p-4 text-center text-sm ' + surfaceClass}>
                    {ranges.message}
                </section>
            ) : (
                <>
                    <section className={'mb-3 rounded-2xl border p-4 ' + surfaceClass}>
                        <div className="mb-3 grid grid-cols-2 gap-3">
                            <PeriodLabel title={ranges.first.title} range={ranges.first} mutedClass={mutedClass} />
                            <PeriodLabel title={ranges.second.title} range={ranges.second} align="right" mutedClass={mutedClass} />
                        </div>
                        <div className={'border-t pt-3 ' + (isDarkMode ? 'border-gray-700' : 'border-gray-100')}>
                            <p className={'text-xs font-semibold ' + mutedClass}>
                                기준 기간 총 {metric === 'rev' ? '매출' : '지출'}
                            </p>
                            <p className="my-1 whitespace-nowrap text-[clamp(1rem,7vw,1.875rem)] font-black leading-tight tracking-tight tabular-nums">
                                {formatMoney(totalFirst)}
                            </p>
                            <span className={'inline-flex max-w-full whitespace-normal break-words rounded-full px-2.5 py-1 text-[11px] font-bold leading-tight ' + trend.className}>
                                {trend.text}
                            </span>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:gap-3 sm:text-xs">
                                <div>
                                    <p className={'whitespace-nowrap ' + mutedClass}>{ranges.first.title}</p>
                                    <p className="mt-0.5 whitespace-nowrap text-xs font-bold tabular-nums sm:text-sm">{formatMoney(totalFirst)}</p>
                                </div>
                                <div className="text-right">
                                    <p className={'whitespace-nowrap ' + mutedClass}>{ranges.second.title}</p>
                                    <p className="mt-0.5 whitespace-nowrap text-xs font-bold tabular-nums sm:text-sm">{formatMoney(totalSecond)}</p>
                                </div>
                            </div>
                        </div>
                    </section>

                    <section className={'rounded-2xl border p-4 ' + surfaceClass}>
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="text-sm font-black">{metric === 'rev' ? '매출 항목 비교' : '지출 항목 비교'}</h3>
                            <div className={'flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[9px] ' + mutedClass}>
                                <span className="flex items-center gap-1">
                                    <i className="h-2.5 w-2.5 rounded-sm bg-yellow-500" />
                                    {ranges.first.title}
                                </span>
                                <span className="flex items-center gap-1">
                                    <i className={'h-2.5 w-2.5 rounded-sm ' + (isDarkMode ? 'bg-gray-500' : 'bg-slate-300')} />
                                    {ranges.second.title}
                                </span>
                            </div>
                        </div>

                        {rows.length === 0 ? (
                            <p className={'py-8 text-center text-xs ' + mutedClass}>
                                선택한 기간에 비교할 {metric === 'rev' ? '매출' : '지출'} 기록이 없습니다.
                            </p>
                        ) : (
                            <div className="space-y-4">
                                {rows.map((row) => (
                                    <div key={row.name} className="border-t border-gray-100 pt-3 first:border-0 first:pt-0 dark:border-gray-700">
                                        <div className="mb-2 flex items-center justify-between gap-2">
                                            <span className="min-w-0 truncate text-sm font-bold">{row.name}</span>
                                            <span className={'shrink-0 text-[10px] ' + mutedClass}>
                                                차이 {row.firstAmount - row.secondAmount > 0 ? '+' : ''}
                                                {formatMoney(row.firstAmount - row.secondAmount)}
                                            </span>
                                        </div>
                                        <div className="space-y-1.5">
                                            <div className="flex items-center gap-2">
                                                <div className={'h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ' + (
                                                    isDarkMode ? 'bg-gray-700' : 'bg-gray-100'
                                                )}>
                                                    <div
                                                        className="h-full rounded-full bg-yellow-500 transition-all duration-300"
                                                        style={{ width: (maxAmount > 0 ? (row.firstAmount / maxAmount) * 100 : 0) + '%' }}
                                                    />
                                                </div>
                                                <span className="w-[94px] shrink-0 text-right leading-tight tabular-nums">
                                                    <span className="block whitespace-nowrap text-[11px] font-bold">{formatMoney(row.firstAmount)}</span>
                                                    {metric === 'rev' && row.firstCount > 0
                                                        ? <span className={'mt-0.5 block whitespace-nowrap text-[9px] font-medium ' + mutedClass}>{formatNumber(row.firstCount)}건</span>
                                                        : null}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <div className={'h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ' + (
                                                    isDarkMode ? 'bg-gray-700' : 'bg-gray-100'
                                                )}>
                                                    <div
                                                        className={'h-full rounded-full transition-all duration-300 ' + (
                                                            isDarkMode ? 'bg-gray-500' : 'bg-slate-300'
                                                        )}
                                                        style={{ width: (maxAmount > 0 ? (row.secondAmount / maxAmount) * 100 : 0) + '%' }}
                                                    />
                                                </div>
                                                <span className="w-[94px] shrink-0 text-right leading-tight tabular-nums">
                                                    <span className="block whitespace-nowrap text-[11px] font-semibold">{formatMoney(row.secondAmount)}</span>
                                                    {metric === 'rev' && row.secondCount > 0
                                                        ? <span className={'mt-0.5 block whitespace-nowrap text-[9px] font-medium ' + mutedClass}>{formatNumber(row.secondCount)}건</span>
                                                        : null}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}
