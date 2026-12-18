// src/admin/AutoScheduleSettingsCard.jsx
import React, { useEffect, useState } from 'react';
import {
    CalendarClock,
    CheckCircle2,
    AlertTriangle,
    Play,
    Save,
    RotateCcw
} from 'lucide-react';
import {
    fetchMyOrganizationAutoScheduleConfig,
    saveMyOrganizationAutoScheduleConfig,
    triggerAutoScheduleNow
} from '../services/autoScheduleConfigService';

const WEEKDAY_OPTIONS = [
    { value: 0, label: '매주 일요일' },
    { value: 1, label: '매주 월요일' },
    { value: 2, label: '매주 화요일' },
    { value: 3, label: '매주 수요일' },
    { value: 4, label: '매주 목요일' },
    { value: 5, label: '매주 금요일' },
    { value: 6, label: '매주 토요일' }
];

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({
    value: h,
    label: `${String(h).padStart(2, '0')}:00 (한국 시각)`
}));

function formatTimestamp(isoString) {
    if (!isoString) return '아직 실행 이력 없음';
    try {
        const dt = new Date(isoString);
        return dt.toLocaleString('ko-KR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch {
        return String(isoString);
    }
}

/**
 * 회사 설정 화면에 포함되는 무인 주간 근무표 자동 생성 · 확정 설정 카드입니다.
 * 매주 지정한 요일·시간(KST)에 Supabase 서버가 다음 주 근무표를 자동 생성하고,
 * 경고가 0건인 팀만 자동 확정(경고 있는 팀은 임시저장 유지)하도록 설정할 수 있습니다.
 */
export default function AutoScheduleSettingsCard({ teams = [], isSharedMode = false }) {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [runningNow, setRunningNow] = useState(false);
    const [enabled, setEnabled] = useState(false);
    const [runWeekday, setRunWeekday] = useState(5);
    const [runHour, setRunHour] = useState(9);
    const [autoConfirmWhenNoWarnings, setAutoConfirmWhenNoWarnings] = useState(true);
    const [disabledTeamIds, setDisabledTeamIds] = useState([]);
    const [lastRunInfo, setLastRunInfo] = useState(null);
    const [feedback, setFeedback] = useState('');
    const [errorMsg, setErrorMsg] = useState('');

    const applyConfig = (cfg) => {
        if (!cfg) return;
        setEnabled(Boolean(cfg.enabled));
        setRunWeekday(Number.isInteger(Number(cfg.run_weekday)) ? Number(cfg.run_weekday) : 5);
        setRunHour(Number.isInteger(Number(cfg.run_hour)) ? Number(cfg.run_hour) : 9);
        setAutoConfirmWhenNoWarnings(cfg.auto_confirm_when_no_warnings !== false);
        setDisabledTeamIds(Array.isArray(cfg.disabled_team_ids) ? cfg.disabled_team_ids.map(String) : []);
        setLastRunInfo({
            lastRunAt: cfg.last_run_at || null,
            lastTargetWeekStart: cfg.last_target_week_start || null,
            lastRunStatus: cfg.last_run_status || null,
            lastRunSummary: cfg.last_run_summary || {}
        });
    };

    useEffect(() => {
        if (!isSharedMode) {
            setLoading(false);
            return undefined;
        }
        let active = true;
        setLoading(true);
        fetchMyOrganizationAutoScheduleConfig()
            .then((cfg) => {
                if (active) applyConfig(cfg);
            })
            .catch((err) => {
                if (active) setErrorMsg(err?.message || '자동 생성 설정을 불러오지 못했습니다.');
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [isSharedMode]);

    const toggleTeamIncluded = (teamId) => {
        const idStr = String(teamId);
        setDisabledTeamIds((prev) => (
            prev.includes(idStr)
                ? prev.filter((item) => item !== idStr)
                : [...prev, idStr]
        ));
    };

    const handleSave = async () => {
        setSaving(true);
        setFeedback('');
        setErrorMsg('');
        try {
            const saved = await saveMyOrganizationAutoScheduleConfig({
                enabled,
                runWeekday,
                runHour,
                autoConfirmWhenNoWarnings,
                disabledTeamIds
            });
            applyConfig(saved);
            setFeedback('자동 생성 · 확정 설정이 서버에 저장되었습니다.');
        } catch (err) {
            setErrorMsg(err?.message || '설정 저장에 실패했습니다.');
        } finally {
            setSaving(false);
        }
    };

    const handleRunNow = async () => {
        if (!window.confirm(
            '다가오는 다음 주(일~토) 근무표를 지금 서버에서 자동 생성·확정 실행할까요?\n(이미 확정된 팀은 건너뛰며, 경고가 있는 팀은 임시저장 상태로 유지됩니다.)'
        )) {
            return;
        }
        setRunningNow(true);
        setFeedback('');
        setErrorMsg('');
        try {
            // 현재 화면의 팀 ON/OFF 등 설정을 먼저 저장한 뒤 실행합니다.
            await saveMyOrganizationAutoScheduleConfig({
                enabled,
                runWeekday,
                runHour,
                autoConfirmWhenNoWarnings,
                disabledTeamIds
            });
            const response = await triggerAutoScheduleNow();
            const res = response?.result || {};
            const refreshed = await fetchMyOrganizationAutoScheduleConfig();
            applyConfig(refreshed);
            setFeedback(
                `다음 주(${res.weekStart || ''} ~ ${res.weekEnd || ''}) 실행 완료: ` +
                `자동 확정 ${res.confirmedCount || 0}팀 · 임시저장(경고 확인 필요) ${res.draftCount || 0}팀 · 건너뜀 ${res.skippedCount || 0}팀`
            );
        } catch (err) {
            setErrorMsg(err?.message || '즉시 실행 중 오류가 발생했습니다.');
        } finally {
            setRunningNow(false);
        }
    };

    const summary = lastRunInfo?.lastRunSummary || {};
    const teamResults = Array.isArray(summary.teamResults) ? summary.teamResults : [];

    return (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                    <div className="rounded-xl bg-blue-50 p-2 text-[#1b4994]">
                        <CalendarClock size={20} />
                    </div>
                    <div>
                        <h2 className="text-sm font-black text-slate-900 sm:text-base">
                            주간 근무표 무인 자동 생성 · 확정
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                            정한 요일과 시각에 서버가 자동으로 다음 주(일~토) 근무표를 생성하고, 경고가 없는 팀은 바로 확정해 직원 앱에 공유합니다.
                        </p>
                    </div>
                </div>

                {isSharedMode && (
                    <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                        <span className="text-xs font-extrabold text-slate-700">
                            {enabled ? '자동 실행 켜짐' : '자동 실행 꺼짐'}
                        </span>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            disabled={loading}
                            onClick={() => setEnabled((prev) => !prev)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                enabled ? 'bg-[#1b4994]' : 'bg-slate-300'
                            }`}
                        >
                            <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                    enabled ? 'translate-x-6' : 'translate-x-1'
                                }`}
                            />
                        </button>
                    </label>
                )}
            </div>

            {!isSharedMode ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs text-slate-500">
                    무인 서버 자동 생성·확정 기능은 <strong>관리자 계정 로그인(클라우드 동기화)</strong> 상태에서 사용할 수 있습니다.
                </div>
            ) : loading ? (
                <div className="mt-4 py-6 text-center text-xs text-slate-400">설정을 불러오는 중입니다...</div>
            ) : (
                <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                    {/* 요일 · 시각 선택 */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-bold text-slate-600">자동 생성 요일</label>
                            <select
                                value={runWeekday}
                                onChange={(e) => setRunWeekday(Number(e.target.value))}
                                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:border-[#1b4994] focus:bg-white sm:text-sm"
                            >
                                {WEEKDAY_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-bold text-slate-600">자동 생성 시각 (매시 정각 실행)</label>
                            <select
                                value={runHour}
                                onChange={(e) => setRunHour(Number(e.target.value))}
                                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:border-[#1b4994] focus:bg-white sm:text-sm"
                            >
                                {HOUR_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* 안전 확정 옵션 */}
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                        <input
                            type="checkbox"
                            checked={autoConfirmWhenNoWarnings}
                            onChange={(e) => setAutoConfirmWhenNoWarnings(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                        />
                        <div className="text-xs leading-5">
                            <span className="font-black text-emerald-900">안전 자동 확정 (권장)</span>
                            <p className="text-[11px] text-emerald-800/90">
                                백업 부족·미배정 경고가 <strong>0건인 팀만 자동 확정</strong>하고, 경고가 1건이라도 있는 팀은 <strong>임시저장(초안)</strong> 상태로 남겨 관리자가 빈 노선을 배정할 수 있게 합니다.
                            </p>
                        </div>
                    </label>

                    {/* 팀별 ON/OFF 체크 */}
                    <div>
                        <p className="mb-2 text-xs font-bold text-slate-600">
                            자동 생성 포함 팀 ({teams.length - disabledTeamIds.filter((id) => teams.some((t) => String(t.id) === id)).length}/{teams.length}개 팀)
                        </p>
                        {teams.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-400">
                                등록된 팀이 없습니다.
                            </p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {teams.map((team) => {
                                    const idStr = String(team.id);
                                    const isIncluded = !disabledTeamIds.includes(idStr);
                                    const shift = String(team.shift || team.work_shift || '').toLowerCase();
                                    const shiftLabel = shift === 'night' || shift === '야간' ? '야간' : '주간';
                                    return (
                                        <button
                                            key={idStr}
                                            type="button"
                                            onClick={() => toggleTeamIncluded(idStr)}
                                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                                                isIncluded
                                                    ? 'border-[#1b4994] bg-blue-50 text-[#0d2a5c]'
                                                    : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                                            }`}
                                        >
                                            <CheckCircle2 size={13} className={isIncluded ? 'text-[#1b4994]' : 'text-slate-300'} />
                                            <span>{team.region || '기본'} · {shiftLabel} · {team.name}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* 피드백 메시지 */}
                    {feedback && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                            {feedback}
                        </div>
                    )}
                    {errorMsg && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                            {errorMsg}
                        </div>
                    )}

                    {/* 액션 버튼 */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                            type="button"
                            disabled={saving || runningNow}
                            onClick={handleSave}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-4 py-2.5 text-xs font-black text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:opacity-50"
                        >
                            {saving ? <RotateCcw size={14} className="animate-spin" /> : <Save size={14} />}
                            자동 실행 설정 저장
                        </button>
                        <button
                            type="button"
                            disabled={saving || runningNow || teams.length === 0}
                            onClick={handleRunNow}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                        >
                            {runningNow ? <RotateCcw size={14} className="animate-spin" /> : <Play size={14} className="text-[#1b4994]" />}
                            다음 주 지금 바로 테스트 실행
                        </button>
                    </div>

                    {/* 최근 자동 실행 이력 */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-black text-slate-700">최근 서버 자동 실행 기록</span>
                            <span className="text-[11px] font-medium text-slate-500">
                                {formatTimestamp(lastRunInfo?.lastRunAt)}
                            </span>
                        </div>
                        {teamResults.length > 0 ? (
                            <div className="mt-2.5 space-y-1.5">
                                <p className="text-[11px] font-bold text-slate-600">
                                    대상 주차: {summary.weekStart} ~ {summary.weekEnd} · 확정 {summary.confirmedCount || 0}팀 · 임시저장 {summary.draftCount || 0}팀 · 건너뜀 {summary.skippedCount || 0}팀
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {teamResults.map((tr) => (
                                        <span
                                            key={tr.teamId}
                                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                                                tr.resultStatus === 'confirmed'
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : tr.resultStatus === 'draft'
                                                        ? 'bg-amber-100 text-amber-800'
                                                        : 'bg-slate-200 text-slate-600'
                                            }`}
                                        >
                                            {tr.resultStatus === 'draft' && <AlertTriangle size={11} />}
                                            <span>{tr.teamLabel}:</span>
                                            <span>
                                                {tr.resultStatus === 'confirmed'
                                                    ? '자동 확정'
                                                    : tr.resultStatus === 'draft'
                                                        ? `임시저장 (경고 ${tr.warningCount}건)`
                                                        : tr.resultStatus === 'skipped_confirmed'
                                                            ? '기존 확정 유지'
                                                            : '건너뜀'}
                                            </span>
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <p className="mt-1.5 text-[11px] text-slate-400">
                                설정을 켜고 저장하면 매주 지정한 요일·시각에 자동으로 실행 기록이 남습니다.
                            </p>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
