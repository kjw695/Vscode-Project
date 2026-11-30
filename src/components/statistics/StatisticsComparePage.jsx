import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { calculateData, getMonthlyDateRange } from '../../utils/calculator';

const formatNumber = (value) => (Number(value) || 0).toLocaleString('ko-KR');
const formatMoney = (value) => formatNumber(value) + '원';

const getPeriodRange = (mode, year, month, startDay, endDay) => {
    if (mode === 'monthly') {
        return getMonthlyDateRange(year, month, startDay, endDay);
    }

    const firstMonth = getMonthlyDateRange(year, 1, startDay, endDay);
    const lastMonth = getMonthlyDateRange(year, 12, startDay, endDay);
    return {
        startStr: firstMonth.startStr,
        endStr: lastMonth.endStr
    };
};

const formatDate = (dateString) => {
    if (!dateString) return '-';
    const date = new Date(dateString + 'T12:00:00');
    return Number.isNaN(date.getTime())
        ? dateString
        : date.toLocaleDateString('ko-KR');
};

const PeriodSelector = ({
    title,
    year,
    month,
    years,
    mode,
    onYearChange,
    onMonthChange,
    isDarkMode
}) => {
    const selectClass = 'min-w-0 w-full rounded-lg border px-2.5 py-2.5 text-sm font-semibold outline-none ' +
        (isDarkMode
            ? 'border-gray-600 bg-gray-800 text-white'
            : 'border-gray-200 bg-white text-gray-900');

    return (
        <section className={'min-w-0 rounded-xl border p-3 ' + (
            isDarkMode ? 'border-gray-700 bg-gray-800' : 'border-gray-200 bg-white'
        )}>
            <h3 className="mb-2 text-sm font-bold">{title}</h3>
            <div className={mode === 'monthly' ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1'}>
                <label className="min-w-0">
                    <span className="mb-1 block text-[11px] text-gray-500 dark:text-gray-400">연도</span>
                    <select
                        value={year}
                        onChange={(event) => onYearChange(Number(event.target.value))}
                        className={selectClass}
                    >
                        {years.map((value) => (
                            <option key={value} value={value}>{value}년</option>
                        ))}
                    </select>
                </label>
                {mode === 'monthly' && (
                    <label className="min-w-0">
                        <span className="mb-1 block text-[11px] text-gray-500 dark:text-gray-400">월</span>
                        <select
                            value={month}
                            onChange={(event) => onMonthChange(Number(event.target.value))}
                            className={selectClass}
                        >
                            {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
                                <option key={value} value={value}>{value}월</option>
                            ))}
                        </select>
                    </label>
                )}
            </div>
        </section>
    );
};

const getDifferenceText = (currentValue, previousValue) => {
    const difference = (Number(currentValue) || 0) - (Number(previousValue) || 0);
    const sign = difference > 0 ? '+' : '';
    if (previousValue === 0) {
        return difference === 0 ? '차이 없음' : '차이 ' + sign + formatNumber(difference);
    }
    const percent = (difference / Math.abs(previousValue)) * 100;
    return '차이 ' + sign + formatNumber(difference) + ' (' + (percent > 0 ? '+' : '') + percent.toFixed(1) + '%)';
};

