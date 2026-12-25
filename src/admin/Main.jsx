// src/admin/Main.jsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { fetchMyVendorInfo } from '../services/teamService';
import EmployeeManager from './EmployeeManager';
import Calendar from './Calendar';
import AdminSettings from './Settings';
import RouteManager from './RouteManager';
import PostalMapView from './PostalMapView';
import FixedOffStatus from './FixedOffStatus';
import BackupDemandAnalysis from './BackupDemandAnalysis';
import AdminDataBackup from './AdminDataBackup';
import ExcelScheduleSettings from './ExcelScheduleSettings';
import AdminLayoutShell from './AdminLayoutShell';
import AdminHomeOverview from './AdminHomeOverview';
import DayOffRequestsCenter from './DayOffRequestsCenter';
import ScheduleImportWizardModal from './ScheduleImportWizardModal';
import { DataProvider, useAdminData } from './contexts/DataContext';
import { getRouteAssignedEmpIds, isRouteAssigned } from './utils/routeAssignment';

/**
 * Shiftee 스타일 네이비 사이드바·상단바 레이아웃을 적용한 관리자 홈페이지 메인 대시보드입니다.
 */
function AdminDashboard({ onBack }) {
    const { user, profile } = useAuth();
    const [currentView, setCurrentView] = useState('home');
    const [scheduleSubMode, setScheduleSubMode] = useState('weekly');
    const [offSubMode, setOffSubMode] = useState('fixed');
    const [focusedScheduleTeamId, setFocusedScheduleTeamId] = useState(null);
    const [focusedScheduleWeekStart, setFocusedScheduleWeekStart] = useState(null);
    const [focusedPostalMapRouteId, setFocusedPostalMapRouteId] = useState(null);
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [vendorInfo, setVendorInfo] = useState(null);
    const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

    const {
        employees,
        setEmployees,
        memberSyncStatus,
        regions,
        setRegions,
        teams,
        setTeams,
        routes,
        setRoutes,
        scope,
        syncStatus,
        organizationId,
        organizationRole,
        adminAccess,
        isOwner,
        sharedVersion,
        hasLegacyLocalData,
        initializeSharedState,
        reloadSharedState
    } = useAdminData();
    const [sharedSetupBusy, setSharedSetupBusy] = useState(false);

    // 회사(벤더) 이름 및 초대 코드 정보를 상단바·프로필에 표시하기 위해 조회합니다.
    useEffect(() => {
        let active = true;
        if (!user?.id) {
            setVendorInfo(null);
            return undefined;
        }
        fetchMyVendorInfo(user.id)
            .then((info) => {
                if (active) setVendorInfo(info?.vendor || null);
            })
            .catch(() => {
                if (active) setVendorInfo(null);
            });
        return () => {
            active = false;
        };
    }, [user?.id, organizationId]);

    // 전체 팀의 대기 중인 추가휴무 승인 요청 건수를 조직 전체 단위로 집계해 사이드바·상단 배지에 표시합니다.
    const refreshPendingRequestBadge = useCallback(async () => {
        if (scope !== 'shared' || !organizationId) {
            setPendingRequestsCount(0);
            return;
        }
        try {
            const { data, error } = await supabase.rpc(
                'list_pending_organization_extra_day_off_requests',
                { p_team_id: null }
            );
            if (error || !Array.isArray(data)) return;
            setPendingRequestsCount(data.length);
        } catch (error) {
            // 네트워크 일시 오류 시 이전 배지 값을 유지합니다.
        }
    }, [organizationId, scope]);

    useEffect(() => {
        refreshPendingRequestBadge();
        // 서버 CPU 부하를 줄이기 위해 화면이 보이는 상태에서만 60초 주기로 갱신하고, 탭 복귀 시 즉시 갱신합니다.
        const timer = window.setInterval(() => {
            if (document.visibilityState === 'visible') refreshPendingRequestBadge();
        }, 60000);
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') refreshPendingRequestBadge();
        };
        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [refreshPendingRequestBadge]);

    // Android 시스템 뒤로가기 시 오버레이 닫기 → 홈 복귀 → 앱 복귀 순서로 동작합니다.
    useEffect(() => {
        let active = true;
        let listenerHandle = null;
        CapacitorApp.addListener('backButton', () => {
            if (typeof window !== 'undefined' && window.__adminSettingsHasOverlay) {
                window.dispatchEvent(new Event('admin-settings-back'));
                return;
            }
            if (currentView !== 'home') {
                setCurrentView('home');
            } else if (onBack) {
                onBack();
            }
        }).then((handle) => {
            if (!active) {
                handle.remove();
                return;
            }
            listenerHandle = handle;
        }).catch(() => {
            // 웹 브라우저 환경에서는 네이티브 뒤로가기 이벤트가 없습니다.
        });

        return () => {
            active = false;
            if (listenerHandle) listenerHandle.remove();
        };
    }, [currentView, onBack]);

    const sidebarBadges = useMemo(() => {
        const unassignedRoutes = routes.filter((route) => !isRouteAssigned(route)).length;
        const assignedEmpIds = new Set(
            routes.flatMap((route) => getRouteAssignedEmpIds(route).map(String))
        );
        const activeEmployees = employees.filter((emp) => emp.active !== false);
        const unassignedBase = activeEmployees.filter(
            (emp) => emp.type !== 'sub' && emp.employee_type !== 'substitute' && emp.type !== 'standby' && (!emp.team_id || !assignedEmpIds.has(String(emp.id)))
        ).length;
        const unpairedBiweekly = activeEmployees.filter(
            (emp) => String(emp.pattern || emp.work_pattern || '').includes('격주') && !emp.biweeklyPairId
        ).length;

        return {
            pendingRequests: pendingRequestsCount,
            unassignedRoutes,
            attentionEmployees: unassignedBase + unpairedBiweekly
        };
    }, [employees, pendingRequestsCount, routes]);

    const handleNavigate = useCallback((nextView, subMode = null) => {
        setCurrentView(nextView);
        if (nextView === 'schedule' && subMode) {
            setScheduleSubMode(subMode);
        }
        if (nextView === 'fixedOff' && subMode) {
            setOffSubMode(subMode);
        }
    }, []);

    const handleOpenTeamSchedule = useCallback((teamId, targetWeekStart = null) => {
        setFocusedScheduleTeamId(teamId);
        setFocusedScheduleWeekStart(targetWeekStart);
        setScheduleSubMode('weekly');
        setCurrentView('schedule');
    }, []);

    const handleOpenRouteOnMap = useCallback((routeId) => {
        setFocusedPostalMapRouteId(routeId ? String(routeId) : null);
        setCurrentView('postalMap');
    }, []);

    const handleOpenImportModal = useCallback(() => {
        setIsImportModalOpen(true);
    }, []);

    const handleInitializeSharedState = async (importLegacy) => {
        const message = importLegacy
            ? '이 기기의 기존 지역·팀·직원·노선 설정을 회사 공용 데이터로 한 번만 이전합니다. 이전 후에는 모든 회사 관리자가 같은 데이터를 사용합니다. 진행할까요?'
            : '빈 회사 공용 데이터로 시작합니다. 이 기기의 기존 설정은 삭제하지 않고 남겨둡니다. 진행할까요?';
        if (!window.confirm(message)) return;

        try {
            setSharedSetupBusy(true);
            await initializeSharedState(importLegacy);
        } catch (error) {
            window.alert(error?.message || '회사 공용 데이터 연결에 실패했습니다.');
        } finally {
            setSharedSetupBusy(false);
        }
    };

    const handleReloadSharedState = async () => {
        if (!window.confirm('현재 기기에서 저장하지 못한 변경 사항은 적용되지 않습니다. 최신 회사 공용 데이터를 다시 불러올까요?')) return;
        try {
            setSharedSetupBusy(true);
            await reloadSharedState();
            await refreshPendingRequestBadge();
        } catch (error) {
            window.alert(error?.message || '최신 회사 공용 데이터를 불러오지 못했습니다.');
        } finally {
            setSharedSetupBusy(false);
        }
    };

    const handleTopBarQuickRefresh = async () => {
        if (scope !== 'shared') return;
        try {
            setSharedSetupBusy(true);
            await reloadSharedState();
            await refreshPendingRequestBadge();
        } catch (error) {
            window.alert(error?.message || '최신 데이터를 새로고침하지 못했습니다.');
        } finally {
            setSharedSetupBusy(false);
        }
    };

    if (scope === 'resolving' || syncStatus === 'loading') {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#f4f6f9] px-6 text-center">
                <div>
                    <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-blue-200 border-t-[#1b4994]" />
                    <p className="text-sm font-bold text-slate-700">회사 관리자 권한과 공용 데이터를 확인하고 있습니다.</p>
                </div>
            </div>
        );
    }

    if (syncStatus === 'unauthorized') {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#f4f6f9] p-6">
                <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                    <ShieldCheck className="mx-auto mb-3 text-slate-400" size={32} />
                    <h2 className="text-lg font-black text-slate-800">관리자 권한이 필요합니다.</h2>
                    <p className="mt-2 text-sm text-slate-500">현재 회사 관리자 계정으로 로그인한 뒤 이용해주세요.</p>
                    {onBack && (
                        <button onClick={onBack} className="mt-5 w-full rounded-xl bg-[#0d2a5c] py-3 text-sm font-bold text-white">
                            돌아가기
                        </button>
                    )}
                </div>
            </div>
        );
    }

    if (syncStatus === 'awaiting_owner' || syncStatus === 'needs_migration') {
        const isOwner = organizationRole === 'owner';
        return (
            <div className="min-h-screen bg-[#f4f6f9] px-4 py-8">
                <div className="mx-auto max-w-xl">
                    <div className="mb-5 flex items-center gap-3">
                        <ShieldCheck className="text-[#1b4994]" size={28} />
                        <div>
                            <h1 className="text-xl font-black text-slate-900">회사 공용 관리자 데이터</h1>
                            <p className="text-xs text-slate-500">회사 공용 설정을 연결하면 이후 접속 기기에서도 같은 데이터를 사용합니다.</p>
                        </div>
                    </div>
                    <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
                        {isOwner ? (
                            <>
                                <h2 className="text-base font-black text-slate-800">기존 관리자 설정을 이전할까요?</h2>
                                <p className="mt-2 text-sm leading-6 text-slate-600">
                                    지금까지 이 기기에 저장된 지역·팀·직원·노선 설정을 회사 공용 데이터로 옮깁니다.
                                    다른 회사나 다른 기기의 데이터는 자동으로 합치지 않습니다.
                                </p>
                                <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                                    {[
                                        ['지역', regions.length],
                                        ['팀', teams.length],
                                        ['직원', employees.length],
                                        ['노선', routes.length]
                                    ].map(([label, count]) => (
                                        <div key={label} className="rounded-xl bg-slate-50 p-3">
                                            <p className="text-xs text-slate-500">{label}</p>
                                            <p className="mt-1 text-lg font-black tabular-nums text-slate-800">{count}</p>
                                        </div>
                                    ))}
                                </div>
                                {!hasLegacyLocalData && (
                                    <p className="mt-3 text-xs text-amber-700">이 기기에서 이전할 기존 설정이 확인되지 않았습니다.</p>
                                )}
                                <button
                                    type="button"
                                    disabled={sharedSetupBusy || memberSyncStatus === 'loading'}
                                    onClick={() => handleInitializeSharedState(true)}
                                    className="mt-5 w-full rounded-xl bg-[#1b4994] py-3 text-sm font-bold text-white disabled:opacity-50"
                                >
                                    {sharedSetupBusy ? '연결 중...' : memberSyncStatus === 'loading' ? '회사 직원 목록 확인 중...' : '현재 기기의 기존 설정 이전'}
                                </button>
                                <button
                                    type="button"
                                    disabled={sharedSetupBusy || memberSyncStatus === 'loading'}
                                    onClick={() => handleInitializeSharedState(false)}
                                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-700 disabled:opacity-50"
                                >
                                    빈 데이터로 시작
                                </button>
                                <p className="mt-3 text-[11px] leading-5 text-slate-400">
                                    기존 로컬 설정은 이전이 성공해도 기기에서 바로 삭제하지 않습니다. 공용 데이터가 정상인지 확인한 뒤 정리할 수 있습니다.
                                </p>
                            </>
                        ) : (
                            <>
                                <h2 className="text-base font-black text-slate-800">회사 관리자의 최초 연결이 필요합니다.</h2>
                                <p className="mt-2 text-sm leading-6 text-slate-600">
                                    회사 공용 설정이 아직 만들어지지 않았습니다. 기존 설정 이전 또는 빈 데이터 시작을 완료하면 이 화면에서 자동으로 연결됩니다.
                                </p>
                                {onBack && (
                                    <button onClick={onBack} className="mt-5 w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white">
                                        돌아가기
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    if (syncStatus === 'conflict' || syncStatus === 'error') {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#f4f6f9] p-6">
                <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
                    <AlertCircle className="mx-auto mb-3 text-amber-500" size={32} />
                    <h2 className="text-lg font-black text-slate-800">
                        {syncStatus === 'conflict' ? '다른 기기에서 변경한 데이터가 먼저 저장되었습니다.' : '회사 공용 데이터 연결에 실패했습니다.'}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                        {syncStatus === 'conflict'
                            ? '이 기기의 변경 사항은 덮어쓰지 않고 보류했습니다. 최신 데이터를 다시 불러온 뒤 필요한 수정 사항을 다시 적용해주세요.'
                            : '네트워크 연결과 회사 관리자 권한을 확인한 뒤 다시 불러와주세요.'}
                    </p>
                    <button
                        type="button"
                        disabled={sharedSetupBusy}
                        onClick={handleReloadSharedState}
                        className="mt-5 w-full rounded-xl bg-[#1b4994] py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                        {sharedSetupBusy ? '불러오는 중...' : '최신 공용 데이터 다시 불러오기'}
                    </button>
                    {onBack && (
                        <button onClick={onBack} className="mt-2 w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-700">
                            돌아가기
                        </button>
                    )}
                </div>
            </div>
        );
    }

    return (
        <AdminLayoutShell
            currentView={currentView}
            scheduleSubMode={scheduleSubMode}
            offSubMode={offSubMode}
            onNavigate={handleNavigate}
            onBack={onBack}
            profile={profile}
            user={user}
            vendorInfo={vendorInfo}
            scope={scope}
            syncStatus={syncStatus}
            sharedVersion={sharedVersion}
            organizationRole={organizationRole}
            adminAccess={adminAccess}
            scopedTeams={teams}
            onRefreshShared={handleTopBarQuickRefresh}
            isRefreshing={sharedSetupBusy}
            badges={sidebarBadges}
        >
            {currentView === 'home' && (
                <AdminHomeOverview
                    profile={profile}
                    vendorInfo={vendorInfo}
                    pendingRequestsCount={pendingRequestsCount}
                    onNavigate={handleNavigate}
                    onOpenTeamSchedule={handleOpenTeamSchedule}
                    onOpenImportModal={handleOpenImportModal}
                />
            )}

            {currentView === 'schedule' && (
                <Calendar
                    embedded
                    externalViewMode={scheduleSubMode}
                    onExternalViewModeChange={setScheduleSubMode}
                    initialTeamId={focusedScheduleTeamId}
                    initialWeekStart={focusedScheduleWeekStart}
                    onOpenImportModal={handleOpenImportModal}
                    onPendingRequestsChanged={refreshPendingRequestBadge}
                    onBack={() => setCurrentView('home')}
                />
            )}

            {currentView === 'requests' && (
                <DayOffRequestsCenter
                    onPendingCountChange={setPendingRequestsCount}
                />
            )}

            {currentView === 'employee' && (
                <EmployeeManager
                    embedded
                    onBack={() => setCurrentView('home')}
                />
            )}

            {currentView === 'route' && (
                <RouteManager
                    embedded
                    onOpenRouteMap={handleOpenRouteOnMap}
                    onBack={() => setCurrentView('home')}
                />
            )}

            {currentView === 'postalMap' && (
                <PostalMapView
                    embedded
                    initialRouteId={focusedPostalMapRouteId}
                    onBack={() => setCurrentView('home')}
                />
            )}

            {currentView === 'fixedOff' && (
                <FixedOffStatus
                    embedded
                    mode={offSubMode}
                    onBack={() => setCurrentView('home')}
                />
            )}

            {currentView === 'backupDemand' && (
                <BackupDemandAnalysis embedded onBack={() => setCurrentView('home')} />
            )}

            {currentView === 'settings' && (
                isOwner ? (
                    <AdminSettings embedded onBack={() => setCurrentView('home')} />
                ) : (
                    <div className="mx-auto max-w-xl p-6">
                        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                            <ShieldCheck className="mx-auto mb-3 text-slate-400" size={30} />
                            <h2 className="text-base font-black text-slate-800">회사 대표 관리자 전용 메뉴입니다</h2>
                            <p className="mt-2 text-xs leading-5 text-slate-500">팀 · 지역 구조 관리는 회사 대표 계정에서만 변경할 수 있습니다.</p>
                        </div>
                    </div>
                )
            )}

            {currentView === 'excelSettings' && (
                isOwner ? (
                    <ExcelScheduleSettings
                        embedded
                        onOpenImportModal={handleOpenImportModal}
                        onBack={() => setCurrentView('home')}
                    />
                ) : (
                    <div className="mx-auto max-w-xl p-6">
                        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                            <ShieldCheck className="mx-auto mb-3 text-slate-400" size={30} />
                            <h2 className="text-base font-black text-slate-800">회사 대표 관리자 전용 메뉴입니다</h2>
                            <p className="mt-2 text-xs leading-5 text-slate-500">회사 설정과 팀장 권한 관리는 회사 대표 계정에서만 이용할 수 있습니다.</p>
                        </div>
                    </div>
                )
            )}

            {currentView === 'adminBackup' && (
                (scope === 'shared' && organizationRole === 'owner') || scope === 'local' ? (
                    <AdminDataBackup
                        embedded
                        isLocalMode={scope !== 'shared'}
                        onBack={() => setCurrentView('home')}
                        currentData={{ regions, teams, employees, routes }}
                        onRestored={reloadSharedState}
                        onLocalRestore={(snapshot) => {
                            if (!snapshot) return;
                            setRegions(Array.isArray(snapshot.regions) ? snapshot.regions : []);
                            setTeams(Array.isArray(snapshot.teams) ? snapshot.teams : []);
                            setEmployees(Array.isArray(snapshot.employees) ? snapshot.employees : []);
                            setRoutes(Array.isArray(snapshot.routes) ? snapshot.routes : []);
                        }}
                    />
                ) : (
                    <div className="mx-auto max-w-xl p-6">
                        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                            <ShieldCheck className="mx-auto mb-3 text-slate-400" size={30} />
                            <h2 className="text-base font-black text-slate-800">회사 대표 관리자 전용 기능입니다</h2>
                            <p className="mt-2 text-xs leading-5 text-slate-500">
                                공용 서버 데이터 백업 이력 조회 및 시점 복구는 회사 공용 서버에 연결된 대표 관리자(Owner) 계정에서 이용할 수 있습니다.
                            </p>
                        </div>
                    </div>
                )
            )}

            <ScheduleImportWizardModal
                isOpen={isImportModalOpen}
                onClose={() => setIsImportModalOpen(false)}
                onNavigate={handleNavigate}
                onJumpToImportedSchedule={handleOpenTeamSchedule}
            />
        </AdminLayoutShell>
    );
}

export default function Main({ onBack }) {
    return (
        <DataProvider>
            <AdminDashboard onBack={onBack} />
        </DataProvider>
    );
}
