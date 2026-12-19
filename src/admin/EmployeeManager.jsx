// src/admin/EmployeeManager.jsx
import React, { useEffect, useMemo, useState } from 'react';
import { showToast } from '../utils/toast';
import { triggerHaptic } from '../utils/haptics';
import { fetchMyVendorInfo } from '../services/teamService';
import { Users, Truck, ArrowLeft, UserPlus, X, Copy, CheckCircle2, Plus, Search, ChevronDown, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import BiweeklyPairManager from './BiweeklyPairManager';
import RegionTeamDropdown from './RegionTeamDropdown';
import { useAuth } from '../contexts/AuthContext';
import { useAdminData } from './contexts/DataContext';

const DEFAULT_PATTERN = '주 5일';
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const getTeamRegion = (team) => team?.region || '기본 지역';
const getTeamShift = (team) => {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? '야간' : '주간';
};
const getTeamLabel = (team) => team ? [getTeamRegion(team), getTeamShift(team), team.name].join(' · ') : '미배정';
const getExcelRotationOptions = (team) => getTeamShift(team) === '야간'
    ? ['D1', 'D2', 'F3']
    : ['1회전', '2회전'];


export default function EmployeeManager({ onBack, embedded = false }) {
    const { user: currentUser, profile } = useAuth();

    const [vendorInfo, setVendorInfo] = useState(null);

    useEffect(() => {
        let isActive = true;

        const loadVendorInfo = async () => {
            if (!currentUser?.id) {
                setVendorInfo(null);
                return;
            }

            try {
                const info = await fetchMyVendorInfo(currentUser.id);

                if (isActive) {
                    setVendorInfo(info?.vendor ?? null);
                }
            } catch (error) {
                console.error(
                    '[EmployeeManager] 업체 정보 조회 실패:',
                    error
                );

                if (isActive) {
                    setVendorInfo(null);
                }
            }
        };

        loadVendorInfo();

        return () => {
            isActive = false;
        };
    }, [currentUser?.id]);

    const {
        employees = [],
        teams = [],
        routes = [],
        memberSyncStatus = 'idle',
        setEmployees,
        setRoutes,
        updateEmployee
    } = useAdminData();

    const [employeeTypeFilter, setEmployeeTypeFilter] = useState('all');
    const [teamFilter, setTeamFilter] = useState('all');
    const [shiftFilter, setShiftFilter] = useState('all');
    const [assignmentFilter, setAssignmentFilter] = useState('all');
    const [search, setSearch] = useState('');
    // 테이블 컬럼 정렬 상태 (기본: 소속 팀 오름차순)
    const [sortField, setSortField] = useState('team');
    const [sortDir, setSortDir] = useState('asc');
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
    const [selectedEmployee, setSelectedEmployee] = useState(null);
    const [workDays, setWorkDays] = useState(5);
    const [isBiweekly, setIsBiweekly] = useState(false);
    const [hasFixedOffDays, setHasFixedOffDays] = useState(false);
    const [fixedOffWeekdays, setFixedOffWeekdays] = useState([]);
    const [fixedOffWeekdaysShortWeek, setFixedOffWeekdaysShortWeek] = useState([]);
    const [fixedOffWeekdaysLongWeek, setFixedOffWeekdaysLongWeek] = useState([]);
    const [editType, setEditType] = useState('base');
    const [editTeamId, setEditTeamId] = useState(teams[0]?.id || '');
    const [hasSupportTeams, setHasSupportTeams] = useState(false);
    const [editSupportTeamIds, setEditSupportTeamIds] = useState([]);
    const [editIncludeSupportInAutoSchedule, setEditIncludeSupportInAutoSchedule] = useState(false);
    const [editRouteIds, setEditRouteIds] = useState([]);
    const [isRouteListOpen, setIsRouteListOpen] = useState(false);
    const [routeListFilter, setRouteListFilter] = useState('all');
    const [isBiweeklyPairManagerOpen, setIsBiweeklyPairManagerOpen] = useState(false);
    const [excelRotations, setExcelRotations] = useState([]);

    const handleToggleSort = (field) => {
        if (sortField === field) {
            setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortDir('asc');
        }
    };

    const renderSortIcon = (field) => {
        if (sortField !== field) {
            return <ArrowUpDown size={12} className="shrink-0 text-slate-400" />;
        }
        return sortDir === 'asc'
            ? <ArrowUp size={12} className="shrink-0 text-[#1b4994]" />
            : <ArrowDown size={12} className="shrink-0 text-[#1b4994]" />;
    };

    const getNormalizedEmployeeType = (employee) => {
        const raw = String(employee?.type || employee?.employee_type || '').toLowerCase();
        if (raw === 'sub' || raw === 'substitute' || raw === 'backup') return 'sub';
        if (raw === 'standby' || raw === 'reserve') return 'standby';
        return 'base';
    };

    const baseEmployees = employees.filter((employee) => getNormalizedEmployeeType(employee) === 'base');
    const backupEmployees = employees.filter((employee) => getNormalizedEmployeeType(employee) === 'sub');
    const standbyEmployees = employees.filter((employee) => getNormalizedEmployeeType(employee) === 'standby');
    const employeeRows = useMemo(() => employees.map((employee) => {
        const type = getNormalizedEmployeeType(employee);
        const assignedRoutes = routes.filter((route) => String(route.assigned_emp_id) === String(employee.id));
        const supportTeamNames = (Array.isArray(employee.supportTeamIds) ? employee.supportTeamIds : [])
            .map((supId) => teams.find((team) => String(team.id) === String(supId)))
            .filter(Boolean)
            .map((team) => team.name || getTeamLabel(team));
        const team = teams.find((t) => String(t.id) === String(employee.team_id));
        const shiftKey = team ? (getTeamShift(team) === '야간' ? 'night' : 'day') : '';
        return {
            employee,
            type,
            assignedRoutes,
            supportTeamNames,
            teamName: getTeamLabel(team),
            shiftKey,
            isInactive: employee.active === false
        };
    }), [employees, routes, teams]);
    const filteredEmployeeRows = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        const typeOrder = { base: 0, sub: 1, standby: 2 };
        const dir = sortDir === 'asc' ? 1 : -1;
        return employeeRows
            .filter(({ employee, type, assignedRoutes, supportTeamNames, isInactive, teamName, shiftKey }) => {
                const isUnassignedBase = type === 'base' && assignedRoutes.length === 0;
                const matchesSearch = !keyword || [employee.name, employee.accountUsername, teamName, ...supportTeamNames, ...assignedRoutes.map((route) => route.name)]
                    .filter(Boolean)
                    .some((value) => String(value).toLowerCase().includes(keyword));
                const matchesTeam = teamFilter === 'all' ||
                    String(teamFilter) === String(employee.team_id) ||
                    (Array.isArray(employee.supportTeamIds) && employee.supportTeamIds.some((id) => String(id) === String(teamFilter)));
                const matchesShift = shiftFilter === 'all' || shiftKey === shiftFilter;
                return matchesSearch &&
                    (employeeTypeFilter === 'all' || employeeTypeFilter === type) &&
                    matchesTeam &&
                    matchesShift &&
                    (assignmentFilter === 'all' ||
                        (assignmentFilter === 'unassigned' && isUnassignedBase) ||
                        (assignmentFilter === 'assigned' && type === 'base' && assignedRoutes.length > 0) ||
                        (assignmentFilter === 'backup' && type === 'sub') ||
                        (assignmentFilter === 'standby' && type === 'standby') ||
                        (assignmentFilter === 'inactive' && isInactive));
            })
            .sort((a, b) => {
                let cmp = 0;
                if (sortField === 'team') {
                    cmp = String(a.teamName || '').localeCompare(String(b.teamName || ''), 'ko', { numeric: true });
                } else if (sortField === 'name') {
                    cmp = String(a.employee.name || '').localeCompare(String(b.employee.name || ''), 'ko', { numeric: true });
                } else if (sortField === 'type') {
                    cmp = (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
                } else if (sortField === 'route') {
                    const aRoute = a.assignedRoutes.map((r) => r.name).join(', ') || '힣힣힣';
                    const bRoute = b.assignedRoutes.map((r) => r.name).join(', ') || '힣힣힣';
                    cmp = aRoute.localeCompare(bRoute, 'ko', { numeric: true });
                } else if (sortField === 'pattern') {
                    const aPat = String(a.employee.pattern || a.employee.work_pattern || DEFAULT_PATTERN);
                    const bPat = String(b.employee.pattern || b.employee.work_pattern || DEFAULT_PATTERN);
                    cmp = aPat.localeCompare(bPat, 'ko', { numeric: true });
                }
                if (cmp !== 0) return cmp * dir;
                // 동률 시 소속 팀 -> 이름 순 보조 정렬
                const teamCmp = String(a.teamName || '').localeCompare(String(b.teamName || ''), 'ko', { numeric: true });
                if (teamCmp !== 0) return teamCmp;
                return String(a.employee.name || '').localeCompare(String(b.employee.name || ''), 'ko', { numeric: true });
            });
    }, [employeeRows, search, employeeTypeFilter, teamFilter, shiftFilter, assignmentFilter, sortField, sortDir]);
    const unassignedBaseCount = employeeRows.filter(({ type, assignedRoutes, isInactive }) => type === 'base' && !isInactive && assignedRoutes.length === 0).length;
    const editingNewEmployee = Boolean(selectedEmployee && !selectedEmployee.id);
    const unpairedBiweeklyCount = employees.filter((employee) =>
        employee.active !== false &&
        String(employee.pattern || employee.work_pattern || '').includes('격주') &&
        !employee.biweeklyPairId
    ).length;

    const teamRoutes = useMemo(() => routes.filter((route) =>
        String(route.team_id) === String(editTeamId)
    ), [routes, editTeamId]);
    const selectedTeamRoutes = useMemo(() => teamRoutes.filter((route) =>
        editRouteIds.includes(String(route.id))
    ), [teamRoutes, editRouteIds]);
    const handleOpenModal = (employee) => {
        const safeEmployee = {
            ...employee,
            pattern: employee.pattern || employee.work_pattern || DEFAULT_PATTERN,
            type: employee.type || (employee.employee_type === 'substitute' ? 'sub' : 'base')
        };
        setSelectedEmployee(safeEmployee);
        setIsBiweekly(String(safeEmployee.pattern).includes('격주'));
        const normalizeWeekdays = (days) => Array.isArray(days)
            ? [...new Set(days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
            : [];
        const savedFixedOffWeekdays = normalizeWeekdays(safeEmployee.fixedOffWeekdays);
        const savedFixedOffByWeek = safeEmployee.fixedOffWeekdaysByWeek || {};
        setFixedOffWeekdays(savedFixedOffWeekdays);
        setFixedOffWeekdaysShortWeek(normalizeWeekdays(
            Array.isArray(savedFixedOffByWeek.shortWeek) ? savedFixedOffByWeek.shortWeek : savedFixedOffWeekdays
        ));
        setFixedOffWeekdaysLongWeek(normalizeWeekdays(
            Array.isArray(savedFixedOffByWeek.longWeek) ? savedFixedOffByWeek.longWeek : savedFixedOffWeekdays
        ));
        setHasFixedOffDays(Boolean(safeEmployee.hasFixedOffDays || savedFixedOffWeekdays.length > 0 ||
            normalizeWeekdays(savedFixedOffByWeek.shortWeek).length > 0 ||
            normalizeWeekdays(savedFixedOffByWeek.longWeek).length > 0));
        const match = String(safeEmployee.pattern).match(/[1-6]/);
        setWorkDays(match ? Number(match[0]) : 5);
        setEditType(getNormalizedEmployeeType(safeEmployee));
        const initialTeamId = safeEmployee.team_id !== undefined && safeEmployee.team_id !== null
            ? safeEmployee.team_id
            : '';
        setEditTeamId(initialTeamId);
        const initialSupportIds = Array.isArray(safeEmployee.supportTeamIds)
            ? safeEmployee.supportTeamIds.map(String).filter((id) => id !== String(initialTeamId))
            : [];
        setEditSupportTeamIds(initialSupportIds);
        setHasSupportTeams(initialSupportIds.length > 0);
        setEditIncludeSupportInAutoSchedule(Boolean(safeEmployee.includeSupportInAutoSchedule));
        const initialRotations = getExcelRotationOptions(teams.find((team) => String(team.id) === String(initialTeamId)));
        setExcelRotations(initialRotations.filter((rotation) => Array.isArray(safeEmployee.excelRotations) && safeEmployee.excelRotations.includes(rotation)));
        const assignedRouteIds = routes
            .filter((route) =>
                String(route.assigned_emp_id) === String(safeEmployee.id) &&
                String(route.team_id) === String(safeEmployee.team_id)
            )
            .map((route) => String(route.id));
        setEditRouteIds(assignedRouteIds);
        setIsRouteListOpen(false);
        setRouteListFilter('all');
    };

    const toggleBiweeklyPattern = () => {
        if (!isBiweekly) {
            // 기존 매주 고정 휴무가 있으면 두 주 모두의 기본값으로 가져옵니다.
            if (fixedOffWeekdays.length > 0) {
                setFixedOffWeekdaysShortWeek((previous) => previous.length ? previous : [...fixedOffWeekdays]);
                setFixedOffWeekdaysLongWeek((previous) => previous.length ? previous : [...fixedOffWeekdays]);
            }
            setIsBiweekly(true);
        } else {
            // 격주를 끄면 두 주에 공통으로 지정된 요일만 매주 고정 휴무로 유지합니다.
            setFixedOffWeekdays(fixedOffWeekdaysShortWeek.filter((day) => fixedOffWeekdaysLongWeek.includes(day)));
            setIsBiweekly(false);
        }
    };

    const handleOpenAdd = () => {
        const defaultType = employeeTypeFilter === 'sub'
            ? 'sub'
            : employeeTypeFilter === 'standby'
                ? 'standby'
                : 'base';
        setSelectedEmployee({
            id: null,
            name: '',
            type: defaultType,
            team_id: teams[0]?.id || '',
            supportTeamIds: [],
            includeSupportInAutoSchedule: false,
            pattern: DEFAULT_PATTERN,
            target: '',
            active: true
        });
        setWorkDays(5);
        setIsBiweekly(false);
        setHasFixedOffDays(false);
        setFixedOffWeekdays([]);
        setFixedOffWeekdaysShortWeek([]);
        setFixedOffWeekdaysLongWeek([]);
        setEditSupportTeamIds([]);
        setHasSupportTeams(false);
        setEditIncludeSupportInAutoSchedule(false);
        setEditType(defaultType);
        setEditTeamId(teams[0]?.id || '');
        setExcelRotations([]);
        setEditRouteIds([]);
        setIsRouteListOpen(false);
        setRouteListFilter('all');
    };

    const handleSaveEmployee = (event) => {
        event.preventDefault();
        if (!selectedEmployee) return;
        const formData = new FormData(event.currentTarget);
        const name = String(formData.get('name') || '').trim();
        if (!name) {
            window.alert('직원 이름을 입력해주세요.');
            return;
        }
        const hasAnyFixedWeekday = isBiweekly
            ? fixedOffWeekdaysShortWeek.length > 0 || fixedOffWeekdaysLongWeek.length > 0
            : fixedOffWeekdays.length > 0;
        if (hasFixedOffDays && !hasAnyFixedWeekday) {
            window.alert('고정 휴무를 사용하려면 쉬는 요일을 하나 이상 선택해주세요.');
            return;
        }

        const newTeamId = String(formData.get('team_id') || '');
        const newType = String(formData.get('type') || 'base');
        const routeIds = newType === 'base' ? [...new Set(editRouteIds.map(String))] : [];
        const employeeId = selectedEmployee.id || 'EMP_' + Date.now();

        const previousPattern = String(selectedEmployee.pattern || selectedEmployee.work_pattern || '');
        // 짝은 근무 일수가 아니라 교대 순서를 연결하므로, 격주를 유지하면 일수가 바뀌어도 짝을 유지합니다.
        const preserveBiweeklyPair = Boolean(
            !editingNewEmployee &&
            selectedEmployee.biweeklyPairId &&
            isBiweekly &&
            previousPattern.includes('격주')
        );
        const pairToClear = !editingNewEmployee && selectedEmployee.biweeklyPairId && !preserveBiweeklyPair
            ? selectedEmployee.biweeklyPairId
            : null;
        const finalPattern = (isBiweekly ? '격주 ' : '주 ') + workDays + '일';
        const accountUsername = String(formData.get('accountUsername') || '').trim();
        const effectiveSupportTeamIds = hasSupportTeams
            ? editSupportTeamIds
                .filter((id) => String(id) !== String(newTeamId))
                .map((id) => {
                    const matchedTeam = teams.find((team) => String(team.id) === String(id));
                    return matchedTeam ? matchedTeam.id : id;
                })
            : [];
        const updatedData = {
            ...selectedEmployee,
            id: employeeId,
            name,
            accountUsername,
            nameManuallyEdited: selectedEmployee.accountMember
                ? name !== String(selectedEmployee.accountDisplayName || selectedEmployee.name || '').trim()
                : selectedEmployee.nameManuallyEdited,
            team_id: newTeamId,
            supportTeamIds: effectiveSupportTeamIds,
            supportTeamWorkDays: null,
            includeSupportInAutoSchedule: effectiveSupportTeamIds.length > 0
                ? Boolean(editIncludeSupportInAutoSchedule)
                : false,
            type: newType,
            pattern: finalPattern,
            biweeklyPairId: preserveBiweeklyPair ? selectedEmployee.biweeklyPairId : null,
            biweeklyWeekOffset: preserveBiweeklyPair ? (Number(selectedEmployee.biweeklyWeekOffset) === 1 ? 1 : 0) : 0,
            hasFixedOffDays,
            fixedOffWeekdays: hasFixedOffDays && !isBiweekly ? [...fixedOffWeekdays].sort((a, b) => a - b) : [],
            fixedOffWeekdaysByWeek: hasFixedOffDays && isBiweekly ? {
                shortWeek: [...fixedOffWeekdaysShortWeek].sort((a, b) => a - b),
                longWeek: [...fixedOffWeekdaysLongWeek].sort((a, b) => a - b)
            } : null,
            active: selectedEmployee.active !== false,
            vehicle_number: String(formData.get('vehicle_number') || '').trim(),
            excelRotations: getExcelRotationOptions(teams.find((team) => String(team.id) === String(newTeamId)))
                .filter((rotation) => excelRotations.includes(rotation)),
            target: ''
        };

        const selectedRoutesForTeam = routes.filter((route) =>
            routeIds.includes(String(route.id)) &&
            String(route.team_id) === String(newTeamId)
        );
        const conflictingRoutes = selectedRoutesForTeam.filter((route) =>
            route.assigned_emp_id != null &&
            route.assigned_emp_id !== '' &&
            String(route.assigned_emp_id) !== String(employeeId)
        );
        if (conflictingRoutes.length > 0) {
            const conflictDetails = conflictingRoutes.map((route) => {
                const currentDriver = employees.find((employee) =>
                    String(employee.id) === String(route.assigned_emp_id)
                );
                return route.name + ' (' + (currentDriver?.name || '다른 직원') + ')';
            }).join(', ');
            if (!window.confirm(conflictDetails + ' 노선은 다른 직원에게 배정되어 있습니다. 선택한 노선을 이 직원에게 옮길까요?')) return;
        }

        if (editingNewEmployee) {
            setEmployees((previous) => [...previous, updatedData]);
        } else {
            updateEmployee(updatedData);
            if (pairToClear) {
                setEmployees((previous) => previous.map((employee) =>
                    String(employee.biweeklyPairId) === String(pairToClear)
                        ? { ...employee, biweeklyPairId: null, biweeklyWeekOffset: 0 }
                        : employee
                ));
            }
        }

        // 저장 시 이 직원의 노선 배정을 선택 목록과 일치시킵니다.
        // 체크를 해제한 노선은 미배정으로 되돌리고, 다른 직원의 노선은 확인 후 넘깁니다.
        const selectedRouteIdSet = new Set(selectedRoutesForTeam.map((route) => String(route.id)));
        const normalizedEmployeeId = String(employeeId).trim() !== '' && Number.isFinite(Number(employeeId))
            ? Number(employeeId)
            : employeeId;
        setRoutes((previous) => previous.map((route) => {
            const isSelectedForThisTeam =
                newType === 'base' &&
                selectedRouteIdSet.has(String(route.id)) &&
                String(route.team_id) === String(newTeamId);

            if (isSelectedForThisTeam) {
                return { ...route, assigned_emp_id: normalizedEmployeeId };
            }

            const assignedToThisEmployee =
                route.assigned_emp_id != null &&
                String(route.assigned_emp_id) === String(employeeId);
            const belongsToEditedTeam =
                String(route.team_id) === String(newTeamId) ||
                String(route.team_id) === String(selectedEmployee.team_id);

            if (assignedToThisEmployee && (newType === 'sub' || newType === 'standby' || belongsToEditedTeam)) {
                return { ...route, assigned_emp_id: null };
            }
            return route;
        }));

        setSelectedEmployee(null);
        showToast(editingNewEmployee ? '직원이 등록되었습니다.' : '직원 정보가 저장되었습니다.'); triggerHaptic('light');
    };

    const copyInviteCode = () => {
        const code = vendorInfo?.invite_code;
        if (!code) {
            window.alert('등록된 초대 코드가 없습니다.');
            return;
        }
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(code)
                .then(() => showToast('초대 코드가 복사되었습니다.'))
                .catch(() => window.prompt('초대 코드를 복사하세요.', code));
        } else {
            window.prompt('초대 코드를 복사하세요.', code);
        }
    };

    if (isBiweeklyPairManagerOpen) {
        return <BiweeklyPairManager embedded={embedded} onBack={() => setIsBiweeklyPairManagerOpen(false)} />;
    }

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'admin-sticky-safe-header sticky top-0 z-20 border-b'} flex flex-wrap items-center justify-between gap-3 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                <div className="flex min-w-0 items-center gap-2">
                    {!embedded && (
                        <button onClick={onBack} className="rounded-full p-2 text-gray-600 hover:bg-gray-100" aria-label="관리자 화면으로 돌아가기">
                            <ArrowLeft size={22} />
                        </button>
                    )}
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="truncate text-lg font-black text-slate-900 sm:text-xl">직원 관리</h1>
                            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-black text-[#1b4994]">전체 {employees.length}명</span>
                        </div>
                        <p className="mt-0.5 hidden text-xs text-slate-500 sm:block">팀 가입 계정 동기화, 근무 패턴, 노선 및 격주 짝 설정을 관리합니다.</p>
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setIsBiweeklyPairManagerOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                    >
                        <Users size={14} />
                        <span>격주 짝 관리</span>
                        {unpairedBiweeklyCount > 0 && (
                            <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                                미설정 {unpairedBiweeklyCount}
                            </span>
                        )}
                    </button>
                    <button onClick={() => setIsInviteModalOpen(true)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                        초대 코드
                    </button>
                    <button onClick={handleOpenAdd} className="inline-flex items-center gap-1 rounded-lg bg-[#1b4994] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0d2a5c]">
                        <Plus size={15} /> 직원 등록
                    </button>
                </div>
            </header>

            <main className={`flex w-full flex-1 flex-col gap-4 ${embedded ? 'mt-4 pb-10' : 'mx-auto max-w-5xl p-3 pb-28 sm:p-4 sm:pb-28'}`}>
                {/* 상단 요약 지표 + 통합 검색·필터 툴바 */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                        <div>
                            <h2 className="text-sm font-black text-slate-800">직원 현황</h2>
                            <p className="mt-0.5 text-xs text-slate-500">
                                팀 가입 계정은 자동으로 표시됩니다. 행을 클릭하면 상세 설정(팀·노선·패턴·고정 휴무)을 수정할 수 있습니다.
                            </p>
                            {memberSyncStatus === 'loading' && (
                                <p className="mt-1 text-xs text-indigo-600">팀 가입 계정을 불러오는 중...</p>
                            )}
                            {memberSyncStatus === 'error' && (
                                <p className="mt-1 text-xs font-semibold text-red-600">
                                    팀 가입 계정을 불러오지 못했습니다. 네트워크 또는 서버 권한을 확인하세요.
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                                <span className="text-xs font-bold text-slate-500">고정 직원</span>
                                <span className="text-base font-black tabular-nums text-slate-900">{baseEmployees.length}명</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2">
                                <span className="text-xs font-bold text-amber-700">백업 직원</span>
                                <span className="text-base font-black tabular-nums text-amber-800">{backupEmployees.length}명</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2">
                                <span className="text-xs font-bold text-slate-600">예비 인원</span>
                                <span className="text-base font-black tabular-nums text-slate-800">{standbyEmployees.length}명</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2">
                                <span className="text-xs font-bold text-rose-700">노선 배정 필요</span>
                                <span className="text-base font-black tabular-nums text-rose-700">{unassignedBaseCount}명</span>
                            </div>
                        </div>
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                        <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white">
                            <Search size={15} className="shrink-0 text-slate-400" />
                            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="직원명 · 팀 · 노선 검색" className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400 sm:text-sm" />
                        </label>
                        <div className="w-full sm:w-52">
                            <RegionTeamDropdown
                                teams={teams}
                                value={teamFilter}
                                onChange={setTeamFilter}
                                allLabel="모든 팀"
                                className="min-w-0"
                                buttonClassName="px-2.5 py-2"
                            />
                        </div>
                        <select
                            value={shiftFilter}
                            onChange={(event) => setShiftFilter(event.target.value)}
                            aria-label="근무조 필터"
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]"
                        >
                            <option value="all">전체 근무조</option>
                            <option value="day">주간</option>
                            <option value="night">야간</option>
                        </select>
                        <select value={employeeTypeFilter} onChange={(event) => setEmployeeTypeFilter(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]">
                            <option value="all">전체 직군</option><option value="base">고정</option><option value="sub">백업</option><option value="standby">예비</option>
                        </select>
                        <select value={assignmentFilter} onChange={(event) => setAssignmentFilter(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]">
                            <option value="all">전체 상태</option><option value="unassigned">배정 필요</option><option value="assigned">배정 완료</option><option value="backup">백업</option><option value="standby">예비 인원</option><option value="inactive">비활성</option>
                        </select>
                        <span className="ml-auto text-xs font-bold text-slate-500">검색 결과 {filteredEmployeeRows.length}명</span>
                    </div>
                </section>

                {/* 데스크톱(md 이상): 풀와이드 데이터 테이블 */}
                {filteredEmployeeRows.length > 0 && (
                    <section className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:block">
                        <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-left text-xs">
                                <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold text-slate-600">
                                        <th className="px-3 py-2.5 xl:px-4">
                                            <button type="button" onClick={() => handleToggleSort('team')} className="inline-flex items-center gap-1 hover:text-[#1b4994]">
                                                <span>소속 팀</span>
                                                {renderSortIcon('team')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-2.5 xl:px-4">
                                            <button type="button" onClick={() => handleToggleSort('name')} className="inline-flex items-center gap-1 hover:text-[#1b4994]">
                                                <span>직원명 · 계정</span>
                                                {renderSortIcon('name')}
                                            </button>
                                        </th>
                                        <th className="w-20 px-3 py-2.5 xl:w-24 xl:px-4">
                                            <button type="button" onClick={() => handleToggleSort('type')} className="inline-flex items-center gap-1 hover:text-[#1b4994]">
                                                <span>직군</span>
                                                {renderSortIcon('type')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-2.5 xl:px-4">
                                            <button type="button" onClick={() => handleToggleSort('route')} className="inline-flex items-center gap-1 hover:text-[#1b4994]">
                                                <span>담당 노선</span>
                                                {renderSortIcon('route')}
                                            </button>
                                        </th>
                                        <th className="w-24 px-3 py-2.5 xl:w-28 xl:px-4">
                                            <button type="button" onClick={() => handleToggleSort('pattern')} className="inline-flex items-center gap-1 hover:text-[#1b4994]">
                                                <span>근무 패턴</span>
                                                {renderSortIcon('pattern')}
                                            </button>
                                        </th>
                                        <th className="hidden w-20 px-3 py-2.5 text-right xl:table-cell xl:w-24 xl:px-4">설정</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredEmployeeRows.map(({ employee, type, assignedRoutes, supportTeamNames, teamName, isInactive }) => {
                                        const isUnassignedBase = type === 'base' && assignedRoutes.length === 0;
                                        const routeNames = assignedRoutes.length > 0 ? assignedRoutes.map((route) => route.name).join(', ') : '미배정';
                                        return (
                                            <tr
                                                key={employee.id}
                                                onClick={() => handleOpenModal(employee)}
                                                className={`cursor-pointer transition-colors hover:bg-blue-50/40 ${isUnassignedBase && !isInactive ? 'bg-rose-50/20' : 'bg-white'}`}
                                            >
                                                <td className="px-3 py-2.5 xl:px-4">
                                                    <div className="font-semibold text-slate-700">{teamName}</div>
                                                    {supportTeamNames.length > 0 && (
                                                        <div className="mt-1 flex flex-wrap gap-1">
                                                            {supportTeamNames.map((supName) => (
                                                                <span key={supName} className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                                                    겸직: {supName}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 xl:px-4">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-xs font-black text-slate-900 xl:text-sm">{employee.name}</span>
                                                        {employee.accountUsername && (
                                                            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                                                {employee.accountUsername}
                                                            </code>
                                                        )}
                                                        {employee.accountMember && (
                                                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-black text-sky-700">
                                                                {employee.organizationMember === false ? '팀 탈퇴' : '앱 계정'}
                                                            </span>
                                                        )}
                                                        {String(employee.id) === String(profile?.id) && (
                                                            <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-black text-green-700">나</span>
                                                        )}
                                                        {isInactive && (
                                                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-black text-slate-600">비활성</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2.5 xl:px-4">
                                                    <span className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-extrabold xl:text-[11px] ${
                                                        type === 'base'
                                                            ? 'bg-blue-50 text-[#1b4994]'
                                                            : type === 'standby'
                                                                ? 'bg-slate-200/80 text-slate-700'
                                                                : 'bg-amber-50 text-amber-800'
                                                    }`}>
                                                        {type === 'base' ? '고정' : type === 'standby' ? '예비' : '백업'}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2.5 text-slate-600 xl:px-4">
                                                    {type === 'base' ? (
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="inline-flex items-center gap-1 font-semibold">
                                                                <Truck size={13} className="shrink-0 text-slate-400" />
                                                                {routeNames}
                                                            </span>
                                                            {isUnassignedBase && !isInactive && (
                                                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-black text-rose-700">
                                                                    배정 필요
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : type === 'standby' ? (
                                                        <span className="text-slate-400">비상 투입 대기</span>
                                                    ) : (
                                                        <span className="text-amber-700 font-semibold">백업 (대타 투입)</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2.5 xl:px-4">
                                                    <span className="whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 xl:text-[11px]">
                                                        {type === 'standby' ? '—' : (employee.pattern || employee.work_pattern || DEFAULT_PATTERN)}
                                                    </span>
                                                </td>
                                                <td className="hidden px-3 py-2.5 text-right xl:table-cell xl:px-4">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleOpenModal(employee);
                                                        }}
                                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-[#1b4994] hover:text-[#1b4994]"
                                                    >
                                                        편집
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                )}

                {/* 모바일(md 미만): 컴팩트 카드 목록 */}
                <div className="flex flex-col gap-2.5 md:hidden">
                    {filteredEmployeeRows.map(({ employee, type, assignedRoutes, teamName, isInactive }) => {
                        const isUnassignedBase = type === 'base' && assignedRoutes.length === 0;
                        const routeNames = assignedRoutes.length > 0 ? assignedRoutes.map((route) => route.name).join(', ') : '미배정';
                        return (
                            <button key={employee.id} type="button" onClick={() => handleOpenModal(employee)}
                                className={'flex w-full items-center justify-between gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition-colors hover:border-indigo-300 ' + (isUnassignedBase && !isInactive ? 'border-rose-200' : 'border-gray-200')}>
                                <span className="flex min-w-0 items-start gap-2">
                                    <span className={'mt-0.5 rounded-lg p-2 ' + (type === 'base' ? 'bg-indigo-50 text-indigo-600' : 'bg-amber-50 text-amber-600')}>
                                        <Users size={17} />
                                    </span>
                                    <span className="min-w-0">
                                        <span className="flex flex-wrap items-center gap-1 font-bold text-slate-800">
                                            {employee.name}
                                            {employee.accountMember && (
                                                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-black text-sky-700">
                                                    {employee.organizationMember === false ? '팀 탈퇴 계정' : '앱 계정'}
                                                </span>
                                            )}
                                            <span className="text-xs font-medium text-slate-400">· {teamName}</span>
                                            {String(employee.id) === String(profile?.id) && <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-black text-green-700">나</span>}
                                        </span>
                                        <span className="mt-1 block truncate text-xs text-slate-500">
                                            {type === 'base' ? <><Truck size={12} className="mr-1 inline" />노선: {routeNames}</> : type === 'standby' ? '비상 투입 대기' : '백업 (대타 투입)'}
                                        </span>
                                    </span>
                                </span>
                                <span className="flex shrink-0 flex-col items-end gap-1">
                                    <span className={'rounded-lg px-2 py-1 text-[10px] font-black ' + (isInactive ? 'bg-slate-100 text-slate-500' : isUnassignedBase ? 'bg-rose-50 text-rose-700' : type === 'sub' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{isInactive ? (employee.accountMember && employee.organizationMember === false ? '팀 탈퇴' : '비활성') : isUnassignedBase ? '배정 필요' : type === 'sub' ? '백업' : '배정 완료'}</span>
                                    <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">{employee.pattern || employee.work_pattern || DEFAULT_PATTERN}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>

                {filteredEmployeeRows.length === 0 && (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">
                        조건에 맞는 직원이 없습니다. 필터를 바꾸거나 직원을 추가하세요.
                    </div>
                )}
            </main>

            {!embedded && (
                <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-gray-200 bg-white/95 p-3 backdrop-blur">
                    <div className="mx-auto flex w-full max-w-5xl gap-2">
                        <button onClick={() => setIsInviteModalOpen(true)} className="flex-1 rounded-xl border border-gray-200 py-3 text-sm font-bold text-slate-600">
                            팀원 초대
                        </button>
                        <button onClick={handleOpenAdd} className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-black text-white hover:bg-indigo-700">
                            <UserPlus size={18} /> 직원 추가
                        </button>
                    </div>
                </div>
            )}

            {isInviteModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b p-4">
                            <h2 className="font-black">팀원 초대 코드</h2>
                            <button onClick={() => setIsInviteModalOpen(false)} className="rounded-lg p-1 text-gray-400"><X size={22} /></button>
                        </div>
                        <div className="space-y-4 p-4">
                            <p className="text-sm text-gray-500">앱에 가입할 팀원에게 아래 코드를 전달하세요.</p>
                            <div className="flex items-center justify-between gap-2 rounded-xl bg-gray-100 p-3">
                                <span className="break-all text-lg font-black tracking-widest">{vendorInfo?.invite_code || '초대코드 없음'}</span>
                                <button onClick={copyInviteCode} className="shrink-0 rounded-lg bg-indigo-50 p-2 text-indigo-600"><Copy size={18} /></button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {selectedEmployee && (
                <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-3">
                    <div className="flex h-[calc(100dvh-32px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between gap-3 border-b p-4">
                            <h2 className="flex items-center gap-2 font-black">
                                {editingNewEmployee ? <Plus size={18} /> : <Users size={18} />}
                                {editingNewEmployee ? '새 직원 추가' : selectedEmployee.name + ' 설정'}
                            </h2>
                            <button onClick={() => setSelectedEmployee(null)} className="rounded-lg p-1 text-gray-400"><X size={22} /></button>
                        </div>

                        <form onSubmit={handleSaveEmployee} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                            {/* 1행: 이름(컴팩트) · 아이디 · 직군 구분 */}
                            <div className="grid grid-cols-12 gap-2 sm:gap-2.5">
                                <div className="col-span-4 min-w-0 sm:col-span-3">
                                    <label className="mb-1 block text-xs font-black text-gray-600">이름</label>
                                    <input
                                        name="name"
                                        required
                                        maxLength={12}
                                        defaultValue={selectedEmployee.name || ''}
                                        placeholder="홍길동"
                                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-2.5 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500"
                                    />
                                </div>
                                <div className="col-span-5 min-w-0 sm:col-span-6">
                                    <label className="mb-1 block text-xs font-black text-gray-600">아이디 (선택)</label>
                                    <input
                                        name="accountUsername"
                                        defaultValue={selectedEmployee.accountUsername || ''}
                                        placeholder="예: hks9058"
                                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-2.5 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500"
                                    />
                                </div>
                                <div className="col-span-3 min-w-0">
                                    <label className="mb-1 block text-xs font-black text-gray-600">구분</label>
                                    <select name="type" value={editType} onChange={(event) => setEditType(event.target.value)} className="w-full rounded-xl border border-gray-200 bg-gray-50 px-2 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500">
                                        <option value="base">고정</option>
                                        <option value="sub">백업</option>
                                        <option value="standby">예비</option>
                                    </select>
                                </div>
                            </div>

                            {/* 2행: 소속 팀 (전체 너비로 긴 팀명 줄임 방지) */}
                            <div>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                    <label className="block text-xs font-black text-gray-600">소속 팀</label>
                                    {editTeamId !== '' && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditTeamId('');
                                                setEditRouteIds([]);
                                                setIsRouteListOpen(false);
                                                setRouteListFilter('all');
                                            }}
                                            className="shrink-0 rounded bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-700 hover:bg-rose-100"
                                        >
                                            배정 취소
                                        </button>
                                    )}
                                </div>
                                <RegionTeamDropdown
                                    name="team_id"
                                    teams={teams}
                                    value={editTeamId}
                                    includeAll={false}
                                    size="comfortable"
                                    buttonClassName="rounded-xl bg-gray-50 focus:border-indigo-500"
                                    onChange={(value) => {
                                        setEditTeamId(value);
                                        const nextRotations = getExcelRotationOptions(teams.find((team) => String(team.id) === String(value)));
                                        setExcelRotations((previous) => previous.filter((rotation) => nextRotations.includes(rotation)));
                                        setEditRouteIds([]);
                                        setIsRouteListOpen(false);
                                        setRouteListFilter('all');
                                    }}
                                />
                                {editTeamId === '' && (
                                    <p className="mt-1 text-[10px] font-bold text-amber-700">미배정 (저장 시 팀·노선 배정이 해제됩니다)</p>
                                )}
                            </div>

                            {/* 3행: 겸직 · 지원 가능 팀 (체크박스 선택 시에만 펼쳐짐) */}
                            {teams.filter((team) => String(team.id) !== String(editTeamId)).length > 0 && (
                                <section className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                                    <label className="flex cursor-pointer items-center justify-between gap-2">
                                        <span className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={hasSupportTeams}
                                                onChange={(event) => {
                                                    const checked = event.target.checked;
                                                    setHasSupportTeams(checked);
                                                    if (!checked) {
                                                        setEditSupportTeamIds([]);
                                                        setEditIncludeSupportInAutoSchedule(false);
                                                    }
                                                }}
                                                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span className="text-xs font-black text-slate-800">타 캠프 겸직 · 지원 설정</span>
                                        </span>
                                        {hasSupportTeams && (
                                            <span className="text-[10px] font-bold text-indigo-700">{editSupportTeamIds.length}개 선택</span>
                                        )}
                                    </label>
                                    {hasSupportTeams && (
                                        <div className="mt-2.5 border-t border-slate-200/80 pt-2.5">
                                            <p className="text-[11px] leading-4 text-slate-500">
                                                청주·천안 등 여러 캠프를 함께 지원하는 직원은 추가 캠프를 체크하세요. 타 캠프 출근일과 주간 총 근무일수가 자동으로 연동됩니다.
                                            </p>
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                {teams
                                                    .filter((team) => String(team.id) !== String(editTeamId))
                                                    .map((team) => {
                                                        const teamIdStr = String(team.id);
                                                        const checked = editSupportTeamIds.includes(teamIdStr);
                                                        return (
                                                            <label
                                                                key={team.id}
                                                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                                                                    checked
                                                                        ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                                                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                                                }`}
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    checked={checked}
                                                                    onChange={() => setEditSupportTeamIds((prev) =>
                                                                        checked
                                                                            ? prev.filter((id) => id !== teamIdStr)
                                                                            : [...prev, teamIdStr]
                                                                    )}
                                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                                                />
                                                                <span>{getTeamLabel(team)}</span>
                                                            </label>
                                                        );
                                                    })}
                                            </div>
                                            {editSupportTeamIds.length > 0 && (
                                                <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700">
                                                    <input
                                                        type="checkbox"
                                                        checked={editIncludeSupportInAutoSchedule}
                                                        onChange={(e) => setEditIncludeSupportInAutoSchedule(e.target.checked)}
                                                        className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                                                    />
                                                    <span>겸직 팀 자동 근무표 생성 시 백업 후보에 자동 포함</span>
                                                </label>
                                            )}
                                        </div>
                                    )}
                                </section>
                            )}

                            <div>
                                <label className="mb-1 block text-xs font-black text-gray-600">차량번호</label>
                                <input name="vehicle_number" defaultValue={selectedEmployee.vehicle_number || selectedEmployee.vehicleNumber || ''} placeholder="예: 12가 3456" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm font-semibold outline-none focus:border-indigo-500" />
                            </div>

                            <section className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-xs font-black text-slate-800">엑셀 업로드 회전</h3>
                                    <span className="text-[10px] font-bold text-slate-500">{getTeamShift(teams.find((team) => String(team.id) === String(editTeamId)))}</span>
                                </div>
                                <p className="mt-1 text-[11px] leading-4 text-slate-500">이 직원에게 적용할 회전을 선택하세요. 선택한 회전이 엑셀의 ‘회전’ 항목에 들어갑니다.</p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {getExcelRotationOptions(teams.find((team) => String(team.id) === String(editTeamId))).map((rotation) => {
                                        const checked = excelRotations.includes(rotation);
                                        return (
                                            <label key={rotation} className={'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold ' + (checked ? 'border-indigo-300 bg-white text-indigo-700' : 'border-slate-200 bg-white text-slate-500')}>
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => setExcelRotations((previous) => {
                                                        const next = new Set(previous);
                                                        if (next.has(rotation)) next.delete(rotation);
                                                        else next.add(rotation);
                                                        return getExcelRotationOptions(teams.find((team) => String(team.id) === String(editTeamId))).filter((item) => next.has(item));
                                                    })}
                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                                />
                                                {rotation}
                                            </label>
                                        );
                                    })}
                                </div>
                            </section>

                            {editType === 'base' && (
                                <div>
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <label className="block text-xs font-black text-gray-600">담당 노선 배정</label>
                                        <span className="rounded-full bg-indigo-50 px-2 py-1 text-[10px] font-black text-indigo-700">{selectedTeamRoutes.length}개 선택</span>
                                    </div>
                                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
                                        {selectedTeamRoutes.length > 0 ? (
                                            <div className="flex flex-wrap gap-1.5">
                                                {selectedTeamRoutes.map((route) => (
                                                    <span key={route.id} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs font-bold text-indigo-800">
                                                        <Truck size={12} className="shrink-0 text-indigo-500" />
                                                        <span className="break-all">{route.name}</span>
                                                        <button type="button" onClick={() => setEditRouteIds((previous) => previous.filter((id) => String(id) !== String(route.id)))} className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700" aria-label={route.name + ' 선택 해제'}><X size={13} /></button>
                                                    </span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="py-1 text-xs text-slate-500">선택된 노선이 없습니다.</p>
                                        )}
                                        <button type="button" onClick={() => setIsRouteListOpen((value) => !value)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-50">
                                            <Plus size={16} /> 노선 {isRouteListOpen ? '목록 닫기' : '선택 / 추가'}
                                            <ChevronDown size={17} className={'transition-transform ' + (isRouteListOpen ? 'rotate-180' : '')} />
                                        </button>
                                    </div>
                                    {isRouteListOpen && (
                                        <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
                                            <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50 p-1">
                                                {[['all', '전체'], ['assigned', '배정됨'], ['unassigned', '미배정']].map(([value, label]) => <button key={value} type="button" onClick={() => setRouteListFilter(value)} className={'rounded-lg px-2 py-2 text-xs font-bold ' + (routeListFilter === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500')}>{label}</button>)}
                                            </div>
                                            <div className="max-h-48 overflow-y-auto p-2">
                                                <button type="button" onClick={() => setEditRouteIds([])} className="mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-600 hover:bg-slate-50">선택 모두 해제</button>
                                                {teamRoutes.filter((route) => routeListFilter === 'all' || (routeListFilter === 'assigned' ? route.assigned_emp_id != null && route.assigned_emp_id !== '' : route.assigned_emp_id == null || route.assigned_emp_id === '')).map((route) => {
                                                    const selected = editRouteIds.includes(String(route.id));
                                                    const assignedEmployee = employees.find((employee) => String(employee.id) === String(route.assigned_emp_id));
                                                    return (
                                                        <button key={route.id} type="button" onClick={() => setEditRouteIds((previous) => selected ? previous.filter((id) => String(id) !== String(route.id)) : [...previous, String(route.id)])}
                                                            className={'mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-bold ' + (selected ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-50')}>
                                                            <span className="flex min-w-0 items-center gap-2">
                                                                <span className={'flex h-5 w-5 shrink-0 items-center justify-center rounded border ' + (selected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white')}>
                                                                    {selected && <CheckCircle2 size={14} />}
                                                                </span>
                                                                <span className="truncate">{route.name}</span>
                                                            </span>
                                                            <span className={'shrink-0 text-[10px] ' + (!assignedEmployee ? 'text-emerald-600' : String(route.assigned_emp_id) === String(selectedEmployee?.id) ? 'text-indigo-600' : 'text-slate-400')}>
                                                                {!assignedEmployee ? '미배정' : String(route.assigned_emp_id) === String(selectedEmployee?.id) ? '현재 담당' : '담당: ' + assignedEmployee.name}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                                {teamRoutes.filter((route) => routeListFilter === 'all' || (routeListFilter === 'assigned' ? route.assigned_emp_id != null && route.assigned_emp_id !== '' : route.assigned_emp_id == null || route.assigned_emp_id === '')).length === 0 && (
                                                    <p className="px-3 py-5 text-center text-xs text-slate-500">조건에 맞는 노선이 없습니다.</p>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    {teamRoutes.length === 0 && <p className="mt-2 text-xs text-amber-700">선택한 팀에 등록된 노선이 없습니다.</p>}
                                    <p className="mt-2 text-[11px] leading-4 text-slate-500">같은 팀의 노선을 여러 개 선택할 수 있습니다. 다른 직원이 담당 중인 노선을 선택하면 저장할 때 확인합니다.</p>
                                </div>
                            )}

                            <div>
                                <label className="mb-2 block text-xs font-black text-gray-600">주간 근무 패턴</label>
                                <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
                                    {[1, 2, 3, 4, 5, 6].map((day) => (
                                        <button type="button" key={day} onClick={() => setWorkDays(day)} className={'h-10 flex-1 rounded-lg text-sm font-black ' + (workDays === day ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500')}>
                                            {day}일
                                        </button>
                                    ))}
                                </div>
                                <button type="button" onClick={toggleBiweeklyPattern} className={'mt-2 w-full rounded-xl border px-3 py-2.5 text-sm font-bold ' + (isBiweekly ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-500')}>
                                    {isBiweekly ? '✓ 격주 패턴 적용' : '격주 패턴 적용'}
                                </button>
                                <p className="mt-2 text-xs text-gray-500">적용 패턴: <strong>{isBiweekly ? '격주 ' : '주 '}{workDays}일</strong></p>
                                {isBiweekly && workDays === 6 && (
                                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">
                                        격주 6일은 한 주 6일 근무, 다른 주는 7일 근무 기준(휴무 0일)이 됩니다. 7일 연속 근무는 허용되지 않으므로 고정 휴무를 지정하거나 근무 패턴을 조정하세요. 자동 근무표 생성 시에도 경고가 표시됩니다.
                                    </div>
                                )}
                            </div>

                            <section className="rounded-xl border border-slate-200 bg-white p-3">
                                <label className="flex cursor-pointer items-center gap-2.5">
                                    <input
                                        type="checkbox"
                                        checked={hasFixedOffDays}
                                        onChange={(event) => setHasFixedOffDays(event.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span className="text-sm font-black text-slate-700">고정 휴무가 있어요</span>
                                </label>
                                {hasFixedOffDays && (
                                    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                                        <p className="text-xs leading-5 text-slate-500">
                                            {isBiweekly
                                                ? '격주 두 주의 쉬는 요일을 각각 선택하세요. 선택한 요일은 자동 근무표에서도 해당 주에 고정 휴무로 적용됩니다.'
                                                : '매주 쉬는 요일을 선택하세요. 선택한 요일은 자동 근무표에서도 휴무로 고정됩니다.'}
                                        </p>
                                        {isBiweekly ? (
                                            <>
                                                {[
                                                    { key: 'shortWeek', title: workDays + '일 근무 주', days: fixedOffWeekdaysShortWeek, setter: setFixedOffWeekdaysShortWeek },
                                                    { key: 'longWeek', title: (workDays + 1) + '일 근무 주', days: fixedOffWeekdaysLongWeek, setter: setFixedOffWeekdaysLongWeek }
                                                ].map((week) => (
                                                    <div key={week.key} className="rounded-lg border border-slate-200 bg-white p-2.5">
                                                        <div className="mb-2 flex items-center justify-between gap-2">
                                                            <span className="text-xs font-black text-slate-700">{week.title}</span>
                                                            <span className="text-[10px] font-bold text-indigo-600">{week.days.length ? WEEKDAYS.filter((_, dayIndex) => week.days.includes(dayIndex)).join(' · ') + ' 휴무' : '고정 요일 없음'}</span>
                                                        </div>
                                                        <div className="grid grid-cols-7 gap-1">
                                                            {WEEKDAYS.map((day, weekdayIndex) => {
                                                                const isSelected = week.days.includes(weekdayIndex);
                                                                return (
                                                                    <button
                                                                        key={day}
                                                                        type="button"
                                                                        aria-pressed={isSelected}
                                                                        onClick={() => {
                                                                            if (isSelected) {
                                                                                week.setter((previous) => previous.filter((value) => value !== weekdayIndex));
                                                                                return;
                                                                            }

                                                                            const weekWorkDays = week.key === 'shortWeek' ? workDays : workDays + 1;
                                                                            const maxFixedOffDays = Math.max(0, 7 - weekWorkDays);
                                                                            if (week.days.length >= maxFixedOffDays) {
                                                                                window.alert(
                                                                                    maxFixedOffDays === 0
                                                                                        ? week.title + '는 7일 근무 주라 휴무가 0일입니다. 고정 휴무를 선택할 수 없습니다.'
                                                                                        : week.title + '는 고정 휴무를 최대 ' + maxFixedOffDays + '일까지만 선택할 수 있습니다.'
                                                                                );
                                                                                return;
                                                                            }

                                                                            week.setter((previous) => [...previous, weekdayIndex].sort((a, b) => a - b));
                                                                        }}
                                                                        className={'min-w-0 rounded-lg border px-1 py-2.5 text-sm font-black transition-colors ' + (
                                                                            isSelected
                                                                                ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                                                                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300'
                                                                        )}
                                                                    >
                                                                        {day}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ))}
                                            </>
                                        ) : (
                                            <>
                                                <div className="grid grid-cols-7 gap-1">
                                                    {WEEKDAYS.map((day, weekdayIndex) => {
                                                        const isSelected = fixedOffWeekdays.includes(weekdayIndex);
                                                        return (
                                                            <button
                                                                key={day}
                                                                type="button"
                                                                aria-pressed={isSelected}
                                                                onClick={() => {
                                                                    if (isSelected) {
                                                                        setFixedOffWeekdays((previous) => previous.filter((value) => value !== weekdayIndex));
                                                                        return;
                                                                    }

                                                                    const maxFixedOffDays = Math.max(0, 7 - workDays);
                                                                    if (fixedOffWeekdays.length >= maxFixedOffDays) {
                                                                        window.alert('주 ' + workDays + '일 근무 패턴에서는 고정 휴무를 최대 ' + maxFixedOffDays + '일까지만 선택할 수 있습니다.');
                                                                        return;
                                                                    }

                                                                    setFixedOffWeekdays((previous) => [...previous, weekdayIndex].sort((a, b) => a - b));
                                                                }}
                                                                className={'min-w-0 rounded-lg border px-1 py-2.5 text-sm font-black transition-colors ' + (
                                                                    isSelected
                                                                        ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                                                                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300'
                                                                )}
                                                            >
                                                                {day}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                <p className="text-xs font-bold text-indigo-700">
                                                    {fixedOffWeekdays.length > 0
                                                        ? WEEKDAYS.filter((_, dayIndex) => fixedOffWeekdays.includes(dayIndex)).join(' · ') + '요일 고정 휴무'
                                                        : '쉬는 요일을 선택해주세요.'}
                                                </p>
                                            </>
                                        )}
                                    </div>
                                )}
                            </section>

                            <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 font-black text-white hover:bg-indigo-700">
                                <CheckCircle2 size={19} /> {editingNewEmployee ? '직원 등록' : '변경 사항 저장'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
