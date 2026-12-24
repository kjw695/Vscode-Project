import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, CalendarDays, Users, X, Plus, Pencil, Trash2, Check, SlidersHorizontal } from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import { showToast } from '../utils/toast';
import { isEmployeeAssignedToRoute } from './utils/routeAssignment';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function getTeamRegionName(employee, teams) {
    const team = teams.find((item) => String(item.id) === String(employee.team_id));
    return team ? (team.region || '기본 지역') : '';
}

function getTeamShiftKey(employee, teams) {
    const team = teams.find((item) => String(item.id) === String(employee.team_id));
    if (!team) return '';
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? 'night' : 'day';
}

function getTeamName(employee, teams) {
    const team = teams.find((item) => String(item.id) === String(employee.team_id));
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    const shiftLabel = shift === 'night' || shift === '야간' ? '야간' : '주간';
    return team ? [team.region || '기본 지역', shiftLabel, team.name].filter(Boolean).join(' · ') : '미배정';
}

function getRoutes(employee, routes) {
    const teamScopedRoutes = (routes || []).filter((route) => {
        if (employee.team_id != null && employee.team_id !== '' && route.team_id != null && route.team_id !== '') {
            return String(route.team_id) === String(employee.team_id);
        }
        return true;
    });
    const assigned = teamScopedRoutes.filter((route) => isEmployeeAssignedToRoute(route, employee.id));
    if (assigned.length) return assigned.map((route) => route.name).join(', ');
    if (teamScopedRoutes.length > 0) return '미지정';
    return employee.route || employee.route_name || '미지정';
}

function getPattern(employee) {
    return String(employee.pattern || employee.work_pattern || '주 5일');
}

function getFixedDays(employee, week = 'common') {
    if (!employee.hasFixedOffDays) return [];
    const pattern = getPattern(employee);
    if (pattern.includes('격주')) {
        const byWeek = employee.fixedOffWeekdaysByWeek || {};
        const fallback = Array.isArray(employee.fixedOffWeekdays) ? employee.fixedOffWeekdays : [];
        const days = week === 'long'
            ? (Array.isArray(byWeek.longWeek) ? byWeek.longWeek : fallback)
            : (Array.isArray(byWeek.shortWeek) ? byWeek.shortWeek : fallback);
        return days.filter((day) => Number.isInteger(Number(day)) && Number(day) >= 0 && Number(day) <= 6).map(Number);
    }
    const days = Array.isArray(employee.fixedOffWeekdays) ? employee.fixedOffWeekdays : [];
    return days.filter((day) => Number.isInteger(Number(day)) && Number(day) >= 0 && Number(day) <= 6).map(Number);
}

function getPreferredDays(employee) {
    const days = Array.isArray(employee?.preferredOffWeekdays) ? employee.preferredOffWeekdays : [];
    return [...new Set(days.filter((day) => Number.isInteger(Number(day)) && Number(day) >= 0 && Number(day) <= 6).map(Number))]
        .sort((a, b) => a - b);
}

function hasFixedOffOnDay(employee, dayIndex) {
    if (getPattern(employee).includes('격주')) {
        return getFixedDays(employee, 'short').includes(dayIndex) ||
            getFixedDays(employee, 'long').includes(dayIndex);
    }
    return getFixedDays(employee, 'common').includes(dayIndex);
}

const BACKUP_BOOST_STORAGE_KEY = 'admin_preferred_off_backup_boost_percent';
const BACKUP_BOOST_PRESETS = [0, 10, 20, 30, 50, 100];

