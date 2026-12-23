// src/admin/ScheduleImportWizardModal.jsx
import React, { useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Building2,
    Calendar,
    CheckCircle2,
    FileSpreadsheet,
    Layers,
    RotateCcw,
    Truck,
    Upload,
    Users,
    X
} from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import {
    fetchMyOrganizationMembersWithUsername,
    saveMyOrganizationExcelSettings
} from '../services/organizationExcelSettingsService';
import {
    fetchMyOrganizationWeeklySchedules,
    saveMyOrganizationWeeklySchedule
} from '../services/organizationScheduleService';
import { createMyOrganizationAdminBackup } from '../services/teamService';
import {
    applyImportedSchedulePlan,
    readAndAnalyzeScheduleFile,
    splitCommaTokens
} from './utils/weeklyScheduleImport';

const WORK_DAY_OPTIONS = [6, 5, 4, 3, 2, 1];

/**
 * 근무 패턴 문자열('주 5일', '격주 5일' 등)에서 기본 일수(1~6)와 격주 여부를 파싱합니다.
 */
function parsePatternMeta(patternStr) {
    const raw = String(patternStr || '주 5일');
    const isBiweekly = raw.includes('격주');
    const match = raw.match(/[1-6]/);
    const days = match ? Number(match[0]) : 5;
    return { days, isBiweekly };
}

function buildPatternString(days, isBiweekly) {
    const safeDays = Math.max(1, Math.min(6, Number(days) || 5));
    return isBiweekly ? `격주 ${safeDays}일` : `주 ${safeDays}일`;
}

function formatBizNumberDisplay(digits) {
    const clean = String(digits || '').replace(/[^0-9]/g, '');
    if (clean.length !== 10) return clean;
    return `${clean.slice(0, 3)}-${clean.slice(3, 5)}-${clean.slice(5)}`;
}

/**
 * 근무표 다운로드 양식(.xlsx / .csv)을 역으로 업로드하여
 * 사업자등록번호, 지역·캠프(팀), 노선, 고정/백업 직원, 주간 근무표 초안을 한 번에 자동 등록하는 마법사 모달입니다.
 */
