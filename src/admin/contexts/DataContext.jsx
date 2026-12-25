// src/admin/contexts/DataContext.jsx
import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState
} from 'react';
import { useAuth } from '../../contexts/AuthContext';
import {
    fetchMyOrganizationAdminState,
    fetchMyOrganizationMembers,
    fetchMyVendorInfo,
    saveMyOrganizationAdminState
} from '../../services/teamService';
import { fetchMyAdminAccess } from '../../services/organizationManagerService';
import {
    getRouteAssignedEmpIds,
    isEmployeeAssignedToRoute,
    withRouteAssignedEmpIds
} from '../utils/routeAssignment';

const DataContext = createContext(null);
const LEGACY_KEYS = {
    regions: 'my_regions',
    teams: 'my_teams',
    employees: 'my_employees',
    routes: 'my_routes'
};

const safeReadArray = (key) => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        console.warn(`[DataContext] ${key} 복원 실패:`, error);
        return [];
    }
};

const readLegacyAdminData = () => {
    const teams = safeReadArray(LEGACY_KEYS.teams);
    const storedRegions = safeReadArray(LEGACY_KEYS.regions)
        .filter((region) => typeof region === 'string' && region.trim())
        .map((region) => region.trim());
    const teamRegions = teams
        .map((team) => team?.region || '기본 지역')
        .filter((region) => typeof region === 'string' && region.trim())
        .map((region) => region.trim());

    return {
        regions: [...new Set([...storedRegions, ...teamRegions])],
        teams,
        employees: safeReadArray(LEGACY_KEYS.employees),
        routes: safeReadArray(LEGACY_KEYS.routes)
    };
};

const normalizeRemoteState = (state) => ({
    regions: Array.isArray(state?.regions) ? state.regions : [],
    teams: Array.isArray(state?.teams) ? state.teams : [],
    employees: Array.isArray(state?.employees) ? state.employees : [],
    routes: Array.isArray(state?.routes) ? state.routes : []
});

const serializeAdminData = ({ regions, teams, employees, routes }) =>
    JSON.stringify({ regions, teams, employees, routes });

