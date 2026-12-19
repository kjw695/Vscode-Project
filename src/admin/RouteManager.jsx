// src/admin/RouteManager.jsx
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Truck, Plus, Trash2, X, CheckCircle2, UserRound, Search } from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import RegionTeamDropdown from './RegionTeamDropdown';

const getTeamShift = (team) => {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? 'night' : 'day';
};
const getShiftLabel = (shift) => shift === 'night' ? '야간' : '주간';

export default function RouteManager({ onBack, embedded = false }) {
    const { routes = [], setRoutes, employees = [], assignRoute, teams = [] } = useAdminData();
    const [selectedTeam, setSelectedTeam] = useState(teams[0]?.id ?? '');
    const [selectedShift, setSelectedShift] = useState(() => getTeamShift(teams[0]));
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    // 직원 배치 모달 대상 노선 ID 및 모달 내부 검색어
    const [assignModalRouteId, setAssignModalRouteId] = useState(null);
    const [assignSearch, setAssignSearch] = useState('');
    const [notice, setNotice] = useState('');
    const [search, setSearch] = useState('');

    const shiftTeams = useMemo(() => teams.filter((team) => getTeamShift(team) === selectedShift), [teams, selectedShift]);

    useEffect(() => {
        if (shiftTeams.some((team) => String(team.id) === String(selectedTeam))) return;
        setSelectedTeam(shiftTeams[0]?.id ?? '');
        setAssignModalRouteId(null);
        setSearch('');
    }, [shiftTeams, selectedTeam]);

    const handleShiftChange = (nextShift) => {
        setSelectedShift(nextShift);
        const nextTeams = teams.filter((team) => getTeamShift(team) === nextShift);
        setSelectedTeam(nextTeams[0]?.id ?? '');
        setAssignModalRouteId(null);
        setSearch('');
    };

    const filteredRoutes = useMemo(
        () => routes.filter((route) => String(route.team_id) === String(selectedTeam)),
        [routes, selectedTeam]
    );
    const teamEmployees = useMemo(
        () => employees.filter((employee) =>
            employee.active !== false &&
            String(employee.team_id) === String(selectedTeam) &&
            employee.type !== 'sub' &&
            employee.employee_type !== 'substitute'
        ),
        [employees, selectedTeam]
    );
    const visibleRoutes = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        if (!keyword) return filteredRoutes;
        return filteredRoutes.filter((route) => {
            const assignedEmployee = employees.find((employee) => String(employee.id) === String(route.assigned_emp_id));
            return [route.name, route.description, assignedEmployee?.name]
                .filter(Boolean)
                .some((value) => String(value).toLowerCase().includes(keyword));
        });
    }, [filteredRoutes, employees, search]);
    const assignedRouteCount = filteredRoutes.filter((route) => route.assigned_emp_id != null && route.assigned_emp_id !== '').length;

    const assignModalRoute = useMemo(
        () => routes.find((route) => String(route.id) === String(assignModalRouteId)) || null,
        [routes, assignModalRouteId]
    );

    // 배치 모달 내 직원 목록: 현재 담당 -> 미배정 고정 직원 -> 타 노선 담당 순 정렬 + 검색 필터
    const modalCandidates = useMemo(() => {
        if (!assignModalRoute) return [];
        const keyword = assignSearch.trim().toLowerCase();
        return teamEmployees
            .map((employee) => {
                const empRoutes = routes.filter((r) => String(r.assigned_emp_id) === String(employee.id));
                const isCurrent = String(assignModalRoute.assigned_emp_id) === String(employee.id);
                const otherRoutes = empRoutes.filter((r) => String(r.id) !== String(assignModalRoute.id));
                return { employee, empRoutes, otherRoutes, isCurrent };
            })
            .filter(({ employee, empRoutes }) => {
                if (!keyword) return true;
                return [employee.name, employee.accountUsername, ...empRoutes.map((r) => r.name)]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(keyword));
            })
            .sort((a, b) => {
                if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
                const aFree = a.otherRoutes.length === 0 ? 0 : 1;
                const bFree = b.otherRoutes.length === 0 ? 0 : 1;
                if (aFree !== bFree) return aFree - bFree;
                return String(a.employee.name || '').localeCompare(String(b.employee.name || ''), 'ko');
            });
    }, [assignModalRoute, assignSearch, teamEmployees, routes]);

    const handleAssign = (routeId, employeeId) => {
        const targetRoute = routes.find((route) => String(route.id) === String(routeId));
        if (!targetRoute) return;
        const finalEmpId = employeeId === '' ? null : employeeId;
        if (finalEmpId !== null) {
            const assignedElsewhere = routes.filter((route) =>
                String(route.id) !== String(routeId) &&
                String(route.assigned_emp_id) === String(finalEmpId)
            );
            if (assignedElsewhere.length > 0) {
                const routeNames = assignedElsewhere.map((route) => route.name).join(', ');
                if (!window.confirm('이 직원은 이미 ' + routeNames + ' 노선에 배정되어 있습니다. 추가로 배정할까요?')) return;
            }
        }
        assignRoute(routeId, finalEmpId === null ? '' : String(finalEmpId));
        const targetEmployee = employees.find((employee) => String(employee.id) === String(finalEmpId));
        setNotice(finalEmpId === null
            ? targetRoute.name + ' 노선의 배정을 해제했습니다.'
            : targetRoute.name + ' → ' + (targetEmployee?.name || '직원') + ' 배정 완료');
        setAssignModalRouteId(null);
        setAssignSearch('');
    };

    const handleAddRoute = (event) => {
        event.preventDefault();
        if (!selectedTeam) {
            window.alert('먼저 팀 및 지역 설정에서 선택한 근무조의 팀을 추가해주세요.');
            return;
        }
        const formData = new FormData(event.currentTarget);
        const name = String(formData.get('name') || '').trim();
        if (!name) return;
        const newRoute = {
            id: 'R_' + Date.now(),
            name,
            description: String(formData.get('description') || '').trim(),
            team_id: selectedTeam,
            assigned_emp_id: null
        };
        setRoutes((previous) => [...previous, newRoute]);
        setIsAddModalOpen(false);
        setNotice(name + ' 노선을 추가했습니다.');
    };

    const handleDeleteRoute = (routeId) => {
        const route = routes.find((item) => String(item.id) === String(routeId));
        if (!route || !window.confirm(route.name + ' 노선을 삭제할까요?')) return;
        setRoutes((previous) => previous.filter((item) => String(item.id) !== String(routeId)));
        setNotice(route.name + ' 노선을 삭제했습니다.');
    };

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'admin-sticky-safe-header sticky top-0 z-20 border-b'} flex flex-wrap items-center justify-between gap-3 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                <div className="flex min-w-0 items-center gap-2">
                    {!embedded && (
                        <button onClick={onBack} className="rounded-full p-2 text-gray-600 hover:bg-gray-100" aria-label="관리자 화면으로 돌아가기"><ArrowLeft size={22} /></button>
                    )}
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="truncate text-lg font-black text-slate-900 sm:text-xl">노선 배치</h1>
                            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-black text-[#1b4994]">{filteredRoutes.length}개</span>
                        </div>
                        <p className="text-xs text-slate-500">전체 배치 현황을 보고 [배치] 버튼으로 담당자를 검색해 바로 지정하세요</p>
                    </div>
                </div>
                <button onClick={() => { if (!selectedTeam) { setNotice(getShiftLabel(selectedShift) + '에 등록된 팀이 없습니다. 팀 및 지역 설정에서 팀을 추가해주세요.'); return; } setIsAddModalOpen(true); }} disabled={!selectedTeam} className={'inline-flex shrink-0 items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-black text-white shadow-sm ' + (selectedTeam ? 'bg-[#1b4994] hover:bg-[#0d2a5c]' : 'cursor-not-allowed bg-slate-300')}>
                    <Plus size={16} /> 노선 추가
                </button>
            </header>

            <main className={`flex w-full flex-1 flex-col gap-4 ${embedded ? 'mt-4 pb-10' : 'mx-auto max-w-6xl p-3 pb-14 sm:p-4 sm:pb-14'}`}>
                {notice && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
                        <span>{notice}</span>
                        <button onClick={() => setNotice('')} className="p-1" aria-label="알림 닫기"><X size={14} /></button>
                    </div>
                )}

                {/* 팀 선택 + 요약 지표 + 검색 통합 데스크톱 툴바 */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="w-full sm:w-auto sm:min-w-[200px] sm:max-w-[260px]">
                            <RegionTeamDropdown
                                teams={teams}
                                value={selectedTeam}
                                onChange={(teamId) => { setSelectedTeam(teamId); setAssignModalRouteId(null); setSearch(''); }}
                                includeAll={false}
                                includeShift
                                shiftValue={selectedShift}
                                onShiftChange={handleShiftChange}
                                className="w-full"
                                size="comfortable"
                            />
                        </div>

                        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white">
                            <Search size={15} className="shrink-0 text-slate-400" />
                            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="노선 또는 직원 이름 검색" className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400 sm:text-sm" />
                        </label>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2">
                                <span className="text-xs font-bold text-slate-500">전체</span>
                                <span className="text-sm font-black tabular-nums text-slate-800">{filteredRoutes.length}</span>
                            </div>
                            <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2">
                                <span className="text-xs font-bold text-emerald-700">배정 완료</span>
                                <span className="text-sm font-black tabular-nums text-emerald-700">{assignedRouteCount}</span>
                            </div>
                            <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2">
                                <span className="text-xs font-bold text-amber-700">배정 필요</span>
                                <span className="text-sm font-black tabular-nums text-amber-700">{filteredRoutes.length - assignedRouteCount}</span>
                            </div>
                        </div>
                    </div>
                </section>

                {!selectedTeam && (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                        <p className="text-sm font-black text-slate-700">{getShiftLabel(selectedShift)} 팀이 등록되지 않았습니다.</p>
                        <p className="mt-1 text-xs text-slate-500">팀 및 지역 설정에서 이 근무조의 팀을 추가해주세요.</p>
                    </div>
                )}

                {selectedTeam && <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {visibleRoutes.map((route) => {
                    const assignedEmployee = employees.find((employee) => String(employee.id) === String(route.assigned_emp_id));
                    return (
                        <section key={route.id} className={'flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-3 shadow-sm transition-colors ' + (assignedEmployee ? 'border-slate-200 hover:border-indigo-200' : 'border-amber-200 hover:border-amber-300')}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2">
                                    <span className={'shrink-0 rounded-lg p-1.5 ' + (assignedEmployee ? 'bg-indigo-50 text-indigo-600' : 'bg-amber-50 text-amber-600')}><Truck size={16} /></span>
                                    <div className="min-w-0">
                                        <span className="block truncate text-sm font-black text-slate-900">{route.name}</span>
                                        <span className="mt-0.5 block truncate text-[11px] text-slate-500">{route.description || '구역 설명 없음'}</span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleDeleteRoute(route.id)}
                                    aria-label={route.name + ' 삭제'}
                                    className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-500"
                                >
                                    <Trash2 size={15} />
                                </button>
                            </div>

                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                                <span className={'inline-flex min-w-0 items-center gap-1 truncate rounded-full px-2.5 py-1 text-[11px] font-bold ' + (assignedEmployee ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
                                    <UserRound size={12} className="shrink-0" />
                                    <span className="truncate">{assignedEmployee ? assignedEmployee.name : '미배정'}</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => { setAssignModalRouteId(route.id); setAssignSearch(''); }}
                                    className={'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-black transition ' + (
                                        assignedEmployee
                                            ? 'border border-slate-200 bg-white text-slate-700 hover:border-[#1b4994] hover:text-[#1b4994]'
                                            : 'bg-[#1b4994] text-white hover:bg-[#0d2a5c]'
                                    )}
                                >
                                    {assignedEmployee ? '변경' : '배치'}
                                </button>
                            </div>
                        </section>
                    );
                })}
                </div>}

                {selectedTeam && visibleRoutes.length === 0 && (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-slate-500">
                        {filteredRoutes.length === 0 ? '이 팀에 등록된 노선이 없습니다. 위의 노선 추가를 눌러 등록하세요.' : '검색 조건에 맞는 노선이 없습니다.'}
                    </div>
                )}
            </main>

            {/* 검색 가능한 직원 배치 모달 */}
            {assignModalRoute && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <div className="min-w-0">
                                <h2 className="flex items-center gap-1.5 text-base font-black text-slate-900">
                                    <Truck size={17} className="shrink-0 text-[#1b4994]" />
                                    <span className="truncate">{assignModalRoute.name} 담당 직원 배치</span>
                                </h2>
                                {assignModalRoute.description && (
                                    <p className="mt-0.5 truncate text-xs text-slate-500">{assignModalRoute.description}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => { setAssignModalRouteId(null); setAssignSearch(''); }}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="배치 모달 닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="flex min-h-0 flex-1 flex-col p-4">
                            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 focus-within:border-[#1b4994] focus-within:bg-white">
                                <Search size={15} className="shrink-0 text-slate-400" />
                                <input
                                    value={assignSearch}
                                    onChange={(e) => setAssignSearch(e.target.value)}
                                    placeholder="직원 이름 · 아이디 · 담당 노선 검색"
                                    autoFocus
                                    className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                                />
                            </label>

                            {assignModalRoute.assigned_emp_id != null && assignModalRoute.assigned_emp_id !== '' && (
                                <button
                                    type="button"
                                    onClick={() => handleAssign(assignModalRoute.id, '')}
                                    className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-black text-rose-700 hover:bg-rose-100"
                                >
                                    <X size={14} /> 현재 배정 해제 (미배정으로 변경)
                                </button>
                            )}

                            <div className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                                {modalCandidates.map(({ employee, otherRoutes, isCurrent }) => (
                                    <button
                                        key={employee.id}
                                        type="button"
                                        onClick={() => handleAssign(assignModalRoute.id, employee.id)}
                                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                                            isCurrent
                                                ? 'border-[#1b4994] bg-blue-50/70'
                                                : 'border-slate-200 bg-white hover:border-[#1b4994] hover:bg-blue-50/30'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="truncate text-sm font-black text-slate-900">{employee.name}</span>
                                                {employee.accountUsername && (
                                                    <code className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                                        {employee.accountUsername}
                                                    </code>
                                                )}
                                                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                                    {employee.pattern || employee.work_pattern || '주 5일'}
                                                </span>
                                            </div>
                                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                                {isCurrent
                                                    ? '현재 이 노선 담당 중'
                                                    : otherRoutes.length > 0
                                                        ? `담당 중: ${otherRoutes.map((r) => r.name).join(', ')}`
                                                        : '배정된 노선 없음 (바로 투입 가능)'}
                                            </p>
                                        </div>
                                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                            isCurrent
                                                ? 'bg-[#1b4994] text-white'
                                                : otherRoutes.length === 0
                                                    ? 'bg-emerald-50 text-emerald-700'
                                                    : 'bg-slate-100 text-slate-500'
                                        }`}>
                                            {isCurrent ? '현재 담당' : otherRoutes.length === 0 ? '미배정' : '추가 배정'}
                                        </span>
                                    </button>
                                ))}
                                {teamEmployees.length === 0 && (
                                    <p className="py-8 text-center text-xs text-amber-700">
                                        이 팀에 등록된 고정 직원이 없습니다. 직원 관리에서 먼저 추가하세요.
                                    </p>
                                )}
                                {teamEmployees.length > 0 && modalCandidates.length === 0 && (
                                    <p className="py-8 text-center text-xs text-slate-400">검색 결과가 없습니다.</p>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isAddModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b p-4">
                            <h2 className="font-black">새 노선 추가</h2>
                            <button onClick={() => setIsAddModalOpen(false)} className="rounded-lg p-1 text-gray-400"><X size={22} /></button>
                        </div>
                        <form onSubmit={handleAddRoute} className="space-y-4 p-4">
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">노선 이름</label>
                                <input name="name" required placeholder="예: 206a" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm outline-none focus:border-indigo-500" />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">구역 설명 (선택)</label>
                                <input name="description" placeholder="예: 상당구 아파트 단지" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm outline-none focus:border-indigo-500" />
                            </div>
                            <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 font-black text-white"><CheckCircle2 size={18} /> 노선 등록</button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
