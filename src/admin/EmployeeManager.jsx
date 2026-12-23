// src/admin/EmployeeManager.jsx
import React, { useEffect, useMemo, useState } from 'react';
import { showToast } from '../utils/toast';
import { triggerHaptic } from '../utils/haptics';
import { fetchMyVendorInfo } from '../services/teamService';
import { Users, Truck, ArrowLeft, UserPlus, X, Copy, CheckCircle2, Plus, Search, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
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
    // 테이블 컬럼 정렬 상태 (기본: 팀별 그룹 내 고정(노선순) -> 백업(이름순) -> 예비(맨밑))
    const [sortField, setSortField] = useState('default');
    const [sortDir, setSortDir] = useState('asc');
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
    const [selectedEmployee, setSelectedEmployee] = useState(null);
    const [workDays, setWorkDays] = useState(5);
    const [isBiweekly, setIsBiweekly] = useState(false);
    const [hasFixedOffDays, setHasFixedOffDays] = useState(false);
    const [fixedOffWeekdays, setFixedOffWeekdays] = useState([]);
    const [fixedOffWeekdaysShortWeek, setFixedOffWeekdaysShortWeek] = useState([]);
    const [fixedOffWeekdaysLongWeek, setFixedOffWeekdaysLongWeek] = useState([]);
    // 선호 휴무 요일 (자동 근무표 생성 시 배정 확률 가중치용)
    const [hasPreferredOffDays, setHasPreferredOffDays] = useState(false);
    const [preferredOffWeekdays, setPreferredOffWeekdays] = useState([]);
    const [editType, setEditType] = useState('base');
    const [editTeamId, setEditTeamId] = useState(teams[0]?.id || '');
    const [hasSupportTeams, setHasSupportTeams] = useState(false);
    const [isSupportCampModalOpen, setIsSupportCampModalOpen] = useState(false);
    const [editSupportTeamIds, setEditSupportTeamIds] = useState([]);
    const [editIncludeSupportInAutoSchedule, setEditIncludeSupportInAutoSchedule] = useState(false);
    const [editRouteIds, setEditRouteIds] = useState([]);
    const [isRouteListOpen, setIsRouteListOpen] = useState(false);
    const [routeListFilter, setRouteListFilter] = useState('all');
    const [routeSearch, setRouteSearch] = useState('');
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

        // 팀 내부 기본 정렬: 고정(담당 노선순, 미배정은 고정 맨뒤) -> 백업(이름순) -> 예비(맨밑, 이름순)
        const compareWithinTeamDefault = (a, b) => {
            const typeCmp = (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
            if (typeCmp !== 0) return typeCmp;
            if (a.type === 'base') {
                const aHasRoute = a.assignedRoutes.length > 0;
                const bHasRoute = b.assignedRoutes.length > 0;
                if (aHasRoute !== bHasRoute) return aHasRoute ? -1 : 1;
                if (aHasRoute && bHasRoute) {
                    const aRoute = a.assignedRoutes.map((r) => r.name).sort((x, y) => x.localeCompare(y, 'ko', { numeric: true }))[0] || '';
                    const bRoute = b.assignedRoutes.map((r) => r.name).sort((x, y) => x.localeCompare(y, 'ko', { numeric: true }))[0] || '';
                    const routeCmp = aRoute.localeCompare(bRoute, 'ko', { numeric: true });
                    if (routeCmp !== 0) return routeCmp;
                }
            }
            return String(a.employee.name || '').localeCompare(String(b.employee.name || ''), 'ko', { numeric: true });
        };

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
                        (assignmentFilter === 'standby' && type === 'standby'));
            })
            .sort((a, b) => {
                if (sortField === 'default') {
                    const aUnassignedTeam = a.teamName === '미배정' ? 1 : 0;
                    const bUnassignedTeam = b.teamName === '미배정' ? 1 : 0;
                    if (aUnassignedTeam !== bUnassignedTeam) return aUnassignedTeam - bUnassignedTeam;
                    const teamCmp = String(a.teamName || '').localeCompare(String(b.teamName || ''), 'ko', { numeric: true });
                    if (teamCmp !== 0) return teamCmp;
                    return compareWithinTeamDefault(a, b);
                }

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
                const teamCmp = String(a.teamName || '').localeCompare(String(b.teamName || ''), 'ko', { numeric: true });
                if (teamCmp !== 0) return teamCmp;
                return compareWithinTeamDefault(a, b);
            });
    }, [employeeRows, search, employeeTypeFilter, teamFilter, shiftFilter, assignmentFilter, sortField, sortDir]);

    // 팀·지역별 그룹 구분선 표시 여부 및 팀별 요약 통계
    const showTeamDividers = sortField === 'default' || sortField === 'team';
    const teamGroupCounts = useMemo(() => {
        const map = new Map();
        filteredEmployeeRows.forEach((row) => {
            const key = row.teamName || '미배정';
            const prev = map.get(key) || { total: 0, base: 0, sub: 0, standby: 0 };
            prev.total += 1;
            if (row.type === 'base') prev.base += 1;
            else if (row.type === 'sub') prev.sub += 1;
            else prev.standby += 1;
            map.set(key, prev);
        });
        return map;
    }, [filteredEmployeeRows]);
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
        const savedPreferredOffWeekdays = normalizeWeekdays(safeEmployee.preferredOffWeekdays);
        setPreferredOffWeekdays(savedPreferredOffWeekdays);
        setHasPreferredOffDays(savedPreferredOffWeekdays.length > 0);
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
        setIsSupportCampModalOpen(false);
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
        setRouteSearch('');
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
        setHasPreferredOffDays(false);
        setPreferredOffWeekdays([]);
        setEditSupportTeamIds([]);
        setHasSupportTeams(false);
        setIsSupportCampModalOpen(false);
        setEditIncludeSupportInAutoSchedule(false);
        setEditType(defaultType);
        setEditTeamId(teams[0]?.id || '');
        setExcelRotations([]);
        setEditRouteIds([]);
        setIsRouteListOpen(false);
        setRouteListFilter('all');
        setRouteSearch('');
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
            preferredOffWeekdays: hasPreferredOffDays ? [...preferredOffWeekdays].sort((a, b) => a - b) : [],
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
                            <option value="all">전체 상태</option><option value="unassigned">배정 필요</option><option value="assigned">배정 완료</option><option value="backup">백업</option><option value="standby">예비 인원</option>
                        </select>
                        <div className="ml-auto flex items-center gap-2">
                            {sortField !== 'default' && (
                                <button
                                    type="button"
                                    onClick={() => { setSortField('default'); setSortDir('asc'); }}
                                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:border-[#1b4994] hover:text-[#1b4994]"
                                >
                                    기본 정렬(노선순)
                                </button>
                            )}
                            <span className="text-xs font-bold text-slate-500">검색 결과 {filteredEmployeeRows.length}명</span>
                        </div>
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
                                    {filteredEmployeeRows.map((row, rowIndex) => {
                                        const { employee, type, assignedRoutes, supportTeamNames, teamName, isInactive } = row;
                                        const prevRow = rowIndex > 0 ? filteredEmployeeRows[rowIndex - 1] : null;
                                        const isNewTeamGroup = showTeamDividers && (!prevRow || prevRow.teamName !== teamName);
                                        const isNewRoleBoundary = showTeamDividers && !isNewTeamGroup && prevRow && prevRow.type !== type;
                                        const groupStat = teamGroupCounts.get(teamName || '미배정');
                                        const isUnassignedBase = type === 'base' && assignedRoutes.length === 0;
                                        const routeNames = assignedRoutes.length > 0 ? assignedRoutes.map((route) => route.name).join(', ') : '미배정';
                                        return (
                                            <React.Fragment key={employee.id}>
                                                {isNewTeamGroup && (
                                                    <tr className={`${rowIndex > 0 ? 'border-t-2 border-slate-300' : ''} bg-slate-100/80`}>
                                                        <td colSpan={6} className="px-3 py-2 xl:px-4">
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#0d2a5c]">
                                                                    <span className="h-2 w-2 rounded-full bg-[#1b4994]" />
                                                                    {teamName}
                                                                </span>
                                                                {groupStat && (
                                                                    <span className="text-[11px] font-bold text-slate-500">
                                                                        총 {groupStat.total}명 (고정 {groupStat.base} · 백업 {groupStat.sub}{groupStat.standby > 0 ? ` · 예비 ${groupStat.standby}` : ''})
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                                <tr
                                                    onClick={() => handleOpenModal(employee)}
                                                    className={`cursor-pointer transition-colors hover:bg-blue-50/40 ${
                                                        isNewRoleBoundary ? 'border-t-2 border-slate-200' : ''
                                                    } ${isUnassignedBase && !isInactive ? 'bg-rose-50/20' : 'bg-white'}`}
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
                                                        <span className="text-slate-400">—</span>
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
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                )}

                {/* 모바일(md 미만): 컴팩트 카드 목록 (팀별 구분 헤더 포함) */}
                <div className="flex flex-col gap-2.5 md:hidden">
                    {filteredEmployeeRows.map((row, rowIndex) => {
                        const { employee, type, assignedRoutes, teamName, isInactive } = row;
                        const prevRow = rowIndex > 0 ? filteredEmployeeRows[rowIndex - 1] : null;
                        const isNewTeamGroup = showTeamDividers && (!prevRow || prevRow.teamName !== teamName);
                        const groupStat = teamGroupCounts.get(teamName || '미배정');
                        const isUnassignedBase = type === 'base' && assignedRoutes.length === 0;
                        const routeNames = assignedRoutes.length > 0 ? assignedRoutes.map((route) => route.name).join(', ') : '미배정';
                        return (
                            <React.Fragment key={employee.id}>
                                {isNewTeamGroup && (
                                    <div className={`${rowIndex > 0 ? 'mt-2 pt-2 border-t-2 border-slate-200' : ''} flex items-center justify-between gap-2 rounded-lg bg-slate-100/90 px-3 py-1.5`}>
                                        <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#0d2a5c]">
                                            <span className="h-2 w-2 rounded-full bg-[#1b4994]" />
                                            {teamName}
                                        </span>
                                        {groupStat && (
                                            <span className="text-[10px] font-bold text-slate-500">
                                                고정 {groupStat.base} · 백업 {groupStat.sub}{groupStat.standby > 0 ? ` · 예비 ${groupStat.standby}` : ''}
                                            </span>
                                        )}
                                    </div>
                                )}
                                <button type="button" onClick={() => handleOpenModal(employee)}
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
                                            {type === 'base' ? <><Truck size={12} className="mr-1 inline" />노선: {routeNames}</> : type === 'standby' ? '비상 투입 대기' : '백업'}
                                        </span>
                                    </span>
                                </span>
                                <span className="flex shrink-0 flex-col items-end gap-1">
                                    <span className={'rounded-lg px-2 py-1 text-[10px] font-black ' + (isInactive ? 'bg-slate-100 text-slate-500' : isUnassignedBase ? 'bg-rose-50 text-rose-700' : type === 'sub' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{isInactive ? (employee.accountMember && employee.organizationMember === false ? '팀 탈퇴' : '비활성') : isUnassignedBase ? '배정 필요' : type === 'sub' ? '백업' : '배정 완료'}</span>
                                    <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">{employee.pattern || employee.work_pattern || DEFAULT_PATTERN}</span>
                                </span>
                                </button>
                            </React.Fragment>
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
                <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 p-3 pt-4 sm:p-4 sm:pt-10 lg:pt-14">
                    <div className="flex max-h-[calc(100dvh-32px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl lg:max-h-[calc(100dvh-72px)] lg:max-w-4xl">
                        {/* 모달 헤더 */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-6">
                            <h2 className="flex items-center gap-2 text-base font-black text-slate-900 sm:text-lg">
                                {editingNewEmployee ? <Plus size={18} className="text-[#1b4994]" /> : <Users size={18} className="text-[#1b4994]" />}
                                {editingNewEmployee ? '새 직원 추가' : selectedEmployee.name + ' 설정'}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setSelectedEmployee(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="직원 설정 닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEmployee} className="flex min-h-0 flex-1 flex-col">
                            {/* 본문: 모바일 세로 압축형 / PC 좌우 2단 무스크롤 한눈에 보기 */}
                            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                                <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-0">
                                    {/* 좌측 영역: 기본 정보 · 소속 팀 · 회전 · 겸직 · 담당 노선 */}
                                    <div className="min-w-0 space-y-3.5 lg:col-span-6 lg:pr-6">
                                        {/* 반응형 입력 그리드: 모바일(1행: 이름·아이디·차량 / 2행: 소속팀·구분), PC(1행: 이름·아이디 / 2행: 차량·구분 / 3행: 소속팀) */}
                                        <div className="grid grid-cols-12 gap-2.5 sm:gap-3">
                                            <div className="order-1 col-span-4 min-w-0 lg:col-span-6">
                                                <label className="mb-1 block text-xs font-bold text-slate-700">이름</label>
                                                <input
                                                    name="name"
                                                    required
                                                    maxLength={12}
                                                    defaultValue={selectedEmployee.name || ''}
                                                    placeholder="홍길동"
                                                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                                                />
                                            </div>
                                            <div className="order-2 col-span-4 min-w-0 lg:col-span-6">
                                                <label className="mb-1 block text-xs font-bold text-slate-700">아이디 (선택)</label>
                                                <input
                                                    name="accountUsername"
                                                    defaultValue={selectedEmployee.accountUsername || ''}
                                                    placeholder="예: hks9058"
                                                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                                                />
                                            </div>
                                            <div className="order-3 col-span-4 min-w-0 lg:col-span-6">
                                                <label className="mb-1 block text-xs font-bold text-slate-700">차량번호</label>
                                                <input
                                                    name="vehicle_number"
                                                    defaultValue={selectedEmployee.vehicle_number || selectedEmployee.vehicleNumber || ''}
                                                    placeholder="예: 12가 3456"
                                                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                                                />
                                            </div>
                                            <div className="order-5 col-span-4 min-w-0 lg:order-4 lg:col-span-6">
                                                <label className="mb-1 block text-xs font-bold text-slate-700">구분</label>
                                                <select
                                                    name="type"
                                                    value={editType}
                                                    onChange={(event) => setEditType(event.target.value)}
                                                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                                                >
                                                    <option value="base">고정</option>
                                                    <option value="sub">백업</option>
                                                    <option value="standby">예비</option>
                                                </select>
                                            </div>
                                            <div className="order-4 col-span-8 min-w-0 lg:order-5 lg:col-span-12">
                                                <div className="mb-1 flex items-center justify-between gap-2">
                                                    <label className="block text-xs font-bold text-slate-700">소속 팀</label>
                                                    {editTeamId !== '' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditTeamId('');
                                                                setEditRouteIds([]);
                                                                setIsRouteListOpen(false);
                                                                setRouteListFilter('all');
                                                            }}
                                                            className="shrink-0 rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-600 hover:bg-rose-100"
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
                                                    buttonClassName="rounded-xl border-slate-200 bg-slate-50/70 focus:border-indigo-500"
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
                                        </div>

                                        {/* 엑셀 업로드 회전 + 타 캠프 겸직·지원 나란히 배치 (50:50 균등 폭, 줄바꿈·오버플로우 방지) */}
                                        <div className="grid grid-cols-12 items-stretch gap-2.5">
                                            <section className={`${teams.filter((team) => String(team.id) !== String(editTeamId)).length > 0 ? 'col-span-6' : 'col-span-12'} min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 sm:p-3`}>
                                                <div className="flex items-center justify-between gap-1">
                                                    <h3 className="truncate text-[11px] font-black text-slate-800 sm:text-xs">엑셀 업로드 회전</h3>
                                                    <span className="shrink-0 text-[10px] font-bold text-slate-400">
                                                        {getTeamShift(teams.find((team) => String(team.id) === String(editTeamId)))}
                                                    </span>
                                                </div>
                                                <div className="mt-2 flex flex-wrap gap-1">
                                                    {getExcelRotationOptions(teams.find((team) => String(team.id) === String(editTeamId))).map((rotation) => {
                                                        const checked = excelRotations.includes(rotation);
                                                        return (
                                                            <label
                                                                key={rotation}
                                                                className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                                                    checked
                                                                        ? 'border-indigo-400 bg-indigo-50/80 text-indigo-700'
                                                                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                                                                }`}
                                                            >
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

                                            {teams.filter((team) => String(team.id) !== String(editTeamId)).length > 0 && (
                                                <section className="col-span-6 flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 sm:p-3">
                                                    <div className="flex items-center justify-between gap-1.5">
                                                        <span className="truncate text-[11px] font-black text-slate-800 sm:text-xs">타 캠프 겸직</span>
                                                        <button
                                                            type="button"
                                                            role="switch"
                                                            aria-checked={hasSupportTeams}
                                                            aria-label="타 캠프 겸직 · 지원 설정"
                                                            onClick={() => {
                                                                const next = !hasSupportTeams;
                                                                setHasSupportTeams(next);
                                                                if (next) {
                                                                    setIsSupportCampModalOpen(true);
                                                                } else {
                                                                    setIsSupportCampModalOpen(false);
                                                                    setEditSupportTeamIds([]);
                                                                    setEditIncludeSupportInAutoSchedule(false);
                                                                }
                                                            }}
                                                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                                                                hasSupportTeams ? 'bg-indigo-600' : 'bg-slate-300'
                                                            }`}
                                                        >
                                                            <span
                                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                                                    hasSupportTeams ? 'translate-x-4' : 'translate-x-0.5'
                                                                }`}
                                                            />
                                                        </button>
                                                    </div>
                                                    {hasSupportTeams ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsSupportCampModalOpen(true)}
                                                            className="mt-2 flex h-7 w-full items-center justify-between gap-1 rounded-lg border border-indigo-200 bg-white px-2 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
                                                        >
                                                            <span className="truncate">
                                                                {editSupportTeamIds.length > 0 ? `${editSupportTeamIds.length}개 캠프 선택됨` : '겸직 캠프 선택'}
                                                            </span>
                                                            <span className="shrink-0 text-[10px] font-black">변경</span>
                                                        </button>
                                                    ) : (
                                                        <p className="mt-2 flex h-7 items-center truncate text-[11px] font-semibold text-slate-500">
                                                            꺼짐 (켜면 캠프 선택)
                                                        </p>
                                                    )}
                                                </section>
                                            )}
                                        </div>

                                        {/* 고정 직군 담당 노선 배정 (선택 목록은 본 화면을 밀지 않도록 별도 팝업으로 표시) */}
                                        {editType === 'base' && (
                                            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5">
                                                        <label className="block text-xs font-black text-slate-800">담당 노선</label>
                                                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-black text-indigo-700">{selectedTeamRoutes.length}개</span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setRouteSearch(''); setIsRouteListOpen(true); }}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                                                    >
                                                        <Plus size={13} /> 노선 선택 · 추가
                                                    </button>
                                                </div>
                                                {selectedTeamRoutes.length > 0 ? (
                                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                                        {selectedTeamRoutes.map((route) => (
                                                            <span key={route.id} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs font-bold text-indigo-800">
                                                                <Truck size={12} className="shrink-0 text-indigo-500" />
                                                                <span className="break-all">{route.name}</span>
                                                                <button type="button" onClick={() => setEditRouteIds((previous) => previous.filter((id) => String(id) !== String(route.id)))} className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700" aria-label={route.name + ' 선택 해제'}><X size={13} /></button>
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="mt-1.5 text-xs text-slate-500">
                                                        {teamRoutes.length === 0 ? '선택한 팀에 등록된 노선이 없습니다.' : '선택된 노선이 없습니다.'}
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* 우측 영역: 주간 근무 패턴 + 고정 휴무 설정 */}
                                    <div className="min-w-0 space-y-4 lg:col-span-6 lg:border-l lg:border-slate-100 lg:pl-6">
                                        {/* 주간 근무 패턴 + 격주 토글 스위치 */}
                                        <div className="rounded-xl border border-slate-200 bg-white p-3.5 lg:border-0 lg:p-0">
                                            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                                    <label className="text-xs font-black text-slate-800 sm:text-sm">주간 근무 패턴</label>
                                                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">
                                                        {isBiweekly ? '격주 ' : '주 '}{workDays}일
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={isBiweekly}
                                                    onClick={toggleBiweeklyPattern}
                                                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-bold text-slate-600"
                                                >
                                                    <span>격주 패턴</span>
                                                    <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${isBiweekly ? 'bg-indigo-600' : 'bg-slate-300'}`}>
                                                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isBiweekly ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                                    </span>
                                                </button>
                                            </div>

                                            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                                                {[1, 2, 3, 4, 5, 6].map((day) => (
                                                    <button
                                                        type="button"
                                                        key={day}
                                                        onClick={() => setWorkDays(day)}
                                                        className={`h-10 flex-1 rounded-lg text-sm font-black transition ${
                                                            workDays === day
                                                                ? 'bg-indigo-600 text-white shadow-sm lg:bg-white lg:text-indigo-700'
                                                                : 'text-slate-600 hover:text-slate-900'
                                                        }`}
                                                    >
                                                        {day}일
                                                    </button>
                                                ))}
                                            </div>
                                            <p className="mt-2 text-xs text-slate-500">
                                                적용 패턴: <strong className="text-slate-800">{isBiweekly ? '격주 ' : '주 '}{workDays}일</strong>
                                            </p>
                                            {isBiweekly && workDays === 6 && (
                                                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                                                    격주 6일은 한 주 6일 근무, 다른 주는 7일 근무 기준(휴무 0일)이 됩니다. 7일 연속 근무는 허용되지 않으므로 고정 휴무를 지정하거나 패턴을 조정하세요.
                                                </div>
                                            )}

                                            {/* 휴무 설정 섹션: 고정 휴무 + 선호 휴무 */}
                                            <div className="mt-4 space-y-3 border-t border-slate-100 pt-3.5 lg:mt-4 lg:rounded-xl lg:border lg:border-slate-200 lg:p-4">
                                                <p className="text-xs font-black text-slate-500">휴무 설정</p>

                                                {/* 1) 고정 휴무 */}
                                                <div>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-sm font-black text-slate-800">고정 휴무</span>
                                                        <button
                                                            type="button"
                                                            role="switch"
                                                            aria-checked={hasFixedOffDays}
                                                            aria-label="고정 휴무 사용"
                                                            onClick={() => setHasFixedOffDays((prev) => !prev)}
                                                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                                                                hasFixedOffDays ? 'bg-indigo-600' : 'bg-slate-300'
                                                            }`}
                                                        >
                                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${hasFixedOffDays ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                                        </button>
                                                    </div>

                                                    {hasFixedOffDays && (
                                                    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                                                        <p className="text-xs leading-5 text-slate-500">
                                                            {isBiweekly
                                                                ? '격주 두 주의 쉬는 요일을 각각 선택하세요. 자동 근무표에서도 해당 주에 고정 휴무로 적용됩니다.'
                                                                : '매주 쉬는 요일을 선택하세요. 선택한 요일은 자동 근무표에서도 휴무로 고정됩니다.'}
                                                        </p>
                                                        {isBiweekly ? (
                                                            <>
                                                                {[
                                                                    { key: 'shortWeek', title: workDays + '일 근무 주', days: fixedOffWeekdaysShortWeek, setter: setFixedOffWeekdaysShortWeek },
                                                                    { key: 'longWeek', title: (workDays + 1) + '일 근무 주', days: fixedOffWeekdaysLongWeek, setter: setFixedOffWeekdaysLongWeek }
                                                                ].map((week) => (
                                                                    <div key={week.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
                                                                        <div className="mb-2 flex items-center justify-between gap-2">
                                                                            <span className="text-xs font-black text-slate-700">{week.title}</span>
                                                                            <span className="text-[10px] font-bold text-indigo-600">
                                                                                {week.days.length ? WEEKDAYS.filter((_, dayIndex) => week.days.includes(dayIndex)).join(' · ') + ' 휴무' : '고정 요일 없음'}
                                                                            </span>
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
                                                                                        className={'min-w-0 rounded-lg border px-1 py-2 text-sm font-black transition-colors ' + (
                                                                                            isSelected
                                                                                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                                                                                                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'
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
                                                                <div className="grid grid-cols-7 gap-1.5">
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
                                                                                className={'min-w-0 rounded-xl border px-1 py-2.5 text-sm font-black transition-colors ' + (
                                                                                    isSelected
                                                                                        ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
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
                                                </div>

                                                {/* 2) 선호 휴무 (자동 근무표 생성 시 배정 확률 가중치) */}
                                                <div className="border-t border-slate-100 pt-3">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-sm font-black text-slate-800">선호 휴무</span>
                                                        <button
                                                            type="button"
                                                            role="switch"
                                                            aria-checked={hasPreferredOffDays}
                                                            aria-label="선호 휴무 사용"
                                                            onClick={() => {
                                                                setHasPreferredOffDays((prev) => {
                                                                    if (prev) setPreferredOffWeekdays([]);
                                                                    return !prev;
                                                                });
                                                            }}
                                                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                                                                hasPreferredOffDays ? 'bg-sky-600' : 'bg-slate-300'
                                                            }`}
                                                        >
                                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${hasPreferredOffDays ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                                        </button>
                                                    </div>
                                                    {hasPreferredOffDays && (
                                                        <div className="mt-2.5 space-y-2.5 border-t border-slate-100 pt-2.5">
                                                            <p className="text-xs leading-5 text-slate-500">
                                                                자동 근무표 생성 시 선택한 요일에 휴무가 배정될 확률을 높여줍니다. (단독 선호 시 우선, 중복 시 균등 확률)
                                                            </p>
                                                            <div className="grid grid-cols-7 gap-1.5">
                                                                {WEEKDAYS.map((day, weekdayIndex) => {
                                                                    const isSelected = preferredOffWeekdays.includes(weekdayIndex);
                                                                    return (
                                                                        <button
                                                                            key={`pref-${day}`}
                                                                            type="button"
                                                                            aria-pressed={isSelected}
                                                                            onClick={() => {
                                                                                setPreferredOffWeekdays((prev) => (
                                                                                    isSelected
                                                                                        ? prev.filter((v) => v !== weekdayIndex)
                                                                                        : [...prev, weekdayIndex].sort((a, b) => a - b)
                                                                                ));
                                                                            }}
                                                                            className={'min-w-0 rounded-xl border px-1 py-2 text-sm font-black transition-colors ' + (
                                                                                isSelected
                                                                                    ? 'border-sky-600 bg-sky-600 text-white shadow-sm'
                                                                                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300'
                                                                            )}
                                                                        >
                                                                            {day}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                            <p className="text-xs font-bold text-sky-700">
                                                                {preferredOffWeekdays.length > 0
                                                                    ? WEEKDAYS.filter((_, dayIndex) => preferredOffWeekdays.includes(dayIndex)).join(' · ') + '요일 선호'
                                                                    : '선호하는 휴무 요일을 선택해주세요.'}
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 하단 고정 푸터: 취소 + 저장 */}
                            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-6">
                                <button
                                    type="button"
                                    onClick={() => setSelectedEmployee(null)}
                                    className="flex-1 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50 lg:flex-none"
                                >
                                    취소
                                </button>
                                <button
                                    type="submit"
                                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-black text-white shadow-sm hover:bg-indigo-700 lg:flex-none"
                                >
                                    <CheckCircle2 size={16} /> {editingNewEmployee ? '직원 등록' : '저장'}
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* 타 캠프 겸직 · 지원 선택 전용 팝업 (본 설정 모달 레이아웃을 전혀 밀지 않음) */}
                    {isSupportCampModalOpen && (
                        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3">
                            <div className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <Users size={16} className="text-[#1b4994]" />
                                        <h3 className="text-sm font-black text-slate-900">타 캠프 겸직 · 지원 선택</h3>
                                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">{editSupportTeamIds.length}개 선택</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsSupportCampModalOpen(false);
                                            if (editSupportTeamIds.length === 0) setHasSupportTeams(false);
                                        }}
                                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                        aria-label="겸직 선택 닫기"
                                    >
                                        <X size={18} />
                                    </button>
                                </div>

                                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                                    <p className="text-xs leading-5 text-slate-500">
                                        청주·천안 등 추가 지원하는 캠프를 체크하세요. 타 캠프 출근일과 주간 총 근무일수가 자동 연동됩니다.
                                    </p>

                                    <div className="space-y-1.5">
                                        {teams
                                            .filter((team) => String(team.id) !== String(editTeamId))
                                            .map((team) => {
                                                const teamIdStr = String(team.id);
                                                const checked = editSupportTeamIds.includes(teamIdStr);
                                                return (
                                                    <label
                                                        key={team.id}
                                                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                                                            checked
                                                                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                                        }`}
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2">
                                                            <input
                                                                type="checkbox"
                                                                checked={checked}
                                                                onChange={() => setEditSupportTeamIds((prev) =>
                                                                    checked
                                                                        ? prev.filter((id) => id !== teamIdStr)
                                                                        : [...prev, teamIdStr]
                                                                )}
                                                                className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                                                            />
                                                            <span className="truncate">{getTeamLabel(team)}</span>
                                                        </span>
                                                        {checked && (
                                                            <span className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-black text-white">선택됨</span>
                                                        )}
                                                    </label>
                                                );
                                            })}
                                    </div>

                                    {editSupportTeamIds.length > 0 && (
                                        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2.5 text-xs font-bold text-slate-800">
                                            <input
                                                type="checkbox"
                                                checked={editIncludeSupportInAutoSchedule}
                                                onChange={(e) => setEditIncludeSupportInAutoSchedule(e.target.checked)}
                                                className="h-4 w-4 shrink-0 rounded border-slate-300 text-[#1b4994]"
                                            />
                                            <span>겸직 팀 자동 근무표 생성 시 백업 후보에 자동 포함</span>
                                        </label>
                                    )}
                                </div>

                                <div className="border-t border-slate-100 bg-slate-50/70 p-3">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsSupportCampModalOpen(false);
                                            if (editSupportTeamIds.length === 0) setHasSupportTeams(false);
                                        }}
                                        className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-black text-white hover:bg-indigo-700"
                                    >
                                        선택 완료 ({editSupportTeamIds.length}개)
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* 노선 선택 · 추가 전용 팝업 (본 설정 모달 레이아웃을 전혀 밀지 않음) */}
                    {isRouteListOpen && editType === 'base' && (
                        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3">
                            <div className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <Truck size={16} className="text-[#1b4994]" />
                                        <h3 className="text-sm font-black text-slate-900">담당 노선 선택 · 추가</h3>
                                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">{selectedTeamRoutes.length}개 선택</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsRouteListOpen(false)}
                                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                        aria-label="노선 선택 닫기"
                                    >
                                        <X size={18} />
                                    </button>
                                </div>

                                <div className="border-b border-slate-100 p-3 space-y-2">
                                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#1b4994] focus-within:bg-white">
                                        <Search size={14} className="shrink-0 text-slate-400" />
                                        <input
                                            type="text"
                                            value={routeSearch}
                                            onChange={(e) => setRouteSearch(e.target.value)}
                                            placeholder="노선명 검색"
                                            autoFocus
                                            className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400 sm:text-sm"
                                        />
                                    </div>
                                    <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1">
                                        {[['all', '전체'], ['assigned', '배정됨'], ['unassigned', '미배정']].map(([value, label]) => (
                                            <button
                                                key={value}
                                                type="button"
                                                onClick={() => setRouteListFilter(value)}
                                                className={'rounded-lg px-2 py-1.5 text-xs font-bold ' + (routeListFilter === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500')}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                                    {editRouteIds.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setEditRouteIds([])}
                                            className="mb-1.5 flex w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
                                        >
                                            선택 모두 해제
                                        </button>
                                    )}
                                    {teamRoutes.filter((route) => {
                                        const matchesTab = routeListFilter === 'all' || (routeListFilter === 'assigned' ? route.assigned_emp_id != null && route.assigned_emp_id !== '' : route.assigned_emp_id == null || route.assigned_emp_id === '');
                                        const kw = routeSearch.trim().toLowerCase();
                                        const matchesKw = !kw || String(route.name || '').toLowerCase().includes(kw);
                                        return matchesTab && matchesKw;
                                    }).map((route) => {
                                        const selected = editRouteIds.includes(String(route.id));
                                        const assignedEmployee = employees.find((employee) => String(employee.id) === String(route.assigned_emp_id));
                                        return (
                                            <button
                                                key={route.id}
                                                type="button"
                                                onClick={() => setEditRouteIds((previous) => selected ? previous.filter((id) => String(id) !== String(route.id)) : [...previous, String(route.id)])}
                                                className={'mb-1 flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ' + (selected ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-transparent text-slate-700 hover:bg-slate-50')}
                                            >
                                                <span className="flex min-w-0 items-center gap-2">
                                                    <span className={'flex h-4 w-4 shrink-0 items-center justify-center rounded border ' + (selected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white')}>
                                                        {selected && <CheckCircle2 size={12} />}
                                                    </span>
                                                    <span className="truncate">{route.name}</span>
                                                </span>
                                                <span className={'shrink-0 text-[10px] ' + (!assignedEmployee ? 'text-emerald-600' : String(route.assigned_emp_id) === String(selectedEmployee?.id) ? 'text-indigo-600' : 'text-slate-400')}>
                                                    {!assignedEmployee ? '미배정' : String(route.assigned_emp_id) === String(selectedEmployee?.id) ? '현재 담당' : '담당: ' + assignedEmployee.name}
                                                </span>
                                            </button>
                                        );
                                    })}
                                    {teamRoutes.filter((route) => {
                                        const matchesTab = routeListFilter === 'all' || (routeListFilter === 'assigned' ? route.assigned_emp_id != null && route.assigned_emp_id !== '' : route.assigned_emp_id == null || route.assigned_emp_id === '');
                                        const kw = routeSearch.trim().toLowerCase();
                                        const matchesKw = !kw || String(route.name || '').toLowerCase().includes(kw);
                                        return matchesTab && matchesKw;
                                    }).length === 0 && (
                                        <p className="px-3 py-6 text-center text-xs text-slate-500">조건에 맞는 노선이 없습니다.</p>
                                    )}
                                </div>

                                <div className="border-t border-slate-100 bg-slate-50/70 p-3">
                                    <button
                                        type="button"
                                        onClick={() => setIsRouteListOpen(false)}
                                        className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-black text-white hover:bg-indigo-700"
                                    >
                                        선택 완료 ({selectedTeamRoutes.length}개)
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
