// src/admin/UncoveredRouteAssignModal.jsx
import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    ArrowLeftRight,
    CheckCircle2,
    Image as ImageIcon,
    Search,
    Truck,
    UserCheck,
    Users,
    X
} from 'lucide-react';
import RoutePhotoPreviewModal from './RoutePhotoPreviewModal';
import { isEmployeeAssignedToRoute } from './utils/routeAssignment';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function formatDateKeyLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function parsePatternInfo(emp) {
    const raw = String(emp?.pattern || emp?.work_pattern || '주 5일').trim();
    const match = raw.match(/(\d+(?:\.\d+)?)/);
    const expectedWorkDays = match ? Number(match[1]) : 5;
    const compactLabel = raw.replace(/\s+/g, '');
    return {
        expectedWorkDays: Number.isFinite(expectedWorkDays) ? expectedWorkDays : 5,
        compactLabel: compactLabel || '주5일'
    };
}

function formatDateWithWeekday(dateKey) {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '';
    const [y, m, d] = dateKey.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return `${dateKey} (${WEEKDAYS[dateObj.getDay()]})`;
}

/**
 * 휴무 고정 기사의 미배정 빈 노선을 노선별 분할 배정 또는 일괄 배정할 수 있는 모달입니다.
 * 좌측: 근무자 · 휴무자 · 예비 인원 탭 및 검색 / 우측: 해당 날짜 빈 노선별 배정 현황
 */
