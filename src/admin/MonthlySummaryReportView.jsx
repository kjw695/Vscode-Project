// src/admin/MonthlySummaryReportView.jsx
import React, { useMemo, useState } from 'react';
import { Download, CalendarDays, Users, Sparkles, AlertTriangle } from 'lucide-react';
import { showToast } from '../utils/toast';

function pad2(v) {
    return String(v).padStart(2, '0');
}

function getTeamLabel(team) {
    if (!team) return '미배정';
    const raw = String(team.shift || team.workShift || team.work_shift || '').toLowerCase();
    const shift = raw === 'night' || raw === '야간' ? '야간' : '주간';
    return [team.region || '기본 지역', shift, team.name || '팀'].join(' · ');
}

function getEmployeeType(emp) {
    const raw = String(emp?.type || emp?.employee_type || '').toLowerCase();
    if (raw === 'standby' || raw === 'reserve' || raw === '예비') return 'standby';
    if (raw === 'sub' || raw === 'substitute' || raw === 'backup' || raw === '백업') return 'sub';
    return 'base';
}

function isEmployeeOffInDayRecord(dayRecord, emp) {
    if (!dayRecord || !emp) return false;
    const empId = String(emp.id);
    const empName = String(emp.name || '');
    const offIds = Array.isArray(dayRecord.offEmployeeIds) ? dayRecord.offEmployeeIds : [];
    if (offIds.some((item) => {
        const id = item && typeof item === 'object' ? (item.employeeId || item.employee_id || item.id) : item;
        return String(id) === empId;
    })) return true;

    const names = []
        .concat(Array.isArray(dayRecord.offs) ? dayRecord.offs : [])
        .concat(Array.isArray(dayRecord.subOffs) ? dayRecord.subOffs : []);
    return names.some((item) => {
        if (item && typeof item === 'object') {
            return String(item.employeeId || item.employee_id || item.id || '') === empId ||
                (empName && String(item.name || item.employeeName || '') === empName);
        }
        return String(item) === empId || (empName && String(item) === empName);
    });
}

/**
 * 월간 직원별 출근 · 휴무 · 추가지원(초록) · 백업 대타 집계 리포트 뷰입니다.
 * mode === 'A' (월간 집계 + 하단 달력 병행 비교) / mode === 'B' (월간 집계 리포트 전용 + KPI + CSV 다운로드)
 */