const formatSignedDifference = (firstValue, secondValue) => {
    const difference = (Number(firstValue) || 0) - (Number(secondValue) || 0);
    return (difference > 0 ? '+' : '') + formatNumber(difference);
};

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
    const currentYear = new Date().getFullYear();
    const safeInitialYear = Number(initialYear) || currentYear;
    const safeInitialMonth = Math.min(12, Math.max(1, Number(initialMonth) || new Date().getMonth() + 1));
    const [compareMode, setCompareMode] = useState(initialMode === 'yearly' ? 'yearly' : 'monthly');
    const [firstYear, setFirstYear] = useState(safeInitialYear);
    const [firstMonth, setFirstMonth] = useState(safeInitialMonth);
    const [secondYear, setSecondYear] = useState(safeInitialYear - 1);
    const [secondMonth, setSecondMonth] = useState(safeInitialMonth);

    useEffect(() => {
        if (statisticsView === 'yearly' || statisticsView === 'cumulative') {
            setCompareMode('yearly');
        }
    }, [statisticsView]);

    const handleYearlyModeClick = () => {
        if (statisticsView === 'yearly' || statisticsView === 'cumulative') {
            setCompareMode('yearly');
            return;
        }
        if (onProtectedTabClick) {
            onProtectedTabClick('yearly');
        } else {
            setCompareMode('yearly');
        }
    };

    const years = useMemo(() => {
        const minimumEntryYear = (Array.isArray(entries) ? entries : []).reduce((minimum, entry) => {
            const year = Number(String(entry?.date || '').slice(0, 4));
            return year >= 1900 && year <= currentYear + 1
                ? Math.min(minimum, year)
                : minimum;
        }, currentYear - 10);
        const firstYearOption = Math.min(minimumEntryYear, currentYear - 10);
        return Array.from(
            { length: currentYear + 1 - firstYearOption + 1 },
            (_, index) => String(currentYear + 1 - index)
        );
    }, [entries, currentYear]);

    const firstPeriod = useMemo(() => {
        const range = getPeriodRange(
            compareMode,
            firstYear,
            firstMonth,
            Number(monthlyStartDay) || 26,
            Number(monthlyEndDay) || 25
        );
        const filteredEntries = (Array.isArray(entries) ? entries : []).filter((entry) =>
            entry?.date >= range.startStr && entry?.date <= range.endStr
        );
        return {
            ...calculateData(filteredEntries, itemLabels),
            range,
            title: compareMode === 'monthly'
                ? firstYear + '년 ' + firstMonth + '월'
                : firstYear + '년'
        };
    }, [entries, itemLabels, compareMode, firstYear, firstMonth, monthlyStartDay, monthlyEndDay]);

    const secondPeriod = useMemo(() => {
        const range = getPeriodRange(
            compareMode,
            secondYear,
            secondMonth,
            Number(monthlyStartDay) || 26,
            Number(monthlyEndDay) || 25
        );
        const filteredEntries = (Array.isArray(entries) ? entries : []).filter((entry) =>
            entry?.date >= range.startStr && entry?.date <= range.endStr
        );
        return {
            ...calculateData(filteredEntries, itemLabels),
            range,
            title: compareMode === 'monthly'
                ? secondYear + '년 ' + secondMonth + '월'
                : secondYear + '년'
        };
    }, [entries, itemLabels, compareMode, secondYear, secondMonth, monthlyStartDay, monthlyEndDay]);

    const surfaceClass = isDarkMode
        ? 'border-gray-700 bg-gray-800 text-gray-100'
        : 'border-gray-200 bg-white text-gray-900';
    const mutedClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';
    const revenueNames = useMemo(() => {
        const names = new Set([
            ...Object.keys(firstPeriod.revenueDetails || {}),
            ...Object.keys(secondPeriod.revenueDetails || {})
        ]);
        const preferredNames = [
            itemLabels.deliveryCount || '배송',
            itemLabels.deliveryInterruptionAmount || '중단',
            itemLabels.returnCount || '반품',
            itemLabels.freshBagCount100 || itemLabels.freshBagCount200 || itemLabels.freshBagCount || '프레시백'
        ];
        const order = new Map(preferredNames.map((name, index) => [name, index]));
        return Array.from(names).sort((a, b) => {
            const aOrder = order.has(a) ? order.get(a) : 100;
            const bOrder = order.has(b) ? order.get(b) : 100;
            return aOrder === bOrder ? a.localeCompare(b, 'ko') : aOrder - bOrder;
        });
    }, [firstPeriod.revenueDetails, secondPeriod.revenueDetails, itemLabels]);

    const expenseNames = useMemo(() => Array.from(new Set([
        ...Object.keys(firstPeriod.expenseDetails || {}),
        ...Object.keys(secondPeriod.expenseDetails || {})
    ])).sort((a, b) => a.localeCompare(b, 'ko')), [
        firstPeriod.expenseDetails,
        secondPeriod.expenseDetails
    ]);

    const summaryRows = [
        { label: '매출', first: firstPeriod.totalRevenue, second: secondPeriod.totalRevenue },
        { label: '지출', first: firstPeriod.totalExpenses, second: secondPeriod.totalExpenses },
        { label: '순이익', first: firstPeriod.netProfit, second: secondPeriod.netProfit, strong: true }
    ];

    const renderPeriodDetails = (period) => (
        <p className={'mt-1 text-[10px] leading-4 ' + mutedClass}>
            {formatDate(period.range.startStr)} ~ {formatDate(period.range.endStr)}
        </p>
    );

    return (
        <div className={'mx-auto w-full max-w-lg rounded-lg p-3 ' + (
            isDarkMode ? 'bg-gray-800 text-gray-100' : 'bg-stone-100 text-gray-900'
        )}>
            <div className="mb-4 flex items-center gap-3">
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
                <h2 className="text-lg font-black">통계 비교</h2>
            </div>

            <div className={'mb-3 grid grid-cols-2 gap-1 rounded-xl p-1 ' + (
                isDarkMode ? 'bg-gray-900' : 'bg-gray-200'
            )}>
                <button
                    type="button"
                    onClick={() => setCompareMode('monthly')}
                    className={'rounded-lg py-2 text-sm font-bold ' + (
                        compareMode === 'monthly'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    )}
                >
                    월간 비교
                </button>
                <button
                    type="button"
                    onClick={handleYearlyModeClick}
                    className={'rounded-lg py-2 text-sm font-bold ' + (
                        compareMode === 'yearly'
                            ? (isDarkMode ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm')
                            : mutedClass
                    )}
                >
                    연간 비교
                </button>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2">
                <PeriodSelector
                    title="비교 기간 1"
                    year={firstYear}
                    month={firstMonth}
                    years={years}
                    mode={compareMode}
                    onYearChange={setFirstYear}
                    onMonthChange={setFirstMonth}
                    isDarkMode={isDarkMode}
                />
                <PeriodSelector
                    title="비교 기간 2"
                    year={secondYear}
                    month={secondMonth}
                    years={years}
                    mode={compareMode}
                    onYearChange={setSecondYear}
                    onMonthChange={setSecondMonth}
                    isDarkMode={isDarkMode}
                />
            </div>

            <section className={'mb-3 rounded-xl border p-3 ' + surfaceClass}>
                <div className="mb-3 grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                        <p className="text-sm font-black">{firstPeriod.title}</p>
                        {renderPeriodDetails(firstPeriod)}
                    </div>
                    <div className="min-w-0 text-right">
                        <p className="text-sm font-black">{secondPeriod.title}</p>
                        {renderPeriodDetails(secondPeriod)}
                    </div>
                </div>
                <div className="space-y-3">
                    {summaryRows.map((row) => (
                        <div key={row.label} className="border-t border-gray-200 pt-2 first:border-0 first:pt-0 dark:border-gray-700">
                            <div className="grid grid-cols-[52px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
                                <span className={'text-sm ' + (row.strong ? 'font-black' : 'font-semibold')}>{row.label}</span>
                                <span className={'text-right tabular-nums ' + (row.strong ? 'text-base font-black' : 'text-sm font-bold')}>
                                    {formatMoney(row.first)}
                                </span>
                                <span className={'text-right tabular-nums ' + (row.strong ? 'text-base font-black' : 'text-sm font-bold')}>
                                    {formatMoney(row.second)}
                                </span>
                            </div>
                            <p className={'mt-1 text-right text-[11px] tabular-nums ' + mutedClass}>
                                {getDifferenceText(row.first, row.second)}
                            </p>
                        </div>
                    ))}
                </div>
            </section>

            <section className={'mb-3 rounded-xl border p-3 ' + surfaceClass}>
                <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-black">매출 항목 및 수량 비교</h3>
                    <span className={'text-[10px] ' + mutedClass}>수량 · 금액</span>
                </div>
                {revenueNames.length === 0 ? (
                    <p className={'py-4 text-center text-xs ' + mutedClass}>비교할 매출 항목이 없습니다.</p>
                ) : (
                    <div className="space-y-2">
                        {revenueNames.map((name) => {
                            const first = firstPeriod.revenueDetails?.[name] || { count: 0, amount: 0 };
                            const second = secondPeriod.revenueDetails?.[name] || { count: 0, amount: 0 };
                            return (
                                <div key={name} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 border-t border-gray-200 pt-2 first:border-0 first:pt-0 dark:border-gray-700">
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-bold">{name}</p>
                                        <p className="mt-1 text-sm font-black tabular-nums">{formatNumber(first.count)}개</p>
                                        <p className={'text-[11px] tabular-nums ' + mutedClass}>{formatMoney(first.amount)}</p>
                                    </div>
                                    <div className="min-w-0 text-right">
                                        <p className="truncate text-xs font-bold">{name}</p>
                                        <p className="mt-1 text-sm font-black tabular-nums">{formatNumber(second.count)}개</p>
                                        <p className={'text-[11px] tabular-nums ' + mutedClass}>{formatMoney(second.amount)}</p>
                                    </div>
                                    <p className={'col-span-2 text-right text-[10px] tabular-nums ' + mutedClass}>
                                        수량 차이 {formatSignedDifference(first.count, second.count)}개 · 금액 차이 {formatSignedDifference(first.amount, second.amount)}원
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            <section className={'rounded-xl border p-3 ' + surfaceClass}>
                <h3 className="mb-2 text-sm font-black">지출 항목 비교</h3>
                {expenseNames.length === 0 ? (
                    <p className={'py-4 text-center text-xs ' + mutedClass}>비교할 지출 항목이 없습니다.</p>
                ) : (
                    <div className="space-y-2">
                        {expenseNames.map((name) => {
                            const first = firstPeriod.expenseDetails?.[name] || { amount: 0 };
                            const second = secondPeriod.expenseDetails?.[name] || { amount: 0 };
                            return (
                                <div key={name} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 border-t border-gray-200 pt-2 first:border-0 first:pt-0 dark:border-gray-700">
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-bold">{name}</p>
                                        <p className="mt-1 text-sm font-black tabular-nums">{formatMoney(first.amount)}</p>
                                    </div>
                                    <div className="min-w-0 text-right">
                                        <p className="truncate text-xs font-bold">{name}</p>
                                        <p className="mt-1 text-sm font-black tabular-nums">{formatMoney(second.amount)}</p>
                                    </div>
                                    <p className={'col-span-2 text-right text-[10px] tabular-nums ' + mutedClass}>
                                        금액 차이 {formatSignedDifference(first.amount, second.amount)}원
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>
        </div>
    );
}
