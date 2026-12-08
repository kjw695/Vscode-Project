import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    ArrowRightLeft,
    BarChart2,
    BarChart3,
    Barcode,
    Bell,
    BookOpen,
    Calculator,
    Calendar,
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    ClipboardCheck,
    Cloud,
    CreditCard,
    Database,
    Download,
    FileText,
    Home,
    LayoutGrid,
    Link2,
    List,
    LogOut,
    Maximize2,
    Menu,
    MoreHorizontal,
    Plus,
    Printer,
    RefreshCw,
    Save,
    Search,
    Settings,
    ShieldCheck,
    Sparkles,
    Target,
    Trash2,
    Truck,
    Upload,
    User,
    Users,
    CircleDollarSign
} from 'lucide-react';

// 갤럭시 S26 기본형 기준 논리 화면 크기 (1080x2340, 3x DPR, 19.5:9 비율)
export const S26_VIEWPORT_WIDTH = 360;
export const S26_VIEWPORT_HEIGHT = 780;
export const SUMMARY_VIEWPORT_HEIGHT = 530;

// 설명 번호 핀과 목업 내부 강조 배지를 동일 색상의 원형 번호로 맞춥니다.
export const PinBadge = ({ num, color = 'blue', active = false }) => {
    const palette = {
        blue: 'bg-blue-600 text-white',
        amber: 'bg-amber-500 text-black',
        emerald: 'bg-emerald-600 text-white',
        purple: 'bg-purple-600 text-white'
    };
    return (
        <span
            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-black shadow-sm transition-transform ${
                palette[color] || palette.blue
            } ${active ? 'scale-110 ring-2 ring-yellow-300' : ''}`}
        >
            {num}
        </span>
    );
};

const BOTTOM_NAV_TABS = [
    { key: 'data', label: '데이터', Icon: List },
    { key: 'statistics', label: '통계', Icon: BarChart2 },
    { key: 'home', label: '홈', Icon: Home },
    { key: 'search', label: '검색', Icon: Search },
    { key: 'more', label: '더보기', Icon: MoreHorizontal }
];

// 실제 택배메이트 앱 화면과 동일한 구성·색상·배치를 갤럭시 S26(360×780) 캔버스에 렌더링합니다.
export default function UserGuidePhoneMockup({
    pageId,
    isDarkMode,
    activePin = null,
    onSelectPin,
    onExpand,
    expanded = false
}) {
    const dark = Boolean(isDarkMode);
    const wrapperRef = useRef(null);
    const screenRef = useRef(null);
    const [scale, setScale] = useState(expanded ? 0.92 : 0.84);
    const [pinScrollDirection, setPinScrollDirection] = useState(null); // 'above' | 'below' | null
    const [entryFormType, setEntryFormType] = useState('income');
    const [compareViewMode, setCompareViewMode] = useState('compare');
    const [compareMetric, setCompareMetric] = useState('rev');
    const [searchSubView, setSearchSubView] = useState('search');
    const [memoOnlyPreview, setMemoOnlyPreview] = useState(false);
    const [inspectionSubView, setInspectionSubView] = useState('inspection');
    const [accountSubView, setAccountSubView] = useState('account');

    // 장을 이동할 때마다 각 목업 하위 탭을 기본 화면으로 초기화합니다.
    useEffect(() => {
        setEntryFormType('income');
        setCompareViewMode('compare');
        setCompareMetric('rev');
        setSearchSubView('search');
        setMemoOnlyPreview(false);
        setInspectionSubView('inspection');
        setAccountSubView('account');
    }, [pageId]);

    // 아래 설명 번호를 누르면 해당 번호가 있는 실제 화면 탭으로 자연스럽게 전환합니다.
    useEffect(() => {
        if (pageId === 'compare') {
            if (activePin === 1) setCompareViewMode('stats');
            else if (activePin === 2 || activePin === 3) setCompareViewMode('compare');
        } else if (pageId === 'searchData') {
            if (activePin === 1) setSearchSubView('search');
            else if (activePin === 2 || activePin === 3) setSearchSubView('data');
        } else if (pageId === 'inspection') {
            if (activePin === 1) setInspectionSubView('inspection');
            else if (activePin === 2) setInspectionSubView('return');
        } else if (pageId === 'accountTeam') {
            if (activePin === 1) setAccountSubView('account');
            else if (activePin === 2) setAccountSubView('team');
        }
    }, [pageId, activePin]);

    const viewportHeight = expanded ? S26_VIEWPORT_HEIGHT : SUMMARY_VIEWPORT_HEIGHT;

    useEffect(() => {
        const updateScale = () => {
            const availableWidth = wrapperRef.current?.clientWidth || S26_VIEWPORT_WIDTH;
            const widthRatio = Math.min(1, availableWidth / S26_VIEWPORT_WIDTH);

            if (expanded && typeof window !== 'undefined') {
                const maxDialogHeight = Math.max(440, window.innerHeight - 190);
                const heightRatio = maxDialogHeight / S26_VIEWPORT_HEIGHT;
                setScale(Math.max(0.55, Math.min(1, widthRatio, heightRatio)));
            } else {
                const maxInlineHeight = typeof window !== 'undefined'
                    ? Math.min(390, Math.max(300, Math.round(window.innerHeight * 0.46)))
                    : 360;
                const inlineHeightRatio = maxInlineHeight / SUMMARY_VIEWPORT_HEIGHT;
                setScale(Math.max(0.52, Math.min(1, widthRatio, inlineHeightRatio)));
            }
        };

        updateScale();

        let observer;
        if (typeof ResizeObserver !== 'undefined' && wrapperRef.current) {
            observer = new ResizeObserver(updateScale);
            observer.observe(wrapperRef.current);
        }
        window.addEventListener('resize', updateScale);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', updateScale);
        };
    }, [expanded]);

    const screenBg = dark ? 'bg-[#111827] text-slate-100' : 'bg-white text-slate-900';
    const cardBg = dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200';
    const dividerClass = dark ? 'divide-slate-700 border-slate-700' : 'divide-slate-200 border-slate-200';
    const muted = dark ? 'text-slate-400' : 'text-slate-500';

    const activeBottomTabMap = {
        cover: 'home',
        home: 'home',
        entry: 'data',
        settings: 'more',
        compare: 'statistics',
        searchData: searchSubView === 'data' ? 'more' : 'search',
        inspection: 'more',
        accountTeam: 'more'
    };
    const activeTab = activeBottomTabMap[pageId] || 'home';

    const findActivePinTarget = useCallback((pin) => {
        if (!screenRef.current || !pin) return null;
        return (
            screenRef.current.querySelector(`[data-guide-pin="${pin}"]`) ||
            screenRef.current.querySelector(`[data-guide-pin-badge="${pin}"]`)
        );
    }, []);

    // 현재 선택된 번호 핀이 미리보기 폰 화면 위/아래 밖에 있는지 계산해 표시합니다.
    const updatePinOffscreenState = useCallback(() => {
        const container = screenRef.current;
        if (!container || !activePin) {
            setPinScrollDirection(null);
            return;
        }
        const target = findActivePinTarget(activePin);
        if (!target) {
            setPinScrollDirection(null);
            return;
        }
        const cRect = container.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        if (tRect.bottom < cRect.top + 8) {
            setPinScrollDirection('above');
        } else if (tRect.top > cRect.bottom - 8) {
            setPinScrollDirection('below');
        } else {
            setPinScrollDirection(null);
        }
    }, [activePin, findActivePinTarget]);

    const scrollActivePinIntoView = useCallback(() => {
        const container = screenRef.current;
        if (!container || !activePin) return;
        const target = findActivePinTarget(activePin);
        if (!target) {
            setPinScrollDirection(null);
            return;
        }
        const cRect = container.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        // 바깥 가이드 페이지 스크롤은 건드리지 않고, 모형 폰 내부 스크롤만 이동합니다.
        const relativeTop = (tRect.top - cRect.top) / Math.max(scale, 0.3);
        const targetHeight = tRect.height / Math.max(scale, 0.3);
        const containerHeight = container.clientHeight;
        const desiredTop = container.scrollTop + relativeTop - Math.max(12, (containerHeight - targetHeight) / 2);

        if (typeof container.scrollTo === 'function') {
            container.scrollTo({ top: Math.max(0, desiredTop), behavior: 'smooth' });
        } else {
            container.scrollTop = Math.max(0, desiredTop);
        }
    }, [activePin, scale, findActivePinTarget]);

    useEffect(() => {
        if (!activePin) {
            setPinScrollDirection(null);
            return undefined;
        }
        const timerId = setTimeout(() => {
            scrollActivePinIntoView();
            updatePinOffscreenState();
        }, 70);
        return () => clearTimeout(timerId);
    }, [activePin, pageId, expanded, compareViewMode, searchSubView, inspectionSubView, accountSubView, scrollActivePinIntoView, updatePinOffscreenState]);

    const pinButton = (num, color = 'blue') => (
        <button
            type="button"
            data-guide-pin-badge={num}
            onClick={() => onSelectPin?.(num)}
            aria-label={`${num}번 설명 보기`}
            style={!expanded ? { transform: 'scale(1.12)' } : undefined}
            className="inline-flex shrink-0 items-center justify-center rounded-full focus:outline-none"
        >
            <PinBadge num={num} color={color} active={activePin === num} />
        </button>
    );

    const highlightRing = (num) => (
        activePin === num ? 'ring-2 ring-amber-400 ring-offset-1 dark:ring-offset-slate-900' : ''
    );

    const renderBody = () => {
        if (pageId === 'cover') {
            return (
                <div className="flex h-full flex-col justify-between p-4">
                    <div className="rounded-2xl bg-gradient-to-br from-amber-400 via-yellow-400 to-amber-500 p-5 text-gray-950 shadow-sm">
                        <div className="flex items-center justify-between">
                            <span className="rounded-full bg-black/15 px-2.5 py-0.5 text-[11px] font-extrabold">
                                DELIVERY MATE
                            </span>
                            <BookOpen size={20} />
                        </div>
                        <p className="mt-4 text-2xl font-black leading-tight">택배메이트</p>
                        <p className="mt-1 text-sm font-bold opacity-85">기사님 맞춤 장부 가이드북</p>
                        <p className="mt-3 text-[11px] font-semibold opacity-75">
                            실제 앱 화면(360 × 780 · 19.5:9) 기준으로 기능을 안내합니다.
                        </p>
                    </div>

                    <div className={`rounded-2xl border p-3.5 shadow-sm ${cardBg} ${highlightRing(1)}`}>
                        <div className="mb-2.5 flex items-center gap-2">
                            {pinButton(1, 'amber')}
                            <span className="text-sm font-bold">하단 5개 핵심 탭</span>
                        </div>
                        <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
                            {BOTTOM_NAV_TABS.map(({ key, label, Icon }) => (
                                <div
                                    key={key}
                                    className={`rounded-xl py-2.5 ${dark ? 'bg-slate-800' : 'bg-slate-50'}`}
                                >
                                    <Icon size={16} className="mx-auto mb-1 text-blue-500" />
                                    <span className="font-bold">{label}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 shadow-sm ${cardBg} ${highlightRing(2)}`}>
                        <div className="flex items-center gap-2 text-sm font-bold">
                            {pinButton(2)}
                            <span>책처럼 넘기며 살펴보세요</span>
                        </div>
                        <p className={`mt-1.5 text-xs leading-relaxed ${muted}`}>
                            좌우로 밀거나 이전·다음 버튼으로 8개 장을 넘길 수 있고, 번호 핀을 누르면 설명이 강조됩니다.
                        </p>
                    </div>
                </div>
            );
        }

        // 2p: 실제 BluecoinsDailySummaryPreview.jsx 홈 화면과 동일한 구조 및 셀 높이(h-20)
        if (pageId === 'home') {
            const calendarCells = [
                { d: '29', amt: '+16만', muted: true },
                { d: '30', amt: '+16만', muted: true },
                { d: '1', amt: '+18만', today: true },
                { d: '2', amt: '휴무', off: true },
                { d: '3', amt: '+16만' },
                { d: '4', amt: '+16만' },
                { d: '5', amt: '+16만', sat: true },
                { d: '6', amt: '휴무', off: true, sun: true },
                { d: '7', amt: '+15만' },
                { d: '8', amt: '+17만' },
                { d: '9', amt: '+16만' },
                { d: '10', amt: '+18만' },
                { d: '11', amt: '+17만' },
                { d: '12', amt: '+15만', sat: true },
                { d: '13', amt: '휴무', off: true, sun: true },
                { d: '14', amt: '+16만' },
                { d: '15', amt: '+18만' },
                { d: '16', amt: '+15만' },
                { d: '17', amt: '+17만' },
                { d: '18', amt: '+16만' },
                { d: '19', amt: '+16만', sat: true },
                { d: '20', amt: '휴무', off: true, sun: true },
                { d: '21', amt: '+17만' },
                { d: '22', amt: '+16만' },
                { d: '23', amt: '+18만' },
                { d: '24', amt: '+15만' },
                { d: '25', amt: '+16만' },
                { d: '26', amt: '', muted: true, sat: true },
                { d: '27', amt: '', muted: true, sun: true },
                { d: '28', amt: '', muted: true },
                { d: '29b', label: '29', amt: '', muted: true },
                { d: '30b', label: '30', amt: '', muted: true },
                { d: '31', amt: '', muted: true },
                { d: '1b', label: '1', amt: '', muted: true },
                { d: '2b', label: '2', amt: '', muted: true, sat: true }
            ];

            return (
                <div className="space-y-2 p-2.5">
                    {/* 상단 4칸 요약 바: 근무일 | 휴무일 | 남은 근무 | 일상점검표 */}
                    <section className={`overflow-hidden rounded-2xl border shadow-sm ${cardBg}`}>
                        <div className={`grid grid-cols-4 divide-x ${dividerClass}`}>
                            <div className="px-1 py-2 text-center">
                                <div className={`text-[11px] font-semibold ${muted}`}>근무일</div>
                                <div className="mt-0.5 text-base font-black tabular-nums">22일</div>
                            </div>
                            <div className="px-1 py-2 text-center">
                                <div className={`text-[11px] font-semibold ${muted}`}>휴무일</div>
                                <div className="mt-0.5 text-base font-black tabular-nums text-rose-500">4일</div>
                            </div>
                            <div className="px-1 py-2 text-center">
                                <div className={`text-[11px] font-semibold ${muted}`}>남은 근무</div>
                                <div className="mt-0.5 text-base font-black tabular-nums text-purple-500">5일</div>
                            </div>
                            <div className={`relative px-1 py-2 text-center ${highlightRing(1)}`}>
                                <div className="flex items-center justify-center gap-0.5">
                                    {pinButton(1)}
                                    <span className={`text-[11px] font-semibold ${muted}`}>일상점검표</span>
                                </div>
                                <div className="mt-0.5 text-base font-black text-emerald-600">완료</div>
                            </div>
                        </div>
                    </section>

                    {/* 당겨서 여는 시간별 날씨 패널 (2번 강조 시 자동 미리보기) */}
                    {activePin === 2 && (
                        <section
                            data-guide-pin="2"
                            className={`rounded-2xl border px-2.5 py-2 shadow-sm ${cardBg} ring-2 ring-amber-400`}
                        >
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                                <span className={`font-bold ${muted}`}>오송읍 ☀️ 현재 15.6°C</span>
                                <span className="rounded-full bg-blue-500/15 px-2 py-0.5 font-extrabold text-blue-600 dark:text-blue-400">
                                    15시~18시 비 예보 (80%)
                                </span>
                            </div>
                            <div className="mt-1.5 grid grid-cols-4 gap-1 text-center text-[9.5px]">
                                <div className="rounded-lg border border-slate-200 px-1 py-1 dark:border-slate-700">
                                    <div className={muted}>지금</div>
                                    <div>☀️</div>
                                    <div className="font-black">15°</div>
                                </div>
                                <div className="rounded-lg border border-blue-300 bg-blue-50/90 px-1 py-1 dark:border-blue-500/40 dark:bg-blue-500/15">
                                    <div className={muted}>15시</div>
                                    <div>🌧️</div>
                                    <div className="font-black text-blue-600 dark:text-blue-400">80%</div>
                                </div>
                                <div className="rounded-lg border border-blue-300 bg-blue-50/90 px-1 py-1 dark:border-blue-500/40 dark:bg-blue-500/15">
                                    <div className={muted}>16시</div>
                                    <div>🌧️</div>
                                    <div className="font-black text-blue-600 dark:text-blue-400">70%</div>
                                </div>
                                <div className="rounded-lg border border-slate-200 px-1 py-1 dark:border-slate-700">
                                    <div className={muted}>19시</div>
                                    <div>☁️</div>
                                    <div className="font-black">11°</div>
                                </div>
                            </div>
                        </section>
                    )}

                    {/* 이번 달 총 금액 + 전월 대비 + 날씨 + 트럭 목표 게이지 */}
                    <section
                        data-guide-pin={activePin === 2 ? undefined : '2'}
                        className={`overflow-hidden rounded-2xl border px-3 pt-2.5 pb-2 shadow-sm ${cardBg} ${highlightRing(2)}`}
                    >
                        <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5">
                                {pinButton(2, 'amber')}
                                <span className={`text-xs font-black ${muted}`}>이번 달 총 금액</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-black text-emerald-600">
                                    ▲32.0만원
                                </span>
                                <span className={`font-semibold ${muted}`}>오송읍 ☀️ <strong>15.6°C</strong></span>
                            </div>
                        </div>
                        <div className="mt-1.5 text-[32px] font-black leading-none tracking-tight tabular-nums">
                            485만원
                        </div>
                        <div className="mt-2">
                            <div className="relative flex items-center">
                                <Truck size={18} className="z-10 shrink-0 text-amber-500" />
                                <div className={`-ml-1 h-2.5 flex-1 overflow-hidden rounded-full border border-dashed ${
                                    dark ? 'border-slate-600 bg-slate-800' : 'border-slate-300 bg-slate-100'
                                }`}>
                                    <div className="h-full w-[69%] rounded-full bg-amber-400" />
                                </div>
                            </div>
                            <div className={`mt-0.5 flex justify-between text-[10px] font-semibold ${muted}`}>
                                <span>0</span>
                                <span>700만</span>
                            </div>
                        </div>
                    </section>

                    {/* 일 평균 / 평균 물량 2열 카드 */}
                    <div className="grid grid-cols-2 gap-2">
                        <section className={`rounded-2xl border px-2.5 py-2 text-center shadow-sm ${cardBg}`}>
                            <p className={`text-xs font-bold ${muted}`}>일 평균</p>
                            <p className="mt-0.5 text-xl font-black leading-none tabular-nums">22.0만원</p>
                            <p className="mt-1 text-[10px] font-bold text-emerald-500">▲ 1.5만원 전월 대비</p>
                        </section>
                        <section className={`rounded-2xl border px-2.5 py-2 text-center shadow-sm ${cardBg}`}>
                            <p className={`text-xs font-bold ${muted}`}>평균 물량</p>
                            <p className="mt-0.5 text-xl font-black leading-none tabular-nums">142건</p>
                            <p className="mt-1 text-[10px] font-bold text-emerald-500">▲ 12건 전월 대비</p>
                        </section>
                    </div>

                    {/* 달력 카드: ⇄ 금액 | < 2026년 12월 > | 휴무 · 오늘 */}
                    <section className={`overflow-hidden rounded-2xl border shadow-sm ${cardBg}`}>
                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-2">
                            <div className={`flex items-center gap-1 justify-self-start rounded-lg ${highlightRing(3)}`}>
                                {pinButton(3)}
                                <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1 text-[11px] font-bold ${
                                    dark ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}>
                                    <ArrowRightLeft size={11} className="text-blue-500" />
                                    금액
                                </span>
                            </div>
                            <div className="flex items-center gap-0.5 justify-self-center text-[13px] font-black">
                                <ChevronLeft size={15} />
                                <span className="whitespace-nowrap">2026년 12월</span>
                                <ChevronRight size={15} />
                            </div>
                            <div className={`flex items-center gap-1 justify-self-end rounded-lg ${highlightRing(4)}`}>
                                <span className="whitespace-nowrap rounded-lg border border-indigo-300 px-1.5 py-0.5 text-[11px] font-bold text-indigo-500">
                                    휴무
                                </span>
                                <span className="whitespace-nowrap rounded-lg border border-amber-300 px-1.5 py-0.5 text-[11px] font-bold text-amber-500">
                                    오늘
                                </span>
                                {pinButton(4, 'purple')}
                            </div>
                        </div>

                        <div className={`grid grid-cols-7 border-y text-center text-[10px] font-black ${dividerClass}`}>
                            {['일', '월', '화', '수', '목', '금', '토'].map((w, idx) => (
                                <div key={w} className={`py-1 ${idx === 0 ? 'text-rose-500' : idx === 6 ? 'text-blue-500' : muted}`}>
                                    {w}
                                </div>
                            ))}
                        </div>

                        <div className={`grid w-full grid-cols-7 border-l ${dividerClass}`}>
                            {(expanded ? calendarCells : calendarCells.slice(0, 14)).map((cell) => (
                                <div
                                    key={cell.d}
                                    className={`flex ${expanded ? 'h-20' : 'h-14'} min-w-0 flex-col items-center justify-start border-b border-r p-1 text-left ${dividerClass} ${
                                        cell.today
                                            ? (dark ? 'bg-blue-900/40 ring-1 ring-inset ring-blue-500' : 'bg-blue-50 ring-1 ring-inset ring-blue-500')
                                            : cell.off
                                                ? (dark ? 'bg-slate-800' : 'bg-slate-100')
                                                : (dark ? 'bg-slate-900' : 'bg-white')
                                    } ${cell.muted ? 'opacity-40' : ''}`}
                                >
                                    <div className="w-full px-1">
                                        <span className={`text-[11px] font-bold ${
                                            cell.sun ? 'text-rose-500' : cell.sat ? 'text-blue-500' : ''
                                        }`}>
                                            {cell.label || cell.d}
                                        </span>
                                    </div>
                                    {cell.amt && (
                                        <span className={`mt-2 block w-full truncate text-center text-[9.5px] font-bold tracking-tighter ${
                                            cell.off ? 'text-indigo-500' : 'text-emerald-600'
                                        }`}>
                                            {cell.amt}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            );
        }

        // 3p: 실제 App.js(입력/데이터 탭) + DataEntryForm.js 입력 화면과 동일한 구조
        if (pageId === 'entry') {
            const isIncome = entryFormType === 'income';
            const boxBottomLineClass = `border-b-2 ${dark ? 'border-gray-900' : 'border-gray-200'}`;
            const incomeRows = [
                { key: 'deliveryCount', label: '배송', price: '800', qty: '150' },
                { key: 'deliveryInterruptionAmount', label: '중단', price: '800', qty: '' },
                { key: 'returnCount', label: '반품', price: '800', qty: '5' },
                { key: 'freshBagCount100', label: '프레시백', price: '100', customPill: '100', qty: '25' },
                { key: 'freshBagCount200', label: '프레시백', price: '200', customPill: '200', qty: '' }
            ];
            const expenseRows = [
                { key: 'penaltyAmount', label: '패널티', amount: '' },
                { key: 'industrialAccidentCost', label: '산재', amount: '' },
                { key: 'fuelCost', label: '유류비', amount: '65,000' },
                { key: 'maintenanceCost', label: '유지보수비', amount: '' },
                { key: 'vatAmount', label: '부가세', amount: '' }
            ];

            return (
                <div className={`relative flex h-full flex-col ${dark ? 'bg-gray-800' : 'bg-slate-50'}`}>
                    {/* App.js 상단 입력 / 데이터 하위 탭 */}
                    <div className={`flex shrink-0 justify-center border-b px-4 ${dark ? 'border-gray-700 bg-gray-900' : 'border-gray-200 bg-white'}`}>
                        <span className={`border-b-2 px-4 py-2 text-sm font-semibold ${dark ? 'border-amber-400 text-amber-400' : 'border-amber-600 text-amber-700'}`}>
                            입력
                        </span>
                        <span className={`border-b-2 border-transparent px-4 py-2 text-sm font-semibold ${dark ? 'text-gray-400' : 'text-gray-500'}`}>
                            데이터
                        </span>
                    </div>

                    {/* 스크롤 본문 */}
                    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-16">
                        <div className={`px-3 pt-2 pb-1 ${dark ? 'bg-gray-800' : 'bg-slate-50'}`}>
                            <div className="mb-1 flex items-center justify-center space-x-6">
                                <span className="p-1 text-sm text-slate-400">◀</span>
                                <span className={`text-2xl font-extrabold ${dark ? 'text-white' : 'text-slate-800'}`}>2026-12-01</span>
                                <span className="p-1 text-sm text-slate-400">▶</span>
                            </div>

                            {/* 실제 수익(빨강) / 지출(파랑) 세그먼트 토글 (목업 내 전환 가능) */}
                            <div className={`mb-3 flex w-full items-center gap-1 rounded-lg p-1 ${dark ? 'bg-gray-900' : 'bg-slate-200'} ${highlightRing(1)}`}>
                                {pinButton(1)}
                                <button
                                    type="button"
                                    onClick={() => setEntryFormType('income')}
                                    className={`flex-1 rounded-md py-1.5 text-sm font-bold transition-all ${
                                        isIncome ? 'bg-red-600 text-white shadow' : (dark ? 'text-slate-400' : 'text-slate-600')
                                    }`}
                                >
                                    수익
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setEntryFormType('expense')}
                                    className={`flex-1 rounded-md py-1.5 text-sm font-bold transition-all ${
                                        !isIncome ? 'bg-blue-600 text-white shadow' : (dark ? 'text-slate-400' : 'text-slate-600')
                                    }`}
                                >
                                    지출
                                </button>
                            </div>

                            {isIncome ? (
                                <>
                                    {/* 실제 수익 탭: 빨간 회전 버튼 + 검정/노랑 계산하기 버튼 */}
                                    <div className={`mb-3 flex w-full items-center justify-between gap-2 rounded-lg ${highlightRing(2)}`}>
                                        {pinButton(2, 'amber')}
                                        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                                            {['1회전', '2회전', '3회전', '4회전', '5회전', '6회전'].map((roundLabel, idx) => (
                                                <span
                                                    key={roundLabel}
                                                    className={`shrink-0 rounded-full border px-2 py-1 text-xs font-bold ${
                                                        idx === 0
                                                            ? 'border-transparent bg-red-600 text-white shadow-md'
                                                            : (dark ? 'border-gray-700 bg-gray-800 text-gray-400' : 'border-red-200 bg-white text-red-600')
                                                    }`}
                                                >
                                                    {roundLabel}
                                                </span>
                                            ))}
                                        </div>
                                        <span className="shrink-0 whitespace-nowrap rounded-full border border-black bg-black px-2 py-1 text-xs font-bold text-yellow-400 shadow-md">
                                            계산하기
                                        </span>
                                    </div>

                                    {/* 실제 공통 단가 (원) 카드 */}
                                    <div className={`mb-2 w-full rounded-xl px-4 py-3 shadow ${boxBottomLineClass} ${dark ? 'bg-gray-700 text-gray-200' : 'bg-white text-black'}`}>
                                        <div className="mb-1 flex items-center justify-between">
                                            <span className={`text-xs font-bold ${dark ? 'text-white' : 'text-black'}`}>공통 단가 (원)</span>
                                            <div className="flex gap-1">
                                                <span className="rounded border border-yellow-400 bg-black px-2 py-0.5 text-[10px] font-extrabold text-yellow-400 shadow-sm">
                                                    800
                                                </span>
                                                <span className="rounded border border-gray-300 bg-white px-2 py-0.5 text-[10px] font-extrabold text-gray-800 shadow-sm">
                                                    750
                                                </span>
                                            </div>
                                        </div>
                                        <div className={`flex h-9 items-center text-xl font-bold ${dark ? 'text-white' : 'text-black'}`}>
                                            800
                                        </div>
                                    </div>
                                </>
                            ) : (
                                /* 실제 지출 탭: 할부/정기결제 관리 + 고정 지출 / 할부 등록 버튼 */
                                <div className={`mb-3 flex w-full items-center justify-between gap-1.5 ${highlightRing(3)}`}>
                                    <span className={`flex flex-1 items-center justify-center whitespace-nowrap rounded-lg border-2 px-1.5 py-2 text-[11px] font-bold shadow-sm ${
                                        dark ? 'border-gray-600 text-gray-300' : 'border-gray-300 text-gray-600'
                                    }`}>
                                        할부/정기결제 관리
                                    </span>
                                    <span className={`flex flex-1 items-center justify-center whitespace-nowrap rounded-lg border-2 px-1.5 py-2 text-[11px] font-bold shadow-sm ${
                                        dark ? 'border-blue-500 text-blue-400' : 'border-blue-500 text-blue-600'
                                    }`}>
                                        <Plus size={12} className="mr-0.5 shrink-0" />
                                        고정 지출 / 할부 등록
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* 실제 항목 입력 카드 리스트 (수익 3열 / 지출 2열 구조) */}
                        <div className={`space-y-3 px-3 pt-1 pb-4 ${dark ? 'bg-gray-800' : 'bg-slate-50'}`}>
                            <div className={`flex w-full flex-col overflow-hidden rounded-lg shadow ${dark ? 'bg-gray-700 text-gray-200' : 'bg-white text-black'}`}>
                                {isIncome ? (
                                    incomeRows.map((row) => (
                                        <div
                                            key={row.key}
                                            className={`flex min-h-[3.5rem] flex-row items-center gap-2 border-b px-4 py-2 last:border-b-0 ${boxBottomLineClass}`}
                                        >
                                            <div className="flex w-[30%] items-center overflow-hidden pl-1">
                                                <span className={`truncate text-[13px] font-bold ${dark ? 'text-white' : 'text-black'}`}>
                                                    {row.label}
                                                </span>
                                            </div>
                                            <div className="flex w-[30%] flex-col items-center justify-center gap-1 px-1">
                                                {row.customPill && (
                                                    <span className="rounded border border-blue-600 bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                                                        {row.customPill}
                                                    </span>
                                                )}
                                                <div className={`flex h-7 w-full items-center justify-center rounded text-xs font-bold ${
                                                    row.customPill
                                                        ? (dark ? 'border border-blue-500/50 bg-gray-700 text-blue-400' : 'border border-blue-200 bg-blue-50 text-blue-700')
                                                        : (dark ? 'border border-gray-600 bg-gray-700 text-gray-400' : 'bg-slate-100 text-gray-500')
                                                }`}>
                                                    {row.price}
                                                </div>
                                            </div>
                                            <div className="w-[40%] text-right">
                                                <span className={`text-xl font-bold ${
                                                    row.qty ? (dark ? 'text-white' : 'text-black') : 'text-gray-400'
                                                }`}>
                                                    {row.qty || '0'}
                                                </span>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    expenseRows.map((row) => (
                                        <div
                                            key={row.key}
                                            className={`flex min-h-[3.5rem] flex-row items-center gap-2 border-b px-4 py-2 last:border-b-0 ${boxBottomLineClass}`}
                                        >
                                            <div className="flex w-[35%] items-center overflow-hidden pl-1">
                                                <span className={`truncate text-[13px] font-bold ${dark ? 'text-white' : 'text-black'}`}>
                                                    {row.label}
                                                </span>
                                            </div>
                                            <div className="w-[25%]" />
                                            <div className="w-[40%] text-right">
                                                <span className={`text-xl font-bold ${
                                                    row.amount ? (dark ? 'text-white' : 'text-black') : 'text-gray-400'
                                                }`}>
                                                    {row.amount || '0'}
                                                </span>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* 기타 항목 입력하기 */}
                            <div className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed py-2.5 text-sm font-bold shadow-sm ${
                                dark ? 'border-amber-200 bg-gray-700 text-gray-200' : 'border-amber-200 bg-white text-gray-600'
                            }`}>
                                <Plus size={16} />
                                기타 항목 입력하기
                            </div>

                            {/* 특이사항 / 메모 */}
                            <div className={`w-full rounded-xl border-2 border-green-200 p-3 shadow ${dark ? 'bg-gray-700' : 'bg-white'}`}>
                                <p className="mb-1 text-xs font-bold opacity-50">📝 특이사항 / 메모</p>
                                <p className={`text-sm font-medium ${muted}`}>메모를 입력하세요</p>
                            </div>
                        </div>
                    </div>

                    {/* 하단 고정 예상 합계 · 저장하기 바 */}
                    <div className={`flex shrink-0 items-center justify-between border-t px-4 py-2 shadow-[0_-5px_15px_-3px_rgba(0,0,0,0.12)] ${
                        dark ? 'border-gray-700 bg-gray-800' : 'border-slate-200 bg-slate-50'
                    } ${highlightRing(3)}`}>
                        <div className="flex flex-col">
                            <span className="flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                {pinButton(3, 'emerald')}
                                예상 합계
                            </span>
                            <div className={`flex items-center gap-1 text-lg font-black ${isIncome ? 'text-red-500' : 'text-blue-500'}`}>
                                <Calculator size={15} />
                                {isIncome ? '126,500원' : '-65,000원'}
                            </div>
                        </div>
                        <span className={`flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-md ${
                            isIncome ? 'bg-red-600' : 'bg-blue-600'
                        }`}>
                            <Save size={16} />
                            저장하기
                        </span>
                    </div>
                </div>
            );
        }

        // 4p: 실제 MoreView.jsx 전체 목록 구조 (계정 및 회사 / 업무 도구 / 배송 및 정산 / 장부 화면 설정)
        if (pageId === 'settings') {
            const rowClass = `flex w-full items-center justify-between rounded-lg px-4 py-3 text-left ${
                dark ? 'text-gray-100' : 'text-gray-800'
            }`;
            return (
                <div className="space-y-3 p-3.5">
                    <h3 className={`px-2 text-2xl font-bold ${dark ? 'text-gray-100' : 'text-gray-900'}`}>더보기</h3>

                    <section>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase text-gray-500">계정 및 회사</p>
                        <div className="space-y-0.5">
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <User size={20} />
                                    <span className="ml-3.5 text-sm font-medium">계정 관리</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <Calendar size={20} />
                                    <span className="ml-3.5 text-sm font-medium">휴무 관리</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <Users size={20} />
                                    <span className="ml-3.5 text-sm font-medium">팀 관리</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                        </div>
                    </section>

                    <section>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase text-gray-500">업무 도구</p>
                        <div className={rowClass}>
                            <div className="flex items-center">
                                <Barcode size={20} />
                                <span className="ml-3.5 text-sm font-medium">반품 채번 요청</span>
                            </div>
                            <ChevronRight size={18} className="text-gray-400" />
                        </div>
                    </section>

                    <section>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase text-gray-500">배송 및 정산</p>
                        <div className="space-y-0.5">
                            <div className={`${rowClass} ${highlightRing(1)}`}>
                                <div className="flex items-center gap-2">
                                    {pinButton(1, 'amber')}
                                    <CircleDollarSign size={20} />
                                    <span className="ml-1.5 text-sm font-medium">단가 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={`${rowClass} ${highlightRing(2)}`}>
                                <div className="flex items-center gap-2">
                                    {pinButton(2)}
                                    <CreditCard size={20} />
                                    <span className="ml-1.5 text-sm font-medium">항목 관리</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={`${rowClass} ${highlightRing(3)}`}>
                                <div className="flex items-center gap-2">
                                    {pinButton(3, 'emerald')}
                                    <CalendarDays size={20} />
                                    <span className="ml-1.5 text-sm font-medium">월별 집계 기간 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <Target size={20} />
                                    <span className="ml-3.5 text-sm font-medium">목표 금액 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <ShieldCheck size={20} />
                                    <span className="ml-3.5 text-sm font-medium">보험사 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                        </div>
                    </section>

                    <section>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase text-gray-500">장부 화면 설정</p>
                        <div className="space-y-0.5">
                            <div data-guide-pin="4" className={`${rowClass} ${highlightRing(4)}`}>
                                <div className="flex items-center gap-2">
                                    {pinButton(4, 'purple')}
                                    <LayoutGrid size={20} />
                                    <span className="ml-1.5 text-sm font-medium">홈 화면 배치 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <BarChart3 size={20} />
                                    <span className="ml-3.5 text-sm font-medium">홈 물량 설정</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                            <div className={rowClass}>
                                <div className="flex items-center">
                                    <CalendarDays size={20} />
                                    <span className="ml-3.5 text-sm font-medium">물량 달력 표시</span>
                                </div>
                                <ChevronRight size={18} className="text-gray-400" />
                            </div>
                        </div>
                    </section>

                    <section>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase text-gray-500">데이터 관리</p>
                        <div className={rowClass}>
                            <div className="flex items-center">
                                <Database size={20} />
                                <span className="ml-3.5 text-sm font-medium">데이터 관리</span>
                            </div>
                            <ChevronRight size={18} className="text-gray-400" />
                        </div>
                    </section>
                </div>
            );
        }

        // 5p: 실제 StatsDisplay.js <-> StatisticsComparePage.jsx 화면 전환
        if (pageId === 'compare') {
            const isStatsScreen = compareViewMode === 'stats';
            const isRev = compareMetric === 'rev';
            const surfaceClass = dark
                ? 'border-gray-600 bg-gray-700 text-gray-100 shadow-sm'
                : 'border-gray-200 bg-white text-gray-900 shadow-sm';

            if (isStatsScreen) {
                return (
                    <div className={`min-h-full p-3 ${dark ? 'bg-gray-800 text-gray-100' : 'bg-stone-100 text-gray-900'}`}>
                        {/* StatsDisplay 상단 월간·연간·누적 탭 + 우측 비교 버튼 */}
                        <div className={`relative mb-4 flex items-center justify-center border-b ${dark ? 'border-gray-700' : 'border-gray-200'}`}>
                            <div className="flex justify-center text-sm">
                                <span className={`border-b-2 px-4 py-2 font-semibold ${dark ? 'border-yellow-400 text-yellow-400' : 'border-yellow-500 text-yellow-600'}`}>
                                    월간
                                </span>
                                <span className={`border-b-2 border-transparent px-4 py-2 font-semibold ${dark ? 'text-gray-300' : 'text-gray-500'}`}>
                                    연간
                                </span>
                                <span className={`border-b-2 border-transparent px-4 py-2 font-semibold ${dark ? 'text-gray-300' : 'text-gray-500'}`}>
                                    누적
                                </span>
                            </div>
                            <div className={`absolute right-0 flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${
                                dark ? 'bg-yellow-400 text-black' : 'bg-yellow-500 text-black'
                            } ${highlightRing(1)}`}>
                                {pinButton(1)}
                                <button
                                    type="button"
                                    onClick={() => setCompareViewMode('compare')}
                                    className="font-bold text-black"
                                >
                                    비교
                                </button>
                            </div>
                        </div>

                        <div className="mb-3 flex items-center justify-center gap-3 text-xl font-bold">
                            <ArrowLeft size={18} />
                            <span>2026년 12월</span>
                            <ArrowRight size={18} />
                        </div>

                        <div className="space-y-3">
                            <div className={`rounded-lg p-5 shadow ${dark ? 'bg-gray-700' : 'bg-white'}`}>
                                <p className={`text-center text-xs font-semibold ${muted}`}>순 수익</p>
                                <p className={`mt-1 text-center text-4xl font-extrabold tabular-nums ${dark ? 'text-yellow-300' : 'text-yellow-600'}`}>
                                    4,850,000
                                </p>
                            </div>

                            <div className={`rounded-lg p-4 shadow ${dark ? 'bg-gray-700' : 'bg-white'}`}>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold">총 수익</span>
                                    <span className="text-lg font-extrabold text-red-500 tabular-nums">5,240,000 원</span>
                                </div>
                            </div>

                            <div className={`rounded-lg p-4 shadow ${dark ? 'bg-gray-700' : 'bg-white'}`}>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold">총 지출</span>
                                    <span className="text-lg font-extrabold text-blue-500 tabular-nums">390,000 원</span>
                                </div>
                            </div>

                            <div className={`space-y-2.5 rounded-lg px-5 py-4 text-sm shadow ${dark ? 'bg-gray-700' : 'bg-white'}`}>
                                <div className="flex items-center justify-between">
                                    <span className={muted}>총 근무일</span>
                                    <span className="font-bold">22 일</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className={muted}>총 물량</span>
                                    <span className="font-bold">5,980 건</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className={muted}>총 프레시백</span>
                                    <span className="font-bold">550 개</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className={muted}>일 평균 물량</span>
                                    <span className="font-bold">272 건</span>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            }

            const compareRows = isRev
                ? [
                    { name: '배송', diff: '+280,000원', diffUp: true, first: '4,200,000원', firstCnt: '5,250건', second: '3,920,000원', secondCnt: '4,900건', w1: '100%', w2: '93%' },
                    { name: '반품', diff: '+24,000원', diffUp: true, first: '360,000원', firstCnt: '450건', second: '336,000원', secondCnt: '420건', w1: '24%', w2: '21%' },
                    { name: '프레시백', diff: '+16,000원', diffUp: true, first: '290,000원', firstCnt: '2,900건', second: '274,000원', secondCnt: '2,740건', w1: '18%', w2: '17%' }
                ]
                : [
                    { name: '유류비', diff: '-40,000원', diffUp: false, first: '240,000원', second: '280,000원', w1: '86%', w2: '100%' },
                    { name: '유지보수비', diff: '+15,000원', diffUp: true, first: '150,000원', second: '135,000원', w1: '54%', w2: '48%' }
                ];

            return (
                <div className={`min-h-full p-3 ${dark ? 'bg-gray-800 text-gray-100' : 'bg-stone-100 text-gray-900'}`}>
                    {/* StatisticsComparePage 헤더 (← 누르면 월간·연간·누적 통계 화면으로 이동) */}
                    <div className="mb-3 flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setCompareViewMode('stats')}
                            aria-label="통계 기본 화면 보기"
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                                dark ? 'bg-gray-700 text-white' : 'bg-white text-gray-700 shadow-sm'
                            } ${highlightRing(1)}`}
                        >
                            <ArrowLeft size={18} />
                        </button>
                        <div className="min-w-0 flex-1">
                            <p className="text-lg font-black leading-tight">매출·지출 비교</p>
                            <p className={`text-[11px] ${muted}`}>실제 장부 기록을 기준으로 집계합니다.</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                            {pinButton(1)}
                            <button
                                type="button"
                                onClick={() => setCompareViewMode('stats')}
                                className={`inline-flex shrink-0 items-center rounded-lg border px-2 py-1 text-[10px] font-bold ${
                                    dark ? 'border-gray-600 bg-gray-700 text-gray-200' : 'border-gray-200 bg-white text-gray-700'
                                }`}
                            >
                                통계 탭
                            </button>
                        </div>
                    </div>

                    {/* 매출 / 지출 전환 토글 */}
                    <div className={`mb-3 flex rounded-xl p-1 ${dark ? 'bg-gray-900' : 'bg-gray-200'}`}>
                        <button
                            type="button"
                            onClick={() => setCompareMetric('rev')}
                            className={`flex-1 rounded-lg py-1.5 text-sm font-bold transition-colors ${
                                isRev ? (dark ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm') : muted
                            }`}
                        >
                            매출
                        </button>
                        <button
                            type="button"
                            onClick={() => setCompareMetric('exp')}
                            className={`flex-1 rounded-lg py-1.5 text-sm font-bold transition-colors ${
                                !isRev ? (dark ? 'bg-yellow-400 text-gray-900' : 'bg-white text-yellow-700 shadow-sm') : muted
                            }`}
                        >
                            지출
                        </button>
                    </div>

                    {/* 연간 · 월간 · 주간 · 일간 · 직접 설정 가로 스크롤 칩 */}
                    <div className={`mb-3 flex items-center gap-1.5 rounded-xl ${highlightRing(2)}`}>
                        {pinButton(2, 'amber')}
                        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto">
                            {['연간', '월간', '주간', '일간', '직접 설정'].map((chip, idx) => (
                                <span
                                    key={chip}
                                    className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold ${
                                        idx === 1
                                            ? 'border-yellow-500 bg-yellow-500 text-black'
                                            : (dark ? 'border-gray-600 bg-gray-700 text-gray-200' : 'border-gray-200 bg-white text-gray-600')
                                    }`}
                                >
                                    {chip}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* 기준 월 / 비교 월 드롭다운 카드 */}
                    <div className="mb-3 grid grid-cols-2 gap-2">
                        <div className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                            <span className={`block text-[11px] font-semibold ${muted}`}>기준 월</span>
                            <div className={`mt-1 flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs font-bold ${
                                dark ? 'border-gray-600 bg-gray-800 text-white' : 'border-gray-200 bg-gray-50 text-gray-900'
                            }`}>
                                <span>2026년 12월</span>
                                <span className="text-[9px] opacity-60">▼</span>
                            </div>
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${muted}`}>11/26~12/25 (30일)</span>
                        </div>
                        <div className={`min-w-0 rounded-xl border p-2.5 ${surfaceClass}`}>
                            <span className={`block text-[11px] font-semibold ${muted}`}>비교 월</span>
                            <div className={`mt-1 flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs font-bold ${
                                dark ? 'border-gray-600 bg-gray-800 text-white' : 'border-gray-200 bg-gray-50 text-gray-900'
                            }`}>
                                <span>2026년 11월</span>
                                <span className="text-[9px] opacity-60">▼</span>
                            </div>
                            <span className={`mt-1.5 block whitespace-nowrap text-[10px] ${muted}`}>10/26~11/25 (31일)</span>
                        </div>
                    </div>

                    {/* 총 매출 / 총 지출 요약 카드 */}
                    <div className={`mb-3 rounded-2xl border p-4 ${surfaceClass}`}>
                        <p className={`text-xs font-semibold ${muted}`}>
                            2026년 12월 총 {isRev ? '매출' : '지출'}
                        </p>
                        <p className="my-1 text-2xl font-black leading-tight tracking-tight tabular-nums">
                            {isRev ? '4,850,000원' : '390,000원'}
                        </p>
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            isRev
                                ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300'
                                : 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
                        }`}>
                            {isRev ? '▲ 증가 +320,000원 (+7.1%)' : '▼ 감소 -25,000원 (-6.0%)'}
                        </span>
                        <div className={`mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-xs ${dark ? 'border-gray-600' : 'border-gray-100'}`}>
                            <div>
                                <p className={`text-[11px] ${muted}`}>2026년 12월</p>
                                <p className="mt-0.5 font-bold tabular-nums">{isRev ? '4,850,000원' : '390,000원'}</p>
                            </div>
                            <div className="text-right">
                                <p className={`text-[11px] ${muted}`}>2026년 11월</p>
                                <p className="mt-0.5 font-bold tabular-nums">{isRev ? '4,530,000원' : '415,000원'}</p>
                            </div>
                        </div>
                    </div>

                    {/* 항목 비교 막대 그래프 */}
                    <div className={`rounded-2xl border p-3.5 ${surfaceClass} ${highlightRing(3)}`}>
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-sm font-black">
                                {pinButton(3, 'emerald')}
                                {isRev ? '매출 항목 비교' : '지출 항목 비교'}
                            </span>
                            <div className={`flex items-center gap-2 text-[9px] ${muted}`}>
                                <span className="flex items-center gap-1">
                                    <i className="h-2.5 w-2.5 rounded-sm bg-yellow-500" />
                                    12월
                                </span>
                                <span className="flex items-center gap-1">
                                    <i className={`h-2.5 w-2.5 rounded-sm ${dark ? 'bg-gray-500' : 'bg-slate-300'}`} />
                                    11월
                                </span>
                            </div>
                        </div>

                        <div className="space-y-3">
                            {compareRows.map((row) => (
                                <div key={row.name} className={`border-t pt-2.5 first:border-0 first:pt-0 ${dark ? 'border-gray-600' : 'border-gray-100'}`}>
                                    <div className="mb-1.5 flex items-center justify-between">
                                        <span className="text-xs font-bold">{row.name}</span>
                                        <span className={`text-[10px] font-semibold tabular-nums ${
                                            row.diffUp ? 'text-red-500 dark:text-red-400' : 'text-blue-500 dark:text-blue-400'
                                        }`}>
                                            차이 {row.diff}
                                        </span>
                                    </div>
                                    <div className="space-y-1.5">
                                        <div className="flex items-center gap-2">
                                            <div className={`h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ${dark ? 'bg-gray-800' : 'bg-gray-100'}`}>
                                                <div className="h-full rounded-full bg-yellow-500" style={{ width: row.w1 }} />
                                            </div>
                                            <div className="w-[82px] shrink-0 text-right leading-tight tabular-nums">
                                                <span className="block text-[10.5px] font-bold">{row.first}</span>
                                                {row.firstCnt && <span className={`block text-[9px] ${muted}`}>{row.firstCnt}</span>}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`h-2.5 min-w-0 flex-1 overflow-hidden rounded-full ${dark ? 'bg-gray-800' : 'bg-gray-100'}`}>
                                                <div className={`h-full rounded-full ${dark ? 'bg-gray-500' : 'bg-slate-300'}`} style={{ width: row.w2 }} />
                                            </div>
                                            <div className="w-[82px] shrink-0 text-right leading-tight tabular-nums">
                                                <span className="block text-[10.5px] font-semibold">{row.second}</span>
                                                {row.secondCnt && <span className={`block text-[9px] ${muted}`}>{row.secondCnt}</span>}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            );
        }

        // 6p: 실제 SearchView.js <-> DataSettingsView.jsx 화면 전환
        if (pageId === 'searchData') {
            const isSearch = searchSubView === 'search';

            return (
                <div className={`min-h-full ${dark ? 'bg-gray-900 text-gray-100' : 'bg-gray-50 text-gray-800'}`}>
                    {/* 화면 전환 바 (검색 탭 / 데이터 관리 화면) */}
                    <div className={`flex gap-1.5 border-b px-3 py-2 ${dark ? 'border-gray-800 bg-gray-900' : 'border-gray-200 bg-white'}`}>
                        <button
                            type="button"
                            onClick={() => setSearchSubView('search')}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                                isSearch ? 'bg-amber-500 text-black' : (dark ? 'bg-gray-800 text-gray-300' : 'bg-gray-100 text-gray-600')
                            }`}
                        >
                            <PinBadge num={1} active={activePin === 1} />
                            검색 화면
                        </button>
                        <button
                            type="button"
                            onClick={() => setSearchSubView('data')}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                                !isSearch ? 'bg-amber-500 text-black' : (dark ? 'bg-gray-800 text-gray-300' : 'bg-gray-100 text-gray-600')
                            }`}
                        >
                            <PinBadge num={2} color="emerald" active={activePin === 2} />
                            데이터 관리 화면
                        </button>
                    </div>

                    {isSearch ? (
                        <div className="space-y-4 p-4">
                            <div className={`flex items-end justify-between rounded-lg ${highlightRing(1)}`}>
                                <h3 className={`text-2xl font-black ${dark ? 'text-white' : 'text-gray-800'}`}>검색</h3>
                                <button
                                    type="button"
                                    onClick={() => setMemoOnlyPreview((prev) => !prev)}
                                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all ${
                                        memoOnlyPreview
                                            ? 'bg-yellow-400 text-black shadow-md'
                                            : (dark ? 'bg-gray-700 text-gray-400' : 'border border-gray-200 bg-white text-gray-500')
                                    }`}
                                >
                                    <Sparkles size={12} />
                                    메모만 보기
                                </button>
                            </div>

                            <div className={`flex items-center gap-2.5 rounded-2xl border-2 px-4 py-3 shadow-sm ${
                                dark ? 'border-yellow-700/50 bg-gray-800' : 'border-yellow-200 bg-white'
                            }`}>
                                <Search size={18} className="shrink-0 text-yellow-600/50" />
                                <span className={`text-sm font-semibold ${muted}`}>
                                    {memoOnlyPreview ? '메모 검색 모드 활성화' : '날짜, 메모내용, 단가 등 검색'}
                                </span>
                            </div>

                            <div className="space-y-2.5">
                                <div className="flex items-center gap-2 px-1">
                                    <span className="text-xs font-black text-gray-400">2026-11</span>
                                    <div className={`h-px flex-1 ${dark ? 'bg-gray-700' : 'bg-gray-200'}`} />
                                </div>

                                <div className={`rounded-2xl border-2 p-4 shadow-sm ${
                                    dark ? 'border-gray-700 bg-gray-800' : 'border-gray-100 bg-white'
                                }`}>
                                    <div className="mb-2.5 flex items-start justify-between">
                                        <span className={`text-base font-black ${dark ? 'text-blue-400' : 'text-blue-600'}`}>
                                            11월 24일 <span className="text-xs font-medium opacity-50">(0회전)</span>
                                        </span>
                                        <span className="text-base font-black text-blue-500">-120,000원</span>
                                    </div>
                                    <div className={`mb-2.5 rounded-xl border-l-4 border-yellow-400 p-2.5 ${
                                        dark ? 'bg-gray-700/50 text-gray-200' : 'bg-yellow-50 text-gray-800'
                                    }`}>
                                        <p className="text-xs font-medium">뒷타이어 교체</p>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                            dark ? 'bg-gray-900 text-gray-300' : 'bg-gray-100 text-gray-600'
                                        }`}>
                                            유류비·정비 120,000원
                                        </span>
                                    </div>
                                </div>

                                <div className={`rounded-2xl border-2 p-4 shadow-sm ${
                                    dark ? 'border-gray-700 bg-gray-800' : 'border-gray-100 bg-white'
                                }`}>
                                    <div className="mb-2 flex items-start justify-between">
                                        <span className={`text-base font-black ${dark ? 'text-blue-400' : 'text-blue-600'}`}>
                                            11월 23일 <span className="text-xs font-medium opacity-50">(1회전)</span>
                                        </span>
                                        <div className="text-right">
                                            <span className="block text-base font-black text-red-500">+168,000원</span>
                                            <span className="text-[10px] font-bold text-gray-400">기본 단가: 800원</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                            dark ? 'bg-gray-900 text-gray-300' : 'bg-gray-100 text-gray-600'
                                        }`}>
                                            배송 210건 × 800원 (168,000원)
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div>
                            <div className={`flex items-center border-b px-3 py-3 ${dark ? 'border-gray-700 bg-gray-800' : 'border-gray-200 bg-white'}`}>
                                <ArrowLeft size={20} className="mr-2.5 text-gray-500" />
                                <span className="text-lg font-bold">데이터 관리</span>
                            </div>

                            <div className="space-y-4 p-3.5">
                                {/* 1. 파일 관리 (CSV) 카드 */}
                                <div className={`rounded-xl border p-4 shadow-sm ${
                                    dark ? 'border-gray-700 bg-gray-800' : 'border-gray-100 bg-white'
                                } ${highlightRing(2)}`}>
                                    <div className="mb-2 flex items-center gap-2">
                                        {pinButton(2, 'emerald')}
                                        <FileText size={18} className="text-green-500" />
                                        <span className="text-base font-bold">파일 관리 (CSV)</span>
                                    </div>
                                    <p className={`mb-3 text-xs leading-relaxed ${muted}`}>
                                        배송 장부 내역을 엑셀 호환 CSV 파일로 내보내거나, 기존 CSV 기록을 가져옵니다.
                                    </p>
                                    <div className="space-y-2.5 text-sm font-semibold">
                                        <div className={`flex items-center justify-center gap-2 rounded-lg py-2.5 ${dark ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-800'}`}>
                                            <Download size={16} />
                                            CSV 파일 내보내기
                                        </div>
                                        <div className={`flex items-center justify-center gap-2 rounded-lg py-2.5 ${dark ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-800'}`}>
                                            <Upload size={16} />
                                            CSV 파일 가져오기
                                        </div>
                                    </div>
                                </div>

                                {/* 2. 설정 초기화 카드 */}
                                <div className={`rounded-xl border p-4 shadow-sm ${
                                    dark ? 'border-gray-700 bg-gray-800' : 'border-gray-100 bg-white'
                                } ${highlightRing(3)}`}>
                                    <div className="mb-3 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            {pinButton(3, 'amber')}
                                            <RefreshCw size={18} className="text-blue-500" />
                                            <span className="text-base font-bold">설정 초기화</span>
                                        </div>
                                        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-300">설명 보기 ▾</span>
                                    </div>
                                    <div className={`flex items-center justify-center gap-2 rounded-lg border py-2.5 text-sm font-semibold ${
                                        dark ? 'border-blue-800 bg-blue-900/40 text-blue-200' : 'border-blue-200 bg-blue-50 text-blue-700'
                                    }`}>
                                        <RefreshCw size={16} />
                                        설정 초기화
                                    </div>
                                </div>

                                {/* 3. 데이터 삭제 카드 */}
                                <div className={`rounded-xl border p-4 shadow-sm ${
                                    dark ? 'border-red-900/30 bg-red-900/10' : 'border-red-100 bg-red-50'
                                } ${highlightRing(3)}`}>
                                    <div className="mb-3 flex items-center justify-between text-red-600 dark:text-red-400">
                                        <div className="flex items-center gap-2">
                                            <AlertTriangle size={18} />
                                            <span className="text-base font-bold">데이터 삭제</span>
                                        </div>
                                        <span className="text-[11px] font-semibold">설명 보기 ▾</span>
                                    </div>
                                    <div className="flex items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white shadow">
                                        <Trash2 size={16} />
                                        내 데이터 삭제
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        // 7p: 실제 DailyInspectionView.jsx <-> CampReturnNumberingView.jsx 화면 전환
        if (pageId === 'inspection') {
            const isInspection = inspectionSubView === 'inspection';
            const panelClass = dark ? 'border-slate-700 bg-slate-800 text-slate-100' : 'border-slate-200 bg-white text-slate-900';

            return (
                <div className={`min-h-full ${dark ? 'bg-slate-900 text-slate-100' : 'bg-slate-50 text-slate-900'}`}>
                    <div className={`flex gap-1.5 border-b px-3 py-2 ${dark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'}`}>
                        <button
                            type="button"
                            onClick={() => setInspectionSubView('inspection')}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                                isInspection ? 'bg-emerald-600 text-white' : (dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600')
                            }`}
                        >
                            <PinBadge num={1} color="emerald" active={activePin === 1} />
                            일상점검표
                        </button>
                        <button
                            type="button"
                            onClick={() => setInspectionSubView('return')}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                                !isInspection ? 'bg-blue-600 text-white' : (dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600')
                            }`}
                        >
                            <PinBadge num={2} active={activePin === 2} />
                            반품 채번 요청
                        </button>
                    </div>

                    {isInspection ? (
                        <div className="space-y-2.5 p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <ArrowLeft size={18} />
                                    <div>
                                        <p className="text-base font-black">일상점검표</p>
                                        <p className={`text-[11px] ${muted}`}>2026년 12월 1일 (화)</p>
                                    </div>
                                </div>
                                <span className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${panelClass}`}>
                                    <Bell size={14} />
                                    알림
                                </span>
                            </div>

                            {/* 운전자명 · 운송사업자명 · 차량번호 입력 칸 */}
                            <div className={`grid grid-cols-3 gap-1.5 rounded-2xl border p-2.5 text-center text-[11px] font-semibold ${panelClass}`}>
                                <div>
                                    <span>운전자명</span>
                                    <div className={`mt-1 rounded-lg border px-1 py-1.5 text-xs font-bold ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                        김기사
                                    </div>
                                </div>
                                <div>
                                    <span>운송사업자명</span>
                                    <div className={`mt-1 rounded-lg border px-1 py-1.5 text-xs font-bold ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                        OO물류
                                    </div>
                                </div>
                                <div>
                                    <span>차량번호</span>
                                    <div className={`mt-1 rounded-lg border px-1 py-1.5 text-xs font-bold ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                        80바1234
                                    </div>
                                </div>
                            </div>

                            {/* 차량 점검 항목 진행률 바 */}
                            <div className={`rounded-2xl border p-3 ${panelClass} ${highlightRing(1)}`}>
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-1.5 text-sm font-black">
                                        {pinButton(1, 'emerald')}
                                        <ClipboardCheck size={16} className="text-blue-500" />
                                        차량 점검 항목
                                    </span>
                                    <span className="text-xs font-bold tabular-nums">12/12</span>
                                </div>
                                <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${dark ? 'bg-slate-700' : 'bg-slate-100'}`}>
                                    <div className="h-full w-full rounded-full bg-blue-500" />
                                </div>
                            </div>

                            {/* 점검 그룹 카드 */}
                            <div className={`rounded-2xl border p-3 ${panelClass}`}>
                                <p className="mb-2 text-sm font-black">1. 타이어, 등화장치 및 주행안전</p>
                                <p className="mb-2 text-xs font-semibold">
                                    <span className="mr-1.5 font-black text-blue-600">1-1</span>
                                    타이어 마모·공기압 및 등화장치
                                </p>
                                <div className="grid grid-cols-2 gap-1.5 text-xs font-black">
                                    <span className="rounded-lg border border-emerald-500 bg-emerald-500 py-2 text-center text-white">○ 양호</span>
                                    <span className={`rounded-lg border py-2 text-center ${dark ? 'border-slate-600' : 'border-slate-300'}`}>× 불량</span>
                                </div>
                            </div>

                            {/* 모두 양호 버튼 */}
                            <div className="rounded-xl border-2 border-emerald-600 bg-emerald-600 py-2.5 text-center text-sm font-black text-white shadow-sm">
                                ✓ 모두 양호 선택됨
                            </div>

                            {/* 전자서명 & 점검 완료 저장 & PDF 출력 */}
                            <div className={`rounded-2xl border p-3 ${panelClass}`}>
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-xs font-black">전자서명</span>
                                    <span className={`text-[10px] ${muted}`}>운전자 자필 서명 저장됨</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                                    <span className="rounded-lg bg-blue-600 py-1.5 text-center text-white">서명 저장</span>
                                    <span className={`rounded-lg border py-1.5 text-center ${dark ? 'border-slate-600' : 'border-slate-300'}`}>서명 불러오기</span>
                                </div>
                            </div>

                            <div className="rounded-xl bg-blue-600 py-3 text-center text-sm font-black text-white">
                                점검 완료 저장
                            </div>

                            <div className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white ${dark ? 'bg-blue-600' : 'bg-slate-800'}`}>
                                <Printer size={14} />
                                2026년 12월 PDF 미리보기 · 저장/공유
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3 p-3.5">
                            <div className="flex items-center gap-2">
                                <ArrowLeft size={19} />
                                <h3 className="flex-1 text-base font-bold">반품 채번 요청</h3>
                                <span className="inline-flex items-center gap-1 rounded-lg bg-black px-2.5 py-1.5 text-[11px] font-semibold text-yellow-300">
                                    <Link2 size={12} />
                                    양식 등록/관리
                                </span>
                            </div>

                            <div className={`rounded-2xl border p-3.5 ${panelClass} ${highlightRing(2)}`}>
                                <div className="mb-1 flex items-center gap-1.5">
                                    {pinButton(2)}
                                    <p className="text-sm font-bold">채번 요청 정보</p>
                                </div>
                                <p className={`mb-3 text-[11px] font-semibold ${muted}`}>작업 기준 날짜: 2026-12-01</p>

                                <div className="space-y-2.5 text-xs">
                                    <div>
                                        <p className="mb-1 font-semibold">운송장번호</p>
                                        <div className={`rounded-xl border px-3 py-2 ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                            <span className={muted}>복사한 운송장번호·주문번호 붙여넣기</span>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1 font-semibold">기사님 아이디 · 내정보에서 자동 입력</p>
                                        <div className={`rounded-xl border px-3 py-2.5 font-semibold ${dark ? 'border-slate-700 bg-slate-900' : 'border-slate-300 bg-gray-50'}`}>
                                            kim_driver01
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1 font-semibold">채번 수량</p>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className={`flex items-center rounded-xl border px-3 py-2 font-bold ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                                2
                                            </div>
                                            <div className="grid grid-cols-4 gap-1 font-bold">
                                                {[1, 2, 3, 4].map((n) => (
                                                    <span
                                                        key={n}
                                                        className={`flex items-center justify-center rounded-lg border py-2 ${
                                                            n === 2
                                                                ? 'border-blue-600 bg-blue-600 text-white'
                                                                : (dark ? 'border-slate-700 bg-slate-900' : 'border-slate-300 bg-gray-50')
                                                        }`}
                                                    >
                                                        {n}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1 font-semibold">사용할 채번 양식</p>
                                        <div className={`flex items-center justify-between rounded-xl border px-3 py-2.5 font-semibold ${dark ? 'border-slate-600 bg-slate-900' : 'border-slate-300 bg-white'}`}>
                                            <span>청주 기본 양식</span>
                                            <span className="text-[10px] opacity-60">▼</span>
                                        </div>
                                    </div>
                                    <div className="rounded-xl bg-blue-600 py-2.5 text-center text-xs font-bold text-white">
                                        채번 설문지 열기
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        // 8p: 실제 AccountView.jsx <-> TeamManagementView.jsx & DayOffModal.jsx 화면 전환
        const isAccountScreen = accountSubView === 'account';

        return (
            <div className={`min-h-full ${dark ? 'bg-gray-900 text-gray-100' : 'bg-gray-50 text-gray-900'}`}>
                <div className={`flex gap-1.5 border-b px-3 py-2 ${dark ? 'border-gray-800 bg-gray-900' : 'border-gray-200 bg-white'}`}>
                    <button
                        type="button"
                        onClick={() => setAccountSubView('account')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                            isAccountScreen ? 'bg-blue-600 text-white' : (dark ? 'bg-gray-800 text-gray-300' : 'bg-gray-100 text-gray-600')
                        }`}
                    >
                        <PinBadge num={1} active={activePin === 1} />
                        계정 관리
                    </button>
                    <button
                        type="button"
                        onClick={() => setAccountSubView('team')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                            !isAccountScreen ? 'bg-amber-500 text-black' : (dark ? 'bg-gray-800 text-gray-300' : 'bg-gray-100 text-gray-600')
                        }`}
                    >
                        <PinBadge num={2} color="amber" active={activePin === 2} />
                        팀 · 휴무 관리
                    </button>
                </div>

                {isAccountScreen ? (
                    <div className="p-3.5">
                        <div className="mb-4 flex items-center">
                            <ChevronLeft size={22} />
                            <h3 className="ml-1 text-xl font-bold">계정 관리</h3>
                        </div>

                        {/* AccountView 상단 계정 정보 및 클라우드 동기화 카드 */}
                        <div className={`mb-2.5 flex flex-col rounded-xl p-3 shadow-sm ${dark ? 'bg-gray-800' : 'bg-white'} ${highlightRing(1)}`}>
                            <div className="flex items-center gap-2.5">
                                <div className={`shrink-0 rounded-full p-2.5 ${dark ? 'bg-gray-700' : 'bg-blue-50'}`}>
                                    <Cloud size={22} className="text-blue-500" />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="flex items-center gap-1.5 truncate text-base font-bold">
                                            {pinButton(1)}
                                            김*사 님
                                        </span>
                                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 ${
                                            dark ? 'bg-red-950/40' : 'bg-red-50'
                                        }`}>
                                            <LogOut size={12} />
                                            로그아웃
                                        </span>
                                    </div>
                                    <p className={`mt-1 truncate text-xs ${muted}`}>driver@example.com</p>
                                </div>
                            </div>

                            <div className="mt-3 flex items-center justify-between px-1">
                                <span className={`text-xs font-bold ${muted}`}>계정 연동 상태</span>
                                <span className="rounded-md bg-green-50 px-2.5 py-1 text-[11px] font-bold text-green-600 dark:bg-green-900/30 dark:text-green-400">
                                    ✓ Google 연결됨
                                </span>
                            </div>

                            <div className={`mt-2 rounded-lg py-2.5 text-center text-[11px] font-medium ${
                                dark ? 'bg-blue-900/30 text-blue-300' : 'bg-blue-50 text-blue-700'
                            }`}>
                                현재 데이터가 클라우드에 실시간 동기화되고 있습니다.
                            </div>
                        </div>

                        {/* 게스트 장부 가져오기 접힘 카드 */}
                        <div className={`mb-2.5 flex items-center gap-2 rounded-xl border p-3 shadow-sm ${
                            dark ? 'border-blue-800 bg-gray-800' : 'border-blue-200 bg-white'
                        }`}>
                            <FileText size={16} className="shrink-0 text-blue-500" />
                            <span className="text-xs font-bold">게스트 장부 가져오기</span>
                            <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                dark ? 'bg-blue-900/50 text-blue-300' : 'bg-blue-50 text-blue-700'
                            }`}>
                                12건
                            </span>
                            <ChevronRight size={14} className="text-gray-400" />
                        </div>

                        {/* 내 정보 카드 요약 */}
                        <div className={`rounded-xl p-3.5 shadow-sm ${dark ? 'bg-gray-800' : 'bg-white'}`}>
                            <div className="mb-2 flex items-center justify-between">
                                <span className="text-sm font-bold">내 정보</span>
                                <span className="text-xs font-bold text-blue-600">수정</span>
                            </div>
                            <div className={`space-y-1.5 text-xs ${muted}`}>
                                <div className="flex justify-between">
                                    <span>기사 아이디</span>
                                    <strong className={dark ? 'text-gray-200' : 'text-gray-800'}>kim_driver01</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span>차량번호</span>
                                    <strong className={dark ? 'text-gray-200' : 'text-gray-800'}>80바1234</strong>
                                </div>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-3 p-3.5">
                        {/* TeamManagementView 카드 */}
                        <div>
                            <div className="mb-2 flex items-center gap-2">
                                <ArrowLeft size={20} />
                                <h3 className="text-lg font-bold">팀 및 벤더 관리</h3>
                            </div>
                            <div className={`rounded-2xl border p-3.5 ${
                                dark ? 'border-gray-700 bg-gray-800' : 'border-indigo-100 bg-indigo-50/50'
                            } ${highlightRing(2)}`}>
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="flex items-center gap-1.5 text-sm font-black">
                                        {pinButton(2, 'amber')}
                                        <Users size={16} className="text-indigo-600" />
                                        OO물류 1팀
                                    </span>
                                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                        팀원 (Member)
                                    </span>
                                </div>
                                <p className={`text-[11px] leading-relaxed ${muted}`}>
                                    소속된 팀의 휴무 관리, 선호 요일 배치 및 교환 마켓 기능을 이용할 수 있습니다.
                                </p>
                            </div>
                        </div>

                        {/* DayOffModal 나의 스케줄 미리보기 */}
                        <div className={`overflow-hidden rounded-2xl border shadow-sm ${dark ? 'border-gray-700 bg-gray-800' : 'border-gray-200 bg-white'}`}>
                            <div className={`flex items-center justify-between px-4 py-3 text-white ${dark ? 'bg-blue-800' : 'bg-[#1E56D0]'}`}>
                                <div className="flex items-center gap-2.5">
                                    <Menu size={18} />
                                    <span className="text-sm font-bold">나의 스케줄</span>
                                </div>
                                <div className="flex items-center gap-2.5">
                                    <Settings size={16} />
                                    <RefreshCw size={16} />
                                </div>
                            </div>
                            <div className="space-y-2 p-3">
                                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-bold">
                                    <span className={`rounded-lg py-2 ${dark ? 'bg-gray-700 text-blue-300' : 'bg-blue-50 text-blue-700'}`}>
                                        근무스케줄
                                    </span>
                                    <span className={`rounded-lg py-2 ${dark ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}>
                                        휴무일 교환
                                    </span>
                                    <span className={`rounded-lg py-2 ${dark ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}>
                                        추가휴무 요청
                                    </span>
                                </div>
                                <p className={`text-[11px] ${muted}`}>
                                    확정된 팀 근무표가 홈 달력과 실시간 연동되며, 동료와 휴무 교환·추가 신청을 할 수 있습니다.
                                </p>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const frameHeight = Math.round(viewportHeight * scale);

    return (
        <div ref={wrapperRef} className="w-full select-none">
            <div className="relative mx-auto overflow-hidden" style={{ width: Math.round(S26_VIEWPORT_WIDTH * scale), height: frameHeight }}>
                <div
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: S26_VIEWPORT_WIDTH,
                        height: viewportHeight,
                        transform: `scale(${scale})`,
                        transformOrigin: 'top left'
                    }}
                    className="flex flex-col overflow-hidden rounded-[32px] border-[4px] border-gray-800 bg-gray-800 shadow-xl dark:border-gray-600 dark:bg-gray-950"
                >
                    {/* 상단 상태바 */}
                    <div className="flex h-7 shrink-0 items-center justify-between bg-gray-900 px-4 text-[11px] font-semibold text-gray-200">
                        <div className="flex items-center gap-1.5">
                            <span>9:41</span>
                            {activePin && (
                                <span className="rounded-full bg-amber-400 px-1.5 py-0 text-[9px] font-black text-slate-950">
                                    {activePin}번 확인
                                </span>
                            )}
                        </div>
                        <span className="h-3 w-3 rounded-full border border-gray-700 bg-black" aria-hidden="true" />
                        <div className="flex items-center gap-2">
                            <span className="font-bold text-amber-300">{expanded ? '전체 보기' : '요약 본'}</span>
                            {onExpand && !expanded && (
                                <button
                                    type="button"
                                    onClick={onExpand}
                                    aria-label="실제 핸드폰 크기로 크게 보기"
                                    className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-white/25"
                                >
                                    <Maximize2 size={10} />
                                    1:1 보기
                                </button>
                            )}
                        </div>
                    </div>

                    {/* 실제 앱 화면 본문 (스크롤바는 숨김 + 선택된 번호 화면 밖 안내) */}
                    <div className="relative min-h-0 flex-1 flex flex-col">
                        {pinScrollDirection === 'above' && activePin && (
                            <button
                                type="button"
                                onClick={scrollActivePinIntoView}
                                className="absolute top-1.5 left-1/2 z-30 -translate-x-1/2 animate-bounce rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950 shadow-md"
                            >
                                ▲ {activePin}번 위치 위쪽
                            </button>
                        )}
                        <div
                            ref={screenRef}
                            onScroll={updatePinOffscreenState}
                            className={`no-scrollbar min-h-0 flex-1 overflow-y-auto ${screenBg}`}
                        >
                            {renderBody()}
                        </div>
                        {pinScrollDirection === 'below' && activePin && (
                            <button
                                type="button"
                                onClick={scrollActivePinIntoView}
                                className="absolute bottom-1.5 left-1/2 z-30 -translate-x-1/2 animate-bounce rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950 shadow-md"
                            >
                                ▼ {activePin}번 위치 아래쪽
                            </button>
                        )}
                    </div>

                    {/* 하단 5개 탭 네비게이션 */}
                    <div className={`grid h-[58px] shrink-0 grid-cols-5 border-t px-1.5 py-1.5 text-[11px] ${
                        dark ? 'border-slate-700 bg-slate-900 text-slate-400' : 'border-slate-200 bg-white text-slate-500'
                    }`}>
                        {BOTTOM_NAV_TABS.map(({ key, label, Icon }) => {
                            const isActive = activeTab === key;
                            return (
                                <div
                                    key={key}
                                    className={`flex flex-col items-center justify-center rounded-lg py-1 ${
                                        isActive
                                            ? (dark ? 'bg-slate-800 font-bold text-blue-400' : 'bg-blue-50 font-bold text-blue-600')
                                            : ''
                                    }`}
                                >
                                    <Icon size={16} />
                                    <span className="mt-0.5 leading-none">{label}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