export function DataProvider({ children }) {
    const { user: currentUser, isAuthLoading } = useAuth();

    const [teams, setTeamsState] = useState([]);
    const [regions, setRegionsState] = useState([]);
    const [employees, setEmployeesState] = useState([]);
    const [routes, setRoutesState] = useState([]);

    const [scope, setScope] = useState('resolving');
    const [syncStatus, setSyncStatus] = useState('loading');
    const [memberSyncStatus, setMemberSyncStatus] = useState('idle');
    const [organizationId, setOrganizationId] = useState(null);
    const [organizationRole, setOrganizationRole] = useState(null);
    const [adminAccess, setAdminAccess] = useState(null);
    const [sharedVersion, setSharedVersion] = useState(null);

    const versionRef = useRef(null);
    const lastPersistedSignatureRef = useRef(null);
    const latestDataRef = useRef({ regions: [], teams: [], employees: [], routes: [] });
    const writeEnabledRef = useRef(false);
    const savingRef = useRef(false);
    const saveTimerRef = useRef(null);
    const subscriptionCleanupRef = useRef(null);
    const currentOrganizationRef = useRef(null);

    const setStatus = useCallback((next) => {
        setSyncStatus(next);
    }, []);

    const applyData = useCallback((nextData, version, nextStatus = 'ready') => {
        const normalized = normalizeRemoteState(nextData);
        const signature = serializeAdminData(normalized);

        latestDataRef.current = normalized;
        lastPersistedSignatureRef.current = signature;
        versionRef.current = Number(version) || 1;

        setRegionsState(normalized.regions);
        setTeamsState(normalized.teams);
        setEmployeesState(normalized.employees);
        setRoutesState(normalized.routes);
        setSharedVersion(versionRef.current);

        try {
            const orgId = currentOrganizationRef.current;
            if (orgId) {
                localStorage.setItem(
                    `organization_admin_state:${orgId}`,
                    JSON.stringify({ ...normalized, version: versionRef.current })
                );
            }
        } catch (error) {
            console.warn('[DataContext] 공용 데이터 캐시 저장 실패:', error);
        }

        writeEnabledRef.current = true;
        setStatus(nextStatus);
    }, [setStatus]);

    const applyLegacyPreview = useCallback(() => {
        const legacy = readLegacyAdminData();
        latestDataRef.current = legacy;
        lastPersistedSignatureRef.current = null;
        setRegionsState(legacy.regions);
        setTeamsState(legacy.teams);
        setEmployeesState(legacy.employees);
        setRoutesState(legacy.routes);
        writeEnabledRef.current = false;
        setStatus('needs_migration');
    }, [setStatus]);

    const reloadSharedState = useCallback(async () => {
        const orgId = currentOrganizationRef.current;
        if (!orgId) throw new Error('회사 정보가 확인되지 않았습니다.');

        setStatus('loading');
        writeEnabledRef.current = false;

        const remote = await fetchMyOrganizationAdminState();
        if (!remote) {
            if (organizationRole === 'owner') {
                applyLegacyPreview();
            } else {
                setRegionsState([]);
                setTeamsState([]);
                setEmployeesState([]);
                setRoutesState([]);
                setStatus('awaiting_owner');
            }
            return null;
        }

        applyData(remote, remote.version, 'ready');
        return remote;
    }, [applyData, applyLegacyPreview, organizationRole, setStatus]);

    // Resolve the current organization before showing or persisting administrator data.
    useEffect(() => {
        if (isAuthLoading) return undefined;

        let active = true;
        const userId = currentUser?.id || null;

        writeEnabledRef.current = false;
        currentOrganizationRef.current = null;
        setScope('resolving');
        setStatus('loading');
        setOrganizationId(null);
        setOrganizationRole(null);
        setAdminAccess(null);
        setSharedVersion(null);
        setRegionsState([]);
        setTeamsState([]);
        setEmployeesState([]);
        setRoutesState([]);
        setMemberSyncStatus('idle');
        latestDataRef.current = { regions: [], teams: [], employees: [], routes: [] };
        lastPersistedSignatureRef.current = null;
        versionRef.current = null;

        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        subscriptionCleanupRef.current?.();
        subscriptionCleanupRef.current = null;

        const resolveOrganization = async () => {
            if (!userId) {
                if (!active) return;
                const legacy = readLegacyAdminData();
                latestDataRef.current = legacy;
                setRegionsState(legacy.regions);
                setTeamsState(legacy.teams);
                setEmployeesState(legacy.employees);
                setRoutesState(legacy.routes);
                setScope('local');
                setStatus('local');
                return;
            }

            try {
                const info = await fetchMyVendorInfo(userId);
                if (!active) return;

                if (!info?.vendor?.id) {
                    const legacy = readLegacyAdminData();
                    latestDataRef.current = legacy;
                    setRegionsState(legacy.regions);
                    setTeamsState(legacy.teams);
                    setEmployeesState(legacy.employees);
                    setRoutesState(legacy.routes);
                    setScope('local');
                    setStatus('local');
                    return;
                }

                const orgId = String(info.vendor.id);
                const accessInfo = await fetchMyAdminAccess().catch(() => null);
                if (!active) return;

                const resolvedRole = accessInfo?.role || info.role || 'member';
                const resolvedAccess = accessInfo || {
                    organizationId: orgId,
                    role: resolvedRole,
                    scopeType: resolvedRole === 'owner' ? 'all' : null,
                    managedRegions: [],
                    managedTeamIds: [],
                    permissions: resolvedRole === 'owner'
                        ? { schedule: true, requests: true, employees: true, routes: true }
                        : { schedule: false, requests: false, employees: false, routes: false }
                };

                setOrganizationId(orgId);
                setOrganizationRole(resolvedRole);
                setAdminAccess(resolvedAccess);
                currentOrganizationRef.current = orgId;
                setScope('shared');

                if (resolvedRole !== 'owner' && resolvedRole !== 'manager') {
                    setStatus('unauthorized');
                    return;
                }

                // DB CPU 부하를 유발하는 Realtime WAL 상시 구독 대신,
                // 사용자가 탭으로 돌아올 때(visibilitychange) 최신 버전을 1회 확인해 동기화합니다.
                const handleVisibilitySync = async () => {
                    if (document.visibilityState !== 'visible' || !active || savingRef.current) return;
                    try {
                        const latest = await fetchMyOrganizationAdminState();
                        if (!active || !latest) return;

                        // 본인이 방금 저장한 버전 이하는 다른 기기 변경으로 오인하지 않도록 무시합니다.
                        if (Number(latest.version || 0) <= Number(versionRef.current || 0)) {
                            return;
                        }

                        const currentSignature = serializeAdminData(latestDataRef.current);
                        const hasLocalChanges =
                            lastPersistedSignatureRef.current !== null &&
                            currentSignature !== lastPersistedSignatureRef.current;

                        if (hasLocalChanges) {
                            writeEnabledRef.current = false;
                            setStatus('conflict');
                            return;
                        }

                        applyData(latest, latest.version, 'ready');
                    } catch (error) {
                        console.warn('[DataContext] 공용 데이터 탭 복귀 갱신 실패:', error);
                    }
                };
                document.addEventListener('visibilitychange', handleVisibilitySync);
                subscriptionCleanupRef.current = () => {
                    document.removeEventListener('visibilitychange', handleVisibilitySync);
                };

                const remote = await fetchMyOrganizationAdminState();
                if (!active) return;

                if (remote) {
                    applyData(remote, remote.version, 'ready');
                    // 직원·노선 수정 권한이 없는 팀장은 공용 운영 상태 자동 저장을 비활성화합니다.
                    if (
                        resolvedRole === 'manager' &&
                        !resolvedAccess.permissions?.employees &&
                        !resolvedAccess.permissions?.routes
                    ) {
                        writeEnabledRef.current = false;
                    }
                } else if (resolvedRole === 'owner') {
                    applyLegacyPreview();
                } else {
                    writeEnabledRef.current = false;
                    setStatus('awaiting_owner');
                }
            } catch (error) {
                if (!active) return;
                console.error('[DataContext] 회사 공용 데이터 연결 실패:', error);
                writeEnabledRef.current = false;
                setStatus('error');
            }
        };

        resolveOrganization();

        return () => {
            active = false;
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
            subscriptionCleanupRef.current?.();
            subscriptionCleanupRef.current = null;
        };
    }, [applyData, applyLegacyPreview, currentUser?.id, isAuthLoading, setStatus]);

    const updateRegions = useCallback((updater) => {
        setRegionsState((previous) => {
            const next = typeof updater === 'function' ? updater(previous) : updater;
            const safe = Array.isArray(next) ? next : [];
            latestDataRef.current = { ...latestDataRef.current, regions: safe };
            return safe;
        });
    }, []);

    const updateTeams = useCallback((updater) => {
        setTeamsState((previous) => {
            const next = typeof updater === 'function' ? updater(previous) : updater;
            const safe = Array.isArray(next) ? next : [];
            latestDataRef.current = { ...latestDataRef.current, teams: safe };
            return safe;
        });
    }, []);

    const updateEmployees = useCallback((updater) => {
        setEmployeesState((previous) => {
            const next = typeof updater === 'function' ? updater(previous) : updater;
            const safe = Array.isArray(next) ? next : [];
            latestDataRef.current = { ...latestDataRef.current, employees: safe };
            return safe;
        });
    }, []);

    const updateRoutes = useCallback((updater) => {
        setRoutesState((previous) => {
            const next = typeof updater === 'function' ? updater(previous) : updater;
            const safe = Array.isArray(next) ? next : [];
            latestDataRef.current = { ...latestDataRef.current, routes: safe };
            return safe;
        });
    }, []);

    // Existing non-company / guest use keeps its local-storage behavior.
    useEffect(() => {
        if (scope !== 'local') return;
        try {
            localStorage.setItem(LEGACY_KEYS.teams, JSON.stringify(teams));
            localStorage.setItem(LEGACY_KEYS.regions, JSON.stringify(regions));
            localStorage.setItem(LEGACY_KEYS.employees, JSON.stringify(employees));
            localStorage.setItem(LEGACY_KEYS.routes, JSON.stringify(routes));
        } catch (error) {
            console.warn('[DataContext] 로컬 관리자 데이터 저장 실패:', error);
        }
    }, [employees, regions, routes, scope, teams]);

    // Persist company-wide changes with a version check. This prevents one admin's
    // delayed write from silently overwriting a newer edit made by another admin.
    useEffect(() => {
        if (scope !== 'shared' || syncStatus !== 'ready' || !writeEnabledRef.current) return undefined;

        const snapshot = { regions, teams, employees, routes };
        const signature = serializeAdminData(snapshot);
        if (signature === lastPersistedSignatureRef.current) return undefined;

        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(async () => {
            if (!writeEnabledRef.current || !currentOrganizationRef.current) return;

            savingRef.current = true;
            setStatus('saving');
            try {
                const saved = await saveMyOrganizationAdminState({
                    ...snapshot,
                    expectedVersion: versionRef.current
                });

                versionRef.current = Number(saved.version) || (Number(versionRef.current) + 1);
                lastPersistedSignatureRef.current = signature;
                setSharedVersion(versionRef.current);
                try {
                    localStorage.setItem(
                        `organization_admin_state:${currentOrganizationRef.current}`,
                        JSON.stringify({ ...snapshot, version: versionRef.current })
                    );
                } catch (cacheError) {
                    console.warn('[DataContext] 공용 데이터 캐시 저장 실패:', cacheError);
                }
                setStatus('ready');
            } catch (error) {
                const message = String(error?.message || '');
                if (error?.code === '40001' || message.includes('다른 기기에서 변경')) {
                    writeEnabledRef.current = false;
                    setStatus('conflict');
                } else {
                    writeEnabledRef.current = false;
                    setStatus('error');
                }
                console.error('[DataContext] 회사 공용 데이터 저장 실패:', error);
            } finally {
                savingRef.current = false;
            }
        }, 650);

        return () => {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
        };
    }, [employees, regions, routes, scope, setStatus, syncStatus, teams]);

    // 저장 대기(0.65초 디바운스) 또는 서버 저장 진행 중일 때 탭 닫기·새로고침으로 데이터가 유실되지 않도록 경고합니다.
    useEffect(() => {
        if (scope !== 'shared') return undefined;
        const handleBeforeUnload = (event) => {
            const hasPendingLocalChanges =
                lastPersistedSignatureRef.current !== null &&
                serializeAdminData(latestDataRef.current) !== lastPersistedSignatureRef.current;
            if (savingRef.current || hasPendingLocalChanges) {
                event.preventDefault();
                event.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [scope]);

    // Sync employee accounts into the shared roster. Existing manual employee settings are retained.
    useEffect(() => {
        if (scope !== 'shared' || organizationRole !== 'owner') {
            setMemberSyncStatus('idle');
            return undefined;
        }

        let active = true;
        let inFlight = false;
        let timerId;

        const syncOrganizationMembers = async () => {
            if (inFlight) return;
            inFlight = true;
            try {
                const members = await fetchMyOrganizationMembers();
                if (!active) return;

                const membersById = new Map(members.map((member) => [String(member.id), member]));
                updateEmployees((previous) => {
                    const seenMemberIds = new Set();
                    let changed = false;

                    const next = previous.map((employee) => {
                        const linkedUserId = employee.linkedUserId ||
                            (employee.accountMember ? employee.id : null);
                        const member = linkedUserId
                            ? membersById.get(String(linkedUserId))
                            : membersById.get(String(employee.id));

                        if (member) {
                            seenMemberIds.add(String(member.id));
                            const syncedName = employee.nameManuallyEdited ? employee.name : member.name;
                            const alreadyCurrent =
                                employee.id === String(member.id) &&
                                employee.linkedUserId === String(member.id) &&
                                employee.accountMember === true &&
                                employee.organizationMember === true &&
                                employee.accountDisplayName === member.name &&
                                employee.name === syncedName;
                            if (alreadyCurrent) return employee;
                            changed = true;
                            return {
                                ...employee,
                                id: String(member.id),
                                linkedUserId: String(member.id),
                                accountMember: true,
                                organizationMember: true,
                                accountDisplayName: member.name,
                                name: syncedName,
                                active: employee.active === undefined ? true : employee.active
                            };
                        }

                        if (employee.accountMember || employee.linkedUserId) {
                            if (employee.organizationMember === false && employee.active === false) return employee;
                            changed = true;
                            return { ...employee, accountMember: true, organizationMember: false, active: false };
                        }
                        return employee;
                    });

                    members.forEach((member) => {
                        const memberId = String(member.id);
                        if (seenMemberIds.has(memberId)) return;
                        changed = true;
                        next.push({
                            id: memberId,
                            linkedUserId: memberId,
                            accountMember: true,
                            organizationMember: true,
                            accountDisplayName: member.name,
                            name: member.name,
                            nameManuallyEdited: false,
                            type: 'base',
                            team_id: '',
                            pattern: '주 5일',
                            target: '',
                            vehicle_number: '',
                            active: true,
                            hasFixedOffDays: false,
                            fixedOffWeekdays: [],
                            fixedOffWeekdaysByWeek: null,
                            biweeklyPairId: null,
                            biweeklyWeekOffset: 0
                        });
                    });

                    return changed ? next : previous;
                });
                if (active) setMemberSyncStatus('ready');
            } catch (error) {
                console.error('[DataContext] 팀 가입 계정 동기화 실패:', error);
                if (active) setMemberSyncStatus('error');
            } finally {
                inFlight = false;
            }
        };

        setMemberSyncStatus('loading');
        syncOrganizationMembers();
        timerId = window.setInterval(() => {
            if (document.visibilityState === 'visible') syncOrganizationMembers();
        }, 60000);

        return () => {
            active = false;
            if (timerId) window.clearInterval(timerId);
        };
    }, [organizationRole, scope, updateEmployees]);

    // Existing team regions should always remain selectable in the region list.
    useEffect(() => {
        const teamRegions = teams.map((team) => team?.region || '기본 지역').filter(Boolean);
        updateRegions((current) => {
            const next = [...new Set([...current, ...teamRegions])];
            return next.length === current.length && next.every((region, index) => region === current[index])
                ? current
                : next;
        });
    }, [teams, updateRegions]);

    const initializeSharedState = useCallback(async (importLegacy) => {
        if (organizationRole !== 'owner' || scope !== 'shared') {
            throw new Error('현재 회사 관리자 계정에서만 최초 공용 데이터를 연결할 수 있습니다.');
        }
        const source = importLegacy ? {
            regions,
            teams,
            employees,
            routes
        } : {
            regions: [],
            teams: [],
            employees: [],
            routes: []
        };

        setStatus('saving');
        writeEnabledRef.current = false;
        try {
            const saved = await saveMyOrganizationAdminState({
                ...source,
                expectedVersion: 0
            });
            applyData(saved, saved.version, 'ready');
            return saved;
        } catch (error) {
            const latest = await fetchMyOrganizationAdminState().catch(() => null);
            if (latest) {
                applyData(latest, latest.version, 'ready');
            } else {
                setStatus('error');
            }
            throw error;
        }
    }, [applyData, employees, organizationRole, regions, routes, scope, setStatus, teams]);

    const updateEmployee = useCallback((updatedEmployee) => {
        const oldEmployee = employees.find((employee) =>
            String(employee.id) === String(updatedEmployee.id)
        );

        updateEmployees((previous) => previous.map((employee) =>
            String(employee.id) === String(updatedEmployee.id) ? updatedEmployee : employee
        ));

        if (
            (oldEmployee && String(oldEmployee.team_id) !== String(updatedEmployee.team_id)) ||
            updatedEmployee.type === 'sub' ||
            updatedEmployee.type === 'standby'
        ) {
            updateRoutes((previous) => previous.map((route) => {
                if (!isEmployeeAssignedToRoute(route, updatedEmployee.id)) return route;
                const remainingIds = getRouteAssignedEmpIds(route).filter(
                    (id) => String(id) !== String(updatedEmployee.id)
                );
                return withRouteAssignedEmpIds(route, remainingIds);
            }));
        }
    }, [employees, updateEmployees, updateRoutes]);

    const assignRoute = useCallback((routeId, empId) => {
        const finalEmpId = empId === '' || empId == null ? null : (isNaN(Number(empId)) ? empId : Number(empId));
        updateRoutes((previous) => previous.map((route) =>
            String(route.id) === String(routeId)
                ? withRouteAssignedEmpIds(route, finalEmpId === null ? [] : [finalEmpId])
                : route
        ));
    }, [updateRoutes]);

    const assignRouteEmployees = useCallback((routeId, empIds, extraFields = {}) => {
        const normalizedIds = (Array.isArray(empIds) ? empIds : [])
            .filter((id) => id !== '' && id != null)
            .map((id) => (isNaN(Number(id)) ? id : Number(id)));
        updateRoutes((previous) => previous.map((route) =>
            String(route.id) === String(routeId)
                ? withRouteAssignedEmpIds(route, normalizedIds, extraFields)
                : route
        ));
    }, [updateRoutes]);

    const getEmployeeRouteNames = useCallback((employeeId) => {
        const assigned = routes.filter((route) => isEmployeeAssignedToRoute(route, employeeId));
        return assigned.length > 0 ? assigned.map((route) => route.name).join(', ') : '미지정';
    }, [routes]);

    const legacyLocalData = readLegacyAdminData();
    const hasLegacyLocalData = legacyLocalData.regions.length > 0 ||
        legacyLocalData.teams.length > 0 ||
        legacyLocalData.employees.length > 0 ||
        legacyLocalData.routes.length > 0;

    const isOwner = organizationRole === 'owner' || scope === 'local';
    const isManager = organizationRole === 'manager';
    const canManageSchedule = isOwner || Boolean(adminAccess?.permissions?.schedule);
    const canManageRequests = isOwner || Boolean(adminAccess?.permissions?.requests);
    const canManageEmployees = isOwner || Boolean(adminAccess?.permissions?.employees);
    const canManageRoutes = isOwner || Boolean(adminAccess?.permissions?.routes);

    const value = {
        teams,
        setTeams: updateTeams,
        regions,
        setRegions: updateRegions,
        employees,
        setEmployees: updateEmployees,
        updateEmployee,
        memberSyncStatus,
        routes,
        setRoutes: updateRoutes,
        assignRoute,
        assignRouteEmployees,
        getEmployeeRouteNames,
        scope,
        syncStatus,
        organizationId,
        organizationRole,
        adminAccess,
        isOwner,
        isManager,
        canManageSchedule,
        canManageRequests,
        canManageEmployees,
        canManageRoutes,
        sharedVersion,
        hasLegacyLocalData,
        initializeSharedState,
        reloadSharedState,
        isCompanyAdmin: organizationRole === 'owner' || organizationRole === 'manager'
    };

    return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export const useData = () => {
    const context = useContext(DataContext);
    if (!context) throw new Error('useData는 DataProvider 내부에서만 사용할 수 있습니다.');
    return context;
};
export const useAdminData = useData;
