import React, { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Check, Copy, FileSpreadsheet, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAdminData } from './contexts/DataContext';
import { fetchMyVendorInfo } from '../services/teamService';
import {
    fetchMyOrganizationExcelSettings,
    saveMyOrganizationExcelSettings
} from '../services/organizationExcelSettingsService';
import AutoScheduleSettingsCard from './AutoScheduleSettingsCard';
import ManagerPermissionsCard from './ManagerPermissionsCard';

function getTeamShift(team) {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? '야간' : '주간';
}

/**
 * 사업자등록번호 숫자 10자리를 화면 표시용 '000-00-00000' 형식으로 변환합니다.
 * (저장 및 엑셀 출력에는 항상 하이픈 없는 숫자 10자리만 사용합니다.)
 */
function formatBusinessNumberDisplay(rawDigits) {
    const digits = String(rawDigits || '').replace(/[^0-9]/g, '').slice(0, 10);
    if (digits.length <= 3) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

export default function ExcelScheduleSettings({ onBack, embedded = false, onOpenImportModal = null }) {
    const { user, profile } = useAuth();
    const { teams = [], setTeams, scope } = useAdminData();
    const [isLoading, setIsLoading] = useState(true);
    const [isSavingBusinessNumber, setIsSavingBusinessNumber] = useState(false);
    const [isOwner, setIsOwner] = useState(false);
    const [vendor, setVendor] = useState(null);
    const [copiedInvite, setCopiedInvite] = useState(false);
    const [businessNumber, setBusinessNumber] = useState('');
    const [selectedTeamId, setSelectedTeamId] = useState(() => teams[0]?.id ?? '');
    const [loadError, setLoadError] = useState('');
    const [notice, setNotice] = useState('');

    useEffect(() => {
        if (teams.length > 0 && !teams.some((team) => String(team.id) === String(selectedTeamId))) {
            setSelectedTeamId(teams[0].id);
        }
    }, [teams, selectedTeamId]);

    useEffect(() => {
        let active = true;
        const load = async () => {
            if (!user?.id) {
                setLoadError('로그인한 회사 관리자 계정을 확인할 수 없습니다.');
                setIsLoading(false);
                return;
            }
            try {
                const vendorInfo = await fetchMyVendorInfo(user.id);
                if (!active) return;
                setVendor(vendorInfo?.vendor || null);
                const owner = vendorInfo?.role === 'owner';
                setIsOwner(owner);
                if (!owner) {
                    setLoadError('사업자등록번호는 회사 소유자 계정에서만 등록할 수 있습니다.');
                    setIsLoading(false);
                    return;
                }
                const settings = await fetchMyOrganizationExcelSettings();
                if (!active) return;
                setBusinessNumber(String(settings?.business_registration_number || '').replace(/[^0-9]/g, ''));
                setLoadError('');
            } catch (error) {
                console.error('엑셀 근무표 설정을 불러오지 못했습니다.', error);
                if (active) setLoadError(error?.message || '회사 설정을 불러오지 못했습니다. Supabase 설정을 확인해주세요.');
            } finally {
                if (active) setIsLoading(false);
            }
        };
        load();
        return () => { active = false; };
    }, [user?.id]);

    const selectedTeam = teams.find((team) => String(team.id) === String(selectedTeamId)) || null;

    const handleSaveBusinessNumber = async () => {
        const normalized = businessNumber.replace(/[^0-9]/g, '');
        if (normalized.length !== 10) {
            window.alert('사업자등록번호 숫자 10자리를 입력해주세요.');
            return;
        }
        setIsSavingBusinessNumber(true);
        try {
            await saveMyOrganizationExcelSettings(normalized);
            setBusinessNumber(normalized);
            setNotice('사업자등록번호를 회사 설정에 저장했습니다.');
        } catch (error) {
            console.error('사업자등록번호 저장 실패:', error);
            window.alert(error?.message || '사업자등록번호를 저장하지 못했습니다.');
        } finally {
            setIsSavingBusinessNumber(false);
        }
    };

    const updateCampName = (value) => {
        if (!selectedTeam) return;
        setTeams((previous) => previous.map((team) =>
            String(team.id) === String(selectedTeam.id)
                ? { ...team, excelCampName: value }
                : team
        ));
    };

    const handleCopyInviteCode = async () => {
        const code = String(vendor?.invite_code || '').trim();
        if (!code) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
                setCopiedInvite(true);
                window.setTimeout(() => setCopiedInvite(false), 2000);
            } else {
                window.prompt('초대 코드를 복사하세요.', code);
            }
        } catch (error) {
            window.prompt('초대 코드를 복사하세요.', code);
        }
    };

    if (isLoading) {
        return (
            <div className={`${embedded ? 'py-20 ' : 'admin-safe-top min-h-screen '}flex items-center justify-center bg-[#f4f6f9] p-6 text-sm font-semibold text-slate-500`}>
                회사 및 엑셀 업로드 설정을 불러오는 중입니다…
            </div>
        );
    }

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'sticky top-0 z-20 border-b'} flex flex-wrap items-center justify-between gap-3 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                <div className="flex min-w-0 items-center gap-2">
                    {!embedded && (
                        <button onClick={onBack} className="rounded-full p-2 text-slate-600 hover:bg-slate-100" aria-label="관리자 화면으로 돌아가기">
                            <ArrowLeft size={22} />
                        </button>
                    )}
                    <div className="min-w-0">
                        <h1 className="flex items-center gap-2 text-lg font-black text-slate-900 sm:text-xl">
                            <FileSpreadsheet size={20} className="text-[#1b4994]" />
                            회사 설정 · 엑셀 업로드 양식
                        </h1>
                        <p className="mt-0.5 text-xs text-slate-500">회사 기본 정보, 직원 초대 코드, 사업자등록번호, 엑셀 일괄 등록 및 자동 근무표를 관리합니다.</p>
                    </div>
                </div>
                {onOpenImportModal && (
                    <button
                        type="button"
                        onClick={onOpenImportModal}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1b4994] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0d2a5c]"
                    >
                        <Upload size={14} /> 엑셀 · CSV 일괄 등록
                    </button>
                )}
            </header>

            <main className={`flex w-full flex-1 flex-col gap-4 ${embedded ? 'mt-4 pb-10' : 'mx-auto max-w-3xl p-3 pb-8 sm:p-5'}`}>
                {loadError && (
                    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                        {loadError}
                    </section>
                )}

                {!isOwner ? (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 pb-4 sm:grid-cols-2">
                            <div>
                                <p className="text-xs font-bold text-slate-500">업체명</p>
                                <p className="mt-1 text-base font-black text-slate-900">{vendor?.name || '회사명 미등록'}</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-slate-500">관리자</p>
                                <p className="mt-1 text-base font-black text-slate-900">{profile?.full_name || user?.email || '관리자'}</p>
                            </div>
                        </div>
                        <div className="pt-5 text-center">
                            <Building2 className="mx-auto text-slate-400" size={28} />
                            <h2 className="mt-2 font-black">회사 소유자 권한이 필요합니다.</h2>
                            <p className="mt-1 text-xs leading-5 text-slate-500">회사 공통 사업자등록번호는 회사 소유자 계정에서만 설정할 수 있습니다.</p>
                            {!embedded && (
                                <button onClick={onBack} className="mt-4 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-bold text-white">관리자 화면으로 돌아가기</button>
                            )}
                        </div>
                    </section>
                ) : (
                    <>
                        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                        {/* 회사 · 관리자 · 초대 코드 · 사업자등록번호 통합 카드 */}
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                            <h2 className="flex items-center gap-2 font-black text-slate-900">
                                <Building2 size={18} className="text-[#1b4994]" />
                                회사 · 관리자 정보
                            </h2>

                            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                                    <p className="text-[11px] font-bold text-slate-500">등록된 업체명</p>
                                    <p className="mt-0.5 truncate text-sm font-black text-slate-900">{vendor?.name || '회사명 미등록'}</p>
                                </div>
                                <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                                    <p className="text-[11px] font-bold text-slate-500">관리자</p>
                                    <p className="mt-0.5 truncate text-sm font-black text-slate-900">{profile?.full_name || user?.email || '관리자'}</p>
                                </div>
                            </div>

                            {vendor?.invite_code && (
                                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2.5">
                                    <div className="min-w-0">
                                        <p className="text-[11px] font-bold text-blue-800">직원 합류 초대 코드</p>
                                        <code className="text-sm font-black tracking-widest text-[#0d2a5c]">{vendor.invite_code}</code>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleCopyInviteCode}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1b4994] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#0d2a5c]"
                                    >
                                        {copiedInvite ? <Check size={14} /> : <Copy size={14} />}
                                        {copiedInvite ? '복사됨' : '복사'}
                                    </button>
                                </div>
                            )}

                            <div className="mt-4 border-t border-slate-100 pt-4">
                                <label className="block text-xs font-bold text-slate-600">사업자등록번호</label>
                                <div className="mt-1.5 flex gap-2">
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={12}
                                        value={formatBusinessNumberDisplay(businessNumber)}
                                        onChange={(event) => setBusinessNumber(event.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                                        placeholder="예: 801-14-00958"
                                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold tracking-wider outline-none focus:border-[#1b4994] focus:bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleSaveBusinessNumber}
                                        disabled={isSavingBusinessNumber || businessNumber.length !== 10}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#1b4994] px-3.5 py-2.5 text-xs font-black text-white hover:bg-[#0d2a5c] disabled:cursor-not-allowed disabled:bg-slate-300 sm:px-4"
                                    >
                                        <Check size={16} /> {isSavingBusinessNumber ? '저장 중' : '저장'}
                                    </button>
                                </div>
                                <p className="mt-2 text-xs leading-5 text-slate-500">한 번 저장하면 엑셀 근무표의 모든 행에 자동으로 입력됩니다.</p>
                            </div>
                        </section>

                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                            <h2 className="font-black text-slate-900">팀별 캠프명</h2>
                            <p className="mt-1 text-xs leading-5 text-slate-500">엑셀 다운로드·업로드 양식의 ‘캠프명’ 열에 들어갈 값입니다. 영문 코드(예: CJU1)나 한글명 등 실제 제출 양식에 맞춰 입력하세요.</p>
                            <label className="mt-4 block text-xs font-bold text-slate-600">팀 선택</label>
                            <select
                                value={selectedTeamId}
                                onChange={(event) => setSelectedTeamId(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                            >
                                {teams.map((team) => (
                                    <option key={team.id} value={team.id}>
                                        {(team.region || '기본 지역') + ' · ' + getTeamShift(team) + ' · ' + (team.name || '팀')}
                                    </option>
                                ))}
                            </select>
                            {selectedTeam && (
                                <div className="mt-3">
                                    <label className="block text-xs font-bold text-slate-600">엑셀 캠프명</label>
                                    <input
                                        value={selectedTeam.excelCampName ?? selectedTeam.campName ?? selectedTeam.region ?? selectedTeam.name ?? ''}
                                        onChange={(event) => updateCampName(event.target.value)}
                                        placeholder="예: 청주1 또는 CJU1"
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                    />
                                    <p className="mt-1 text-[11px] text-emerald-700">입력한 값 그대로 팀 정보에 자동 저장됩니다.</p>
                                </div>
                            )}
                            {teams.length === 0 && <p className="mt-3 text-xs text-amber-700">먼저 팀 및 지역 설정에서 팀을 등록해주세요.</p>}
                        </section>
                        </div>

                        {notice && (
                            <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800">
                                <Check size={15} /> {notice}
                            </div>
                        )}
                    </>
                )}

                <ManagerPermissionsCard
                    isOwner={isOwner}
                    isSharedMode={scope === 'shared' && Boolean(user?.id)}
                />

                <AutoScheduleSettingsCard
                    teams={teams}
                    isSharedMode={scope === 'shared' && Boolean(user?.id)}
                />
            </main>
        </div>
    );
}
