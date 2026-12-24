// src/admin/RouteManager.jsx
import React, { useMemo, useState } from 'react';
import {
    ArrowLeft,
    Truck,
    Plus,
    Trash2,
    X,
    CheckCircle2,
    UserRound,
    Search,
    Image as ImageIcon,
    Pencil,
    Upload,
    MapPin
} from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import RoutePhotoPreviewModal from './RoutePhotoPreviewModal';
import { parseZipCodes } from './services/postalMapService';
import {
    getRouteAssignedEmpIds,
    getRouteAssignedEmployees,
    getRouteSharedOffPolicy,
    isEmployeeAssignedToRoute,
    isRouteAssigned
} from './utils/routeAssignment';

const getTeamShift = (team) => {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? 'night' : 'day';
};
const getShiftLabel = (shift) => (shift === 'night' ? '야간' : '주간');
const getTeamFullLabel = (team) => (
    team
        ? [team.region || '기본 지역', getShiftLabel(getTeamShift(team)), team.name || '팀'].join(' · ')
        : '미지정 팀'
);

/**
 * 첨부한 구역 지도·아파트 단지 이미지를 공용 저장소에 부담이 없도록
 * 최대 900px 크기의 경량 JPEG Data URL로 자동 압축합니다.
 */
function compressRoutePhotoFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
        reader.onload = () => {
            const img = new window.Image();
            img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
            img.onload = () => {
                const maxSide = 900;
                let width = img.width;
                let height = img.height;
                if (width > maxSide || height > maxSide) {
                    if (width >= height) {
                        height = Math.round((height * maxSide) / width);
                        width = maxSide;
                    } else {
                        width = Math.round((width * maxSide) / height);
                        height = maxSide;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(String(reader.result || ''));
                    return;
                }
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.75));
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

export default function RouteManager({ onBack, onOpenRouteMap, embedded = false }) {
    const {
        routes = [],
        setRoutes,
        employees = [],
        assignRouteEmployees,
        teams = [],
        regions: savedRegions = []
    } = useAdminData();

    // 지역 · 근무조 · 팀 3단 필터 (기본값: 전체 보기)
    const [selectedRegion, setSelectedRegion] = useState('all');
    const [selectedShift, setSelectedShift] = useState('all');
    const [selectedTeam, setSelectedTeam] = useState('all');

    // 노선 추가/수정 모달 상태
    const [routeFormModal, setRouteFormModal] = useState(null); // { mode: 'add' | 'edit', routeId?, teamId, name, description, photoUrl, sharedOffPolicy?, approvedSharedCount?, assignedCount? }
    const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);

    // 구역 사진 확대 보기 모달 상태
    const [previewPhotoRoute, setPreviewPhotoRoute] = useState(null);

    // 직원 다중(공동) 배치 모달 상태
    const [assignModalRouteId, setAssignModalRouteId] = useState(null);
    const [draftAssignedEmpIds, setDraftAssignedEmpIds] = useState([]);
    const [draftSharedOffPolicy, setDraftSharedOffPolicy] = useState('backup_each');
    const [assignSearch, setAssignSearch] = useState('');
    const [notice, setNotice] = useState('');
    const [search, setSearch] = useState('');

    const regionOptions = useMemo(() => {
        const list = [
            ...(Array.isArray(savedRegions) ? savedRegions : []),
            ...teams.map((t) => t.region || '기본 지역')
        ].filter(Boolean);
        return [...new Set(list)].sort((a, b) => String(a).localeCompare(String(b), 'ko'));
    }, [savedRegions, teams]);

    const filteredTeams = useMemo(() => teams.filter((team) => {
        const regionName = team.region || '기본 지역';
        if (selectedRegion !== 'all' && regionName !== selectedRegion) return false;
        if (selectedShift !== 'all' && getTeamShift(team) !== selectedShift) return false;
        return true;
    }), [teams, selectedRegion, selectedShift]);

    const scopedTeamIdSet = useMemo(() => {
        if (selectedTeam !== 'all') return new Set([String(selectedTeam)]);
        return new Set(filteredTeams.map((team) => String(team.id)));
    }, [filteredTeams, selectedTeam]);

    const handleRegionChange = (nextRegion) => {
        setSelectedRegion(nextRegion);
        if (selectedTeam !== 'all') {
            const matched = teams.find((t) => String(t.id) === String(selectedTeam));
            if (!matched || (nextRegion !== 'all' && (matched.region || '기본 지역') !== nextRegion)) {
                setSelectedTeam('all');
            }
        }
        setAssignModalRouteId(null);
    };

    const handleShiftChange = (nextShift) => {
        setSelectedShift(nextShift);
        if (selectedTeam !== 'all') {
            const matched = teams.find((t) => String(t.id) === String(selectedTeam));
            if (!matched || (nextShift !== 'all' && getTeamShift(matched) !== nextShift)) {
                setSelectedTeam('all');
            }
        }
        setAssignModalRouteId(null);
    };

    const filteredRoutes = useMemo(
        () => routes.filter((route) => scopedTeamIdSet.has(String(route.team_id))),
        [routes, scopedTeamIdSet]
    );

    const visibleRoutes = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        return filteredRoutes
            .filter((route) => {
                if (!keyword) return true;
                const assignedEmployees = getRouteAssignedEmployees(route, employees);
                const team = teams.find((t) => String(t.id) === String(route.team_id));
                return [
                    route.name,
                    route.description,
                    ...assignedEmployees.map((employee) => employee.name),
                    team?.name,
                    team?.region
                ]
                    .filter(Boolean)
                    .some((value) => String(value).toLowerCase().includes(keyword));
            })
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true }));
    }, [filteredRoutes, employees, teams, search]);

    // 전체/지역 전체 보기 시 팀별로 묶어 구분 헤더와 함께 표시
    const groupedVisibleRoutes = useMemo(() => {
        const teamMap = new Map();
        teams.forEach((team) => teamMap.set(String(team.id), team));
        const groups = new Map();
        visibleRoutes.forEach((route) => {
            const key = String(route.team_id || '');
            if (!groups.has(key)) {
                const team = teamMap.get(key) || null;
                groups.set(key, {
                    teamId: key,
                    team,
                    label: getTeamFullLabel(team),
                    routes: []
                });
            }
            groups.get(key).routes.push(route);
        });
        return Array.from(groups.values()).sort((a, b) =>
            String(a.label).localeCompare(String(b.label), 'ko', { numeric: true })
        );
    }, [visibleRoutes, teams]);

    const assignedRouteCount = filteredRoutes.filter((route) => isRouteAssigned(route)).length;

    const assignModalRoute = useMemo(
        () => routes.find((route) => String(route.id) === String(assignModalRouteId)) || null,
        [routes, assignModalRouteId]
    );

    const openAssignModal = (route) => {
        setAssignModalRouteId(route.id);
        setDraftAssignedEmpIds(getRouteAssignedEmpIds(route).map((id) => String(id)));
        setDraftSharedOffPolicy(getRouteSharedOffPolicy(route));
        setAssignSearch('');
    };

    const closeAssignModal = () => {
        setAssignModalRouteId(null);
        setDraftAssignedEmpIds([]);
        setDraftSharedOffPolicy('backup_each');
        setAssignSearch('');
    };

    // 배치 모달 대상 노선이 속한 팀의 고정 직원 목록
    const modalTeamEmployees = useMemo(() => {
        if (!assignModalRoute) return [];
        return employees.filter((employee) =>
            employee.active !== false &&
            String(employee.team_id) === String(assignModalRoute.team_id) &&
            employee.type !== 'sub' &&
            employee.type !== 'standby' &&
            employee.employee_type !== 'substitute'
        );
    }, [employees, assignModalRoute]);

    const modalCandidates = useMemo(() => {
        if (!assignModalRoute) return [];
        const keyword = assignSearch.trim().toLowerCase();
        const draftSet = new Set(draftAssignedEmpIds.map(String));
        return modalTeamEmployees
            .map((employee) => {
                const empRoutes = routes.filter((r) => isEmployeeAssignedToRoute(r, employee.id));
                const isSelected = draftSet.has(String(employee.id));
                const otherRoutes = empRoutes.filter((r) => String(r.id) !== String(assignModalRoute.id));
                return { employee, empRoutes, otherRoutes, isSelected };
            })
            .filter(({ employee, empRoutes }) => {
                if (!keyword) return true;
                return [employee.name, employee.accountUsername, ...empRoutes.map((r) => r.name)]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(keyword));
            })
            .sort((a, b) => {
                if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
                const aFree = a.otherRoutes.length === 0 ? 0 : 1;
                const bFree = b.otherRoutes.length === 0 ? 0 : 1;
                if (aFree !== bFree) return aFree - bFree;
                return String(a.employee.name || '').localeCompare(String(b.employee.name || ''), 'ko');
            });
    }, [assignModalRoute, assignSearch, draftAssignedEmpIds, modalTeamEmployees, routes]);

    const toggleDraftEmployee = (employeeId) => {
        const key = String(employeeId);
        setDraftAssignedEmpIds((prev) => (
            prev.includes(key)
                ? prev.filter((id) => id !== key)
                : [...prev, key]
        ));
    };

    const handleSaveMultiAssign = () => {
        if (!assignModalRoute) return;
        const extraFields = {
            sharedOffPolicy: draftAssignedEmpIds.length >= 2 ? draftSharedOffPolicy : 'backup_each'
        };
        assignRouteEmployees(assignModalRoute.id, draftAssignedEmpIds, extraFields);

        if (draftAssignedEmpIds.length === 0) {
            setNotice(assignModalRoute.name + ' 노선의 배정을 해제했습니다.');
        } else {
            const names = draftAssignedEmpIds
                .map((id) => employees.find((emp) => String(emp.id) === String(id))?.name)
                .filter(Boolean);
            const suffix = names.length >= 2 ? ` (${names.length}명 공동 배치)` : '';
            setNotice(`${assignModalRoute.name} → ${names.join(', ') || '직원'}${suffix} 저장 완료`);
        }
        closeAssignModal();
    };

    const handleResetApprovedSharedWarning = (route) => {
        if (!route) return;
        setRoutes((previous) => previous.map((item) => (
            String(item.id) === String(route.id)
                ? { ...item, approvedSharedCount: null }
                : item
        )));
        setNotice(`${route.name} 노선의 중복 경고를 다시 활성화했습니다.`);
    };

    const handleOpenAddModal = () => {
        if (teams.length === 0) {
            setNotice('먼저 팀 · 지역 관리에서 팀을 추가해주세요.');
            return;
        }
        const defaultTeamId = selectedTeam !== 'all'
            ? selectedTeam
            : (filteredTeams[0]?.id ?? teams[0]?.id ?? '');
        setRouteFormModal({
            mode: 'add',
            teamId: String(defaultTeamId),
            name: '',
            description: '',
            zipCodesText: '',
            photoUrl: ''
        });
    };

    const handleOpenEditModal = (route) => {
        const assignedCount = getRouteAssignedEmpIds(route).length;
        setRouteFormModal({
            mode: 'edit',
            routeId: route.id,
            teamId: String(route.team_id || ''),
            name: route.name || '',
            description: route.description || '',
            zipCodesText: parseZipCodes(route.zipCodes || []).join(', '),
            photoUrl: route.photoUrl || '',
            sharedOffPolicy: getRouteSharedOffPolicy(route),
            approvedSharedCount: route.approvedSharedCount || null,
            assignedCount
        });
    };

    const handlePhotoFileChange = async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setIsCompressingPhoto(true);
        try {
            const compressedUrl = await compressRoutePhotoFile(file);
            setRouteFormModal((prev) => (prev ? { ...prev, photoUrl: compressedUrl } : prev));
        } catch (error) {
            window.alert(error?.message || '사진을 불러오지 못했습니다.');
        } finally {
            setIsCompressingPhoto(false);
            event.target.value = '';
        }
    };

    const handleSaveRouteForm = (event) => {
        event.preventDefault();
        if (!routeFormModal) return;
        const cleanName = String(routeFormModal.name || '').trim();
        if (!cleanName) {
            window.alert('노선 이름을 입력해주세요.');
            return;
        }
        if (!routeFormModal.teamId) {
            window.alert('소속 팀을 선택해주세요.');
            return;
        }
        const cleanDesc = String(routeFormModal.description || '').trim();
        const photoUrl = String(routeFormModal.photoUrl || '');
        const parsedZipCodes = parseZipCodes(routeFormModal.zipCodesText || '');

        if (routeFormModal.mode === 'add') {
            const matchedTeam = teams.find((t) => String(t.id) === String(routeFormModal.teamId));
            const newRoute = {
                id: 'R_' + Date.now(),
                name: cleanName,
                description: cleanDesc,
                zipCodes: parsedZipCodes,
                photoUrl,
                team_id: matchedTeam ? matchedTeam.id : routeFormModal.teamId,
                assigned_emp_id: null,
                assigned_emp_ids: [],
                sharedOffPolicy: 'backup_each'
            };
            setRoutes((previous) => [...previous, newRoute]);
            setNotice(cleanName + ' 노선을 추가했습니다.');
        } else {
            const matchedTeam = teams.find((t) => String(t.id) === String(routeFormModal.teamId));
            setRoutes((previous) => previous.map((item) => (
                String(item.id) === String(routeFormModal.routeId)
                    ? {
                        ...item,
                        name: cleanName,
                        description: cleanDesc,
                        zipCodes: parsedZipCodes,
                        postalPins: Array.isArray(item.postalPins)
                            ? item.postalPins.filter((p) => parsedZipCodes.includes(String(p.zipCode || '')))
                            : [],
                        photoUrl,
                        team_id: matchedTeam ? matchedTeam.id : item.team_id,
                        sharedOffPolicy: routeFormModal.sharedOffPolicy === 'solo_cover' ? 'solo_cover' : 'backup_each',
                        approvedSharedCount: routeFormModal.approvedSharedCount || null
                    }
                    : item
            )));
            setNotice(cleanName + ' 노선 정보를 수정했습니다.');
        }
        setRouteFormModal(null);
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
                        <p className="text-xs text-slate-500">전체·지역·팀별로 노선 배치 현황을 보고 [배치] 버튼으로 담당자를 검색해 바로 지정하세요</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={handleOpenAddModal}
                    disabled={teams.length === 0}
                    className={'inline-flex shrink-0 items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-black text-white shadow-sm ' + (teams.length > 0 ? 'bg-[#1b4994] hover:bg-[#0d2a5c]' : 'cursor-not-allowed bg-slate-300')}
                >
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

                {/* 지역 · 근무조 · 팀 3단 선택 + 검색 + 요약 지표 */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <label className="block min-w-0">
                            <span className="mb-1 block text-[11px] font-bold text-slate-500">지역</span>
                            <select
                                value={selectedRegion}
                                onChange={(e) => handleRegionChange(e.target.value)}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 지역</option>
                                {regionOptions.map((region) => (
                                    <option key={region} value={region}>{region}</option>
                                ))}
                            </select>
                        </label>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-[11px] font-bold text-slate-500">근무조</span>
                            <select
                                value={selectedShift}
                                onChange={(e) => handleShiftChange(e.target.value)}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 근무조</option>
                                <option value="day">주간</option>
                                <option value="night">야간</option>
                            </select>
                        </label>
                        <label className="block min-w-0">
                            <span className="mb-1 block text-[11px] font-bold text-slate-500">팀</span>
                            <select
                                value={selectedTeam}
                                onChange={(e) => { setSelectedTeam(e.target.value); setAssignModalRouteId(null); }}
                                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994]"
                            >
                                <option value="all">전체 팀 ({filteredTeams.length}개)</option>
                                {filteredTeams.map((team) => {
                                    const shiftLabel = getShiftLabel(getTeamShift(team));
                                    const label = selectedRegion === 'all'
                                        ? `${team.region || '기본 지역'} · ${shiftLabel} · ${team.name}`
                                        : selectedShift === 'all'
                                            ? `${shiftLabel} · ${team.name}`
                                            : team.name;
                                    return <option key={team.id} value={team.id}>{label}</option>;
                                })}
                            </select>
                        </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3">
                        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white">
                            <Search size={15} className="shrink-0 text-slate-400" />
                            <input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="노선명 · 구역 설명 · 직원 이름 검색"
                                className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400 sm:text-sm"
                            />
                        </label>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-1.5">
                                <span className="text-xs font-bold text-slate-500">전체</span>
                                <span className="text-sm font-black tabular-nums text-slate-800">{filteredRoutes.length}</span>
                            </div>
                            <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5">
                                <span className="text-xs font-bold text-emerald-700">배정 완료</span>
                                <span className="text-sm font-black tabular-nums text-emerald-700">{assignedRouteCount}</span>
                            </div>
                            <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5">
                                <span className="text-xs font-bold text-amber-700">배정 필요</span>
                                <span className="text-sm font-black tabular-nums text-amber-700">{filteredRoutes.length - assignedRouteCount}</span>
                            </div>
                        </div>
                    </div>
                </section>

                {teams.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                        <p className="text-sm font-black text-slate-700">등록된 팀이 없습니다.</p>
                        <p className="mt-1 text-xs text-slate-500">팀 · 지역 관리에서 팀을 추가해주세요.</p>
                    </div>
                )}

                {teams.length > 0 && groupedVisibleRoutes.length > 0 && (
                    <div className="space-y-5">
                        {groupedVisibleRoutes.map((group) => {
                            const groupAssigned = group.routes.filter((r) => isRouteAssigned(r)).length;
                            return (
                                <div key={group.teamId || group.label} className="space-y-2.5">
                                    {(selectedTeam === 'all' || groupedVisibleRoutes.length > 1) && (
                                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-100/80 px-3.5 py-2">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#0d2a5c]">
                                                <span className="h-2 w-2 rounded-full bg-[#1b4994]" />
                                                {group.label}
                                            </span>
                                            <span className="text-[11px] font-bold text-slate-500">
                                                총 {group.routes.length}개 · 배정 {groupAssigned} · 미배정 {group.routes.length - groupAssigned}
                                            </span>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                                        {group.routes.map((route) => {
                                            const assignedEmployees = getRouteAssignedEmployees(route, employees);
                                            const isAssigned = assignedEmployees.length > 0;
                                            const isShared = assignedEmployees.length >= 2;
                                            const sharedPolicy = getRouteSharedOffPolicy(route);
                                            const hasPhoto = Boolean(route.photoUrl);
                                            const assignedLabel = isAssigned
                                                ? (isShared
                                                    ? `${assignedEmployees.map((emp) => emp.name).join(', ')} (${assignedEmployees.length}명)`
                                                    : assignedEmployees[0].name)
                                                : '미배정';
                                            return (
                                                <section
                                                    key={route.id}
                                                    className={'flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-3 shadow-sm transition-colors ' + (isAssigned ? 'border-slate-200 hover:border-indigo-200' : 'border-amber-200 hover:border-amber-300')}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex min-w-0 items-start gap-2">
                                                            <span className={'shrink-0 rounded-lg p-1.5 ' + (isAssigned ? 'bg-indigo-50 text-indigo-600' : 'bg-amber-50 text-amber-600')}>
                                                                <Truck size={16} />
                                                            </span>
                                                            <div className="min-w-0">
                                                                <div className="flex flex-wrap items-center gap-1">
                                                                    <span className="truncate text-sm font-black text-slate-900">{route.name}</span>
                                                                    {isShared && (
                                                                        <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-black text-indigo-700">
                                                                            공동 {assignedEmployees.length}명
                                                                        </span>
                                                                    )}
                                                                    {isShared && sharedPolicy === 'solo_cover' && (
                                                                        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-black text-amber-800">
                                                                            단독커버
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{route.description || '구역 설명 없음'}</span>
                                                                {parseZipCodes(route.zipCodes || []).length > 0 && (
                                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                                        {parseZipCodes(route.zipCodes || []).map((zip) => (
                                                                            <span
                                                                                key={zip}
                                                                                className="inline-flex items-center rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-black text-sky-700"
                                                                            >
                                                                                {zip}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-0.5">
                                                            {typeof onOpenRouteMap === 'function' && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onOpenRouteMap(route.id)}
                                                                    aria-label={route.name + ' 지도 보기'}
                                                                    title="우편번호 지도에서 보기 · 추가"
                                                                    className="rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-sky-600"
                                                                >
                                                                    <MapPin size={14} />
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEditModal(route)}
                                                                aria-label={route.name + ' 수정'}
                                                                title="노선 설명·사진·공동 규칙 수정"
                                                                className="rounded-lg p-1 text-slate-400 hover:bg-blue-50 hover:text-[#1b4994]"
                                                            >
                                                                <Pencil size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteRoute(route.id)}
                                                                aria-label={route.name + ' 삭제'}
                                                                title="노선 삭제"
                                                                className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-500"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {/* 구역 사진이 등록된 경우 클릭해서 크게 볼 수 있는 미리보기 버튼 */}
                                                    {hasPhoto && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setPreviewPhotoRoute(route)}
                                                            className="mt-2.5 flex w-full items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/60 p-1.5 text-left transition hover:bg-blue-100/70"
                                                        >
                                                            <img
                                                                src={route.photoUrl}
                                                                alt={`${route.name} 구역 사진`}
                                                                className="h-9 w-12 shrink-0 rounded object-cover"
                                                            />
                                                            <span className="min-w-0 flex-1">
                                                                <span className="flex items-center gap-1 text-[11px] font-black text-[#1b4994]">
                                                                    <ImageIcon size={12} /> 구역 사진 보기
                                                                </span>
                                                                <span className="block truncate text-[10px] text-slate-500">클릭하면 크게 확대됩니다</span>
                                                            </span>
                                                        </button>
                                                    )}

                                                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                                                        <span
                                                            title={assignedLabel}
                                                            className={'inline-flex min-w-0 items-center gap-1 truncate rounded-full px-2.5 py-1 text-[11px] font-bold ' + (
                                                                isShared
                                                                    ? 'bg-indigo-50 text-indigo-700'
                                                                    : isAssigned
                                                                        ? 'bg-emerald-50 text-emerald-700'
                                                                        : 'bg-amber-50 text-amber-700'
                                                            )}
                                                        >
                                                            <UserRound size={12} className="shrink-0" />
                                                            <span className="truncate">{assignedLabel}</span>
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => openAssignModal(route)}
                                                            className={'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-black transition ' + (
                                                                isAssigned
                                                                    ? 'border border-slate-200 bg-white text-slate-700 hover:border-[#1b4994] hover:text-[#1b4994]'
                                                                    : 'bg-[#1b4994] text-white hover:bg-[#0d2a5c]'
                                                            )}
                                                        >
                                                            {isAssigned ? '변경' : '배치'}
                                                        </button>
                                                    </div>
                                                </section>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {teams.length > 0 && visibleRoutes.length === 0 && (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-slate-500">
                        {filteredRoutes.length === 0 ? '선택한 범위에 등록된 노선이 없습니다. 위의 노선 추가를 눌러 등록하세요.' : '검색 조건에 맞는 노선이 없습니다.'}
                    </div>
                )}
            </main>

            {/* 구역 사진 크게 보기 + PC 사진 복사 / 모바일 공유 모달 */}
            <RoutePhotoPreviewModal
                route={previewPhotoRoute}
                onClose={() => setPreviewPhotoRoute(null)}
            />

            {/* 검색 가능한 직원 다중(공동) 배치 모달 */}
            {assignModalRoute && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <div className="min-w-0">
                                <h2 className="flex items-center gap-1.5 text-base font-black text-slate-900">
                                    <Truck size={17} className="shrink-0 text-[#1b4994]" />
                                    <span className="truncate">{assignModalRoute.name} 담당 직원 배치</span>
                                </h2>
                                <p className="mt-0.5 truncate text-xs text-slate-500">
                                    물량이 많은 노선은 2명 이상 체크해 공동 배치할 수 있습니다.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeAssignModal}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="배치 모달 닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="flex min-h-0 flex-1 flex-col p-4">
                            {/* 선택된 담당자 칩 요약 */}
                            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                                {draftAssignedEmpIds.length === 0 ? (
                                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                                        선택된 담당자 없음 (저장 시 미배정)
                                    </span>
                                ) : (
                                    <>
                                        {draftAssignedEmpIds.map((empId) => {
                                            const emp = employees.find((e) => String(e.id) === String(empId));
                                            return (
                                                <span
                                                    key={empId}
                                                    className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-black text-[#1b4994]"
                                                >
                                                    <span>{emp?.name || '직원'}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleDraftEmployee(empId)}
                                                        aria-label={(emp?.name || '직원') + ' 선택 해제'}
                                                        className="rounded-full p-0.5 text-indigo-400 hover:bg-indigo-100 hover:text-indigo-700"
                                                    >
                                                        <X size={11} />
                                                    </button>
                                                </span>
                                            );
                                        })}
                                        <button
                                            type="button"
                                            onClick={() => setDraftAssignedEmpIds([])}
                                            className="rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-black text-rose-600 hover:bg-rose-100"
                                        >
                                            전체 해제
                                        </button>
                                    </>
                                )}
                            </div>

                            {/* 2명 이상 공동 배치 시 휴무일 백업 규칙 선택 */}
                            {draftAssignedEmpIds.length >= 2 && (
                                <div className="mb-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                                    <p className="text-[11px] font-black text-[#0d2a5c]">
                                        공동 노선({draftAssignedEmpIds.length}명) 1명 휴무 시 백업 규칙
                                    </p>
                                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setDraftSharedOffPolicy('backup_each')}
                                            className={'rounded-lg border px-2.5 py-2 text-left transition ' + (
                                                draftSharedOffPolicy === 'backup_each'
                                                    ? 'border-[#1b4994] bg-white text-[#1b4994] shadow-sm'
                                                    : 'border-slate-200 bg-white/70 text-slate-600 hover:border-slate-300'
                                            )}
                                        >
                                            <span className="block text-xs font-black">각각 백업 배정</span>
                                            <span className="mt-0.5 block text-[10px] text-slate-500">기본 · 휴무자 몫 백업 투입</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDraftSharedOffPolicy('solo_cover')}
                                            className={'rounded-lg border px-2.5 py-2 text-left transition ' + (
                                                draftSharedOffPolicy === 'solo_cover'
                                                    ? 'border-[#1b4994] bg-white text-[#1b4994] shadow-sm'
                                                    : 'border-slate-200 bg-white/70 text-slate-600 hover:border-slate-300'
                                            )}
                                        >
                                            <span className="block text-xs font-black">남은 1명 단독 커버</span>
                                            <span className="mt-0.5 block text-[10px] text-slate-500">백업 생략 (전원 휴무 시 투입)</span>
                                        </button>
                                    </div>
                                    {Number(assignModalRoute.approvedSharedCount || 0) >= 2 && (
                                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-indigo-100 pt-2">
                                            <span className="text-[10px] font-bold text-slate-500">
                                                현재 {assignModalRoute.approvedSharedCount}명까지 중복 경고 숨김 중
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleResetApprovedSharedWarning(assignModalRoute)}
                                                className="text-[10px] font-black text-rose-600 underline hover:text-rose-700"
                                            >
                                                경고 다시 켜기
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white">
                                <Search size={15} className="shrink-0 text-slate-400" />
                                <input
                                    value={assignSearch}
                                    onChange={(e) => setAssignSearch(e.target.value)}
                                    placeholder="직원 이름 · 아이디 · 담당 노선 검색"
                                    autoFocus
                                    className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                                />
                            </label>

                            <div className="mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                                {modalCandidates.map(({ employee, otherRoutes, isSelected }) => (
                                    <button
                                        key={employee.id}
                                        type="button"
                                        onClick={() => toggleDraftEmployee(employee.id)}
                                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                                            isSelected
                                                ? 'border-[#1b4994] bg-blue-50/70'
                                                : 'border-slate-200 bg-white hover:border-[#1b4994] hover:bg-blue-50/30'
                                        }`}
                                    >
                                        <div className="flex min-w-0 items-center gap-2.5">
                                            <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                                isSelected
                                                    ? 'border-[#1b4994] bg-[#1b4994] text-white'
                                                    : 'border-slate-300 bg-white'
                                            }`}>
                                                {isSelected && <CheckCircle2 size={12} />}
                                            </span>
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
                                                    {otherRoutes.length > 0
                                                        ? `다른 담당 노선: ${otherRoutes.map((r) => r.name).join(', ')}`
                                                        : isSelected
                                                            ? '이 노선 담당으로 선택됨'
                                                            : '배정된 노선 없음 (바로 투입 가능)'}
                                                </p>
                                            </div>
                                        </div>
                                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                            isSelected
                                                ? 'bg-[#1b4994] text-white'
                                                : otherRoutes.length === 0
                                                    ? 'bg-emerald-50 text-emerald-700'
                                                    : 'bg-slate-100 text-slate-500'
                                        }`}>
                                            {isSelected ? '선택됨' : otherRoutes.length === 0 ? '미배정' : '겸임 가능'}
                                        </span>
                                    </button>
                                ))}
                                {modalTeamEmployees.length === 0 && (
                                    <p className="py-8 text-center text-xs text-amber-700">
                                        이 팀에 등록된 고정 직원이 없습니다. 직원 관리에서 먼저 추가하세요.
                                    </p>
                                )}
                                {modalTeamEmployees.length > 0 && modalCandidates.length === 0 && (
                                    <p className="py-8 text-center text-xs text-slate-400">검색 결과가 없습니다.</p>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3">
                            <button
                                type="button"
                                onClick={closeAssignModal}
                                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
                            >
                                취소
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveMultiAssign}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-[#0d2a5c]"
                            >
                                <CheckCircle2 size={15} />
                                {draftAssignedEmpIds.length === 0
                                    ? '미배정으로 저장'
                                    : `${draftAssignedEmpIds.length}명 배치 저장`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 노선 추가 · 수정 모달 (구역 설명 + 구역 사진 첨부 지원) */}
            {routeFormModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 p-4">
                            <h2 className="font-black text-slate-900">
                                {routeFormModal.mode === 'add' ? '새 노선 추가' : '노선 정보 수정'}
                            </h2>
                            <button type="button" onClick={() => setRouteFormModal(null)} className="rounded-lg p-1 text-gray-400 hover:bg-slate-100">
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveRouteForm} className="space-y-4 p-4">
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">소속 팀</label>
                                <select
                                    value={routeFormModal.teamId}
                                    onChange={(e) => setRouteFormModal((prev) => ({ ...prev, teamId: e.target.value }))}
                                    required
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#1b4994] focus:bg-white"
                                >
                                    {teams.map((team) => (
                                        <option key={team.id} value={String(team.id)}>
                                            {getTeamFullLabel(team)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">노선 이름</label>
                                <input
                                    required
                                    value={routeFormModal.name}
                                    onChange={(e) => setRouteFormModal((prev) => ({ ...prev, name: e.target.value }))}
                                    placeholder="예: 206A"
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">구역 설명 (선택)</label>
                                <input
                                    value={routeFormModal.description}
                                    onChange={(e) => setRouteFormModal((prev) => ({ ...prev, description: e.target.value }))}
                                    placeholder="예: OO아파트 1~3단지, OO마을"
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#1b4994] focus:bg-white"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">담당 우편번호 (5자리 · 선택)</label>
                                <input
                                    value={routeFormModal.zipCodesText || ''}
                                    onChange={(e) => setRouteFormModal((prev) => ({ ...prev, zipCodesText: e.target.value }))}
                                    placeholder="예: 28380, 28381 (쉼표로 여러 개 입력 가능)"
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#1b4994] focus:bg-white"
                                />
                                <p className="mt-1 text-[11px] text-slate-400">
                                    우편번호 지도 메뉴에서도 지도를 클릭해 이 노선에 우편번호를 바로 추가할 수 있습니다.
                                </p>
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">구역 사진 · 지도 (선택)</label>
                                {routeFormModal.photoUrl ? (
                                    <div className="space-y-2">
                                        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                                            <img
                                                src={routeFormModal.photoUrl}
                                                alt="등록된 구역 사진 미리보기"
                                                className="max-h-44 w-full object-contain bg-slate-100"
                                            />
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                                                <Upload size={13} /> 사진 변경
                                                <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="hidden" />
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => setRouteFormModal((prev) => ({ ...prev, photoUrl: '' }))}
                                                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                                            >
                                                사진 삭제
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition hover:border-[#1b4994] hover:bg-blue-50/40">
                                        <ImageIcon size={22} className="text-slate-400" />
                                        <span className="text-xs font-bold text-slate-700">
                                            {isCompressingPhoto ? '사진 최적화 중...' : '아파트 단지 배치도 · 구역 지도 사진 첨부'}
                                        </span>
                                        <span className="text-[11px] text-slate-400">JPG, PNG 이미지 (자동 용량 최적화)</span>
                                        <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="hidden" />
                                    </label>
                                )}
                            </div>
                            {routeFormModal.mode === 'edit' && Number(routeFormModal.assignedCount || 0) >= 2 && (
                                <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2">
                                    <p className="text-xs font-black text-[#0d2a5c]">
                                        공동 노선({routeFormModal.assignedCount}명) 1명 휴무 시 백업 규칙
                                    </p>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setRouteFormModal((prev) => ({ ...prev, sharedOffPolicy: 'backup_each' }))}
                                            className={'rounded-lg border px-2.5 py-2 text-left transition ' + (
                                                routeFormModal.sharedOffPolicy !== 'solo_cover'
                                                    ? 'border-[#1b4994] bg-white text-[#1b4994] shadow-sm'
                                                    : 'border-slate-200 bg-white/70 text-slate-600'
                                            )}
                                        >
                                            <span className="block text-xs font-black">각각 백업 배정</span>
                                            <span className="mt-0.5 block text-[10px] text-slate-500">기본 · 휴무자 몫 백업 투입</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setRouteFormModal((prev) => ({ ...prev, sharedOffPolicy: 'solo_cover' }))}
                                            className={'rounded-lg border px-2.5 py-2 text-left transition ' + (
                                                routeFormModal.sharedOffPolicy === 'solo_cover'
                                                    ? 'border-[#1b4994] bg-white text-[#1b4994] shadow-sm'
                                                    : 'border-slate-200 bg-white/70 text-slate-600'
                                            )}
                                        >
                                            <span className="block text-xs font-black">남은 1명 단독 커버</span>
                                            <span className="mt-0.5 block text-[10px] text-slate-500">백업 생략 (전원 휴무 시 투입)</span>
                                        </button>
                                    </div>
                                    {Number(routeFormModal.approvedSharedCount || 0) >= 2 && (
                                        <div className="flex items-center justify-between gap-2 border-t border-indigo-100 pt-2">
                                            <span className="text-[11px] font-bold text-slate-500">
                                                현재 {routeFormModal.approvedSharedCount}명까지 중복 경고 숨김 중
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setRouteFormModal((prev) => ({ ...prev, approvedSharedCount: null }))}
                                                className="text-[11px] font-black text-rose-600 underline hover:text-rose-700"
                                            >
                                                경고 다시 켜기
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            <button
                                type="submit"
                                disabled={isCompressingPhoto}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1b4994] py-3 text-sm font-black text-white hover:bg-[#0d2a5c] disabled:bg-slate-300"
                            >
                                <CheckCircle2 size={18} /> {routeFormModal.mode === 'add' ? '노선 등록' : '변경 사항 저장'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
