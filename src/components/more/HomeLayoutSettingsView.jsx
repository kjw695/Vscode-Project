import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, GripVertical, RotateCcw, X } from 'lucide-react';
import {
    DEFAULT_HOME_SUMMARY_LAYOUT,
    HOME_WIDGET_IDS,
    HOME_WIDGET_META,
    normalizeHomeSummaryLayout,
    placeHomeSummaryWidget,
    resolveVisibleRowCells,
    setHomePullDownEnabled,
    setHomeRowEmptyMode,
    swapHomeSummarySlots
} from '../../utils/homeSummaryLayout';
import { triggerHaptic } from '../../utils/haptics';

const ROW_LABELS = {
    topRow: '윗줄 (총 금액 위)',
    bottomRow: '아랫줄 (총 금액 아래)'
};

/**
 * 더보기 > 장부 화면 설정에서 홈 상단/중단 요약 칸의 배치와 빈칸 방식을 커스텀하는 화면입니다.
 * 포인터 드래그 맞바꾸기와 터치 선택 맞바꾸기(Tap-to-Swap)를 모두 지원합니다.
 */
function HomeLayoutSettingsView({ isDarkMode, onBack, layout, onSave, defaultLayout = DEFAULT_HOME_SUMMARY_LAYOUT }) {
    const dark = Boolean(isDarkMode);
    const rootRef = useRef(null);
    const [draftLayout, setDraftLayout] = useState(() => normalizeHomeSummaryLayout(layout));
    const [selectedSlot, setSelectedSlot] = useState(null); // { rowKey, index } | null
    const [dragState, setDragState] = useState(null); // { kind: 'slot'|'widget', rowKey?, index?, widgetId, x, y, hoveredSlot }
    const dragSessionRef = useRef(null);
    const suppressNextClickRef = useRef(false);

    useEffect(() => {
        const scrollContainer = rootRef.current?.closest?.('.overflow-y-auto');
        if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
            scrollContainer.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        }
    }, []);

    useEffect(() => {
        setDraftLayout(normalizeHomeSummaryLayout(layout));
    }, [layout]);

    // 포인터(터치/마우스) 드래그 중 화면 밖으로 벗어나도 안전하게 놓기 동작을 마무리합니다.
    useEffect(() => {
        const findSlotAtPoint = (clientX, clientY) => {
            if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
                return null;
            }
            const elements = document.elementsFromPoint(clientX, clientY);
            for (const el of elements) {
                const slotNode = el?.closest?.('[data-home-slot-row][data-home-slot-index]');
                if (slotNode) {
                    const rowKey = slotNode.getAttribute('data-home-slot-row');
                    const index = Number(slotNode.getAttribute('data-home-slot-index'));
                    if ((rowKey === 'topRow' || rowKey === 'bottomRow') && Number.isInteger(index)) {
                        return { rowKey, index };
                    }
                }
            }
            return null;
        };

        const handlePointerMove = (event) => {
            const session = dragSessionRef.current;
            if (!session) return;

            const dx = event.clientX - session.startX;
            const dy = event.clientY - session.startY;
            if (!session.dragging && Math.hypot(dx, dy) < 8) return;

            if (!session.dragging) {
                session.dragging = true;
                suppressNextClickRef.current = true;
                triggerHaptic('light');
            }

            const hoveredSlot = findSlotAtPoint(event.clientX, event.clientY);
            session.hoveredSlot = hoveredSlot;
            setDragState({
                kind: session.kind,
                rowKey: session.rowKey,
                index: session.index,
                widgetId: session.widgetId,
                x: event.clientX,
                y: event.clientY,
                hoveredSlot
            });
        };

        const finishDrag = () => {
            const session = dragSessionRef.current;
            if (!session) return;
            dragSessionRef.current = null;

            if (session.dragging && session.hoveredSlot) {
                const target = session.hoveredSlot;
                if (session.kind === 'slot') {
                    if (session.rowKey !== target.rowKey || session.index !== target.index) {
                        setDraftLayout((prev) => swapHomeSummarySlots(
                            prev,
                            { rowKey: session.rowKey, index: session.index },
                            target
                        ));
                        setSelectedSlot(null);
                        triggerHaptic('light');
                    }
                } else if (session.kind === 'widget' && session.widgetId) {
                    setDraftLayout((prev) => placeHomeSummaryWidget(
                        prev,
                        target.rowKey,
                        target.index,
                        session.widgetId
                    ));
                    setSelectedSlot(null);
                    triggerHaptic('light');
                }
            }

            setDragState(null);
            if (session.dragging) {
                window.setTimeout(() => {
                    suppressNextClickRef.current = false;
                }, 60);
            }
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', finishDrag);
        window.addEventListener('pointercancel', finishDrag);
        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', finishDrag);
            window.removeEventListener('pointercancel', finishDrag);
        };
    }, []);

    const startSlotDrag = (event, rowKey, index, widgetId) => {
        if (!widgetId) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (event.target?.closest?.('button[data-clear-slot="true"]')) return;
        dragSessionRef.current = {
            kind: 'slot',
            rowKey,
            index,
            widgetId,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
            hoveredSlot: null
        };
    };

    const startPaletteDrag = (event, widgetId) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        dragSessionRef.current = {
            kind: 'widget',
            widgetId,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
            hoveredSlot: null
        };
    };

    const handleSlotClick = (rowKey, index) => {
        if (suppressNextClickRef.current) return;
        triggerHaptic('light');

        if (!selectedSlot) {
            setSelectedSlot({ rowKey, index });
            return;
        }

        if (selectedSlot.rowKey === rowKey && selectedSlot.index === index) {
            setSelectedSlot(null);
            return;
        }

        setDraftLayout((prev) => swapHomeSummarySlots(prev, selectedSlot, { rowKey, index }));
        setSelectedSlot(null);
    };

    const handleClearSlot = (rowKey, index, event) => {
        event?.stopPropagation?.();
        triggerHaptic('light');
        setDraftLayout((prev) => placeHomeSummaryWidget(prev, rowKey, index, null));
        if (selectedSlot && selectedSlot.rowKey === rowKey && selectedSlot.index === index) {
            setSelectedSlot(null);
        }
    };

    const handlePaletteWidgetClick = (widgetId) => {
        if (suppressNextClickRef.current) return;
        triggerHaptic('light');

        if (selectedSlot) {
            setDraftLayout((prev) => placeHomeSummaryWidget(prev, selectedSlot.rowKey, selectedSlot.index, widgetId));
            setSelectedSlot(null);
            return;
        }

        // 선택된 칸이 없다면 비어 있는 첫 번째 칸을 찾아 자동으로 채웁니다.
        for (const rowKey of ['bottomRow', 'topRow']) {
            const emptyIndex = draftLayout[rowKey].slots.indexOf(null);
            if (emptyIndex !== -1) {
                setDraftLayout((prev) => placeHomeSummaryWidget(prev, rowKey, emptyIndex, widgetId));
                return;
            }
        }
    };

    const findWidgetLocationLabel = (widgetId) => {
        for (const rowKey of ['topRow', 'bottomRow']) {
            const idx = draftLayout[rowKey].slots.indexOf(widgetId);
            if (idx !== -1) {
                return `${rowKey === 'topRow' ? '윗줄' : '아랫줄'} ${idx + 1}번`;
            }
        }
        return '미사용';
    };

    const panelClass = dark ? 'border-slate-700 bg-slate-800 text-slate-100' : 'border-slate-200 bg-white text-slate-900';
    const previewCardClass = dark ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900';
    const dividerClass = dark ? 'border-slate-700 divide-slate-700' : 'border-slate-200 divide-slate-200';
    const mutedClass = dark ? 'text-slate-400' : 'text-slate-500';

    const renderLivePreviewRow = (rowKey) => {
        const rowConfig = draftLayout[rowKey];
        const cells = resolveVisibleRowCells(rowConfig);
        if (cells.length === 0) {
            return (
                <div className={`rounded-xl border border-dashed px-3 py-2 text-center text-[11px] font-medium ${
                    dark ? 'border-slate-700 text-slate-500' : 'border-slate-300 text-slate-400'
                }`}>
                    {rowKey === 'topRow' ? '윗줄' : '아랫줄'} 숨김 (4칸 모두 비어 있음)
                </div>
            );
        }

        return (
            <div className={`overflow-hidden rounded-2xl border shadow-sm ${previewCardClass}`}>
                <div
                    className={`grid divide-x ${dividerClass}`}
                    style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
                >
                    {cells.map((widgetId, idx) => {
                        if (!widgetId) {
                            return <div key={`preview-empty-${rowKey}-${idx}`} className="min-w-0 px-1 py-2" aria-hidden="true" />;
                        }
                        const meta = HOME_WIDGET_META[widgetId];
                        return (
                            <div key={widgetId} className="min-w-0 px-1 py-2 text-center">
                                <div className={`truncate text-[10px] font-semibold ${mutedClass}`}>
                                    {meta.label}
                                </div>
                                <div className={`mt-0.5 truncate text-xs font-black tabular-nums ${meta.toneClass}`}>
                                    {meta.sampleValue}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    const renderEditableRow = (rowKey) => {
        const rowConfig = draftLayout[rowKey];
        return (
            <section className={`rounded-2xl border p-3 shadow-sm ${panelClass}`}>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold">{ROW_LABELS[rowKey]}</span>
                    <div
                        role="group"
                        aria-label={`${rowKey === 'topRow' ? '윗줄' : '아랫줄'} 빈칸 표시 방식`}
                        className={`inline-flex rounded-lg p-0.5 text-[11px] font-bold ${dark ? 'bg-slate-900' : 'bg-slate-100'}`}
                    >
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('light');
                                setDraftLayout((prev) => setHomeRowEmptyMode(prev, rowKey, 'keep'));
                            }}
                            aria-pressed={rowConfig.emptyMode === 'keep'}
                            className={`rounded-md px-2 py-1 transition-colors ${
                                rowConfig.emptyMode === 'keep'
                                    ? (dark ? 'bg-amber-400 text-slate-950' : 'bg-white text-slate-900 shadow-sm')
                                    : mutedClass
                            }`}
                        >
                            여백 유지
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                triggerHaptic('light');
                                setDraftLayout((prev) => setHomeRowEmptyMode(prev, rowKey, 'fill'));
                            }}
                            aria-pressed={rowConfig.emptyMode === 'fill'}
                            className={`rounded-md px-2 py-1 transition-colors ${
                                rowConfig.emptyMode === 'fill'
                                    ? (dark ? 'bg-amber-400 text-slate-950' : 'bg-white text-slate-900 shadow-sm')
                                    : mutedClass
                            }`}
                        >
                            자동 맞춤
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                    {rowConfig.slots.map((widgetId, idx) => {
                        const meta = widgetId ? HOME_WIDGET_META[widgetId] : null;
                        const isSelected = selectedSlot?.rowKey === rowKey && selectedSlot?.index === idx;
                        const isDropTarget = dragState?.hoveredSlot?.rowKey === rowKey && dragState?.hoveredSlot?.index === idx;

                        return (
                            <div
                                key={`${rowKey}-${idx}`}
                                data-home-slot-row={rowKey}
                                data-home-slot-index={idx}
                                role="button"
                                tabIndex={0}
                                aria-label={`${rowKey === 'topRow' ? '윗줄' : '아랫줄'} ${idx + 1}번 칸 ${meta ? meta.label : '빈 칸'}`}
                                onPointerDown={(event) => startSlotDrag(event, rowKey, idx, widgetId)}
                                onClick={() => handleSlotClick(rowKey, idx)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        handleSlotClick(rowKey, idx);
                                    }
                                }}
                                style={{ touchAction: widgetId ? 'none' : 'manipulation' }}
                                className={`relative flex min-h-[72px] select-none flex-col items-center justify-center rounded-xl border p-1.5 text-center transition-all ${
                                    isDropTarget
                                        ? 'border-blue-500 bg-blue-500/15 ring-2 ring-blue-500'
                                        : isSelected
                                            ? 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-400'
                                            : meta
                                                ? (dark ? 'border-slate-600 bg-slate-900' : 'border-slate-200 bg-slate-50')
                                                : (dark ? 'border-dashed border-slate-700 bg-slate-900/40' : 'border-dashed border-slate-300 bg-slate-50/70')
                                }`}
                            >
                                <span className={`absolute top-1 left-1.5 text-[9px] font-bold ${mutedClass}`}>
                                    {idx + 1}
                                </span>

                                {meta ? (
                                    <>
                                        <button
                                            type="button"
                                            data-clear-slot="true"
                                            aria-label={`${rowKey === 'topRow' ? '윗줄' : '아랫줄'} ${idx + 1}번 칸 ${meta.label} 비우기`}
                                            onClick={(event) => handleClearSlot(rowKey, idx, event)}
                                            className={`absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full ${
                                                dark ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                                            }`}
                                        >
                                            <X size={10} />
                                        </button>
                                        <GripVertical size={12} className={`mb-0.5 opacity-45 ${mutedClass}`} />
                                        <span className="max-w-full truncate text-[11px] font-extrabold">
                                            {meta.label}
                                        </span>
                                        <span className={`mt-0.5 truncate text-[10px] font-bold ${meta.toneClass || mutedClass}`}>
                                            {meta.sampleValue}
                                        </span>
                                    </>
                                ) : (
                                    <span className={`text-[11px] font-bold ${mutedClass}`}>빈 칸</span>
                                )}
                            </div>
                        );
                    })}
                </div>
            </section>
        );
    };

    return (
        <div ref={rootRef} className="flex w-full flex-col">
            {/* 상단 헤더 */}
            <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center">
                    <button
                        type="button"
                        onClick={onBack}
                        aria-label="뒤로 가기"
                        className={`-ml-2 rounded-full p-2 ${dark ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-600 hover:bg-gray-200'}`}
                    >
                        <ArrowLeft size={24} />
                    </button>
                    <h2 className="ml-1 whitespace-nowrap text-base font-bold sm:text-xl">홈 화면 배치</h2>
                </div>
            </div>

            <div className="space-y-3 pb-6">
                {/* 실시간 홈 미리보기 */}
                <section className={`rounded-2xl border p-3 ${panelClass}`}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold">실제 홈 화면 미리보기</p>
                        <span className={`text-[10px] font-semibold ${mutedClass}`}>
                            {draftLayout.pullDownPanel.enabled ? '당겨서 보기: 시간별 날씨' : '당겨서 보기: 꺼짐'}
                        </span>
                    </div>
                    <div className="space-y-1.5">
                        {renderLivePreviewRow('topRow')}
                        {draftLayout.pullDownPanel.enabled && (
                            <div className={`rounded-xl border border-dashed px-3 py-1.5 text-center text-[11px] font-bold ${
                                dark ? 'border-blue-500/40 bg-blue-500/10 text-blue-300' : 'border-blue-300 bg-blue-50/70 text-blue-700'
                            }`}>
                                🌤️ 아래로 당기면 시간별 날씨 · 비/눈 예보 열림
                            </div>
                        )}
                        <div className={`rounded-xl border px-3 py-2 text-center text-xs font-bold ${
                            dark ? 'border-slate-700 bg-slate-900/70 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}>
                            이번 달 총 금액 · 목표 게이지 (고정)
                        </div>
                        {renderLivePreviewRow('bottomRow')}
                    </div>
                </section>

                {/* 조작 안내 */}
                <div className={`rounded-xl px-3 py-2 text-xs font-medium ${
                    selectedSlot
                        ? (dark ? 'bg-amber-900/30 text-amber-200' : 'bg-amber-50 text-amber-900')
                        : (dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600')
                }`}>
                    {selectedSlot
                        ? `${selectedSlot.rowKey === 'topRow' ? '윗줄' : '아랫줄'} ${selectedSlot.index + 1}번 칸을 선택했어요. 바꿀 칸이나 아래 항목을 누르세요.`
                        : '칸을 끌어(드래그) 놓거나, 칸을 한 번 누른 뒤 바꿀 칸·항목을 눌러 위치를 바꿀 수 있어요.'}
                </div>

                {/* 윗줄 · 아랫줄 슬롯 편집 보드 */}
                {renderEditableRow('topRow')}
                {renderEditableRow('bottomRow')}

                {/* 배치 가능한 8개 항목 팔레트 */}
                <section className={`rounded-2xl border p-3 shadow-sm ${panelClass}`}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="text-sm font-extrabold">배치 항목 (8개)</h3>
                        {selectedSlot && draftLayout[selectedSlot.rowKey].slots[selectedSlot.index] && (
                            <button
                                type="button"
                                onClick={() => handleClearSlot(selectedSlot.rowKey, selectedSlot.index)}
                                className="rounded-lg bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-500"
                            >
                                선택한 칸 비우기
                            </button>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        {HOME_WIDGET_IDS.map((widgetId) => {
                            const meta = HOME_WIDGET_META[widgetId];
                            const locationLabel = findWidgetLocationLabel(widgetId);
                            const isUnused = locationLabel === '미사용';

                            return (
                                <button
                                    key={widgetId}
                                    type="button"
                                    onPointerDown={(event) => startPaletteDrag(event, widgetId)}
                                    onClick={() => handlePaletteWidgetClick(widgetId)}
                                    style={{ touchAction: 'manipulation' }}
                                    className={`flex select-none items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors ${
                                        isUnused
                                            ? (dark ? 'border-emerald-700/70 bg-emerald-950/30 hover:bg-emerald-900/30' : 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50')
                                            : (dark ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-200 bg-slate-50 hover:bg-slate-100')
                                    }`}
                                >
                                    <div className="min-w-0 pr-1">
                                        <p className="truncate text-xs font-extrabold">{meta.label}</p>
                                        <p className={`truncate text-[10px] ${mutedClass}`}>{meta.shortDesc}</p>
                                    </div>
                                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        isUnused
                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                            : (dark ? 'bg-slate-800 text-slate-300' : 'bg-white text-slate-600')
                                    }`}>
                                        {locationLabel}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* 당겨서 보기 패널 설정 */}
                <section className={`rounded-2xl border p-3 shadow-sm ${panelClass}`}>
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h3 className="text-sm font-extrabold">당겨서 보기 패널 (시간별 날씨)</h3>
                            <p className={`mt-0.5 text-[11px] ${mutedClass}`}>
                                홈 맨 위에서 아래로 당길 때 시간별 비·눈 예보를 보여줘요.
                            </p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={draftLayout.pullDownPanel.enabled}
                            aria-label="당겨서 보기 패널 사용"
                            onClick={() => {
                                triggerHaptic('light');
                                setDraftLayout((prev) => setHomePullDownEnabled(prev, !prev.pullDownPanel.enabled));
                            }}
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                                draftLayout.pullDownPanel.enabled
                                    ? (dark ? 'bg-amber-400' : 'bg-blue-600')
                                    : (dark ? 'bg-slate-700' : 'bg-slate-300')
                            }`}
                        >
                            <span
                                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                                    draftLayout.pullDownPanel.enabled ? 'translate-x-6' : 'translate-x-1'
                                }`}
                            />
                        </button>
                    </div>
                </section>
            </div>

            {/* 스크롤해도 항상 하단에 고정되는 초기화 · 저장 바 */}
            <div
                data-testid="home-layout-sticky-actions"
                className={`sticky bottom-0 z-20 -mx-1 mt-auto flex items-center gap-2 border-t px-2 py-2.5 backdrop-blur-md ${
                    dark ? 'border-slate-700/80 bg-slate-900/90' : 'border-slate-200/90 bg-white/95'
                }`}
            >
                <button
                    type="button"
                    onClick={() => {
                        triggerHaptic('light');
                        setDraftLayout(normalizeHomeSummaryLayout(defaultLayout));
                        setSelectedSlot(null);
                    }}
                    aria-label="기본 배치로 초기화"
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors ${
                        dark ? 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                >
                    <RotateCcw size={15} />
                    초기화
                </button>
                <button
                    type="button"
                    onClick={() => onSave(normalizeHomeSummaryLayout(draftLayout))}
                    className={`inline-flex flex-[2] items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-extrabold shadow-md transition-transform active:scale-95 ${
                        dark ? 'bg-yellow-500 text-gray-900' : 'bg-yellow-400 text-yellow-900'
                    }`}
                >
                    <Check size={16} />
                    저장
                </button>
            </div>

            {/* 드래그 중 손가락/커서를 따라다니는 미리보기 칩 */}
            {dragState && (
                <div
                    aria-hidden="true"
                    style={{
                        position: 'fixed',
                        left: dragState.x,
                        top: dragState.y,
                        transform: 'translate(-50%, -120%)',
                        pointerEvents: 'none',
                        zIndex: 10050
                    }}
                    className="rounded-xl border border-amber-400 bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 shadow-xl"
                >
                    {HOME_WIDGET_META[dragState.widgetId]?.label}
                </div>
            )}
        </div>
    );
}

export default HomeLayoutSettingsView;
