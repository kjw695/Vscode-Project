import React, { useEffect, useMemo, useState } from 'react';
import {
    Users,
    Truck,
    Calendar,
    Send,
    AlertTriangle,
    CheckCircle2,
    ArrowRight,
    BarChart3,
    Layers,
    Building2,
    CalendarDays,
    FileSpreadsheet,
    Upload
} from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import { fetchMyOrganizationWeeklySchedules } from '../services/organizationScheduleService';

function pad2(val) {
    return String(val).padStart(2, '0');
}

function formatDateKey(dateObj) {
    return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

function getCurrentWeekSundayAndSaturday() {
    const now = new Date();
    const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    sunday.setDate(sunday.getDate() - sunday.getDay());
    const saturday = new Date(sunday);
    saturday.setDate(sunday.getDate() + 6);
    return {
        weekStart: formatDateKey(sunday),
        weekEnd: formatDateKey(saturday)
    };
}

function getTeamShiftLabel(team) {
    const shiftRaw = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shiftRaw === 'night' || shiftRaw === '야간' ? '야간' : '주간';
}

/**
 * 관리자 홈페이지 [홈] 종합 운영 대시보드 컴포넌트입니다.
 * 실시간 직원 구성, 미배정 노선, 격주 미연결 주의 인원, 대기 중 추가휴무 승인 요청,
 * 그리고 전체 팀별 이번 주 근무표 확정 현황을 한눈에 보여줍니다.
 */
export default function AdminHomeOverview({
    profile,
    vendorInfo,
    pendingRequestsCount = 0,
    onNavigate,
    onOpenTeamSchedule,
    onOpenImportModal
}) {
    const {
        employees = [],
        teams = [],
        routes = [],
        regions = [],
        scope,
        organizationId
    } = useAdminData();

    const { weekStart, weekEnd } = useMemo(() => getCurrentWeekSundayAndSaturday(), []);
    const [remoteWeeklyRows, setRemoteWeeklyRows] = useState([]);

    useEffect(() => {
        if (scope !== 'shared' || !organizationId) {
            setRemoteWeeklyRows([]);
            return undefined;
        }
        let active = true;
        fetchMyOrganizationWeeklySchedules(weekStart, weekEnd)
            .then((rows) => {
                if (active) setRemoteWeeklyRows(Array.isArray(rows) ? rows : []);
            })
            .catch(() => {
                if (active) setRemoteWeeklyRows([]);
            });
        return () => {
            active = false;
        };
    }, [organizationId, scope, weekEnd, weekStart]);

    const metrics = useMemo(() => {
        const activeEmployees = employees.filter((emp) => emp.active !== false);
        const baseEmployees = activeEmployees.filter(
            (emp) => emp.type !== 'sub' && emp.employee_type !== 'substitute' && emp.type !== 'standby'
        );
        const subEmployees = activeEmployees.filter(
            (emp) => emp.type === 'sub' || emp.employee_type === 'substitute'
        );
        const standbyEmployees = activeEmployees.filter(
            (emp) => emp.type === 'standby'
        );

        const assignedRouteIdsByEmp = new Set(
            routes
                .filter((route) => route.assigned_emp_id != null && route.assigned_emp_id !== '')
                .map((route) => String(route.assigned_emp_id))
        );

        const unassignedRoutesCount = routes.filter(
            (route) => route.assigned_emp_id == null || route.assigned_emp_id === ''
        ).length;

        const unassignedBaseEmployeesCount = baseEmployees.filter(
            (emp) => !emp.team_id || !assignedRouteIdsByEmp.has(String(emp.id))
        ).length;

        const unpairedBiweeklyCount = activeEmployees.filter(
            (emp) => emp.type !== 'standby' && String(emp.pattern || emp.work_pattern || '').includes('격주') && !emp.biweeklyPairId
        ).length;

        return {
            totalActive: activeEmployees.length,
            baseCount: baseEmployees.length,
            subCount: subEmployees.length,
            standbyCount: standbyEmployees.length,
            totalRoutes: routes.length,
            unassignedRoutesCount,
            unassignedBaseEmployeesCount,
            unpairedBiweeklyCount,
            attentionCount: unassignedBaseEmployeesCount + unpairedBiweeklyCount
        };
    }, [employees, routes]);

    const teamStatusRows = useMemo(() => (
        teams.map((team) => {
            const teamIdStr = String(team.id);
            const teamEmployees = employees.filter(
                (emp) => emp.active !== false && String(emp.team_id) === teamIdStr
            );
            const teamRoutes = routes.filter((route) => String(route.team_id) === teamIdStr);
            const unassignedTeamRoutes = teamRoutes.filter(
                (route) => route.assigned_emp_id == null || route.assigned_emp_id === ''
            );

            // 서버 또는 기기 로컬에서 이번 주 근무표 상태를 확인합니다.
            const remoteMatch = remoteWeeklyRows.find(
                (row) => String(row.team_id) === teamIdStr && String(row.week_start) === weekStart
            );
            let localMatch = null;
            try {
                const raw = localStorage.getItem(`my_schedule_${teamIdStr}_${weekStart}`);
                if (raw) localMatch = JSON.parse(raw);
            } catch (error) {
                // 로컬 읽기 오류 무시
            }

            const statusSource = remoteMatch?.status || localMatch?.status || 'none';
            const status = statusSource === 'confirmed'
                ? 'confirmed'
                : (statusSource === 'draft' || statusSource === 'saved' || localMatch)
                    ? 'draft'
                    : 'none';

            return {
                team,
                shiftLabel: getTeamShiftLabel(team),
                region: team.region || '기본 지역',
                empCount: teamEmployees.length,
                routeCount: teamRoutes.length,
                unassignedRouteCount: unassignedTeamRoutes.length,
                status
            };
        })
    ), [employees, remoteWeeklyRows, routes, teams, weekStart]);

    return (
        <div className="flex w-full flex-col gap-5 px-4 py-4 sm:px-6 sm:py-5">
            {/* 상단 환영 배너 & 빠른 액션 */}
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl font-black text-slate-900">
                            {vendorInfo?.name ? `${vendorInfo.name} 운영 대시보드` : '관리자 운영 대시보드'}
                        </h1>
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-extrabold text-[#1b4994]">
                            이번 주 {weekStart} ~ {weekEnd}
                        </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                        안녕하세요, <span className="font-bold text-slate-800">{profile?.full_name || '관리자'}</span>님.
                        현재 등록된 {regions.length || 1}개 지역 · {teams.length}개 팀의 근무일정과 배차 상태를 실시간으로 관리합니다.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onOpenImportModal && (
                        <button
                            type="button"
                            onClick={onOpenImportModal}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs font-bold text-[#1b4994] transition-colors hover:bg-blue-100/80"
                        >
                            <Upload size={14} />
                            엑셀·CSV 자동 등록
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => onNavigate('schedule', 'weekly')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b4994] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#0d2a5c]"
                    >
                        <Calendar size={15} />
                        주간 근무표 열기
                    </button>
                    <button
                        type="button"
                        onClick={() => onNavigate('requests')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
                    >
                        <Send size={14} className="text-slate-500" />
                        휴무 요청 확인
                        {pendingRequestsCount > 0 && (
                            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                                {pendingRequestsCount}
                            </span>
                        )}
                    </button>
                </div>
            </section>

            {/* 초기 온보딩 유도 배너: 등록된 팀 또는 직원이 적을 때 엑셀/CSV 업로드 유도 */}
            {onOpenImportModal && (teams.length === 0 || employees.length === 0) && (
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-200 bg-gradient-to-r from-[#0d2a5c] to-[#1b4994] px-5 py-4 text-white shadow-sm">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 rounded-xl bg-white/15 p-2.5">
                            <FileSpreadsheet size={22} />
                        </div>
                        <div>
                            <h2 className="text-sm font-black sm:text-base">
                                기존 근무표 엑셀(.xlsx) 또는 CSV 파일로 1분 만에 시작하세요
                            </h2>
                            <p className="mt-1 text-xs leading-5 text-blue-100">
                                다운로드 양식 파일을 업로드하면 <strong>캠프(팀) · 지역 · 고정/백업 기사 · 담당 노선 · 주간 근무표</strong>를 자동으로 분석해 일괄 등록합니다.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onOpenImportModal}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-black text-[#0d2a5c] shadow-sm transition hover:bg-blue-50"
                    >
                        <Upload size={15} />
                        근무표 파일 업로드하기
                    </button>
                </section>
            )}

            {/* 핵심 운영 KPI 카드 4종 */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                    type="button"
                    onClick={() => onNavigate('employee')}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#1b4994]"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">활성 팀원 현황</span>
                        <span className="rounded-lg bg-blue-50 p-2 text-[#1b4994]">
                            <Users size={18} />
                        </span>
                    </div>
                    <div className="mt-3">
                        <p className="text-2xl font-black tabular-nums text-slate-900">
                            {metrics.totalActive}
                            <span className="ml-1 text-sm font-semibold text-slate-400">명</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            고정 <strong className="text-slate-700">{metrics.baseCount}명</strong> · 백업 <strong className="text-amber-700">{metrics.subCount}명</strong>
                            {metrics.standbyCount > 0 && (
                                <> · 예비 <strong className="text-slate-600">{metrics.standbyCount}명</strong></>
                            )}
                        </p>
                    </div>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('route')}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#1b4994]"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">노선 배정 현황</span>
                        <span className={`rounded-lg p-2 ${metrics.unassignedRoutesCount > 0 ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
                            <Truck size={18} />
                        </span>
                    </div>
                    <div className="mt-3">
                        <p className="text-2xl font-black tabular-nums text-slate-900">
                            {metrics.totalRoutes - metrics.unassignedRoutesCount}
                            <span className="mx-1 text-base font-bold text-slate-300">/</span>
                            <span className="text-lg font-bold text-slate-500">{metrics.totalRoutes}개</span>
                        </p>
                        <p className={`mt-1 text-xs font-semibold ${metrics.unassignedRoutesCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                            {metrics.unassignedRoutesCount > 0
                                ? `미배정 노선 ${metrics.unassignedRoutesCount}개 확인 필요`
                                : '모든 등록 노선 배정 완료'}
                        </p>
                    </div>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('requests')}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#1b4994]"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">대기 중 휴무 요청</span>
                        <span className={`rounded-lg p-2 ${pendingRequestsCount > 0 ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'}`}>
                            <Send size={18} />
                        </span>
                    </div>
                    <div className="mt-3">
                        <p className={`text-2xl font-black tabular-nums ${pendingRequestsCount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                            {pendingRequestsCount}
                            <span className="ml-1 text-sm font-semibold text-slate-400">건</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            {pendingRequestsCount > 0
                                ? '승인 대기 중인 추가휴무 요청이 있습니다'
                                : '현재 처리 대기 중인 요청이 없습니다'}
                        </p>
                    </div>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('employee')}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#1b4994]"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">배정·패턴 점검 필요</span>
                        <span className={`rounded-lg p-2 ${metrics.attentionCount > 0 ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
                            <AlertTriangle size={18} />
                        </span>
                    </div>
                    <div className="mt-3">
                        <p className="text-2xl font-black tabular-nums text-slate-900">
                            {metrics.attentionCount}
                            <span className="ml-1 text-sm font-semibold text-slate-400">건</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            노선 미배정 {metrics.unassignedBaseEmployeesCount}명 · 격주 짝 미설정 {metrics.unpairedBiweeklyCount}명
                        </p>
                    </div>
                </button>
            </section>

            {/* 본문 그리드: 좌측 팀별 이번 주 근무표 현황 테이블 + 우측 주요 관리 바로가기 */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                {/* 팀별 이번 주 근무일정 확정 현황 */}
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm xl:col-span-2">
                    <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                        <div>
                            <h2 className="text-base font-black text-slate-900">팀별 이번 주 근무일정 현황</h2>
                            <p className="mt-0.5 text-xs text-slate-500">
                                각 팀의 주간 근무표 생성·확정 상태와 소속 인원을 확인하고 바로 이동합니다.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => onNavigate('settings')}
                            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                        >
                            팀 · 지역 관리
                        </button>
                    </div>

                    {teamStatusRows.length === 0 ? (
                        <div className="p-10 text-center">
                            <Layers size={28} className="mx-auto mb-2 text-slate-300" />
                            <p className="text-sm font-bold text-slate-700">아직 등록된 팀이 없습니다.</p>
                            <p className="mt-1 text-xs text-slate-400">먼저 [팀 · 지역 관리]에서 지역과 주간/야간 팀을 등록해 주세요.</p>
                            <button
                                type="button"
                                onClick={() => onNavigate('settings')}
                                className="mt-4 rounded-lg bg-[#1b4994] px-4 py-2 text-xs font-bold text-white"
                            >
                                팀 등록하러 가기
                            </button>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[540px] border-collapse text-left text-xs sm:text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold text-slate-500">
                                        <th className="px-5 py-3">지역 · 근무조 · 팀명</th>
                                        <th className="px-4 py-3 text-center">소속 직원</th>
                                        <th className="px-4 py-3 text-center">노선 (미배정)</th>
                                        <th className="px-4 py-3 text-center">이번 주 상태</th>
                                        <th className="px-5 py-3 text-right">관리</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {teamStatusRows.map(({ team, region, shiftLabel, empCount, routeCount, unassignedRouteCount, status }) => (
                                        <tr key={team.id} className="hover:bg-slate-50/80">
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-2">
                                                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                                                        shiftLabel === '야간'
                                                            ? 'bg-slate-800 text-amber-300'
                                                            : 'bg-sky-100 text-sky-800'
                                                    }`}
                                                    >
                                                        {shiftLabel}
                                                    </span>
                                                    <span className="font-black text-slate-900">{team.name}</span>
                                                    <span className="text-xs text-slate-400">({region})</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3.5 text-center font-bold tabular-nums text-slate-700">
                                                {empCount}명
                                            </td>
                                            <td className="px-4 py-3.5 text-center font-semibold tabular-nums text-slate-700">
                                                {routeCount}개
                                                {unassignedRouteCount > 0 && (
                                                    <span className="ml-1 text-xs font-bold text-amber-600">
                                                        ({unassignedRouteCount})
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-center">
                                                {status === 'confirmed' ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700">
                                                        <CheckCircle2 size={12} />
                                                        확정 공유됨
                                                    </span>
                                                ) : status === 'draft' ? (
                                                    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                                                        임시 초안
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                                                        미생성
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3.5 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenTeamSchedule(team.id)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#1b4994] transition-colors hover:border-[#1b4994] hover:bg-blue-50/50"
                                                >
                                                    근무표 열기
                                                    <ArrowRight size={13} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                {/* 우측 빠른 도구 모음 */}
                <section className="flex flex-col gap-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <h2 className="text-base font-black text-slate-900">빠른 운영 도구</h2>
                        <p className="mt-0.5 text-xs text-slate-500">자주 사용하는 분석 및 설정 메뉴입니다.</p>

                        <div className="mt-4 space-y-2.5">
                            <button
                                type="button"
                                onClick={() => onNavigate('backupDemand')}
                                className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-[#1b4994] hover:bg-slate-50"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
                                        <BarChart3 size={18} />
                                    </span>
                                    <div>
                                        <p className="text-xs font-black text-slate-800">백업 수요 리포트</p>
                                        <p className="mt-0.5 text-[11px] text-slate-500">증차 시뮬레이션 및 부족 백업 일수 계산</p>
                                    </div>
                                </div>
                                <ArrowRight size={15} className="text-slate-400" />
                            </button>

                            <button
                                type="button"
                                onClick={() => onNavigate('fixedOff')}
                                className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-[#1b4994] hover:bg-slate-50"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="rounded-lg bg-sky-50 p-2.5 text-sky-700">
                                        <CalendarDays size={18} />
                                    </span>
                                    <div>
                                        <p className="text-xs font-black text-slate-800">요일별 고정 휴무 현황</p>
                                        <p className="mt-0.5 text-[11px] text-slate-500">요일 편중 확인 및 격주 휴무자 조회</p>
                                    </div>
                                </div>
                                <ArrowRight size={15} className="text-slate-400" />
                            </button>

                            <button
                                type="button"
                                onClick={() => onNavigate('excelSettings')}
                                className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-[#1b4994] hover:bg-slate-50"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="rounded-lg bg-indigo-50 p-2.5 text-indigo-700">
                                        <Building2 size={18} />
                                    </span>
                                    <div>
                                        <p className="text-xs font-black text-slate-800">회사 · 엑셀 업로드 설정</p>
                                        <p className="mt-0.5 text-[11px] text-slate-500">사업자등록번호 10자리 및 팀별 캠프명 관리</p>
                                    </div>
                                </div>
                                <ArrowRight size={15} className="text-slate-400" />
                            </button>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}