export default function FixedOffStatus({ onBack, embedded = false, mode = 'fixed' }) {
    const isPreferredMode = mode === 'preferred';
    const modeLabel = isPreferredMode ? '선호 휴무' : '고정 휴무';
    const { employees = [], setEmployees, teams = [], setTeams, routes = [], regions: savedRegions = [] } = useAdminData();
    const [search, setSearch] = useState('');
    const [regionFilter, setRegionFilter] = useState('all');
    const [shiftFilter, setShiftFilter] = useState('all');
    const [teamFilter, setTeamFilter] = useState('all');
    const [selectedWeekday, setSelectedWeekday] = useState(null);

    // 선호 휴무 백업 우대 확률(%) 설정 상태 (공용 팀 데이터 + 로컬 스토리지 동기화)
    const savedBackupBoost = useMemo(() => {
        const fromTeam = teams.find((t) => Number.isFinite(Number(t?.preferredOffBackupBoostPercent)));
        if (fromTeam) {
            return Math.max(0, Math.min(100, Math.round(Number(fromTeam.preferredOffBackupBoostPercent))));
        }
        try {
            const raw = window.localStorage.getItem(BACKUP_BOOST_STORAGE_KEY);
            const parsed = Number(raw);
            if (Number.isFinite(parsed)) return Math.max(0, Math.min(100, Math.round(parsed)));
        } catch (err) {
            // 로컬 스토리지 접근 불가 시 기본값 사용
        }
        return 0;
    }, [teams]);
    const [isBackupBoostModalOpen, setIsBackupBoostModalOpen] = useState(false);
    const [draftBackupBoost, setDraftBackupBoost] = useState(savedBackupBoost);

    useEffect(() => {
        setDraftBackupBoost(savedBackupBoost);
    }, [savedBackupBoost]);

    const handleSaveBackupBoost = () => {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(draftBackupBoost) || 0)));
        try {
            window.localStorage.setItem(BACKUP_BOOST_STORAGE_KEY, String(clamped));
        } catch (err) {
            // 무시
        }
        if (typeof setTeams === 'function' && teams.length > 0) {
            setTeams((prev) => prev.map((team) => ({
                ...team,
                preferredOffBackupBoostPercent: clamped
            })));
        }
        showToast(clamped === 0
            ? '백업 선호 휴무 확률을 기본(동등)으로 설정했습니다.'
            : `백업 선호 휴무 우대 확률을 +${clamped}%로 저장했습니다.`);
        setIsBackupBoostModalOpen(false);
    };

    const regionOptions = useMemo(() => {
        const list = [
            ...(Array.isArray(savedRegions) ? savedRegions : []),
            ...teams.map((t) => t.region || '기본 지역')
        ].filter(Boolean);
        return [...new Set(list)].sort((a, b) => String(a).localeCompare(String(b), 'ko'));
    }, [savedRegions, teams]);

    const filteredTeamsForSelect = useMemo(() => teams.filter((team) => {
        const teamRegion = team.region || '기본 지역';
        const teamShift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
        const shiftKey = teamShift === 'night' || teamShift === '야간' ? 'night' : 'day';
        if (regionFilter !== 'all' && teamRegion !== regionFilter) return false;
        if (shiftFilter !== 'all' && shiftKey !== shiftFilter) return false;
        return true;
    }), [teams, regionFilter, shiftFilter]);

    const handleRegionFilterChange = (nextRegion) => {
        setRegionFilter(nextRegion);
        if (teamFilter !== 'all') {
            const currentTeam = teams.find((t) => String(t.id) === String(teamFilter));
            if (!currentTeam || (nextRegion !== 'all' && (currentTeam.region || '기본 지역') !== nextRegion)) {
                setTeamFilter('all');
            }
        }
    };

    const handleShiftFilterChange = (nextShift) => {
        setShiftFilter(nextShift);
        if (teamFilter !== 'all') {
            const currentTeam = teams.find((t) => String(t.id) === String(teamFilter));
            const rawShift = String(currentTeam?.shift || currentTeam?.workShift || currentTeam?.work_shift || '').toLowerCase();
            const currentShiftKey = rawShift === 'night' || rawShift === '야간' ? 'night' : 'day';
            if (!currentTeam || (nextShift !== 'all' && currentShiftKey !== nextShift)) {
                setTeamFilter('all');
            }
        }
    };

    // 고정 휴무 직접 설정/편집 모달 상태
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [modalSearch, setModalSearch] = useState('');
    const [editingEmployeeId, setEditingEmployeeId] = useState(null);
    const [draftCommonDays, setDraftCommonDays] = useState([]);
    const [draftShortDays, setDraftShortDays] = useState([]);
    const [draftLongDays, setDraftLongDays] = useState([]);

    const activeEmployees = useMemo(
        () => employees.filter((employee) => employee.active !== false),
        [employees]
    );
    const fixedEmployees = useMemo(() => activeEmployees.filter((employee) => {
        if (isPreferredMode) {
            return getPreferredDays(employee).length > 0;
        }
        return employee.hasFixedOffDays && (
            getFixedDays(employee, 'short').length > 0 ||
            getFixedDays(employee, 'long').length > 0 ||
            getFixedDays(employee, 'common').length > 0
        );
    }), [activeEmployees, isPreferredMode]);

    const editingEmployee = useMemo(
        () => activeEmployees.find((emp) => String(emp.id) === String(editingEmployeeId)) || null,
        [activeEmployees, editingEmployeeId]
    );

    const modalCandidateEmployees = useMemo(() => {
        const keyword = modalSearch.trim().toLowerCase();
        return activeEmployees
            .filter((employee) => {
                if (teamFilter !== 'all' && String(employee.team_id) !== String(teamFilter)) return false;
                if (!keyword) return true;
                const teamName = getTeamName(employee, teams);
                const routesText = getRoutes(employee, routes);
                return [employee.name, employee.accountUsername, teamName, routesText]
                    .filter(Boolean)
                    .some((value) => String(value).toLowerCase().includes(keyword));
            })
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko'));
    }, [activeEmployees, modalSearch, teamFilter, teams, routes]);

    const openEditModalForEmployee = (employee) => {
        if (!employee) {
            setEditingEmployeeId(null);
            setModalSearch('');
            setDraftCommonDays([]);
            setDraftShortDays([]);
            setDraftLongDays([]);
            setIsEditModalOpen(true);
            return;
        }
        setEditingEmployeeId(employee.id);
        setDraftCommonDays(isPreferredMode ? getPreferredDays(employee) : getFixedDays(employee, 'common'));
        setDraftShortDays(getFixedDays(employee, 'short'));
        setDraftLongDays(getFixedDays(employee, 'long'));
        setIsEditModalOpen(true);
    };

    const toggleDayInList = (setter, dayIndex) => {
        setter((prev) => (prev.includes(dayIndex)
            ? prev.filter((d) => d !== dayIndex)
            : [...prev, dayIndex].sort((a, b) => a - b)));
    };

    const handleClearFixedOff = (employee, closeModal = false) => {
        if (!employee) return;
        if (!window.confirm(`${employee.name || '직원'}님의 ${modeLabel} 설정을 해제할까요?`)) return;
        setEmployees((prev) => prev.map((emp) => {
            if (String(emp.id) !== String(employee.id)) return emp;
            if (isPreferredMode) {
                return { ...emp, preferredOffWeekdays: [] };
            }
            return {
                ...emp,
                hasFixedOffDays: false,
                fixedOffWeekdays: [],
                fixedOffWeekdaysByWeek: null
            };
        }));
        showToast(`${employee.name || '직원'}님의 ${modeLabel}가 해제되었습니다.`);
        if (closeModal) {
            setIsEditModalOpen(false);
            setEditingEmployeeId(null);
        }
    };

    const handleSaveFixedOff = () => {
        if (!editingEmployee) return;
        if (isPreferredMode) {
            const nextPreferred = [...draftCommonDays].sort((a, b) => a - b);
            setEmployees((prev) => prev.map((emp) => (
                String(emp.id) === String(editingEmployee.id)
                    ? { ...emp, preferredOffWeekdays: nextPreferred }
                    : emp
            )));
            showToast(nextPreferred.length > 0
                ? `${editingEmployee.name || '직원'}님의 선호 휴무를 저장했습니다.`
                : `${editingEmployee.name || '직원'}님의 선호 휴무가 해제되었습니다.`);
            setIsEditModalOpen(false);
            setEditingEmployeeId(null);
            return;
        }

        const isBiweekly = getPattern(editingEmployee).includes('격주');
        const hasAny = isBiweekly
            ? (draftShortDays.length > 0 || draftLongDays.length > 0)
            : draftCommonDays.length > 0;

        setEmployees((prev) => prev.map((emp) => {
            if (String(emp.id) !== String(editingEmployee.id)) return emp;
            if (!hasAny) {
                return {
                    ...emp,
                    hasFixedOffDays: false,
                    fixedOffWeekdays: [],
                    fixedOffWeekdaysByWeek: null
                };
            }
            return {
                ...emp,
                hasFixedOffDays: true,
                fixedOffWeekdays: isBiweekly ? [] : [...draftCommonDays].sort((a, b) => a - b),
                fixedOffWeekdaysByWeek: isBiweekly
                    ? {
                        shortWeek: [...draftShortDays].sort((a, b) => a - b),
                        longWeek: [...draftLongDays].sort((a, b) => a - b)
                    }
                    : null
            };
        }));
        showToast(hasAny
            ? `${editingEmployee.name || '직원'}님의 고정 휴무를 저장했습니다.`
            : `${editingEmployee.name || '직원'}님의 고정 휴무가 해제되었습니다.`);
        setIsEditModalOpen(false);
        setEditingEmployeeId(null);
    };

    // 지역 · 근무조 · 팀 필터가 적용된 고정/선호 휴무 직원 목록 (요일별 집계에도 반영)
    const scopedFixedEmployees = useMemo(() => fixedEmployees.filter((employee) => {
        if (regionFilter !== 'all' && getTeamRegionName(employee, teams) !== regionFilter) return false;
        if (shiftFilter !== 'all' && getTeamShiftKey(employee, teams) !== shiftFilter) return false;
        if (teamFilter !== 'all' && String(employee.team_id) !== String(teamFilter)) return false;
        return true;
    }), [fixedEmployees, regionFilter, shiftFilter, teamFilter, teams]);

    const counts = useMemo(() => WEEKDAYS.map((day, index) => ({
        day,
        index,
        count: scopedFixedEmployees.filter((employee) => (
            isPreferredMode
                ? getPreferredDays(employee).includes(index)
                : hasFixedOffOnDay(employee, index)
        )).length
    })), [scopedFixedEmployees, isPreferredMode]);

    const filtered = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        return scopedFixedEmployees.filter((employee) => {
            const teamName = getTeamName(employee, teams);
            const routesText = getRoutes(employee, routes);
            const matchesSearch = !keyword ||
                [employee.name, teamName, routesText].some((value) => String(value).toLowerCase().includes(keyword));
            const matchesWeekday = selectedWeekday === null || (
                isPreferredMode
                    ? getPreferredDays(employee).includes(selectedWeekday)
                    : hasFixedOffOnDay(employee, selectedWeekday)
            );
            return matchesSearch && matchesWeekday;
        }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko'));
    }, [scopedFixedEmployees, search, selectedWeekday, teams, routes, isPreferredMode]);

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'admin-sticky-safe-header sticky top-0 z-20 border-b'} flex items-center gap-2 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                {!embedded && (
                    <button onClick={onBack} className="rounded-full p-2 text-gray-600 hover:bg-gray-100" aria-label="관리자 센터로 돌아가기">
                        <ArrowLeft size={22} />
                    </button>
                )}
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-lg font-black text-slate-900 sm:text-xl">{modeLabel} 현황</h1>
                    <p className="text-xs text-gray-500">
                        {isPreferredMode
                            ? '직원이 택배메이트 앱에서 직접 선택한 선호 휴무 요일을 조회합니다. (자동 근무표 생성 시 배정 확률에 반영)'
                            : '요일 카드로 필터링하고, 여기서 바로 직원의 고정 휴무를 설정하거나 해제할 수 있습니다.'}
                    </p>
                </div>
                {isPreferredMode ? (
                    <button
                        type="button"
                        onClick={() => { setDraftBackupBoost(savedBackupBoost); setIsBackupBoostModalOpen(true); }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-black text-amber-800 shadow-xs hover:bg-amber-100"
                    >
                        <SlidersHorizontal size={14} />
                        <span>백업 확률 {savedBackupBoost > 0 ? `+${savedBackupBoost}%` : '기본(0%)'}</span>
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => openEditModalForEmployee(null)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1b4994] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0d2a5c]"
                    >
                        <Plus size={15} /> 고정 휴무 설정
                    </button>
                )}
            </header>

            <main className={`flex w-full flex-1 flex-col gap-4 ${embedded ? 'mt-4 pb-10' : 'mx-auto max-w-5xl p-3 pb-14 sm:gap-5 sm:p-4 sm:pb-14'}`}>
                {/* 수요 리포트와 동일한 지역 · 근무조 · 팀 3단 조회 범위 선택 */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-black text-slate-900">조회 범위</h2>
                            <p className="mt-0.5 text-xs text-slate-500">
                                {mode === 'preferred'
                                    ? '지역 · 근무조 · 팀을 선택하면 해당 범위의 요일별 선호 휴무 현황을 바로 확인할 수 있습니다.'
                                    : '지역 · 근무조 · 팀을 선택하면 해당 범위의 요일별 고정 휴무 현황을 바로 확인할 수 있습니다.'}
                            </p>
                        </div>
                        {(regionFilter !== 'all' || shiftFilter !== 'all' || teamFilter !== 'all') && (
                            <button
                                type="button"
                                onClick={() => { setRegionFilter('all'); setShiftFilter('all'); setTeamFilter('all'); }}
                                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                            >
                                전체 보기
                            </button>
                        )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block min-w-0">
                            <span className="mb-1 block text-xs font-bold text-slate-500">지역</span>
                            <select
                                value={regionFilter}
                                onChange={(event) => handleRegionFilterChange(event.target.value)}
                                className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 지역</option>
                                {regionOptions.map((region) => (
                                    <option key={region} value={region}>{region}</option>
                                ))}
                            </select>
                        </label>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-xs font-bold text-slate-500">근무조</span>
                            <select
                                value={shiftFilter}
                                onChange={(event) => handleShiftFilterChange(event.target.value)}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 근무조</option>
                                <option value="day">주간</option>
                                <option value="night">야간</option>
                            </select>
                        </label>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-xs font-bold text-slate-500">팀</span>
                            <select
                                value={teamFilter}
                                onChange={(event) => setTeamFilter(event.target.value)}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 팀</option>
                                {filteredTeamsForSelect.map((team) => {
                                    const shiftRaw = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
                                    const shiftLabel = shiftRaw === 'night' || shiftRaw === '야간' ? '야간' : '주간';
                                    const label = regionFilter === 'all'
                                        ? `${team.region || '기본 지역'} · ${shiftLabel} · ${team.name}`
                                        : shiftFilter === 'all'
                                            ? `${shiftLabel} · ${team.name}`
                                            : team.name;
                                    return <option key={team.id} value={team.id}>{label}</option>;
                                })}
                            </select>
                        </label>
                    </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h2 className="text-sm font-black">요일별 {modeLabel} 인원</h2>
                            <p className="mt-0.5 text-xs leading-5 text-slate-500">
                                {isPreferredMode
                                    ? '같은 요일에 단독 선호 시 우선 배정되며, 여러 명이 겹치면 균등 확률로 배정됩니다.'
                                    : '격주 직원은 두 주 중 해당 요일이 고정 휴무인 경우 한 명으로 집계합니다.'}
                            </p>
                        </div>
                        <span className="shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">{scopedFixedEmployees.length}명</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
                        {counts.map(({ day, index, count }) => {
                            const isSelected = selectedWeekday === index;
                            return (
                                <button
                                    key={day}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => setSelectedWeekday((previous) => previous === index ? null : index)}
                                    className={'min-w-0 rounded-xl border px-1 py-2.5 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:px-2 sm:py-3.5 ' + (
                                        isSelected
                                            ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-400'
                                            : 'border-slate-200 bg-slate-50 hover:border-emerald-300 hover:bg-emerald-50/60'
                                    )}
                                >
                                    <span className={'block text-xs font-black sm:text-sm ' + (isSelected ? 'text-emerald-700' : 'text-slate-500')}>{day}</span>
                                    <span className={'mt-1 block text-base font-black leading-5 sm:text-2xl ' + (isSelected ? 'text-emerald-700' : 'text-slate-800')}>{count}</span>
                                    <span className="mt-0.5 block text-[10px] leading-3 text-slate-500 sm:text-xs">명</span>
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-2.5 text-[11px] text-slate-400">요일 카드를 다시 누르면 전체 직원 목록으로 돌아옵니다.</p>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                            <Users size={17} className="shrink-0 text-[#1b4994]" />
                            <h2 className="text-sm font-black text-slate-900">
                                {selectedWeekday === null ? `직원별 ${modeLabel}` : `${WEEKDAYS[selectedWeekday]}요일 ${modeLabel} 직원`}
                            </h2>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{filtered.length}명</span>
                            {selectedWeekday !== null && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedWeekday(null)}
                                    className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                                >
                                    <X size={12} /> 전체
                                </button>
                            )}
                        </div>

                        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                            <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white sm:max-w-sm">
                                <Search size={15} className="shrink-0 text-slate-400" />
                                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="직원·팀·노선 검색" className="w-full min-w-0 bg-transparent text-xs font-medium outline-none placeholder:text-slate-400 sm:text-sm" />
                            </label>
                        </div>
                    </div>
                </section>

                {filtered.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
                        <CalendarDays size={30} className="mx-auto text-slate-300" />
                        <p className="mt-3 text-sm font-bold text-slate-700">
                            {selectedWeekday === null ? `표시할 ${modeLabel} 직원이 없습니다.` : `${WEEKDAYS[selectedWeekday]}요일에 ${modeLabel}가 설정된 직원이 없습니다.`}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            {isPreferredMode
                                ? '직원이 택배메이트 앱에서 선호 휴무 요일을 선택하면 여기에 자동으로 표시됩니다.'
                                : '우측 상단의 [고정 휴무 설정] 버튼으로 바로 등록할 수 있습니다.'}
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {filtered.map((employee) => {
                            const isBiweekly = !isPreferredMode && getPattern(employee).includes('격주');
                            const commonDays = isPreferredMode ? getPreferredDays(employee) : getFixedDays(employee, 'common');
                            const shortDays = getFixedDays(employee, 'short');
                            const longDays = getFixedDays(employee, 'long');
                            return (
                                <article key={employee.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <h3 className="truncate font-black text-slate-800">{employee.name || '이름 미등록'}</h3>
                                            <p className="mt-1 truncate text-xs text-slate-500">{getTeamName(employee, teams)} · {getRoutes(employee, routes)}</p>
                                            <p className="mt-1 text-[11px] font-bold text-[#1b4994]">{getPattern(employee)}</p>
                                        </div>
                                        {isPreferredMode ? (
                                            <span className="shrink-0 rounded-lg bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-700">
                                                직원 선호
                                            </span>
                                        ) : (
                                            <div className="flex shrink-0 items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModalForEmployee(employee)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:border-[#1b4994] hover:text-[#1b4994]"
                                                    title="고정 휴무 수정"
                                                >
                                                    <Pencil size={12} /> 편집
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleClearFixedOff(employee)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                                                    title="고정 휴무 해제"
                                                >
                                                    <Trash2 size={12} /> 해제
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    {isBiweekly ? (
                                        <div className="mt-3 grid grid-cols-2 gap-2">
                                            <div className="rounded-xl bg-indigo-50 p-3">
                                                <p className="text-xs font-black text-indigo-700">{getPattern(employee).replace('격주 ', '')}일 근무 주</p>
                                                <p className="mt-2 text-sm font-bold text-slate-700">{shortDays.length ? shortDays.map((day) => WEEKDAYS[day]).join(' · ') + '요일' : '설정 없음'}</p>
                                            </div>
                                            <div className="rounded-xl bg-violet-50 p-3">
                                                <p className="text-xs font-black text-violet-700">{Number((getPattern(employee).match(/[1-6]/) || [5])[0]) + 1}일 근무 주</p>
                                                <p className="mt-2 text-sm font-bold text-slate-700">{longDays.length ? longDays.map((day) => WEEKDAYS[day]).join(' · ') + '요일' : '설정 없음'}</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="mt-3 flex flex-wrap gap-1.5">
                                            {commonDays.length ? commonDays.map((day) => <span key={day} className={'rounded-full px-3 py-1 text-xs font-black ' + (selectedWeekday === day ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-50 text-[#1b4994]')}>{WEEKDAYS[day]}요일</span>) : <span className="text-xs text-slate-400">고정 요일 없음</span>}
                                        </div>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                )}
            </main>

            {/* 백업 선호 휴무 확률(%) 설정 모달 */}
            {isBackupBoostModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <div className="flex items-center gap-2">
                                <SlidersHorizontal size={17} className="text-amber-600" />
                                <h2 className="text-base font-black text-slate-900">백업 선호 휴무 확률 설정</h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsBackupBoostModalOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="백업 확률 설정 닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-4 p-4 sm:p-5">
                            <p className="text-xs leading-5 text-slate-600">
                                같은 요일에 고정 기사와 백업 기사가 동시에 선호 휴무를 선택한 경우, <strong>백업 기사가 휴무로 배정될 확률을 얼마나 더 높일지</strong> 설정합니다.
                            </p>

                            {/* 빠른 선택 프리셋 */}
                            <div className="grid grid-cols-3 gap-2">
                                {BACKUP_BOOST_PRESETS.map((pct) => {
                                    const active = draftBackupBoost === pct;
                                    return (
                                        <button
                                            key={pct}
                                            type="button"
                                            onClick={() => setDraftBackupBoost(pct)}
                                            className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                                                active
                                                    ? 'border-amber-500 bg-amber-50 text-amber-800 ring-1 ring-amber-400'
                                                    : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300'
                                            }`}
                                        >
                                            {pct === 0 ? '0% (동등)' : pct === 100 ? '100% (최우선)' : `+${pct}%`}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* 미세 조절 슬라이더 (0~100%, 5% 단위) */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-600">백업 우대 확률</span>
                                    <span className="text-base font-black tabular-nums text-amber-700">
                                        {draftBackupBoost === 0 ? '0% (동등)' : draftBackupBoost === 100 ? '100% (최우선)' : `+${draftBackupBoost}%`}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    step={5}
                                    value={draftBackupBoost}
                                    onChange={(e) => setDraftBackupBoost(Number(e.target.value))}
                                    aria-label="백업 선호 휴무 우대 확률 슬라이더"
                                    className="mt-2.5 w-full accent-amber-600"
                                />
                                <div className="mt-1 flex justify-between text-[10px] font-bold text-slate-400">
                                    <span>0%</span>
                                    <span>25%</span>
                                    <span>50%</span>
                                    <span>75%</span>
                                    <span>100%</span>
                                </div>
                            </div>

                            {/* 실시간 적용 예시 */}
                            <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs leading-5 text-slate-700">
                                <p className="font-black text-[#0d2a5c]">적용 예시 (고정 1명 vs 백업 1명 경합 시)</p>
                                {draftBackupBoost === 100 ? (
                                    <p className="mt-1">
                                        → <strong className="text-amber-700">백업 100% 최우선</strong> 배정 (백업 기사가 먼저 해당 요일 휴무를 배정받습니다)
                                    </p>
                                ) : (
                                    <p className="mt-1">
                                        → <strong className="text-amber-700">백업 {Math.min(100, 50 + Math.round(draftBackupBoost / 2))}%</strong> :{' '}
                                        <strong className="text-[#1b4994]">고정 {Math.max(0, 50 - Math.round(draftBackupBoost / 2))}%</strong> 확률로 배정
                                    </p>
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setIsBackupBoostModalOpen(false)}
                                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                >
                                    취소
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSaveBackupBoost}
                                    className="inline-flex items-center gap-1 rounded-xl bg-[#1b4994] px-4 py-2 text-xs font-black text-white hover:bg-[#0d2a5c]"
                                >
                                    <Check size={14} /> 저장
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* 고정 휴무 직접 설정 · 수정 모달 */}
            {isEditModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <h2 className="text-base font-black text-slate-900">
                                {editingEmployee ? `${editingEmployee.name} ${modeLabel} 설정` : `${modeLabel} 설정할 직원 선택`}
                            </h2>
                            <button
                                type="button"
                                onClick={() => { setIsEditModalOpen(false); setEditingEmployeeId(null); }}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="모달 닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {!editingEmployee ? (
                            <div className="flex min-h-0 flex-1 flex-col p-4">
                                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 focus-within:border-[#1b4994] focus-within:bg-white">
                                    <Search size={15} className="shrink-0 text-slate-400" />
                                    <input
                                        value={modalSearch}
                                        onChange={(e) => setModalSearch(e.target.value)}
                                        placeholder="직원명 · 아이디 · 팀 · 노선 검색"
                                        autoFocus
                                        className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                                    />
                                </label>
                                <div className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                                    {modalCandidateEmployees.map((emp) => {
                                        const isSet = isPreferredMode
                                            ? getPreferredDays(emp).length > 0
                                            : Boolean(emp.hasFixedOffDays && (
                                                getFixedDays(emp, 'common').length > 0 ||
                                                getFixedDays(emp, 'short').length > 0 ||
                                                getFixedDays(emp, 'long').length > 0
                                            ));
                                        return (
                                            <button
                                                key={emp.id}
                                                type="button"
                                                onClick={() => openEditModalForEmployee(emp)}
                                                className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition hover:border-[#1b4994] hover:bg-blue-50/40"
                                            >
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="truncate text-sm font-black text-slate-800">{emp.name || '이름 미등록'}</span>
                                                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                                            {getPattern(emp)}
                                                        </span>
                                                    </div>
                                                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                                        {getTeamName(emp, teams)} · {getRoutes(emp, routes)}
                                                    </p>
                                                </div>
                                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                                    isSet ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                                                }`}>
                                                    {isSet ? '설정됨' : '미설정'}
                                                </span>
                                            </button>
                                        );
                                    })}
                                    {modalCandidateEmployees.length === 0 && (
                                        <p className="py-8 text-center text-xs text-slate-400">검색 결과가 없습니다.</p>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-4 overflow-y-auto p-4">
                                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-black text-slate-800">{editingEmployee.name}</p>
                                        <p className="truncate text-xs text-slate-500">
                                            {getTeamName(editingEmployee, teams)} · {getPattern(editingEmployee)}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setEditingEmployeeId(null)}
                                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                                    >
                                        다른 직원
                                    </button>
                                </div>

                                {!isPreferredMode && getPattern(editingEmployee).includes('격주') ? (
                                    <div className="space-y-3">
                                        <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                                            <p className="mb-2 text-xs font-black text-indigo-800">
                                                {getPattern(editingEmployee).replace('격주 ', '')}일 근무 주 고정 휴무 요일
                                            </p>
                                            <div className="grid grid-cols-7 gap-1">
                                                {WEEKDAYS.map((day, idx) => {
                                                    const selected = draftShortDays.includes(idx);
                                                    return (
                                                        <button
                                                            key={`short-${day}`}
                                                            type="button"
                                                            onClick={() => toggleDayInList(setDraftShortDays, idx)}
                                                            className={`rounded-lg py-2 text-xs font-black transition ${
                                                                selected
                                                                    ? 'bg-indigo-600 text-white shadow-sm'
                                                                    : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
                                                            }`}
                                                        >
                                                            {day}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-3">
                                            <p className="mb-2 text-xs font-black text-violet-800">
                                                {Number((getPattern(editingEmployee).match(/[1-6]/) || [5])[0]) + 1}일 근무 주 고정 휴무 요일
                                            </p>
                                            <div className="grid grid-cols-7 gap-1">
                                                {WEEKDAYS.map((day, idx) => {
                                                    const selected = draftLongDays.includes(idx);
                                                    return (
                                                        <button
                                                            key={`long-${day}`}
                                                            type="button"
                                                            onClick={() => toggleDayInList(setDraftLongDays, idx)}
                                                            className={`rounded-lg py-2 text-xs font-black transition ${
                                                                selected
                                                                    ? 'bg-violet-600 text-white shadow-sm'
                                                                    : 'border border-slate-200 bg-white text-slate-600 hover:border-violet-300'
                                                            }`}
                                                        >
                                                            {day}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div>
                                        <p className="mb-2 text-xs font-black text-slate-700">
                                            {isPreferredMode ? '선호하는 휴무 요일 선택' : '매주 고정 휴무 요일 선택'}
                                        </p>
                                        <div className="grid grid-cols-7 gap-1.5">
                                            {WEEKDAYS.map((day, idx) => {
                                                const selected = draftCommonDays.includes(idx);
                                                return (
                                                    <button
                                                        key={`common-${day}`}
                                                        type="button"
                                                        onClick={() => toggleDayInList(setDraftCommonDays, idx)}
                                                        className={`rounded-xl py-2.5 text-sm font-black transition ${
                                                            selected
                                                                ? (isPreferredMode ? 'bg-sky-600 text-white shadow-sm' : 'bg-[#1b4994] text-white shadow-sm')
                                                                : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#1b4994]'
                                                        }`}
                                                    >
                                                        {day}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <p className="mt-2 text-[11px] text-slate-400">
                                            모든 요일 선택을 해제하고 저장하면 {modeLabel}가 해제됩니다.
                                        </p>
                                    </div>
                                )}

                                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                                    {(isPreferredMode ? getPreferredDays(editingEmployee).length > 0 : editingEmployee.hasFixedOffDays) ? (
                                        <button
                                            type="button"
                                            onClick={() => handleClearFixedOff(editingEmployee, true)}
                                            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700 hover:bg-rose-100"
                                        >
                                            <Trash2 size={13} /> {modeLabel} 해제
                                        </button>
                                    ) : <span />}
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => { setIsEditModalOpen(false); setEditingEmployeeId(null); }}
                                            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                        >
                                            취소
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleSaveFixedOff}
                                            className="inline-flex items-center gap-1 rounded-xl bg-[#1b4994] px-4 py-2 text-xs font-black text-white hover:bg-[#0d2a5c]"
                                        >
                                            <Check size={14} /> 저장
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