export default function ScheduleImportWizardModal({
    isOpen,
    onClose,
    onJumpToImportedSchedule,
    onNavigate
}) {
    const {
        regions = [],
        setRegions,
        teams = [],
        setTeams,
        employees = [],
        setEmployees,
        routes = [],
        setRoutes,
        scope,
        organizationId,
        organizationRole
    } = useAdminData();

    const fileInputRef = useRef(null);
    const modalBodyRef = useRef(null);
    const employeeSectionRef = useRef(null);
    const nameInputRefs = useRef({});
    const routeInputRefs = useRef({});
    const [step, setStep] = useState('upload');
    const [isDragging, setIsDragging] = useState(false);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [isApplying, setIsApplying] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');

    const [plan, setPlan] = useState(null);
    const [campFilter, setCampFilter] = useState('all');
    const [saveBizNumber, setSaveBizNumber] = useState(true);
    const [includeWeeklySchedule, setIncludeWeeklySchedule] = useState(true);
    const [applyResult, setApplyResult] = useState(null);

    const resetWizard = () => {
        setStep('upload');
        setIsDragging(false);
        setIsAnalyzing(false);
        setIsApplying(false);
        setErrorMessage('');
        setPlan(null);
        setCampFilter('all');
        setSaveBizNumber(true);
        setIncludeWeeklySchedule(true);
        setApplyResult(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleClose = () => {
        if (isAnalyzing || isApplying) return;
        resetWizard();
        onClose?.();
    };

    const handleProcessFile = async (file) => {
        if (!file) return;
        setErrorMessage('');
        setIsAnalyzing(true);

        try {
            let orgMembers = [];
            if (scope === 'shared' && organizationRole === 'owner') {
                try {
                    orgMembers = await fetchMyOrganizationMembersWithUsername();
                } catch (memberError) {
                    // 가입 멤버 목록 조회 실패 시에도 엑셀/CSV 자체 분석은 정상 진행합니다.
                    orgMembers = [];
                }
            }

            const analyzed = await readAndAnalyzeScheduleFile(file, {
                existingRegions: regions,
                existingTeams: teams,
                existingEmployees: employees,
                existingRoutes: routes,
                organizationMembers: orgMembers
            });

            // 고정 기사의 담당 노선 편집을 위해 텍스트 입력 필드를 초기화합니다.
            const hydratedEmployees = analyzed.employees.map((emp) => ({
                ...emp,
                routeInputText: (emp.assignedRoutes || []).join(', ')
            }));

            setPlan({
                ...analyzed,
                employees: hydratedEmployees
            });
            setCampFilter('all');
            setSaveBizNumber(Boolean(analyzed.businessRegistrationNumber));
            setStep('review');
        } catch (error) {
            setErrorMessage(error?.message || '파일을 분석하는 중 문제가 발생했습니다.');
        } finally {
            setIsAnalyzing(false);
        }
    };

    const handleFileInputChange = (event) => {
        const picked = event.target.files?.[0];
        if (picked) {
            handleProcessFile(picked);
        }
    };

    const handleDrop = (event) => {
        event.preventDefault();
        setIsDragging(false);
        const dropped = event.dataTransfer?.files?.[0];
        if (dropped) {
            handleProcessFile(dropped);
        }
    };

    const updateTeamPlan = (campKey, patch) => {
        setPlan((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                teams: prev.teams.map((team) =>
                    team.campKey === campKey ? { ...team, ...patch } : team
                )
            };
        });
    };

    const updateEmployeePlan = (empKey, patch) => {
        setPlan((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                employees: prev.employees.map((emp) => {
                    if (emp.key !== empKey) return emp;
                    const merged = { ...emp, ...patch };
                    if (patch.routeInputText !== undefined) {
                        merged.assignedRoutes = splitCommaTokens(patch.routeInputText);
                    }
                    if (patch.type === 'sub' || patch.type === 'standby') {
                        merged.assignedRoutes = [];
                    } else if (patch.type === 'base' && merged.assignedRoutes.length === 0 && merged.routeInputText) {
                        merged.assignedRoutes = splitCommaTokens(merged.routeInputText);
                    }
                    return merged;
                })
            };
        });
    };

    // 겸직(지원) 캠프 토글: 주 소속 외 다른 캠프 중복 선택 지원
    const toggleEmployeeSupportCamp = (empKey, targetCampKey) => {
        setPlan((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                employees: prev.employees.map((emp) => {
                    if (emp.key !== empKey) return emp;
                    const current = Array.isArray(emp.supportCampKeys) ? emp.supportCampKeys : [];
                    const exists = current.includes(targetCampKey);
                    const nextSupport = exists
                        ? current.filter((key) => key !== targetCampKey)
                        : [...current, targetCampKey];
                    return {
                        ...emp,
                        supportCampKeys: nextSupport,
                        includeSupportInAutoSchedule: nextSupport.length === 0 ? false : emp.includeSupportInAutoSchedule
                    };
                })
            };
        });
    };

    // 캠프 탭 전환 시 모달 맨 위로 튀지 않고 현재 보는 직원 목록 위치를 유지합니다.
    const handleSelectCampFilter = (nextCampKey) => {
        const container = modalBodyRef.current;
        const section = employeeSectionRef.current;
        const prevScrollTop = container ? container.scrollTop : 0;
        const sectionTop = section ? Math.max(0, section.offsetTop - 12) : 0;
        setCampFilter(nextCampKey);
        window.requestAnimationFrame(() => {
            if (!modalBodyRef.current) return;
            const maxScroll = Math.max(0, modalBodyRef.current.scrollHeight - modalBodyRef.current.clientHeight);
            // 사용자가 직원 목록을 스크롤해서 보고 있던 중이면 직원 섹션 시작 위치(또는 가능한 최대 위치)를 유지합니다.
            const targetTop = prevScrollTop >= sectionTop
                ? Math.min(sectionTop, maxScroll)
                : Math.min(prevScrollTop, maxScroll);
            modalBodyRef.current.scrollTop = targetTop;
        });
    };

    const visibleEmployees = useMemo(() => {
        if (!plan?.employees) return [];
        if (campFilter === 'all') return plan.employees;
        return plan.employees.filter((emp) => emp.campKey === campFilter);
    }, [campFilter, plan?.employees]);

    // 이름칸·담당노선칸에서 Tab 또는 Enter 입력 시 바로 다음 직원(Shift+Tab은 이전 직원)의 동일 열 입력칸으로 포커스를 이동합니다.
    const handleVerticalInputKeyDown = (event, columnType, currentEmpKey) => {
        if (event.key !== 'Tab' && event.key !== 'Enter') return;
        const candidates = columnType === 'route'
            ? visibleEmployees.filter((emp) => emp.type === 'base')
            : visibleEmployees;
        const currentIdx = candidates.findIndex((emp) => emp.key === currentEmpKey);
        if (currentIdx < 0) return;

        const direction = event.shiftKey ? -1 : 1;
        const nextEmp = candidates[currentIdx + direction];
        if (!nextEmp) return;

        const refMap = columnType === 'route' ? routeInputRefs.current : nameInputRefs.current;
        const nextInput = refMap[nextEmp.key];
        if (nextInput) {
            event.preventDefault();
            nextInput.focus();
            if (typeof nextInput.select === 'function') {
                nextInput.select();
            }
        }
    };

    const selectedStats = useMemo(() => {
        if (!plan) {
            return { selectedTeams: 0, selectedEmployees: 0, baseCount: 0, subCount: 0, standbyCount: 0, routeCount: 0 };
        }
        const activeCampKeys = new Set(
            plan.teams.filter((t) => t.selected !== false).map((t) => t.campKey)
        );
        const activeEmps = plan.employees.filter(
            (e) => e.selected !== false && activeCampKeys.has(e.campKey)
        );
        const routeSet = new Set();
        plan.routes.forEach((rt) => {
            if (activeCampKeys.has(rt.campKey)) routeSet.add(`${rt.campKey}__${rt.name.toLowerCase()}`);
        });
        activeEmps.forEach((emp) => {
            if (emp.type === 'base') {
                (emp.assignedRoutes || []).forEach((rtName) => {
                    routeSet.add(`${emp.campKey}__${rtName.toLowerCase()}`);
                });
            }
        });

        return {
            selectedTeams: activeCampKeys.size,
            selectedEmployees: activeEmps.length,
            baseCount: activeEmps.filter((e) => e.type === 'base').length,
            subCount: activeEmps.filter((e) => e.type === 'sub').length,
            standbyCount: activeEmps.filter((e) => e.type === 'standby').length,
            routeCount: routeSet.size
        };
    }, [plan]);

    const handleToggleAllVisibleEmployees = (checked) => {
        const visibleKeys = new Set(visibleEmployees.map((emp) => emp.key));
        setPlan((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                employees: prev.employees.map((emp) =>
                    visibleKeys.has(emp.key) ? { ...emp, selected: checked } : emp
                )
            };
        });
    };

    const handleConfirmApply = async () => {
        if (!plan || selectedStats.selectedTeams === 0) {
            setErrorMessage('최소 1개 이상의 캠프(팀)를 선택해주세요.');
            return;
        }

        setIsApplying(true);
        setErrorMessage('');

        try {
            // 사용자가 직접 입력·수정한 담당 노선까지 노선 목록에 반영합니다.
            const routeMap = new Map();
            (plan.routes || []).forEach((rt) => {
                routeMap.set(`${rt.campKey}__${rt.name.toLowerCase()}`, rt);
            });
            plan.employees.forEach((emp) => {
                if (emp.selected === false || emp.type !== 'base') return;
                (emp.assignedRoutes || []).forEach((rtName) => {
                    const key = `${emp.campKey}__${rtName.toLowerCase()}`;
                    if (!routeMap.has(key)) {
                        routeMap.set(key, {
                            key: `route_custom_${key}`,
                            campKey: emp.campKey,
                            teamTempKey: emp.teamTempKey,
                            name: rtName,
                            ownerLoginId: emp.loginId,
                            existingRouteId: null,
                            isExistingUpdate: false
                        });
                    }
                });
            });

            const finalizedPlan = {
                ...plan,
                routes: Array.from(routeMap.values())
            };

            const applied = applyImportedSchedulePlan(
                finalizedPlan,
                { regions, teams, employees, routes },
                { includeWeeklySchedule }
            );

            // 0) 대량 반영 직전 안전 백업 자동 저장 (어떤 변동사항이 반영되는지 상세 사유 기록)
            const changeParts = [];
            const addedTeams = Math.max(0, (applied.nextTeams?.length || 0) - teams.length);
            const mergedTeams = Math.max(0, selectedStats.selectedTeams - addedTeams);
            if (addedTeams > 0 || mergedTeams > 0) {
                changeParts.push(`팀 +${addedTeams}${mergedTeams > 0 ? `(병합 ${mergedTeams})` : ''}`);
            }
            const addedEmps = Math.max(0, (applied.nextEmployees?.length || 0) - employees.length);
            const updatedEmps = Math.max(0, selectedStats.selectedEmployees - addedEmps);
            if (addedEmps > 0 || updatedEmps > 0) {
                changeParts.push(`직원 +${addedEmps}${updatedEmps > 0 ? `(갱신 ${updatedEmps})` : ''}`);
            }
            const addedRoutes = Math.max(0, (applied.nextRoutes?.length || 0) - routes.length);
            if (addedRoutes > 0) {
                changeParts.push(`노선 +${addedRoutes}`);
            }
            const fileNameTag = plan.sourceFileName ? ` [${plan.sourceFileName}]` : '';
            const backupDescription = `엑셀 일괄 등록 직전 자동 백업 — ${changeParts.join(', ') || '데이터 병합'}${fileNameTag}`;

            try {
                if (scope === 'shared' && organizationRole === 'owner') {
                    await createMyOrganizationAdminBackup(backupDescription);
                } else {
                    const rawBackups = window.localStorage.getItem('local_admin_audit_backups');
                    const parsedBackups = rawBackups ? JSON.parse(rawBackups) : [];
                    const prevList = Array.isArray(parsedBackups) ? parsedBackups : [];
                    const localEntry = {
                        id: 'LOCAL_BKP_' + Date.now(),
                        created_at: new Date().toISOString(),
                        description: backupDescription,
                        version: prevList.length + 1,
                        snapshot: { regions, teams, employees, routes }
                    };
                    window.localStorage.setItem(
                        'local_admin_audit_backups',
                        JSON.stringify([localEntry, ...prevList].slice(0, 20))
                    );
                }
            } catch (backupError) {
                // 백업 저장 실패 시에도 등록 자체는 진행하되 콘솔에 기록합니다.
                console.warn('[ScheduleImportWizardModal] 자동 백업 저장 생략:', backupError);
            }

            // 1) DataContext 상태 반영 (자동으로 로컬/공용 서버에 동기화됨)
            setRegions(applied.nextRegions);
            setTeams(applied.nextTeams);
            setEmployees(applied.nextEmployees);
            setRoutes(applied.nextRoutes);

            // 2) 사업자등록번호 저장 (옵션 체크 시)
            let bizSaved = false;
            if (saveBizNumber && plan.businessRegistrationNumber) {
                try {
                    localStorage.setItem(
                        'local_excel_business_registration_number',
                        plan.businessRegistrationNumber
                    );
                } catch (storageError) {
                    // 로컬 저장소 제한 시 무시
                }

                if (scope === 'shared' && organizationRole === 'owner') {
                    try {
                        await saveMyOrganizationExcelSettings(plan.businessRegistrationNumber);
                        bizSaved = true;
                    } catch (bizError) {
                        console.warn('[ScheduleImportWizardModal] 사업자등록번호 서버 저장 실패:', bizError);
                    }
                } else {
                    bizSaved = true;
                }
            }

            // 3) 주차별 근무표 초안 저장 (로컬 + 공용 서버)
            if (includeWeeklySchedule && applied.weeklySchedulesToSave.length > 0) {
                for (const weekRecord of applied.weeklySchedulesToSave) {
                    try {
                        localStorage.setItem(weekRecord.storageKey, JSON.stringify(weekRecord));
                    } catch (localErr) {
                        console.warn('[ScheduleImportWizardModal] 로컬 근무표 저장 실패:', localErr);
                    }

                    if (scope === 'shared' && organizationId) {
                        try {
                            const existingRemote = await fetchMyOrganizationWeeklySchedules(
                                weekRecord.weekStart,
                                weekRecord.weekEnd
                            ).catch(() => []);
                            const matchedRemote = existingRemote.find(
                                (item) => String(item.team_id) === String(weekRecord.teamId) &&
                                    String(item.week_start) === String(weekRecord.weekStart)
                            );

                            const savedShared = await saveMyOrganizationWeeklySchedule({
                                teamId: weekRecord.teamId,
                                teamLabel: weekRecord.teamLabel,
                                weekStart: weekRecord.weekStart,
                                weekEnd: weekRecord.weekEnd,
                                status: 'draft',
                                schedule: weekRecord.schedule,
                                employeeDetails: weekRecord.employeeDetails,
                                warnings: [],
                                expectedVersion: matchedRemote ? Number(matchedRemote.version || 0) : 0,
                                changeReason: '엑셀/CSV 근무표 업로드 일괄 반영'
                            });

                            if (savedShared?.version) {
                                const syncedRecord = {
                                    ...weekRecord,
                                    version: Number(savedShared.version),
                                    sharedScheduleId: savedShared.id || null
                                };
                                localStorage.setItem(weekRecord.storageKey, JSON.stringify(syncedRecord));
                            }
                        } catch (remoteErr) {
                            console.warn('[ScheduleImportWizardModal] 공유 근무표 서버 저장 실패:', remoteErr);
                        }
                    }
                }
            }

            setApplyResult({
                ...applied.summary,
                bizSaved,
                firstImportedTeamId: applied.firstImportedTeamId,
                firstImportedWeekStart: applied.firstImportedWeekStart
            });
            setStep('done');
        } catch (error) {
            setErrorMessage(error?.message || '데이터를 등록하는 중 오류가 발생했습니다.');
        } finally {
            setIsApplying(false);
        }
    };

    if (!isOpen) return null;

    const allVisibleSelected = visibleEmployees.length > 0 &&
        visibleEmployees.every((emp) => emp.selected !== false);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px] sm:p-5">
            <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                {/* 모달 상단 헤더 */}
                <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-[#0d2a5c] px-5 py-4 text-white">
                    <div className="flex items-center gap-2.5">
                        <div className="rounded-lg bg-white/15 p-2">
                            <FileSpreadsheet size={20} />
                        </div>
                        <div>
                            <h2 className="text-base font-black tracking-tight sm:text-lg">
                                근무표 엑셀 · CSV 업로드 자동 등록
                            </h2>
                            <p className="text-xs text-blue-100/90">
                                다운로드 양식(8컬럼)을 올리면 캠프(팀) · 노선 · 고정/백업 기사 · 근무표를 자동으로 구성합니다
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        aria-label="업로드 모달 닫기"
                        className="rounded-lg p-1.5 text-blue-100 transition hover:bg-white/15 hover:text-white"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* 본문 스크롤 영역 (스크롤바 유무와 무관하게 좌우 폭 고정) */}
                <div ref={modalBodyRef} className="min-h-0 flex-1 overflow-y-auto bg-[#f4f6f9] p-4 sm:p-6 [scrollbar-gutter:stable]">
                    {errorMessage && (
                        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold leading-5 text-rose-800">
                            <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600" />
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* STEP 1: 파일 업로드 드롭존 */}
                    {step === 'upload' && (
                        <div className="space-y-4">
                            <div
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setIsDragging(true);
                                }}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={handleDrop}
                                onClick={() => !isAnalyzing && fileInputRef.current?.click()}
                                className={`cursor-pointer rounded-2xl border-2 border-dashed bg-white px-6 py-12 text-center transition ${
                                    isDragging
                                        ? 'border-[#1b4994] bg-blue-50/60'
                                        : 'border-slate-300 hover:border-[#1b4994] hover:bg-slate-50/70'
                                }`}
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    aria-label="근무표 파일 선택"
                                    accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                                    onChange={handleFileInputChange}
                                    className="hidden"
                                />
                                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-[#1b4994]">
                                    {isAnalyzing ? (
                                        <RotateCcw size={26} className="animate-spin" />
                                    ) : (
                                        <Upload size={26} />
                                    )}
                                </div>
                                <p className="text-base font-black text-slate-900">
                                    {isAnalyzing
                                        ? '업로드한 근무표를 분석하고 있습니다...'
                                        : '여기에 근무표 엑셀(.xlsx) 또는 CSV 파일을 끌어놓거나 클릭하여 선택하세요'}
                                </p>
                                <p className="mt-1.5 text-xs text-slate-500">
                                    헤더 양식: <code className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-700">업무일, 사업자등록번호, 캠프명, 웨이브, 아이디, 업무상태, 회전, 업무라우트</code>
                                </p>
                                <div className="mt-5">
                                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-5 py-2.5 text-xs font-bold text-white shadow-sm">
                                        <FileSpreadsheet size={15} />
                                        파일 선택하기 (.xlsx / .csv)
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="rounded-xl border border-slate-200 bg-white p-4">
                                    <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                                        <Layers size={15} className="text-[#1b4994]" />
                                        1. 캠프 · 지역 · 근무조 자동 생성
                                    </div>
                                    <p className="mt-1.5 text-xs leading-5 text-slate-500">
                                        <strong>캠프명</strong>(예: 천안1, 청주1)과 <strong>웨이브</strong>(WAVE1 야간 / WAVE2 주간)를 분석해 지역과 팀을 자동 구성합니다.
                                    </p>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4">
                                    <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                                        <Users size={15} className="text-emerald-600" />
                                        2. 고정 · 백업 기사 & 노선 판별
                                    </div>
                                    <p className="mt-1.5 text-xs leading-5 text-slate-500">
                                        주간 라우트 운행 일관성을 계산해 <strong>고정 기사 담당 노선</strong>과 여러 노선을 대타 운행한 <strong>백업 기사</strong>를 자동 분류합니다.
                                    </p>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4">
                                    <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                                        <Calendar size={15} className="text-amber-600" />
                                        3. 중복 방지 및 근무표 즉시 반영
                                    </div>
                                    <p className="mt-1.5 text-xs leading-5 text-slate-500">
                                        이미 등록된 팀·아이디·노선은 중복 생성 없이 최신 정보로 병합되며, 업로드한 주차의 근무표 초안까지 바로 채워집니다.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* STEP 2: 자동 분석 결과 검토 및 수정 */}
                    {step === 'review' && plan && (
                        <div className="space-y-4">
                            {/* 상단 요약 바 */}
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white px-4 py-3.5 shadow-sm">
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-black text-[#1b4994]">
                                            분석 완료
                                        </span>
                                        <span className="text-sm font-black text-slate-900">
                                            {plan.sourceFileName || '업로드 근무표'}
                                        </span>
                                        <span className="text-xs font-semibold text-slate-500">
                                            ({plan.dateRange.start} ~ {plan.dateRange.end} · 총 {plan.totalRowCount}행)
                                        </span>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-500">
                                        선택됨: <strong>팀 {selectedStats.selectedTeams}개</strong> · <strong>직원 {selectedStats.selectedEmployees}명</strong> (고정 {selectedStats.baseCount} / 백업 {selectedStats.subCount} / 예비 {selectedStats.standbyCount}) · <strong>노선 {selectedStats.routeCount}개</strong>
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={resetWizard}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                                >
                                    <RotateCcw size={13} />
                                    다른 파일 선택
                                </button>
                            </div>

                            {/* 사업자등록번호 감지 카드 */}
                            {plan.businessRegistrationNumber && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                                    <div className="flex items-center gap-2.5">
                                        <Building2 size={18} className="text-[#1b4994]" />
                                        <div>
                                            <p className="text-xs font-bold text-slate-500">감지된 사업자등록번호</p>
                                            <p className="text-sm font-black text-slate-900">
                                                {formatBizNumberDisplay(plan.businessRegistrationNumber)}
                                                <span className="ml-1.5 text-xs font-semibold text-slate-400">
                                                    ({plan.businessRegistrationNumber})
                                                </span>
                                            </p>
                                        </div>
                                    </div>
                                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                                        <input
                                            type="checkbox"
                                            checked={saveBizNumber}
                                            onChange={(e) => setSaveBizNumber(e.target.checked)}
                                            className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                                        />
                                        회사 설정에 사업자등록번호 함께 저장
                                    </label>
                                </div>
                            )}

                            {/* 감지된 캠프(팀) 및 지역 설정 */}
                            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                                <div className="mb-3 flex items-center justify-between">
                                    <h3 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                                        <Layers size={16} className="text-[#1b4994]" />
                                        감지된 캠프(팀) 및 지역 ({plan.teams.length}개)
                                    </h3>
                                    <span className="text-[11px] text-slate-500">
                                        지역명과 팀 표시 이름을 우리 회사에 맞게 수정할 수 있습니다
                                    </span>
                                </div>

                                <div className="space-y-2.5">
                                    {plan.teams.map((teamItem) => (
                                        <div
                                            key={teamItem.campKey}
                                            className={`grid grid-cols-1 items-center gap-2.5 rounded-xl border p-3 sm:grid-cols-12 ${
                                                teamItem.selected !== false
                                                    ? 'border-blue-200 bg-blue-50/30'
                                                    : 'border-slate-200 bg-slate-50 opacity-60'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 sm:col-span-4">
                                                <input
                                                    type="checkbox"
                                                    checked={teamItem.selected !== false}
                                                    onChange={(e) => updateTeamPlan(teamItem.campKey, { selected: e.target.checked })}
                                                    className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                                                />
                                                <div className="min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-xs font-black text-slate-900">
                                                            캠프: {teamItem.campName}
                                                        </span>
                                                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                                                            {teamItem.wave} · {teamItem.shiftLabel}
                                                        </span>
                                                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                                            teamItem.isExistingUpdate
                                                                ? 'bg-sky-100 text-sky-800'
                                                                : 'bg-emerald-100 text-emerald-800'
                                                        }`}>
                                                            {teamItem.isExistingUpdate ? '기존 팀 병합' : '신규 팀 생성'}
                                                        </span>
                                                    </div>
                                                    <p className="mt-0.5 text-[11px] text-slate-500">
                                                        기사 {teamItem.employeeCount}명 (고정 {teamItem.baseCount} · 백업 {teamItem.subCount}) · 노선 {teamItem.routeCount}개
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="sm:col-span-3">
                                                <label className="block text-[10px] font-bold text-slate-500">지역명</label>
                                                <input
                                                    type="text"
                                                    value={teamItem.region}
                                                    onChange={(e) => updateTeamPlan(teamItem.campKey, { region: e.target.value })}
                                                    placeholder="예: 천안"
                                                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-[#1b4994]"
                                                />
                                            </div>

                                            <div className="sm:col-span-5">
                                                <label className="block text-[10px] font-bold text-slate-500">팀 표시 이름</label>
                                                <input
                                                    type="text"
                                                    value={teamItem.teamName}
                                                    onChange={(e) => updateTeamPlan(teamItem.campKey, { teamName: e.target.value })}
                                                    placeholder="예: 1팀"
                                                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-[#1b4994]"
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            {/* 감지된 직원 및 담당 노선 목록 (소수 인원 탭 전환 시에도 스크롤이 맨 위로 튀지 않도록 최소 높이 유지) */}
                            <section ref={employeeSectionRef} className="min-h-[65vh] rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                                <div className="sticky -top-4 z-10 -mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-top-6">
                                    <div>
                                        <h3 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                                            <Users size={16} className="text-[#1b4994]" />
                                            감지된 직원 및 고정·백업 자동 분류 ({plan.employees.length}명)
                                        </h3>
                                        <p className="mt-0.5 text-[11px] text-slate-500">
                                            이름칸·노선칸에서 <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-[10px] font-bold">Tab</kbd> 또는 <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-[10px] font-bold">Enter</kbd>를 누르면 바로 다음 직원 칸으로 이동합니다.
                                        </p>
                                    </div>

                                    {plan.teams.length > 1 && (
                                        <div className="flex flex-wrap items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => handleSelectCampFilter('all')}
                                                className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                                    campFilter === 'all'
                                                        ? 'bg-[#1b4994] text-white'
                                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                                }`}
                                            >
                                                전체 ({plan.employees.length})
                                            </button>
                                            {plan.teams.map((t) => (
                                                <button
                                                    key={t.campKey}
                                                    type="button"
                                                    onClick={() => handleSelectCampFilter(t.campKey)}
                                                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                                        campFilter === t.campKey
                                                            ? 'bg-[#1b4994] text-white'
                                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                                    }`}
                                                >
                                                    {t.campName} ({t.employeeCount})
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="overflow-x-auto rounded-xl border border-slate-200">
                                    <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                                        <thead>
                                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold text-slate-600">
                                                <th className="w-10 px-3 py-2.5 text-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={allVisibleSelected}
                                                        onChange={(e) => handleToggleAllVisibleEmployees(e.target.checked)}
                                                        aria-label="표시된 직원 전체 선택"
                                                        className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                                                    />
                                                </th>
                                                <th className="px-3 py-2.5">캠프 · 업로드 아이디</th>
                                                <th className="w-40 px-3 py-2.5">직원 표시 이름</th>
                                                <th className="w-28 px-3 py-2.5">직군 구분</th>
                                                <th className="px-3 py-2.5">담당 노선 (자동 추론)</th>
                                                <th className="w-44 px-3 py-2.5">근무 패턴</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {visibleEmployees.map((emp) => (
                                                <tr
                                                    key={emp.key}
                                                    className={emp.selected !== false ? 'bg-white' : 'bg-slate-50/80 opacity-55'}
                                                >
                                                    <td className="px-3 py-2.5 text-center">
                                                        <input
                                                            type="checkbox"
                                                            checked={emp.selected !== false}
                                                            onChange={(e) => updateEmployeePlan(emp.key, { selected: e.target.checked })}
                                                            className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                                                        />
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                                                                {emp.campName}
                                                            </span>
                                                            <code className="font-black text-slate-900">{emp.loginId}</code>
                                                            {emp.matchedMemberId && (
                                                                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-black text-sky-700">
                                                                    가입계정 연결
                                                                </span>
                                                            )}
                                                            {emp.isExistingUpdate && (
                                                                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1b4994]">
                                                                    기존 직원
                                                                </span>
                                                            )}
                                                        </div>
                                                        {emp.noteBadge && (
                                                            <p className="mt-1 text-[10px] font-bold text-amber-700">
                                                                {emp.noteBadge}
                                                            </p>
                                                        )}
                                                        {/* 실제 파일에서 타 캠프 지원이 감지된 해당 인원에게만 겸직 체크 UI를 표시합니다 */}
                                                        {plan.teams.length > 1 && ((emp.detectedSupportCampKeys || []).length > 0 || (emp.supportCampKeys || []).length > 0) && (
                                                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                                                {plan.teams
                                                                    .filter((t) =>
                                                                        t.campKey !== emp.campKey && (
                                                                            (emp.detectedSupportCampKeys || []).includes(t.campKey) ||
                                                                            (emp.supportCampKeys || []).includes(t.campKey)
                                                                        )
                                                                    )
                                                                    .map((otherTeam) => {
                                                                        const isChecked = (emp.supportCampKeys || []).includes(otherTeam.campKey);
                                                                        return (
                                                                            <label
                                                                                key={otherTeam.campKey}
                                                                                className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                                                                    isChecked
                                                                                        ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                                                                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300'
                                                                                }`}
                                                                            >
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={isChecked}
                                                                                    onChange={() => toggleEmployeeSupportCamp(emp.key, otherTeam.campKey)}
                                                                                    className="h-3 w-3 rounded border-slate-300 text-indigo-600"
                                                                                />
                                                                                <span>{otherTeam.campName} 겸직</span>
                                                                            </label>
                                                                        );
                                                                    })}
                                                                {(emp.supportCampKeys || []).length > 0 && (
                                                                    <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-slate-600">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={Boolean(emp.includeSupportInAutoSchedule)}
                                                                            onChange={(e) => updateEmployeePlan(emp.key, { includeSupportInAutoSchedule: e.target.checked })}
                                                                            className="h-3 w-3 rounded border-slate-300 text-[#1b4994]"
                                                                        />
                                                                        <span>타 캠프 자동배차 포함</span>
                                                                    </label>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <input
                                                            ref={(node) => { nameInputRefs.current[emp.key] = node; }}
                                                            type="text"
                                                            value={emp.displayName}
                                                            onChange={(e) => updateEmployeePlan(emp.key, { displayName: e.target.value })}
                                                            onKeyDown={(e) => handleVerticalInputKeyDown(e, 'name', emp.key)}
                                                            placeholder={`이름 입력 (${emp.loginId})`}
                                                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-800 placeholder:font-normal placeholder:text-slate-400 outline-none focus:border-[#1b4994] focus:ring-1 focus:ring-blue-200"
                                                        />
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <select
                                                            value={emp.type}
                                                            onChange={(e) => updateEmployeePlan(emp.key, { type: e.target.value })}
                                                            className={`w-full rounded-lg border px-2 py-1.5 text-xs font-extrabold outline-none ${
                                                                emp.type === 'base'
                                                                    ? 'border-blue-200 bg-blue-50 text-[#1b4994]'
                                                                    : emp.type === 'standby'
                                                                        ? 'border-slate-300 bg-slate-100 text-slate-700'
                                                                        : 'border-amber-200 bg-amber-50 text-amber-800'
                                                            }`}
                                                        >
                                                            <option value="base">고정 기사</option>
                                                            <option value="sub">백업 기사</option>
                                                            <option value="standby">예비 인원</option>
                                                        </select>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        {emp.type === 'base' ? (
                                                            <input
                                                                ref={(node) => { routeInputRefs.current[emp.key] = node; }}
                                                                type="text"
                                                                value={emp.routeInputText}
                                                                onChange={(e) => updateEmployeePlan(emp.key, { routeInputText: e.target.value })}
                                                                onKeyDown={(e) => handleVerticalInputKeyDown(e, 'route', emp.key)}
                                                                placeholder="예: 016A, 016B"
                                                                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-[#1b4994] focus:ring-1 focus:ring-blue-200"
                                                            />
                                                        ) : emp.type === 'standby' ? (
                                                            <div className="text-[11px] text-slate-500">
                                                                <span className="font-extrabold text-slate-700">예비 인원</span>
                                                                <span className="ml-1">(자동배차·엑셀 기본 제외, 수동 투입 시 반영)</span>
                                                            </div>
                                                        ) : (
                                                            <div className="text-[11px] text-amber-800">
                                                                <span className="font-extrabold">전지역 백업</span>
                                                                {emp.observedRoutes?.length > 0 && (
                                                                    <span className="ml-1 text-slate-400">
                                                                        (대타 이력: {emp.observedRoutes.slice(0, 4).join(', ')}
                                                                        {emp.observedRoutes.length > 4 ? ` 외 ${emp.observedRoutes.length - 4}` : ''})
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        {(() => {
                                                            const { days, isBiweekly } = parsePatternMeta(emp.pattern);
                                                            return (
                                                                <>
                                                                    <div className="flex items-center gap-1">
                                                                        <select
                                                                            value={days}
                                                                            onChange={(e) => updateEmployeePlan(emp.key, {
                                                                                pattern: buildPatternString(Number(e.target.value), isBiweekly)
                                                                            })}
                                                                            aria-label={`${emp.loginId} 근무 일수`}
                                                                            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]"
                                                                        >
                                                                            {WORK_DAY_OPTIONS.map((d) => (
                                                                                <option key={d} value={d}>
                                                                                    {isBiweekly ? `격주 ${(d + 0.5).toFixed(1)}일` : `주 ${d}일`}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                        <button
                                                                            type="button"
                                                                            aria-pressed={isBiweekly}
                                                                            onClick={() => updateEmployeePlan(emp.key, {
                                                                                pattern: buildPatternString(days, !isBiweekly)
                                                                            })}
                                                                            title="격주 근무 적용/해제 (예: 5일 → 5.5일)"
                                                                            className={`shrink-0 rounded-lg border px-2 py-1.5 text-[11px] font-extrabold transition ${
                                                                                isBiweekly
                                                                                    ? 'border-[#1b4994] bg-[#1b4994] text-white shadow-sm'
                                                                                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:text-[#1b4994]'
                                                                            }`}
                                                                        >
                                                                            격주
                                                                        </button>
                                                                    </div>
                                                                    <p className="mt-0.5 text-[10px] text-slate-400">
                                                                        {isBiweekly
                                                                            ? `평균 ${(days + 0.5).toFixed(1)}일 (${days}/${Math.min(7, days + 1)}일 교대)`
                                                                            : `출근 ${emp.workingDays}일 · 휴무 ${emp.offDays}일`}
                                                                    </p>
                                                                </>
                                                            );
                                                        })()}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        </div>
                    )}

                    {/* STEP 3: 일괄 등록 완료 화면 */}
                    {step === 'done' && applyResult && (
                        <div className="mx-auto max-w-xl rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
                            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                                <CheckCircle2 size={30} />
                            </div>
                            <h3 className="text-lg font-black text-slate-900">
                                팀 · 노선 · 직원 자동 등록이 완료되었습니다!
                            </h3>
                            <p className="mt-1 text-xs leading-5 text-slate-500">
                                업로드한 근무표 데이터를 기반으로 관리자 설정과 주간 근무표 초안이 안전하게 반영되었습니다.
                            </p>

                            <div className="mt-5 grid grid-cols-2 gap-2.5 text-left sm:grid-cols-4">
                                <div className="rounded-xl bg-slate-50 p-3">
                                    <p className="text-[11px] font-bold text-slate-500">캠프(팀)</p>
                                    <p className="mt-1 text-base font-black text-slate-900">
                                        신규 {applyResult.createdTeamCount} · 병합 {applyResult.updatedTeamCount}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-slate-50 p-3">
                                    <p className="text-[11px] font-bold text-slate-500">직원</p>
                                    <p className="mt-1 text-base font-black text-[#1b4994]">
                                        신규 {applyResult.createdEmployeeCount} · 갱신 {applyResult.updatedEmployeeCount}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-slate-50 p-3">
                                    <p className="text-[11px] font-bold text-slate-500">노선 배정</p>
                                    <p className="mt-1 text-base font-black text-emerald-700">
                                        신규 {applyResult.createdRouteCount} · 갱신 {applyResult.updatedRouteCount}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-slate-50 p-3">
                                    <p className="text-[11px] font-bold text-slate-500">근무표 반영</p>
                                    <p className="mt-1 text-base font-black text-amber-700">
                                        {applyResult.savedScheduleWeeksCount}개 팀·주차
                                    </p>
                                </div>
                            </div>

                            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                                {applyResult.firstImportedTeamId && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const targetTeamId = applyResult.firstImportedTeamId;
                                            const targetWeekStart = applyResult.firstImportedWeekStart;
                                            handleClose();
                                            onJumpToImportedSchedule?.(targetTeamId, targetWeekStart);
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0d2a5c]"
                                    >
                                        <Calendar size={15} />
                                        업로드한 주간 근무표 바로 보기
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleClose();
                                        onNavigate?.('employee');
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                >
                                    <Users size={15} />
                                    직원 관리에서 확인
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleClose();
                                        onNavigate?.('route');
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                >
                                    <Truck size={15} />
                                    노선 배치 확인
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* 하단 액션 푸터 (검토 단계) */}
                {step === 'review' && plan && (
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                            <input
                                type="checkbox"
                                checked={includeWeeklySchedule}
                                onChange={(e) => setIncludeWeeklySchedule(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-[#1b4994]"
                            />
                            업로드 파일의 주간 출근·휴무·백업 일정도 근무표 초안에 함께 반영
                        </label>

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={isApplying}
                                onClick={handleClose}
                                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                                취소
                            </button>
                            <button
                                type="button"
                                disabled={isApplying || selectedStats.selectedTeams === 0}
                                onClick={handleConfirmApply}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1b4994] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:cursor-not-allowed disabled:bg-slate-300"
                            >
                                {isApplying ? (
                                    <>
                                        <RotateCcw size={14} className="animate-spin" />
                                        일괄 등록 중...
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 size={15} />
                                        선택한 팀 · 노선 · 직원 일괄 등록 ({selectedStats.selectedEmployees}명)
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