export default function UncoveredRouteAssignModal({
    isOpen,
    dateKey,
    targetBaseEmployee,
    targetRouteNames = [],
    dayRecord,
    weekSchedule = {},
    weekDates = [],
    teamEmployees = [],
    allTeamRoutes = [],
    externalBusyTeamByEmployeeDate = {},
    isOffEmployeeFn,
    onClose,
    onApplyAssignments,
    onRestoreBaseToWork
}) {
    const [activeGroup, setActiveGroup] = useState('working'); // 'working' | 'off' | 'standby'
    const [offSubFilter, setOffSubFilter] = useState('all'); // 'all' | 'base' | 'sub'
    const [search, setSearch] = useState('');
    const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
    const [routeAssigneeMap, setRouteAssigneeMap] = useState({});
    const [pendingSwap, setPendingSwap] = useState(null);
    const [previewPhotoRoute, setPreviewPhotoRoute] = useState(null);

    // 모달이 열릴 때 기존 dayRecord의 extraRouteAssignments / subs 상태를 초기값으로 복원합니다.
    useEffect(() => {
        if (!isOpen || !targetBaseEmployee) return;
        const initialMap = {};
        const existingExtras = Array.isArray(dayRecord?.extraRouteAssignments)
            ? dayRecord.extraRouteAssignments
            : [];
        const existingSubs = Array.isArray(dayRecord?.subs) ? dayRecord.subs : [];

        // 1) 기존 분할 배정 기록 복원
        existingExtras.forEach((item) => {
            if (String(item.targetBaseId) === String(targetBaseEmployee.id) && item.routeName && item.assigneeId) {
                initialMap[item.routeName] = String(item.assigneeId);
            }
        });

        // 2) 기존 전체 백업 배정 기록(subs) 복원
        const matchedSub = existingSubs.find(
            (sub) => String(sub.targetBaseId) === String(targetBaseEmployee.id)
        );
        if (matchedSub && matchedSub.subId) {
            targetRouteNames.forEach((rtName) => {
                if (!initialMap[rtName]) {
                    initialMap[rtName] = String(matchedSub.subId);
                }
            });
        }

        setRouteAssigneeMap(initialMap);
        setSearch('');
        setSelectedEmployeeId('');
        setActiveGroup('working');
        setOffSubFilter('all');
        setPendingSwap(null);
    }, [dayRecord, isOpen, targetBaseEmployee, targetRouteNames]);

    // 직원별 당일 실제 운행 노선(백업 대타·추가 지원 포함)과 정렬 키를 계산합니다.
    const getEmpRouteInfo = (emp, isOffToday) => {
        const subRoutes = (Array.isArray(dayRecord?.subs) ? dayRecord.subs : [])
            .filter((sub) => String(sub.subId) === String(emp.id))
            .flatMap((sub) => String(sub.routeName || '').split(','))
            .map((rt) => rt.trim())
            .filter(Boolean);

        const extraItems = (Array.isArray(dayRecord?.extraRouteAssignments) ? dayRecord.extraRouteAssignments : [])
            .filter((item) => item && String(item.assigneeId) === String(emp.id));
        const extraRoutes = extraItems
            .map((item) => String(item.routeName || '').trim())
            .filter(Boolean);
        const isOffDaySupportOnly = extraItems.length > 0 && extraItems.every((item) => Boolean(item.assigneeWasOff));

        const ownedRoutes = (!emp._isSupportMember && emp.type !== 'standby')
            ? (allTeamRoutes || [])
                .filter((r) => isEmployeeAssignedToRoute(r, emp.id))
                .map((r) => String(r.name || '').trim())
                .filter(Boolean)
            : [];

        const isBackupOrSupport = Boolean(emp._isSupportMember) ||
            emp.type === 'sub' ||
            emp.employee_type === 'substitute' ||
            emp.type === 'standby';

        if (isBackupOrSupport || isOffDaySupportOnly) {
            const activeRoutes = Array.from(new Set(isOffToday ? [] : [...subRoutes, ...extraRoutes]));
            if (activeRoutes.length > 0) {
                return {
                    routeText: activeRoutes.join(', '),
                    sortRouteKey: activeRoutes[0],
                    wasOffOriginally: isOffDaySupportOnly
                };
            }
            if (!isOffToday) {
                return { routeText: '대기 근무', sortRouteKey: '', wasOffOriginally: false };
            }
            if (emp._isSupportMember) return { routeText: '겸직 지원', sortRouteKey: '', wasOffOriginally: false };
            if (emp.type === 'standby') return { routeText: '예비 인원', sortRouteKey: '', wasOffOriginally: false };
            return { routeText: '배정 노선 없음', sortRouteKey: '', wasOffOriginally: false };
        }

        const combinedFixedRoutes = Array.from(new Set([
            ...ownedRoutes,
            ...(isOffToday ? [] : extraRoutes)
        ]));
        if (combinedFixedRoutes.length > 0) {
            return {
                routeText: combinedFixedRoutes.join(', '),
                sortRouteKey: combinedFixedRoutes[0],
                wasOffOriginally: false
            };
        }
        return { routeText: '노선 미지정', sortRouteKey: '', wasOffOriginally: false };
    };

    // 좌측 직원 목록을 근무자 / 휴무자 / 예비 인원 3그룹으로 분류합니다. (휴무 본인 제외)
    const groupedCandidates = useMemo(() => {
        const working = [];
        const off = [];
        const standby = [];

        const calcWeeklyRestDays = (emp) => {
            if (!Array.isArray(weekDates) || weekDates.length === 0) return null;
            return weekDates.reduce((count, dt) => {
                const dKey = dt instanceof Date ? formatDateKeyLocal(dt) : String(dt || '');
                if (!dKey) return count;
                const rec = weekSchedule ? weekSchedule[dKey] : null;
                const isOffHere = typeof isOffEmployeeFn === 'function' ? isOffEmployeeFn(rec, emp) : false;
                // 겸직 기사가 타 캠프에 출근한 날은 근무일로 보고, 완전 휴무일만 집계합니다.
                const isExternalWork = Boolean(externalBusyTeamByEmployeeDate[String(emp.id) + '__' + dKey]);
                return (isOffHere && !isExternalWork) ? count + 1 : count;
            }, 0);
        };

        (teamEmployees || []).forEach((emp) => {
            if (!emp || !targetBaseEmployee) return;
            if (String(emp.id) === String(targetBaseEmployee.id)) return;

            const isStandby = emp.type === 'standby';
            const isOffToday = typeof isOffEmployeeFn === 'function'
                ? isOffEmployeeFn(dayRecord, emp)
                : false;
            const externalCamp = externalBusyTeamByEmployeeDate[String(emp.id) + '__' + dateKey] || '';
            const { routeText, sortRouteKey, wasOffOriginally } = getEmpRouteInfo(emp, isOffToday);
            const patternInfo = parsePatternInfo(emp);
            const weeklyRestDays = calcWeeklyRestDays(emp);
            const expectedRestDays = Math.max(0, 7 - patternInfo.expectedWorkDays);
            const hasExtraRest = weeklyRestDays !== null && weeklyRestDays > expectedRestDays;
            const isSevenDayRisk = weeklyRestDays !== null && weeklyRestDays <= 1;

            const isSubType = emp.type === 'sub' || emp.employee_type === 'substitute';
            const isFixedOffWithBackup = isOffToday && !isStandby && !emp._isSupportMember && !isSubType;
            const coveringSub = isFixedOffWithBackup
                ? (Array.isArray(dayRecord?.subs) ? dayRecord.subs : []).find(
                    (s) => String(s.targetBaseId || '') === String(emp.id) && s.subId
                ) || null
                : null;

            const enriched = {
                employee: emp,
                idStr: String(emp.id),
                name: emp.name || '이름 미등록',
                loginId: emp.accountUsername || '',
                routeText,
                sortRouteKey,
                wasOffOriginally,
                isStandby,
                isSupport: Boolean(emp._isSupportMember),
                isSub: isSubType,
                isOffToday,
                externalCamp,
                patternLabel: patternInfo.compactLabel,
                weeklyRestDays,
                hasExtraRest,
                isSevenDayRisk,
                coveringSub
            };

            if (isStandby) {
                standby.push(enriched);
            } else if (isOffToday) {
                off.push(enriched);
            } else {
                working.push(enriched);
            }
        });

        // 노선이 있는 직원을 먼저 노선 코드 자연 정렬(숫자 인식)하고, 노선이 없으면 이름순으로 뒤에 배치합니다.
        const compareByRoute = (a, b) => {
            const hasA = Boolean(a.sortRouteKey);
            const hasB = Boolean(b.sortRouteKey);
            if (hasA && !hasB) return -1;
            if (!hasA && hasB) return 1;
            if (hasA && hasB) {
                const routeDiff = a.sortRouteKey.localeCompare(b.sortRouteKey, 'ko', { numeric: true });
                if (routeDiff !== 0) return routeDiff;
            }
            return a.name.localeCompare(b.name, 'ko');
        };

        // 휴무자 탭: 초록색(여유) 배지 최우선 → 주간 휴무일수 많은 순 → 노선순/이름순
        const compareOffCandidates = (a, b) => {
            if (a.hasExtraRest !== b.hasExtraRest) return a.hasExtraRest ? -1 : 1;
            const restA = a.weeklyRestDays === null ? -1 : a.weeklyRestDays;
            const restB = b.weeklyRestDays === null ? -1 : b.weeklyRestDays;
            if (restA !== restB) return restB - restA;
            return compareByRoute(a, b);
        };

        working.sort(compareByRoute);
        off.sort(compareOffCandidates);
        standby.sort(compareByRoute);

        return { working, off, standby };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [teamEmployees, targetBaseEmployee, dayRecord, weekSchedule, weekDates, dateKey, externalBusyTeamByEmployeeDate, allTeamRoutes]);

    const offSubCounts = useMemo(() => {
        const list = groupedCandidates.off || [];
        let baseCount = 0;
        let subCount = 0;
        list.forEach((item) => {
            if (item.isSub || item.isSupport) subCount += 1;
            else baseCount += 1;
        });
        return { all: list.length, base: baseCount, sub: subCount };
    }, [groupedCandidates.off]);

    const visibleCandidates = useMemo(() => {
        let list = groupedCandidates[activeGroup] || [];
        if (activeGroup === 'off' && offSubFilter !== 'all') {
            list = list.filter((item) => {
                const isBackupLike = item.isSub || item.isSupport;
                return offSubFilter === 'sub' ? isBackupLike : !isBackupLike;
            });
        }
        const keyword = search.trim().toLowerCase();
        if (!keyword) return list;
        return list.filter((item) =>
            [item.name, item.loginId, item.routeText, item.externalCamp]
                .filter(Boolean)
                .some((val) => String(val).toLowerCase().includes(keyword))
        );
    }, [activeGroup, groupedCandidates, offSubFilter, search]);

    const candidateById = useMemo(() => {
        const map = new Map();
        [...groupedCandidates.working, ...groupedCandidates.off, ...groupedCandidates.standby].forEach((item) => {
            map.set(item.idStr, item);
        });
        return map;
    }, [groupedCandidates]);

    const selectedCandidate = selectedEmployeeId ? candidateById.get(String(selectedEmployeeId)) : null;

    if (!isOpen || !targetBaseEmployee) return null;

    const assignedCount = targetRouteNames.filter((rt) => Boolean(routeAssigneeMap[rt])).length;
    const allAssigned = targetRouteNames.length > 0 && assignedCount === targetRouteNames.length;

    const handleAssignSingleRoute = (routeName) => {
        if (!selectedCandidate) return;
        setRouteAssigneeMap((prev) => ({
            ...prev,
            [routeName]: selectedCandidate.idStr
        }));
    };

    const handleAssignAllRemaining = () => {
        if (!selectedCandidate) return;
        setRouteAssigneeMap((prev) => {
            const next = { ...prev };
            targetRouteNames.forEach((rt) => {
                if (!next[rt]) {
                    next[rt] = selectedCandidate.idStr;
                }
            });
            return next;
        });
    };

    const handleAssignAllOverwrite = () => {
        if (!selectedCandidate) return;
        const next = {};
        targetRouteNames.forEach((rt) => {
            next[rt] = selectedCandidate.idStr;
        });
        setRouteAssigneeMap(next);
    };

    const handleUnassignRoute = (routeName) => {
        setRouteAssigneeMap((prev) => {
            const next = { ...prev };
            delete next[routeName];
            return next;
        });
    };

    const handleActivateReturnSwap = (offFixedCand) => {
        if (!offFixedCand || !offFixedCand.coveringSub) return;
        const movedSubId = String(offFixedCand.coveringSub.subId);
        const movedSubName = String(offFixedCand.coveringSub.subName || '백업 기사');
        setPendingSwap({
            restoredBaseId: offFixedCand.idStr,
            restoredBaseName: offFixedCand.name,
            restoredRouteText: offFixedCand.routeText,
            movedSubId,
            movedSubName
        });
        // 복귀 스왑 시 대타 백업을 즉시 선택 상태로 전환합니다.
        // 빈 노선이 1개일 때만 자동 배정하고, 여러 노선(2개 이상)은 원래 1인/다인 운행 여부에 맞게 관리자가 직접 선택(또는 [전체 배정])하도록 둡니다.
        setSelectedEmployeeId(movedSubId);
        if (targetRouteNames.length === 1) {
            const onlyRoute = targetRouteNames[0];
            setRouteAssigneeMap((prev) => ({
                ...prev,
                [onlyRoute]: movedSubId
            }));
        }
    };

    const handleCancelReturnSwap = () => {
        if (!pendingSwap) return;
        const movedSubId = pendingSwap.movedSubId;
        setRouteAssigneeMap((prev) => {
            const next = { ...prev };
            Object.keys(next).forEach((rt) => {
                if (String(next[rt]) === String(movedSubId)) {
                    delete next[rt];
                }
            });
            return next;
        });
        setPendingSwap(null);
    };

    const handleSave = () => {
        const assignments = [];
        targetRouteNames.forEach((routeName) => {
            const assigneeIdStr = routeAssigneeMap[routeName];
            if (!assigneeIdStr) return;
            const cand = candidateById.get(assigneeIdStr);
            if (!cand) return;
            assignments.push({
                routeName,
                targetBaseId: targetBaseEmployee.id,
                targetBaseName: targetBaseEmployee.name,
                assigneeId: cand.employee.id,
                assigneeName: cand.name,
                assigneeWasOff: cand.isOffToday || cand.isStandby || cand.wasOffOriginally
            });
        });

        onApplyAssignments?.({
            dateKey,
            targetBaseEmployee,
            targetRouteNames,
            assignments,
            swapReturnBase: pendingSwap
        });
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px] sm:p-5"
            role="presentation"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose?.();
            }}
        >
            <div
                className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="uncovered-route-assign-title"
            >
                {/* 상단 헤더 */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#0d2a5c] px-5 py-4 text-white">
                    <div className="flex items-center gap-2.5">
                        <div className="rounded-xl bg-rose-500/20 p-2 text-rose-200">
                            <Truck size={20} />
                        </div>
                        <div>
                            <h2 id="uncovered-route-assign-title" className="text-base font-black">
                                빈 노선 분할 · 대체 배정
                            </h2>
                            <p className="mt-0.5 text-xs text-blue-100/90">
                                {formatDateWithWeekday(dateKey)} · 휴무 기사 <strong>{targetBaseEmployee.name}</strong> ({targetRouteNames.join(', ')})
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {onRestoreBaseToWork && (
                            <button
                                type="button"
                                onClick={() => onRestoreBaseToWork(targetBaseEmployee, dateKey)}
                                className="rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                            >
                                {targetBaseEmployee.name} 휴무 해제(근무)
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="빈 노선 배정 창 닫기"
                            className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 hover:text-white"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* 본문: 좌측 직원 선택(근무자·휴무자·예비인원) / 우측 빈 노선별 배정 */}
                <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200 overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                    {/* 좌측 패널: 직원 선택기 */}
                    <section className="flex min-h-0 flex-col bg-slate-50/70 p-4 lg:col-span-6">
                        <div className="mb-2.5 flex items-center justify-between">
                            <h3 className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                                <Users size={15} className="text-[#1b4994]" />
                                1단계: 배정할 직원 선택
                            </h3>
                            {selectedCandidate && (
                                <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-black text-[#1b4994]">
                                    선택됨: {selectedCandidate.name}
                                </span>
                            )}
                        </div>

                        {/* 그룹 탭: 근무자 / 휴무자 / 예비 인원 */}
                        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 text-xs font-bold">
                            {[
                                ['working', `근무자 (${groupedCandidates.working.length})`],
                                ['off', `휴무자 (${groupedCandidates.off.length})`],
                                ['standby', `예비 인원 (${groupedCandidates.standby.length})`]
                            ].map(([tabKey, label]) => (
                                <button
                                    key={tabKey}
                                    type="button"
                                    onClick={() => setActiveGroup(tabKey)}
                                    className={`rounded-lg py-1.5 text-center transition ${
                                        activeGroup === tabKey
                                            ? 'bg-white text-[#0d2a5c] shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {/* 휴무자 탭 전용 직군 서브 필터 (전체 / 고정 / 백업) */}
                        {activeGroup === 'off' && (
                            <div className="mt-2 flex items-center gap-1.5">
                                {[
                                    ['all', `전체 (${offSubCounts.all})`],
                                    ['base', `고정 (${offSubCounts.base})`],
                                    ['sub', `백업 (${offSubCounts.sub})`]
                                ].map(([subKey, subLabel]) => (
                                    <button
                                        key={subKey}
                                        type="button"
                                        onClick={() => setOffSubFilter(subKey)}
                                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                            offSubFilter === subKey
                                                ? 'border-[#1b4994] bg-[#1b4994] text-white'
                                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                        }`}
                                    >
                                        {subLabel}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* 직원 검색 */}
                        <label className="mt-2.5 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 focus-within:border-[#1b4994]">
                            <Search size={14} className="shrink-0 text-slate-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="직원 이름 · 노선 · 아이디 검색"
                                className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400"
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch('')}
                                    className="text-slate-400 hover:text-slate-600"
                                >
                                    <X size={13} />
                                </button>
                            )}
                        </label>

                        {/* 직원 리스트 */}
                        <div className="mt-2.5 max-h-80 flex-1 space-y-1.5 overflow-y-auto pr-0.5 lg:max-h-[420px]">
                            {visibleCandidates.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-8 text-center text-xs text-slate-400">
                                    해당 그룹에 표시할 직원이 없습니다.
                                </div>
                            ) : visibleCandidates.map((item) => {
                                const isSelected = selectedEmployeeId === item.idStr;
                                return (
                                    <button
                                        key={item.idStr}
                                        type="button"
                                        onClick={() => setSelectedEmployeeId(item.idStr)}
                                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                                            isSelected
                                                ? 'border-[#1b4994] bg-blue-50/80 ring-1 ring-blue-300'
                                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-xs font-black text-slate-900">{item.name}</span>
                                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                                    item.isStandby
                                                        ? 'bg-slate-200 text-slate-700'
                                                        : item.isSupport
                                                            ? 'bg-indigo-100 text-indigo-800'
                                                            : item.isSub
                                                                ? 'bg-amber-100 text-amber-800'
                                                                : 'bg-blue-50 text-[#1b4994]'
                                                }`}>
                                                    {item.isStandby ? '예비' : item.isSupport ? '겸직' : item.isSub ? '백업' : '고정'}
                                                </span>
                                                {item.externalCamp && (
                                                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-black text-rose-700">
                                                        타 캠프({item.externalCamp}) 출근
                                                    </span>
                                                )}
                                            </div>
                                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                                {item.routeText}
                                                {item.coveringSub ? ` · 현재 ${item.coveringSub.subName} 대타 중` : ''}
                                                {item.isStandby ? ' · 비상 투입 시 출근 전환' : ''}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {activeGroup === 'off' && item.weeklyRestDays !== null && (
                                                <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-black whitespace-nowrap ${
                                                    item.hasExtraRest
                                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                        : item.isSevenDayRisk
                                                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                                                            : 'border-slate-200 bg-slate-100 text-slate-600'
                                                }`}>
                                                    <span>{item.patternLabel} · 휴무 {item.weeklyRestDays}일</span>
                                                    {item.hasExtraRest && <span className="rounded bg-emerald-600 px-1 text-[9px] text-white">여유</span>}
                                                    {!item.hasExtraRest && item.isSevenDayRisk && <span className="rounded bg-rose-600 px-1 text-[9px] text-white">주7일 주의</span>}
                                                </span>
                                            )}
                                            {isSelected && (
                                                <UserCheck size={16} className="shrink-0 text-[#1b4994]" />
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </section>

                    {/* 우측 패널: 빈 노선별 분할 / 일괄 배정 */}
                    <section className="flex min-h-0 flex-col bg-white p-4 lg:col-span-6">
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                                <Truck size={15} className="text-rose-600" />
                                2단계: 빈 노선에 배정 ({assignedCount}/{targetRouteNames.length}개)
                            </h3>
                            {allAssigned && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                                    <CheckCircle2 size={12} /> 모두 배정됨
                                </span>
                            )}
                        </div>

                        {/* 활성화된 고정 기사 복귀 + 백업 스왑 안내 배너 */}
                        {pendingSwap && (
                            <div className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50/90 p-3 text-xs">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="flex items-center gap-1.5 font-black text-indigo-900">
                                            <ArrowLeftRight size={14} className="shrink-0 text-indigo-600" />
                                            고정 복귀 · 백업 자동 이동 예정
                                        </p>
                                        <p className="mt-1 text-[11px] leading-relaxed text-indigo-800">
                                            • <strong>{pendingSwap.restoredBaseName}</strong> → 본인 노선(<strong>{pendingSwap.restoredRouteText}</strong>) 출근 복귀<br />
                                            • <strong>{pendingSwap.movedSubName}</strong> 선택됨 → 아래에서 맡길 노선만 개별 배정하거나 <strong>[미배정 노선 전체 배정]</strong>을 눌러주세요.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleCancelReturnSwap}
                                        className="shrink-0 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                                    >
                                        취소
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* 대타 백업이 있는 휴무 고정 기사 선택 시 2가지 방식 선택 카드 */}
                        {selectedCandidate && selectedCandidate.coveringSub && (
                            <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                                <p className="text-[11px] font-black text-[#0d2a5c]">
                                    {selectedCandidate.name}({selectedCandidate.routeText}) 투입 방식 선택
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-600">
                                    현재 <strong>{selectedCandidate.coveringSub.subName}</strong> 백업이 {selectedCandidate.routeText}을(를) 대타 중입니다.
                                </p>
                                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (pendingSwap) handleCancelReturnSwap();
                                            handleAssignAllRemaining();
                                        }}
                                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-left text-[11px] font-bold text-slate-800 transition hover:border-[#1b4994] hover:bg-blue-50"
                                    >
                                        <span className="block font-black text-[#1b4994]">① 빈 노선 직접 지원</span>
                                        <span className="mt-0.5 block text-[10px] font-medium text-slate-500">
                                            {selectedCandidate.name}이(가) 빈 노선 직접 운행
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleActivateReturnSwap(selectedCandidate)}
                                        className="rounded-lg border border-indigo-400 bg-indigo-600 px-2.5 py-2 text-left text-[11px] font-bold text-white shadow-sm transition hover:bg-indigo-700"
                                    >
                                        <span className="block font-black">② 본인 노선 복귀 → 백업 이동</span>
                                        <span className="mt-0.5 block text-[10px] font-medium text-indigo-100">
                                            {selectedCandidate.routeText} 복귀 · {selectedCandidate.coveringSub.subName}이 빈 노선 투입
                                        </span>
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* 일괄 배정 퀵 버튼 */}
                        <div className="mb-3 flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                disabled={!selectedCandidate}
                                onClick={handleAssignAllRemaining}
                                className="flex-1 rounded-lg border border-[#1b4994] bg-blue-50 px-2.5 py-2 text-[11px] font-black text-[#1b4994] transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                            >
                                {selectedCandidate
                                    ? `${selectedCandidate.name}에게 미배정 노선 전체 배정`
                                    : '왼쪽에서 직원을 먼저 선택하세요'}
                            </button>
                            {selectedCandidate && assignedCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleAssignAllOverwrite}
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                                >
                                    전체 덮어쓰기
                                </button>
                            )}
                        </div>

                        {/* 노선별 개별 배정 목록 */}
                        <div className="flex-1 space-y-2 overflow-y-auto">
                            {targetRouteNames.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-400">
                                    이 직원에게 등록된 담당 노선이 없습니다.
                                </div>
                            ) : targetRouteNames.map((routeName) => {
                                const assignedId = routeAssigneeMap[routeName];
                                const assignedCand = assignedId ? candidateById.get(assignedId) : null;
                                const matchedRouteObj = (allTeamRoutes || []).find(
                                    (rt) => String(rt.name || '').trim().toLowerCase() === String(routeName || '').trim().toLowerCase()
                                );
                                return (
                                    <div
                                        key={routeName}
                                        className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                                            assignedCand
                                                ? 'border-emerald-200 bg-emerald-50/40'
                                                : 'border-rose-200 bg-rose-50/40'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                                                    {routeName}
                                                </span>
                                                {matchedRouteObj?.photoUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPreviewPhotoRoute(matchedRouteObj)}
                                                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-black text-[#1b4994] hover:bg-blue-100"
                                                        title="노선 구역 사진 보기 · 공유"
                                                    >
                                                        <ImageIcon size={11} /> 사진
                                                    </button>
                                                )}
                                                {assignedCand ? (
                                                    <span className="text-xs font-black text-emerald-800">
                                                        → {assignedCand.name}
                                                        <span className="ml-1 text-[10px] font-semibold text-emerald-600">
                                                            ({assignedCand.isOffToday || assignedCand.isStandby ? '출근 투입' : '추가 지원'})
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600">
                                                        <AlertTriangle size={12} /> 미배정
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-1.5">
                                            <button
                                                type="button"
                                                disabled={!selectedCandidate}
                                                onClick={() => handleAssignSingleRoute(routeName)}
                                                className="rounded-lg bg-[#1b4994] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#0d2a5c] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                                            >
                                                {assignedCand ? '변경' : '배정'}
                                            </button>
                                            {assignedCand && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleUnassignRoute(routeName)}
                                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                                                >
                                                    해제
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <p className="mt-3 text-[11px] leading-4 text-slate-400">
                            • 당일 출근 중인 고정 기사에게 배정하면 본인 노선에 지원 노선이 합산되어 엑셀에 자동 반영됩니다.<br />
                            • 휴무자·예비 인원에게 배정하면 해당 날짜가 자동으로 출근 처리됩니다.
                        </p>
                    </section>
                </div>

                {/* 하단 액션 바 */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
                    <p className="text-xs font-bold text-slate-600">
                        {allAssigned
                            ? '모든 빈 노선이 배정되었습니다. 적용하면 경고가 자동으로 해제됩니다.'
                            : `미배정 노선 ${targetRouteNames.length - assignedCount}개 남음`}
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                        >
                            취소
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-5 py-2 text-xs font-black text-white shadow-sm hover:bg-[#0d2a5c]"
                        >
                            <CheckCircle2 size={15} />
                            배정 적용하기
                        </button>
                    </div>
                </div>
            </div>

            <RoutePhotoPreviewModal
                route={previewPhotoRoute}
                onClose={() => setPreviewPhotoRoute(null)}
            />
        </div>
    );
}
