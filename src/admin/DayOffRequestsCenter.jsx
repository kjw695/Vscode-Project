import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Send,
    RefreshCw,
    CheckCircle2,
    XCircle,
    History,
    Clock3,
    Filter,
    AlertCircle
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { useAdminData } from './contexts/DataContext';

function getTeamDisplayLabel(team) {
    if (!team) return '팀 미지정';
    const shiftRaw = String(team.shift || team.workShift || team.work_shift || '').toLowerCase();
    const shift = shiftRaw === 'night' || shiftRaw === '야간' ? '야간' : '주간';
    return [team.region || '기본 지역', shift, team.name || '팀'].join(' · ');
}

/**
 * 회사 전체 팀(또는 선택한 특정 팀)의 대기 중인 추가휴무 승인 요청과
 * 직원 간 휴무 교환·추가휴무 전체 처리 감사 이력을 통합 관리하는 페이지입니다.
 */
export default function DayOffRequestsCenter({ onPendingCountChange }) {
    const { teams = [], scope, organizationId } = useAdminData();
    const [selectedTeamFilter, setSelectedTeamFilter] = useState('all');
    const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'history'
    const [pendingRequests, setPendingRequests] = useState([]);
    const [historyRows, setHistoryRows] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [busyId, setBusyId] = useState(null);
    const [notice, setNotice] = useState('');
    const [errorMessage, setErrorMessage] = useState('');

    const targetTeams = useMemo(() => {
        if (selectedTeamFilter === 'all') return teams;
        return teams.filter((team) => String(team.id) === String(selectedTeamFilter));
    }, [teams, selectedTeamFilter]);

    const loadAllRequestsData = useCallback(async () => {
        if (scope !== 'shared' || !organizationId) {
            setPendingRequests([]);
            setHistoryRows([]);
            if (onPendingCountChange) onPendingCountChange(0);
            return;
        }

        setIsLoading(true);
        setErrorMessage('');
        try {
            // 팀 ID가 변경·삭제된 요청도 누락되지 않도록 조직 전체(p_team_id: null)를 한 번에 조회합니다.
            const { data: pendingData, error: pendingError } = await supabase.rpc(
                'list_pending_organization_extra_day_off_requests',
                { p_team_id: null }
            );
            if (pendingError) throw pendingError;

            const mergedPending = (Array.isArray(pendingData) ? pendingData : [])
                .map((row) => {
                    const matchedTeam = teams.find((t) => String(t.id) === String(row.team_id));
                    return {
                        ...row,
                        _teamId: String(row.team_id || ''),
                        _teamLabel: row.team_label || getTeamDisplayLabel(matchedTeam)
                    };
                })
                .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

            setPendingRequests(mergedPending);
            if (onPendingCountChange) onPendingCountChange(mergedPending.length);

            const { data: historyData, error: historyError } = await supabase.rpc(
                'list_my_organization_day_off_request_history',
                { p_team_id: null, p_limit: 80 }
            );
            if (historyError) throw historyError;

            const seenKeys = new Set();
            const mergedHistory = (Array.isArray(historyData) ? historyData : [])
                .map((row) => {
                    const matchedTeam = teams.find((t) => String(t.id) === String(row.team_id));
                    return {
                        ...row,
                        _teamId: String(row.team_id || ''),
                        _teamLabel: row.team_label || getTeamDisplayLabel(matchedTeam)
                    };
                })
                .filter((row) => {
                    const key = `${row.request_type}:${row.id}`;
                    if (seenKeys.has(key)) return false;
                    seenKeys.add(key);
                    return true;
                })
                .sort((a, b) => (
                    new Date(b.responded_at || b.created_at || 0) -
                    new Date(a.responded_at || a.created_at || 0)
                ));

            setHistoryRows(mergedHistory);
        } catch (error) {
            console.error('[DayOffRequestsCenter] 휴무 요청 통합 조회 실패:', error);
            setErrorMessage(error?.message || '휴무 요청 내역을 불러오지 못했습니다.');
        } finally {
            setIsLoading(false);
        }
    }, [organizationId, scope, teams, onPendingCountChange]);

    useEffect(() => {
        loadAllRequestsData();
        // 15초 주기 안전 폴링 + 탭 포커스 복귀 즉시 갱신
        const timer = window.setInterval(loadAllRequestsData, 15000);
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') loadAllRequestsData();
        };
        document.addEventListener('visibilitychange', handleVisibility);

        // Supabase Realtime 구독으로 앱에서 휴무 요청 발생 시 새로고침 없이 즉시 반영
        let channel = null;
        if (scope === 'shared' && organizationId && typeof supabase?.channel === 'function') {
            channel = supabase
                .channel(`day-off-requests-center-${organizationId}`)
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'organization_extra_day_off_requests' },
                    () => { loadAllRequestsData(); }
                )
                .subscribe();
        }

        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', handleVisibility);
            if (channel && typeof supabase?.removeChannel === 'function') {
                supabase.removeChannel(channel);
            }
        };
    }, [loadAllRequestsData, scope, organizationId]);

    const handleRespond = async (request, response) => {
        const approving = response === 'approved';
        const promptText = approving
            ? `${request.requested_date} / ${request.employee_name} 직원의 추가휴무를 승인할까요?\n승인 시 해당 주 확정 근무표와 백업 배정에 즉시 반영됩니다.`
            : `${request.employee_name} 직원의 ${request.requested_date} 추가휴무 요청을 거절할까요?`;
        if (!window.confirm(promptText)) return;

        setBusyId(request.id);
        setNotice('');
        setErrorMessage('');
        try {
            const { data, error } = await supabase.rpc('respond_to_extra_day_off_request', {
                p_request_id: request.id,
                p_response: response
            });
            if (error) throw error;

            if (approving) {
                const shortageNote = data?.has_shortage
                    ? ' (백업 인원이 부족하여 근무표에서 인력 보완 확인이 필요합니다.)'
                    : ' (근무표 및 백업 배정이 자동 갱신되었습니다.)';
                setNotice(`${request.employee_name} 직원의 ${request.requested_date} 추가휴무를 승인했습니다.${shortageNote}`);
            } else {
                setNotice(`${request.employee_name} 직원의 추가휴무 요청을 거절했습니다.`);
            }

            await loadAllRequestsData();
        } catch (error) {
            console.error('[DayOffRequestsCenter] 요청 처리 실패:', error);
            setErrorMessage(error?.message || '요청을 처리하지 못했습니다.');
        } finally {
            setBusyId(null);
        }
    };

    const visiblePending = useMemo(() => {
        if (selectedTeamFilter === 'all') return pendingRequests;
        return pendingRequests.filter((item) => String(item._teamId) === String(selectedTeamFilter));
    }, [pendingRequests, selectedTeamFilter]);

    const visibleHistory = useMemo(() => {
        if (selectedTeamFilter === 'all') return historyRows;
        return historyRows.filter((item) => String(item._teamId) === String(selectedTeamFilter));
    }, [historyRows, selectedTeamFilter]);

    const statusBadgeMap = {
        pending: { label: '승인 대기', cls: 'bg-amber-100 text-amber-800' },
        approved: { label: '승인 완료', cls: 'bg-emerald-100 text-emerald-700' },
        accepted: { label: '교환 완료', cls: 'bg-sky-100 text-sky-800' },
        declined: { label: '거절됨', cls: 'bg-rose-100 text-rose-700' },
        cancelled: { label: '취소됨', cls: 'bg-slate-200 text-slate-600' }
    };

    return (
        <div className="flex w-full flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
            {/* 상단 타이틀 & 필터 툴바 */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 rounded-xl shadow-sm">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-xl font-black text-slate-900">요청 내역</h1>
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-black text-rose-700">
                            대기 {pendingRequests.length}건
                        </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                        전 팀의 추가휴무 승인 요청과 직원 간 휴무 교환 처리 내역을 한곳에서 확인하고 승인합니다.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                        <Filter size={14} className="text-slate-400" />
                        <select
                            value={selectedTeamFilter}
                            onChange={(e) => setSelectedTeamFilter(e.target.value)}
                            aria-label="팀 필터 선택"
                            className="bg-transparent font-bold text-slate-700 outline-none"
                        >
                            <option value="all">전체 팀 ({teams.length}개)</option>
                            {teams.map((team) => (
                                <option key={team.id} value={team.id}>
                                    {getTeamDisplayLabel(team)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <button
                        type="button"
                        onClick={loadAllRequestsData}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                        <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                        새로고침
                    </button>
                </div>
            </div>

            {scope !== 'shared' && (
                <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
                    <AlertCircle size={18} className="shrink-0 text-amber-600" />
                    <span>현재 기기 단독(로컬) 모드입니다. 회사 공용 서버가 연결되면 직원 앱에서 보낸 실시간 휴무 요청이 이곳에 표시됩니다.</span>
                </div>
            )}

            {notice && (
                <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
                    {notice}
                </div>
            )}
            {errorMessage && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
                    {errorMessage}
                </div>
            )}

            {/* 탭 전환: 승인 대기 요청 / 전체 처리 이력 */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 pt-3">
                    <div className="flex gap-4">
                        <button
                            type="button"
                            onClick={() => setActiveTab('pending')}
                            className={`flex items-center gap-1.5 border-b-2 pb-3 text-sm font-black transition-colors ${
                                activeTab === 'pending'
                                    ? 'border-[#1b4994] text-[#0d2a5c]'
                                    : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                        >
                            <Send size={15} />
                            <span>승인 대기 요청</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-extrabold text-slate-700">
                                {visiblePending.length}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('history')}
                            className={`flex items-center gap-1.5 border-b-2 pb-3 text-sm font-black transition-colors ${
                                activeTab === 'history'
                                    ? 'border-[#1b4994] text-[#0d2a5c]'
                                    : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                        >
                            <History size={15} />
                            <span>전체 처리 이력</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-extrabold text-slate-700">
                                {visibleHistory.length}
                            </span>
                        </button>
                    </div>
                    <span className="hidden pb-3 text-xs text-slate-400 sm:inline">
                        조회 대상: {targetTeams.length}개 팀
                    </span>
                </div>

                {activeTab === 'pending' ? (
                    <div className="p-4 sm:p-5">
                        {isLoading && visiblePending.length === 0 ? (
                            <p className="py-12 text-center text-sm text-slate-400">승인 대기 요청을 확인하고 있습니다...</p>
                        ) : visiblePending.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-14 text-center">
                                <CheckCircle2 size={32} className="mx-auto mb-2 text-emerald-400" />
                                <p className="text-sm font-bold text-slate-700">현재 대기 중인 추가휴무 요청이 없습니다.</p>
                                <p className="mt-1 text-xs text-slate-400">직원이 앱에서 추가휴무를 신청하면 실시간으로 이곳에 접수됩니다.</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[640px] border-collapse text-left text-xs sm:text-sm">
                                    <thead>
                                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase text-slate-500">
                                            <th className="px-4 py-3">신청 직원</th>
                                            <th className="px-4 py-3">소속 팀</th>
                                            <th className="px-4 py-3">희망 휴무일</th>
                                            <th className="px-4 py-3">사유</th>
                                            <th className="px-4 py-3">신청 시각</th>
                                            <th className="px-4 py-3 text-right">승인 처리</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {visiblePending.map((req) => (
                                            <tr key={req.id} className="hover:bg-slate-50/80">
                                                <td className="px-4 py-3.5 font-black text-slate-900">
                                                    {req.employee_name || '직원'}
                                                </td>
                                                <td className="px-4 py-3.5 font-semibold text-slate-600">
                                                    {req._teamLabel}
                                                </td>
                                                <td className="px-4 py-3.5">
                                                    <span className="rounded-md bg-blue-50 px-2.5 py-1 font-black text-[#1b4994]">
                                                        {req.requested_date}
                                                    </span>
                                                </td>
                                                <td className="max-w-xs truncate px-4 py-3.5 text-slate-600" title={req.note || ''}>
                                                    {req.note || <span className="text-slate-300">사유 미입력</span>}
                                                </td>
                                                <td className="px-4 py-3.5 text-xs text-slate-400">
                                                    {req.created_at ? new Date(req.created_at).toLocaleString('ko-KR') : '-'}
                                                </td>
                                                <td className="px-4 py-3.5 text-right">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            disabled={busyId === req.id}
                                                            onClick={() => handleRespond(req, 'approved')}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-[#1b4994] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0d2a5c] disabled:opacity-50"
                                                        >
                                                            <CheckCircle2 size={13} />
                                                            승인
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={busyId === req.id}
                                                            onClick={() => handleRespond(req, 'declined')}
                                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                                                        >
                                                            <XCircle size={13} />
                                                            거절
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="p-4 sm:p-5">
                        {isLoading && visibleHistory.length === 0 ? (
                            <p className="py-12 text-center text-sm text-slate-400">처리 이력을 불러오는 중...</p>
                        ) : visibleHistory.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-14 text-center">
                                <Clock3 size={30} className="mx-auto mb-2 text-slate-300" />
                                <p className="text-sm font-bold text-slate-600">표시할 휴무 요청 처리 이력이 없습니다.</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[680px] border-collapse text-left text-xs sm:text-sm">
                                    <thead>
                                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase text-slate-500">
                                            <th className="px-4 py-3">구분</th>
                                            <th className="px-4 py-3">소속 팀</th>
                                            <th className="px-4 py-3">대상 직원</th>
                                            <th className="px-4 py-3">대상 날짜</th>
                                            <th className="px-4 py-3">사유</th>
                                            <th className="px-4 py-3">처리 시각</th>
                                            <th className="px-4 py-3 text-right">상태</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {visibleHistory.map((row) => {
                                            const isExchange = row.request_type === 'day_off_exchange';
                                            const badge = statusBadgeMap[row.status] || {
                                                label: row.status,
                                                cls: 'bg-slate-100 text-slate-600'
                                            };
                                            return (
                                                <tr key={`${row.request_type}:${row.id}`} className="hover:bg-slate-50/80">
                                                    <td className="px-4 py-3 font-bold">
                                                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                                                            isExchange ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700'
                                                        }`}
                                                        >
                                                            {isExchange ? '휴무 교환' : '추가휴무'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-xs font-semibold text-slate-600">
                                                        {row._teamLabel}
                                                    </td>
                                                    <td className="px-4 py-3 font-bold text-slate-800">
                                                        {isExchange
                                                            ? `${row.requester_name || '신청자'} → ${row.receiver_name || '상대자'}`
                                                            : (row.requester_name || '직원')}
                                                    </td>
                                                    <td className="px-4 py-3 font-semibold text-slate-700">
                                                        {isExchange
                                                            ? `${row.source_date} ↔ ${row.target_date}`
                                                            : row.source_date}
                                                    </td>
                                                    <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-500">
                                                        {row.note || '-'}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs text-slate-400">
                                                        {row.responded_at
                                                            ? new Date(row.responded_at).toLocaleString('ko-KR')
                                                            : (row.created_at ? new Date(row.created_at).toLocaleString('ko-KR') : '-')}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${badge.cls}`}>
                                                            {badge.label}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