export default function MonthlySummaryReportView({
    year,
    month,
    employees = [],
    routes = [],
    teams = [],
    monthSchedule = {},
    mode = 'A'
}) {
    const [sortBy, setSortBy] = useState('default'); // 'default' | 'extra' | 'work' | 'off'

    const daysInMonth = useMemo(() => new Date(year, month, 0).getDate(), [year, month]);

    const { rows, kpi } = useMemo(() => {
        const teamMap = new Map();
        teams.forEach((t) => teamMap.set(String(t.id), t));

        const monthDateKeys = Array.from({ length: daysInMonth }, (_, idx) => (
            `${year}-${pad2(month)}-${pad2(idx + 1)}`
        ));

        let recordedDayCount = 0;
        let shortageDayCount = 0;
        let totalExtraSupports = 0;
        let totalWorkDays = 0;

        monthDateKeys.forEach((dateKey) => {
            const rec = monthSchedule[dateKey];
            if (!rec) return;
            recordedDayCount += 1;
            if (rec.status === 'error' || (Array.isArray(rec.warnings) && rec.warnings.length > 0)) {
                shortageDayCount += 1;
            }
        });

        const computedRows = employees
            .filter((emp) => emp && emp.active !== false)
            .map((emp) => {
                const empId = String(emp.id);
                const empType = getEmployeeType(emp);
                const empRoutes = routes
                    .filter((rt) => String(rt.assigned_emp_id) === empId)
                    .map((rt) => rt.name)
                    .sort((a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true }));
                const teamObj = teamMap.get(String(emp.team_id)) || null;

                let workDays = 0;
                let offDays = 0;
                let extraSupportDays = 0;
                let backupCoverDays = 0;

                monthDateKeys.forEach((dateKey) => {
                    const rec = monthSchedule[dateKey];
                    if (!rec) return;

                    const isOff = isEmployeeOffInDayRecord(rec, emp);
                    const subs = Array.isArray(rec.subs) ? rec.subs : [];
                    const extras = Array.isArray(rec.extraRouteAssignments) ? rec.extraRouteAssignments : [];

                    const hasSubCover = subs.some((s) => String(s?.subId || '') === empId);
                    const hasExtra = extras.some((ex) => String(ex?.assigneeId || '') === empId);

                    if (hasSubCover) backupCoverDays += 1;
                    if (hasExtra) extraSupportDays += 1;

                    if (empType === 'standby') {
                        if (hasSubCover || hasExtra) workDays += 1;
                    } else if (empType === 'sub') {
                        if (hasSubCover || hasExtra) workDays += 1;
                        else if (isOff) offDays += 1;
                    } else {
                        if (isOff && !hasExtra) offDays += 1;
                        else workDays += 1;
                    }
                });

                totalExtraSupports += extraSupportDays;
                totalWorkDays += workDays;

                return {
                    emp,
                    empType,
                    teamLabel: getTeamLabel(teamObj),
                    routeText: empRoutes.length > 0 ? empRoutes.join(', ') : (empType === 'base' ? '미배정' : '—'),
                    workDays,
                    offDays,
                    extraSupportDays,
                    backupCoverDays
                };
            });

        const typeOrder = { base: 0, sub: 1, standby: 2 };
        computedRows.sort((a, b) => {
            if (sortBy === 'extra') {
                if (b.extraSupportDays !== a.extraSupportDays) return b.extraSupportDays - a.extraSupportDays;
            } else if (sortBy === 'work') {
                if (b.workDays !== a.workDays) return b.workDays - a.workDays;
            } else if (sortBy === 'off') {
                if (b.offDays !== a.offDays) return b.offDays - a.offDays;
            }
            const teamCmp = a.teamLabel.localeCompare(b.teamLabel, 'ko', { numeric: true });
            if (teamCmp !== 0) return teamCmp;
            const typeCmp = (typeOrder[a.empType] ?? 9) - (typeOrder[b.empType] ?? 9);
            if (typeCmp !== 0) return typeCmp;
            return String(a.emp.name || '').localeCompare(String(b.emp.name || ''), 'ko');
        });

        return {
            rows: computedRows,
            kpi: {
                recordedDayCount,
                shortageDayCount,
                totalExtraSupports,
                totalWorkDays
            }
        };
    }, [year, month, daysInMonth, employees, routes, teams, monthSchedule, sortBy]);

    const handleExportCsv = () => {
        const headers = ['소속 팀', '직원명', '직군', '담당 노선', '출근일', '휴무일', '추가지원(초록)', '백업 대타'];
        const csvLines = [headers.join(',')];
        rows.forEach((row) => {
            const typeLabel = row.empType === 'base' ? '고정' : row.empType === 'sub' ? '백업' : '예비';
            const cells = [
                row.teamLabel,
                row.emp.name || '',
                typeLabel,
                row.routeText,
                row.workDays,
                row.offDays,
                row.extraSupportDays,
                row.backupCoverDays
            ].map((val) => `"${String(val).replace(/"/g, '""')}"`);
            csvLines.push(cells.join(','));
        });
        const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `월간근무집계_${year}년_${pad2(month)}월.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast(`${year}년 ${month}월 월간 집계표(CSV)를 다운로드했습니다.`);
    };

    return (
        <div className="space-y-4">
            {/* B안 전용: 상단 요약 KPI 카드 + 엑셀 다운로드 헤더 */}
            {mode === 'B' && (
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                            <CalendarDays size={14} className="text-[#1b4994]" /> 기록된 근무일
                        </div>
                        <p className="mt-1.5 text-xl font-black tabular-nums text-slate-900">
                            {kpi.recordedDayCount}일 <span className="text-xs font-semibold text-slate-400">/ {daysInMonth}일</span>
                        </p>
                    </div>
                    <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 shadow-xs">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1b4994]">
                            <Users size={14} /> 총 누적 출근
                        </div>
                        <p className="mt-1.5 text-xl font-black tabular-nums text-[#0d2a5c]">{kpi.totalWorkDays}회</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 shadow-xs">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                            <Sparkles size={14} /> 추가지원 (초록)
                        </div>
                        <p className="mt-1.5 text-xl font-black tabular-nums text-emerald-800">{kpi.totalExtraSupports}회</p>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 shadow-xs">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
                            <AlertTriangle size={14} /> 인력 확인 필요일
                        </div>
                        <p className="mt-1.5 text-xl font-black tabular-nums text-rose-700">{kpi.shortageDayCount}일</p>
                    </div>
                </div>
            )}

            {/* 직원별 월간 집계표 */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                    <div>
                        <h4 className="text-sm font-black text-slate-900">
                            {year}년 {month}월 직원별 근무 · 휴무 · 추가지원 집계 ({rows.length}명)
                        </h4>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                            저장·확정된 주간 근무표를 바탕으로 한 달 누적 출근일, 휴무일, 추가지원(초록) 횟수를 자동 집계합니다.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value)}
                            aria-label="월간 집계 정렬 기준"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]"
                        >
                            <option value="default">팀 · 직군순</option>
                            <option value="extra">추가지원 많은 순</option>
                            <option value="work">출근일 많은 순</option>
                            <option value="off">휴무일 많은 순</option>
                        </select>
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1b4994] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0d2a5c]"
                        >
                            <Download size={13} /> 엑셀(CSV) 저장
                        </button>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                        <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold text-slate-600">
                                <th className="px-3 py-2.5">소속 팀</th>
                                <th className="px-3 py-2.5">직원명</th>
                                <th className="w-16 px-3 py-2.5 text-center">직군</th>
                                <th className="px-3 py-2.5">담당 노선</th>
                                <th className="w-20 px-3 py-2.5 text-center">출근일</th>
                                <th className="w-20 px-3 py-2.5 text-center">휴무일</th>
                                <th className="w-24 px-3 py-2.5 text-center">추가지원</th>
                                <th className="w-24 px-3 py-2.5 text-center">백업 대타</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {rows.map((row) => (
                                <tr key={row.emp.id} className="hover:bg-blue-50/30">
                                    <td className="px-3 py-2 font-semibold text-slate-600">{row.teamLabel}</td>
                                    <td className="px-3 py-2 font-black text-slate-900">{row.emp.name}</td>
                                    <td className="px-3 py-2 text-center">
                                        <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                            row.empType === 'base'
                                                ? 'bg-blue-50 text-[#1b4994]'
                                                : row.empType === 'sub'
                                                    ? 'bg-amber-50 text-amber-800'
                                                    : 'bg-slate-200 text-slate-700'
                                        }`}>
                                            {row.empType === 'base' ? '고정' : row.empType === 'sub' ? '백업' : '예비'}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2 text-slate-600">{row.routeText}</td>
                                    <td className="px-3 py-2 text-center font-black tabular-nums text-[#1b4994]">{row.workDays}일</td>
                                    <td className="px-3 py-2 text-center font-bold tabular-nums text-slate-600">{row.offDays}일</td>
                                    <td className="px-3 py-2 text-center">
                                        {row.extraSupportDays > 0 ? (
                                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black tabular-nums text-emerald-800">
                                                +{row.extraSupportDays}회
                                            </span>
                                        ) : (
                                            <span className="text-slate-300">0</span>
                                        )}
                                    </td>
                                    <td className="px-3 py-2 text-center">
                                        {row.backupCoverDays > 0 ? (
                                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black tabular-nums text-amber-800">
                                                {row.backupCoverDays}회
                                            </span>
                                        ) : (
                                            <span className="text-slate-300">0</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400">
                                        표시할 직원이 없습니다.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
