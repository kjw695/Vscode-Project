// src/admin/ManagerPermissionsCard.jsx
// 회사 대표(Owner)가 지역·팀별 팀장(중간 관리자)에게 담당 범위와 세부 권한을 설정·해제하는 카드 컴포넌트입니다.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Pencil, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAdminData } from './contexts/DataContext';
import { fetchMyOrganizationMembersWithUsername } from '../services/organizationExcelSettingsService';
import {
    DEFAULT_MANAGER_PERMISSIONS,
    listMyOrganizationManagers,
    removeMyOrganizationManager,
    upsertMyOrganizationManager
} from '../services/organizationManagerService';
import { showToast } from '../utils/toast';

const PERMISSION_ITEMS = [
    { key: 'schedule', label: '근무표 생성 · 수정 · 확정', shortLabel: '근무표' },
    { key: 'requests', label: '추가휴무 · 교환 요청 승인', shortLabel: '휴무승인' },
    { key: 'employees', label: '직원 · 고정휴무 관리', shortLabel: '직원' },
    { key: 'routes', label: '노선 · 우편번호 지도 관리', shortLabel: '노선·지도' }
];

function getTeamShiftLabel(team) {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? '야간' : '주간';
}

export default function ManagerPermissionsCard({ isOwner = false, isSharedMode = false }) {
    const { user } = useAuth();
    const { teams = [], regions: savedRegions = [] } = useAdminData();

    const [managers, setManagers] = useState([]);
    const [orgMembers, setOrgMembers] = useState([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [modal, setModal] = useState(null); // { isEdit, userId, scopeType, managedRegions, managedTeamIds, permissions }

    const availableRegions = useMemo(() => {
        const set = new Set();
        savedRegions.forEach((r) => {
            const clean = String(r || '').trim();
            if (clean) set.add(clean);
        });
        teams.forEach((t) => {
            const clean = String(t?.region || '기본 지역').trim() || '기본 지역';
            set.add(clean);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko'));
    }, [savedRegions, teams]);

    const loadManagersAndMembers = useCallback(async () => {
        if (!isOwner || !isSharedMode || !user?.id) return;
        setLoading(true);
        setErrorMsg('');
        try {
            const [mgrList, memberList] = await Promise.all([
                listMyOrganizationManagers(),
                fetchMyOrganizationMembersWithUsername().catch(() => [])
            ]);
            setManagers(Array.isArray(mgrList) ? mgrList : []);
            setOrgMembers(
                (Array.isArray(memberList) ? memberList : []).filter(
                    (m) => String(m.member_id) !== String(user.id)
                )
            );
        } catch (error) {
            setErrorMsg(error?.message || '팀장 권한 목록을 불러오지 못했습니다.');
        } finally {
            setLoading(false);
        }
    }, [isOwner, isSharedMode, user?.id]);

    useEffect(() => {
        loadManagersAndMembers();
    }, [loadManagersAndMembers]);

    if (!isOwner || !isSharedMode) return null;

    const assignedUserIdSet = new Set(managers.map((m) => String(m.user_id)));
    const candidateMembers = orgMembers.filter((m) => !assignedUserIdSet.has(String(m.member_id)));

    const openAddModal = () => {
        const firstCandidate = candidateMembers[0] || null;
        setModal({
            isEdit: false,
            userId: firstCandidate ? String(firstCandidate.member_id) : '',
            scopeType: availableRegions.length > 0 ? 'regions' : 'all',
            managedRegions: availableRegions.length > 0 ? [availableRegions[0]] : [],
            managedTeamIds: teams.length > 0 ? [String(teams[0].id)] : [],
            permissions: { ...DEFAULT_MANAGER_PERMISSIONS }
        });
    };

    const openEditModal = (mgr) => {
        setModal({
            isEdit: true,
            userId: String(mgr.user_id),
            displayName: mgr.display_name || '이름 미등록',
            scopeType: mgr.scope_type || 'regions',
            managedRegions: Array.isArray(mgr.managed_regions) ? mgr.managed_regions : [],
            managedTeamIds: Array.isArray(mgr.managed_team_ids) ? mgr.managed_team_ids.map(String) : [],
            permissions: {
                schedule: Boolean(mgr.permissions?.schedule),
                requests: Boolean(mgr.permissions?.requests),
                employees: Boolean(mgr.permissions?.employees),
                routes: Boolean(mgr.permissions?.routes)
            }
        });
    };

    const toggleRegion = (regionName) => {
        setModal((prev) => {
            if (!prev) return prev;
            const exists = prev.managedRegions.includes(regionName);
            return {
                ...prev,
                managedRegions: exists
                    ? prev.managedRegions.filter((r) => r !== regionName)
                    : [...prev.managedRegions, regionName]
            };
        });
    };

    const toggleTeamId = (teamIdStr) => {
        setModal((prev) => {
            if (!prev) return prev;
            const exists = prev.managedTeamIds.includes(teamIdStr);
            return {
                ...prev,
                managedTeamIds: exists
                    ? prev.managedTeamIds.filter((id) => id !== teamIdStr)
                    : [...prev.managedTeamIds, teamIdStr]
            };
        });
    };

    const togglePermission = (permKey) => {
        setModal((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                permissions: {
                    ...prev.permissions,
                    [permKey]: !prev.permissions[permKey]
                }
            };
        });
    };

    const handleSaveModal = async (event) => {
        event.preventDefault();
        if (!modal) return;
        if (!modal.userId) {
            window.alert('팀장으로 지정할 가입 직원을 선택해주세요.');
            return;
        }
        if (modal.scopeType === 'regions' && modal.managedRegions.length === 0) {
            window.alert('담당 지역을 1개 이상 선택해주세요.');
            return;
        }
        if (modal.scopeType === 'teams' && modal.managedTeamIds.length === 0) {
            window.alert('담당 팀을 1개 이상 선택해주세요.');
            return;
        }
        const hasAnyPerm = PERMISSION_ITEMS.some((p) => Boolean(modal.permissions?.[p.key]));
        if (!hasAnyPerm) {
            window.alert('최소 1개 이상의 관리 권한을 선택해주세요.');
            return;
        }

        setSaving(true);
        try {
            await upsertMyOrganizationManager({
                userId: modal.userId,
                scopeType: modal.scopeType,
                managedRegions: modal.managedRegions,
                managedTeamIds: modal.managedTeamIds,
                permissions: modal.permissions
            });
            showToast(modal.isEdit ? '팀장 권한 설정을 수정했습니다.' : '새 지역·팀장 권한을 부여했습니다.');
            setModal(null);
            await loadManagersAndMembers();
        } catch (error) {
            window.alert(error?.message || '팀장 권한을 저장하지 못했습니다.');
        } finally {
            setSaving(false);
        }
    };

    const handleRemoveManager = async (mgr) => {
        if (!window.confirm(`${mgr.display_name || '해당 직원'}의 팀장 권한을 해제할까요?\n(일반 기사 계정으로 복귀되며, 관리자 홈페이지 접근이 차단됩니다.)`)) {
            return;
        }
        try {
            await removeMyOrganizationManager(mgr.user_id);
            showToast(`${mgr.display_name || '직원'}의 팀장 권한을 해제했습니다.`);
            await loadManagersAndMembers();
        } catch (error) {
            window.alert(error?.message || '팀장 권한 해제에 실패했습니다.');
        }
    };

    const formatScopeLabel = (mgr) => {
        if (mgr.scope_type === 'all') return '전 지역 · 전 팀 (총괄)';
        if (mgr.scope_type === 'regions') {
            const regs = Array.isArray(mgr.managed_regions) ? mgr.managed_regions : [];
            return regs.length > 0 ? `지역: ${regs.join(', ')}` : '지역 미지정';
        }
        const tids = Array.isArray(mgr.managed_team_ids) ? mgr.managed_team_ids : [];
        const names = tids.map((id) => teams.find((t) => String(t.id) === String(id))?.name || id);
        return names.length > 0 ? `팀: ${names.join(', ')}` : '팀 미지정';
    };

    return (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 rounded-xl bg-indigo-50 p-2 text-indigo-600">
                        <ShieldCheck size={18} />
                    </span>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-black text-slate-900">지역 · 팀장 권한 관리</h2>
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">
                                {managers.length}명 지정됨
                            </span>
                        </div>
                        <p className="mt-0.5 text-xs leading-5 text-slate-500">
                            회사 규모에 맞게 팀장별로 <strong>담당 범위(전 지역 / 특정 지역 / 특정 팀)</strong>와 <strong>세부 권한(근무표·휴무승인·직원·노선)</strong>을 자유롭게 지정하세요.
                            팀장이 로그인하면 배정된 범위의 데이터만 보이며 타 지역 데이터와 회사 설정은 자동으로 차단됩니다.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={openAddModal}
                    disabled={candidateMembers.length === 0}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#1b4994] px-3.5 py-2 text-xs font-black text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                    <UserPlus size={14} /> 팀장 추가
                </button>
            </div>

            {errorMsg && (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                    {errorMsg}
                </div>
            )}

            {loading ? (
                <p className="mt-4 text-xs text-slate-400">팀장 권한 목록을 불러오는 중...</p>
            ) : managers.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center text-xs text-slate-500">
                    {orgMembers.length === 0
                        ? '아직 회사 초대 코드로 가입한 직원이 없습니다. 직원이 앱에서 회사에 가입하면 여기서 팀장으로 지정할 수 있습니다.'
                        : '지정된 팀장이 없습니다. 위의 [팀장 추가]를 눌러 지역·팀별 관리자를 지정해보세요.'}
                </div>
            ) : (
                <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {managers.map((mgr) => (
                        <div key={mgr.user_id} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                            <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-black text-slate-900">{mgr.display_name || '이름 미등록'}</span>
                                    {mgr.username && (
                                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500">
                                            {mgr.username}
                                        </code>
                                    )}
                                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-black text-[#1b4994]">
                                        {formatScopeLabel(mgr)}
                                    </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {PERMISSION_ITEMS.map((item) => {
                                        const enabled = Boolean(mgr.permissions?.[item.key]);
                                        return (
                                            <span
                                                key={item.key}
                                                className={`inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                                    enabled
                                                        ? 'bg-emerald-50 text-emerald-700'
                                                        : 'bg-slate-100 text-slate-400 line-through'
                                                }`}
                                            >
                                                {enabled && <Check size={10} />}
                                                {item.shortLabel}
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => openEditModal(mgr)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:border-[#1b4994] hover:text-[#1b4994]"
                                >
                                    <Pencil size={12} /> 권한 수정
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleRemoveManager(mgr)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100"
                                >
                                    <Trash2 size={12} /> 해제
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* 팀장 추가/수정 모달 */}
            {modal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="팀장 권한 설정"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
                >
                    <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <h3 className="flex items-center gap-2 text-base font-black text-slate-900">
                                <ShieldCheck size={18} className="text-[#1b4994]" />
                                {modal.isEdit ? `${modal.displayName} 권한 수정` : '새 지역 · 팀장 지정'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setModal(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="권한 설정 닫기"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveModal} className="space-y-4 overflow-y-auto p-5">
                            {!modal.isEdit && (
                                <div>
                                    <label className="mb-1 block text-xs font-black text-slate-700">팀장으로 지정할 직원 (가입 계정)</label>
                                    <select
                                        required
                                        value={modal.userId}
                                        onChange={(e) => setModal((prev) => ({ ...prev, userId: e.target.value }))}
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                    >
                                        <option value="">직원을 선택하세요</option>
                                        {candidateMembers.map((m) => (
                                            <option key={m.member_id} value={String(m.member_id)}>
                                                {m.member_display_name}{m.member_username ? ` (${m.member_username})` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div>
                                <label className="mb-1.5 block text-xs font-black text-slate-700">담당 범위</label>
                                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
                                    {[
                                        ['regions', '지역별'],
                                        ['teams', '팀별'],
                                        ['all', '전 지역(총괄)']
                                    ].map(([val, label]) => (
                                        <button
                                            key={val}
                                            type="button"
                                            onClick={() => setModal((prev) => ({ ...prev, scopeType: val }))}
                                            className={`rounded-lg py-2 transition ${
                                                modal.scopeType === val
                                                    ? 'bg-white text-[#1b4994] shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-800'
                                            }`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>

                                {modal.scopeType === 'regions' && (
                                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                                        {availableRegions.map((reg) => {
                                            const checked = modal.managedRegions.includes(reg);
                                            return (
                                                <button
                                                    key={reg}
                                                    type="button"
                                                    onClick={() => toggleRegion(reg)}
                                                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                                                        checked
                                                            ? 'border-[#1b4994] bg-blue-50 text-[#1b4994]'
                                                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    {checked && <Check size={12} />}
                                                    {reg}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                {modal.scopeType === 'teams' && (
                                    <div className="mt-2.5 max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2.5">
                                        {teams.map((team) => {
                                            const tid = String(team.id);
                                            const checked = modal.managedTeamIds.includes(tid);
                                            return (
                                                <label
                                                    key={tid}
                                                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleTeamId(tid)}
                                                        className="h-4 w-4 accent-[#1b4994]"
                                                    />
                                                    <span>
                                                        {(team.region || '기본 지역')} · {getTeamShiftLabel(team)} · <strong>{team.name}</strong>
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                )}

                                {modal.scopeType === 'all' && (
                                    <p className="mt-2 rounded-lg bg-blue-50/70 px-3 py-2 text-[11px] font-semibold text-[#0d2a5c]">
                                        회사의 모든 지역과 팀을 관리할 수 있습니다. (단, 회사 설정·팀장 지정·전체 백업은 대표 전용 유지)
                                    </p>
                                )}
                            </div>

                            <div>
                                <label className="mb-1.5 block text-xs font-black text-slate-700">허용할 세부 권한</label>
                                <div className="space-y-1.5 rounded-xl border border-slate-200 p-3">
                                    {PERMISSION_ITEMS.map((item) => (
                                        <label
                                            key={item.key}
                                            className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                        >
                                            <span>{item.label}</span>
                                            <input
                                                type="checkbox"
                                                checked={Boolean(modal.permissions?.[item.key])}
                                                onChange={() => togglePermission(item.key)}
                                                className="h-4 w-4 accent-[#1b4994]"
                                            />
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setModal(null)}
                                    className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-black text-slate-600 hover:bg-slate-50"
                                >
                                    취소
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="flex-1 rounded-xl bg-[#1b4994] py-2.5 text-xs font-black text-white hover:bg-[#0d2a5c] disabled:bg-slate-300"
                                >
                                    {saving ? '저장 중...' : '권한 저장'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </section>
    );
}
