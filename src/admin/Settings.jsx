// src/admin/Settings.jsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowLeft,
    Settings as SettingsIcon,
    RefreshCw,
    Plus,
    Trash2,
    MapPin,
    Users,
    ChevronDown,
    ChevronUp,
    Pencil,
    Check,
    X,
    Search,
    AlertTriangle,
    ShieldCheck
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAdminData } from './contexts/DataContext';
import { createMyOrganizationAdminBackup, fetchMyVendorInfo } from '../services/teamService';
import AutoScheduleSettingsCard from './AutoScheduleSettingsCard';

const DEFAULT_REGION = '기본 지역';
const getTeamRegion = (team) => team?.region || DEFAULT_REGION;
const getTeamShift = (team) => {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? 'night' : 'day';
};
const getShiftLabel = (shift) => shift === 'night' ? '야간' : '주간';
const normalizeName = (value) => String(value || '').trim().toLocaleLowerCase();

export default function Settings({ onBack, embedded = false }) {
const { user: currentUser, profile } = useAuth();
    const {
        teams = [],
        setTeams,
        regions = [],
        setRegions,
        employees = [],
        setEmployees,
        routes = [],
        setRoutes,
        scope,
        organizationRole
    } = useAdminData();

    const [newRegionName, setNewRegionName] = useState('');
    const [newTeamName, setNewTeamName] = useState('');
    const [newTeamShift, setNewTeamShift] = useState('day');
    const [addingTeamRegion, setAddingTeamRegion] = useState('');
    const [search, setSearch] = useState('');
    const [expandedRegions, setExpandedRegions] = useState(() => {
        try {
            const saved = window.localStorage.getItem('admin_settings_expanded_regions');
            return saved === null ? null : JSON.parse(saved);
        } catch (error) {
            return {};
        }
    });
    const [editing, setEditing] = useState(null);
    const [teamDeleteDialog, setTeamDeleteDialog] = useState(null);
    const [isDeletingTeam, setIsDeletingTeam] = useState(false);
    const [notice, setNotice] = useState('');
    const [addedTeamId, setAddedTeamId] = useState(null);

    // 실제 업체 정보는 profile과 별도로 관리합니다.
const [vendorInfo, setVendorInfo] = useState(null);

// 서버에서 현재 사용자의 업체 정보를 조회합니다.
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
                '[Settings] 업체 정보 조회 실패:',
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

    const regionCardRefs = useRef({});
    const teamFormRefs = useRef({});
    const teamInputRefs = useRef({});
    const teamRowRefs = useRef({});
    const editDialogRef = useRef(null);
    const editNameInputRef = useRef(null);
    const editingRef = useRef(editing);
    const addingTeamRegionRef = useRef(addingTeamRegion);
    editingRef.current = editing;
    addingTeamRegionRef.current = addingTeamRegion;

    const regionList = useMemo(() => [...new Set([
        ...regions,
        ...teams.map((team) => getTeamRegion(team))
    ])], [regions, teams]);
    const keyword = search.trim().toLocaleLowerCase();

    // 첫 실행 때만 첫 지역을 펼칩니다. 이후 접기/펼치기 상태는 기기에 저장됩니다.
    useEffect(() => {
        if (expandedRegions === null) {
            if (regionList.length === 0) return;
            const initial = { [regionList[0]]: true };
            setExpandedRegions(initial);
            try {
                window.localStorage.setItem('admin_settings_expanded_regions', JSON.stringify(initial));
            } catch (error) {
                // 저장이 제한된 환경에서도 화면 조작은 계속 가능하게 합니다.
            }
            return;
        }
        try {
            window.localStorage.setItem('admin_settings_expanded_regions', JSON.stringify(expandedRegions));
        } catch (error) {
            // 저장이 제한된 환경에서도 화면 조작은 계속 가능하게 합니다.
        }
    }, [expandedRegions, regionList]);

    // 편집창 또는 팀 추가 입력 중 Android 뒤로가기는 현재 팝업/입력만 닫습니다.
    useEffect(() => {
        const closeOverlay = () => {
            if (editingRef.current) {
                setEditing(null);
                return;
            }
            if (addingTeamRegionRef.current) {
                setAddingTeamRegion('');
                setNewTeamName('');
                setNewTeamShift('day');
            }
        };
        const handleKeyDown = (event) => {
            if (event.key === 'Escape' && window.__adminSettingsHasOverlay) {
                event.preventDefault();
                closeOverlay();
            }
        };
        window.addEventListener('admin-settings-back', closeOverlay);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('admin-settings-back', closeOverlay);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    useEffect(() => {
        window.__adminSettingsHasOverlay = Boolean(editing || addingTeamRegion);
    }, [editing, addingTeamRegion]);

    useEffect(() => () => {
        window.__adminSettingsHasOverlay = false;
    }, []);

    // 편집창은 모바일에서 위쪽에 고정하고, 입력창 포커스가 페이지를 임의로 움직이지 않게 합니다.
    const editingKey = editing
        ? editing.type + ':' + (editing.type === 'team' ? editing.id : editing.originalName)
        : '';
    useEffect(() => {
        if (!editingKey) return undefined;
        const frame = window.requestAnimationFrame(() => {
            const dialog = editDialogRef.current;
            if (dialog) {
                const bounds = dialog.getBoundingClientRect();
                const top = window.scrollY + bounds.top - 15;
                if (Math.abs(bounds.top - 15) > 8) {
                    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
                }
            }
            if (editNameInputRef.current) {
                editNameInputRef.current.focus({ preventScroll: true });
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [editingKey]);

    // 팀 추가 입력란과 저장된 새 팀은 현재 보이는 화면 높이의 약 30% 지점에 표시합니다.
    useEffect(() => {
        if (!addingTeamRegion) return undefined;

        let focusTimer;
        let resizeTimer;
        let fallbackTimer;
        let viewportChanged = false;
        let handleViewportResize = null;
        const viewport = window.visualViewport;

        const frame = window.requestAnimationFrame(() => {
            const form = teamFormRefs.current[addingTeamRegion];
            const input = teamInputRefs.current[addingTeamRegion];
            if (!form || !input) return;

            const alignForm = () => {
                if (resizeTimer) window.clearTimeout(resizeTimer);
                resizeTimer = window.setTimeout(() => {
                    const viewportHeight = window.visualViewport?.height || window.innerHeight;
                    const documentTop = window.scrollY + form.getBoundingClientRect().top;
                    window.scrollTo({
                        top: Math.max(0, documentTop - viewportHeight * 0.30),
                        behavior: 'smooth'
                    });
                }, 90);
            };
            handleViewportResize = () => {
                viewportChanged = true;
                alignForm();
            };

            // 키보드가 열린 뒤 실제로 보이는 화면 높이를 기준으로 정렬합니다.
            viewport?.addEventListener('resize', handleViewportResize);
            focusTimer = window.setTimeout(() => {
                input.focus({ preventScroll: true });
                fallbackTimer = window.setTimeout(() => {
                    if (!viewportChanged) alignForm();
                }, 380);
            }, 80);
        });
        return () => {
            window.cancelAnimationFrame(frame);
            if (focusTimer) window.clearTimeout(focusTimer);
            if (resizeTimer) window.clearTimeout(resizeTimer);
            if (fallbackTimer) window.clearTimeout(fallbackTimer);
            if (handleViewportResize) viewport?.removeEventListener('resize', handleViewportResize);
        };
    }, [addingTeamRegion]);

    // 팀 저장 후 키보드가 닫히고 화면 크기 변경이 끝나면 새 팀을 화면 높이의 30% 지점에 표시합니다.
    useEffect(() => {
        if (!addedTeamId) return undefined;
        let settleTimer;
        let fallbackTimer;
        let viewportChanged = false;
        const scrollToAddedTeam = () => {
            viewportChanged = true;
            if (settleTimer) window.clearTimeout(settleTimer);
            settleTimer = window.setTimeout(() => {
                const row = teamRowRefs.current[addedTeamId];
                if (row) {
                    const viewportHeight = window.visualViewport?.height || window.innerHeight;
                    const documentTop = window.scrollY + row.getBoundingClientRect().top;
                    window.scrollTo({
                        top: Math.max(0, documentTop - viewportHeight * 0.30),
                        behavior: 'smooth'
                    });
                }
                setAddedTeamId(null);
            }, 180);
        };
        const viewport = window.visualViewport;
        viewport?.addEventListener('resize', scrollToAddedTeam);
        fallbackTimer = window.setTimeout(() => {
            if (!viewportChanged) scrollToAddedTeam();
        }, 480);
        return () => {
            viewport?.removeEventListener('resize', scrollToAddedTeam);
            if (settleTimer) window.clearTimeout(settleTimer);
            if (fallbackTimer) window.clearTimeout(fallbackTimer);
        };
    }, [addedTeamId, teams]);

    const visibleRegions = regionList.filter((region) => {
        if (!keyword || region.toLocaleLowerCase().includes(keyword)) return true;
        return teams.some((team) =>
            getTeamRegion(team) === region &&
            (String(team.name || '').toLocaleLowerCase().includes(keyword) ||
                getShiftLabel(getTeamShift(team)).toLocaleLowerCase().includes(keyword))
        );
    });

    const handleAddRegion = (event) => {
        event.preventDefault();
        const region = newRegionName.trim();
        if (!region) {
            window.alert('지역 이름을 입력해주세요.');
            return;
        }
        if (regionList.some((item) => normalizeName(item) === normalizeName(region))) {
            window.alert('같은 이름의 지역이 이미 있습니다.');
            return;
        }

        setRegions((previous) => [...(Array.isArray(previous) ? previous : []), region]);
        setNewRegionName('');
        setExpandedRegions((previous) => ({ ...(previous || {}), [region]: true }));
        setNotice(region + ' 지역을 추가했습니다.');
    };

    const handleAddTeam = (event, region) => {
        event.preventDefault();
        const name = newTeamName.trim();
        if (!name) {
            window.alert('팀 이름을 입력해주세요.');
            return;
        }
        const duplicate = teams.some((team) =>
            getTeamRegion(team) === region &&
            getTeamShift(team) === newTeamShift &&
            normalizeName(team.name) === normalizeName(name)
        );
        if (duplicate) {
            window.alert('해당 지역에 같은 이름의 팀이 이미 있습니다.');
            return;
        }

        const newTeam = {
            id: 'T' + Date.now(),
            name,
            region,
            shift: newTeamShift
        };
        teamInputRefs.current[region]?.blur();
        window.__adminSettingsHasOverlay = false;
        setTeams((previous) => [...(Array.isArray(previous) ? previous : []), newTeam]);
        setNewTeamName('');
        setNewTeamShift('day');
        setAddingTeamRegion('');
        setExpandedRegions((previous) => ({ ...(previous || {}), [region]: true }));
        setAddedTeamId(newTeam.id);
        setNotice(region + ' 지역에 ' + getShiftLabel(newTeam.shift) + ' ' + name + ' 팀을 추가했습니다.');
    };

    // 삭제 직전 현재 상태 스냅샷을 공용 서버(백업·감사 로그) 및 로컬 감사 보관함에 기록합니다.
    const recordPreDeleteAuditBackup = async (description) => {
        let serverBackedUp = false;
        try {
            const existingRaw = window.localStorage.getItem('local_admin_audit_backups');
            const existingList = existingRaw ? JSON.parse(existingRaw) : [];
            const nextEntry = {
                id: 'local_backup_' + Date.now(),
                created_at: new Date().toISOString(),
                backup_type: 'automatic',
                description,
                snapshot: { regions, teams, employees, routes }
            };
            const trimmed = [nextEntry, ...(Array.isArray(existingList) ? existingList : [])].slice(0, 20);
            window.localStorage.setItem('local_admin_audit_backups', JSON.stringify(trimmed));
        } catch (localErr) {
            console.warn('[Settings] 로컬 감사 백업 저장 실패:', localErr);
        }

        if (scope === 'shared' && organizationRole === 'owner') {
            try {
                await createMyOrganizationAdminBackup(description);
                serverBackedUp = true;
            } catch (backupError) {
                console.error('[Settings] 삭제 전 서버 백업 생성 실패:', backupError);
                const proceedWithoutServerBackup = window.confirm(
                    '삭제 전 공용 서버 백업 생성에 실패했습니다.\n그래도 삭제를 계속 진행할까요? (취소하면 삭제를 중단합니다)'
                );
                if (!proceedWithoutServerBackup) {
                    return { aborted: true, serverBackedUp: false };
                }
            }
        }
        return { aborted: false, serverBackedUp };
    };

    const handleDeleteRegion = async (region) => {
        const regionTeams = teams.filter((team) => getTeamRegion(team) === region);
        if (regionTeams.length > 0) {
            window.alert('이 지역에는 팀이 ' + regionTeams.length + '개 있습니다. 팀을 다른 지역으로 옮기거나 삭제한 뒤 지역을 삭제해주세요.');
            return;
        }
        if (!window.confirm(
            `⚠️ 경고: [${region}] 지역을 삭제하시겠습니까?\n삭제 직전 상태는 [백업 · 감사 로그]에 기록되어 언제든 되돌릴 수 있습니다.`
        )) return;

        const backupRes = await recordPreDeleteAuditBackup(`지역 삭제 전 자동 백업: ${region}`);
        if (backupRes.aborted) return;

        setRegions((previous) => previous.filter((item) => item !== region));
        setExpandedRegions((previous) => {
            const next = { ...(previous || {}) };
            delete next[region];
            return next;
        });
        setNotice(region + ' 지역을 삭제했습니다. 삭제 직전 상태가 [백업 · 감사 로그]에 기록되었습니다.');
    };

    const handleDeleteTeam = (team) => {
        const teamIdStr = String(team.id);
        const employeeCount = employees.filter((employee) => String(employee.team_id) === teamIdStr).length;
        const routeCount = routes.filter((route) => String(route.team_id) === teamIdStr).length;
        const supportCount = employees.filter(
            (employee) => Array.isArray(employee.supportTeamIds) &&
                employee.supportTeamIds.some((id) => String(id) === teamIdStr)
        ).length;
        const otherTeams = teams.filter((item) => String(item.id) !== teamIdStr);

        window.__adminSettingsHasOverlay = true;
        setTeamDeleteDialog({
            team,
            employeeCount,
            routeCount,
            supportCount,
            otherTeams,
            action: 'unassign',
            transferTeamId: otherTeams[0] ? String(otherTeams[0].id) : ''
        });
    };

    const handleConfirmDeleteTeam = async () => {
        if (!teamDeleteDialog || isDeletingTeam) return;
        const { team, employeeCount, routeCount, action, transferTeamId } = teamDeleteDialog;
        const teamIdStr = String(team.id);
        const isTransfer = action === 'transfer' && transferTeamId;
        const transferTargetTeam = isTransfer
            ? teams.find((item) => String(item.id) === String(transferTeamId))
            : null;

        setIsDeletingTeam(true);
        try {
            const detailSummary = isTransfer && transferTargetTeam
                ? `직원 ${employeeCount}명·노선 ${routeCount}개를 [${transferTargetTeam.name}]으로 이동`
                : `직원 ${employeeCount}명 미배정 전환 · 노선 ${routeCount}개 삭제`;
            const auditDescription = `팀 삭제 전 자동 백업: ${getTeamRegion(team)} · ${team.name} (${detailSummary})`;

            const backupRes = await recordPreDeleteAuditBackup(auditDescription);
            if (backupRes.aborted) {
                setIsDeletingTeam(false);
                return;
            }

            // 1) 직원 소속 및 겸직 목록 정리
            setEmployees((previous) => previous.map((employee) => {
                const isPrimary = String(employee.team_id) === teamIdStr;
                const prevSupports = Array.isArray(employee.supportTeamIds) ? employee.supportTeamIds : [];
                const cleanedSupports = prevSupports.filter((id) => String(id) !== teamIdStr);
                const supportChanged = cleanedSupports.length !== prevSupports.length;

                if (!isPrimary && !supportChanged) return employee;

                const nextTeamId = isPrimary
                    ? (isTransfer && transferTargetTeam ? transferTargetTeam.id : '')
                    : employee.team_id;
                const finalSupports = cleanedSupports.filter((id) => String(id) !== String(nextTeamId));

                return {
                    ...employee,
                    team_id: nextTeamId,
                    supportTeamIds: finalSupports,
                    includeSupportInAutoSchedule: finalSupports.length > 0 ? Boolean(employee.includeSupportInAutoSchedule) : false
                };
            }));

            // 2) 노선 정리 (이관 또는 삭제)
            if (isTransfer && transferTargetTeam) {
                setRoutes((previous) => previous.map((route) =>
                    String(route.team_id) === teamIdStr
                        ? { ...route, team_id: transferTargetTeam.id }
                        : route
                ));
            } else {
                setRoutes((previous) => previous.filter((route) => String(route.team_id) !== teamIdStr));
            }

            // 3) 팀 삭제
            setTeams((previous) => previous.filter((item) => String(item.id) !== teamIdStr));

            window.__adminSettingsHasOverlay = false;
            setTeamDeleteDialog(null);
            setNotice(
                `${team.name} 팀을 삭제했습니다 (${detailSummary}). 삭제 직전 상태가 [백업 · 감사 로그]에 기록되어 언제든 되돌릴 수 있습니다.`
            );
        } finally {
            setIsDeletingTeam(false);
        }
    };

    const openRegionEditor = (region) => {
        window.__adminSettingsHasOverlay = true;
        setEditing({ type: 'region', originalName: region, name: region });
    };

    const openTeamEditor = (team) => {
        window.__adminSettingsHasOverlay = true;
        setEditing({
            type: 'team',
            id: team.id,
            originalName: team.name,
            name: team.name,
            region: getTeamRegion(team),
            shift: getTeamShift(team)
        });
    };

    const handleSaveEdit = (event) => {
        event.preventDefault();
        if (!editing) return;

        const name = editing.name.trim();
        if (!name) {
            window.alert(editing.type === 'region' ? '지역 이름을 입력해주세요.' : '팀 이름을 입력해주세요.');
            return;
        }

        if (editing.type === 'region') {
            const originalName = editing.originalName;
            const duplicate = regionList.some((region) =>
                region !== originalName && normalizeName(region) === normalizeName(name)
            );
            if (duplicate) {
                window.alert('같은 이름의 지역이 이미 있습니다.');
                return;
            }
            if (name !== originalName) {
                setRegions((previous) => previous.map((region) => region === originalName ? name : region));
                setTeams((previous) => previous.map((team) =>
                    getTeamRegion(team) === originalName ? { ...team, region: name } : team
                ));
                setExpandedRegions((previous) => {
                    const next = { ...(previous || {}) };
                    if (Object.prototype.hasOwnProperty.call(next, originalName)) {
                        next[name] = next[originalName];
                        delete next[originalName];
                    } else {
                        next[name] = true;
                    }
                    return next;
                });
                setNotice(originalName + ' 지역명을 ' + name + '으로 변경했습니다.');
            }
        } else {
            const targetRegion = editing.region;
            const nextShift = editing.shift || 'day';
            const duplicate = teams.some((team) =>
                String(team.id) !== String(editing.id) &&
                getTeamRegion(team) === targetRegion &&
                getTeamShift(team) === nextShift &&
                normalizeName(team.name) === normalizeName(name)
            );
            if (duplicate) {
                window.alert('선택한 지역에 같은 이름의 팀이 이미 있습니다.');
                return;
            }

            setTeams((previous) => previous.map((team) =>
                String(team.id) === String(editing.id)
                    ? { ...team, name, region: targetRegion, shift: nextShift }
                    : team
            ));
            setExpandedRegions((previous) => ({ ...previous, [targetRegion]: true }));
            setNotice(editing.originalName === name
                ? name + ' 팀의 소속 지역을 변경했습니다.'
                : editing.originalName + ' 팀 정보를 수정했습니다.');
        }

        window.__adminSettingsHasOverlay = false;
        setEditing(null);
    };

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'border-b'} flex items-center gap-2 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                {!embedded && (
                    <button onClick={onBack} className="-ml-2 rounded-full p-2 text-gray-600 hover:bg-gray-100" aria-label="관리자 화면으로 돌아가기">
                        <ArrowLeft size={23} />
                    </button>
                )}
                <div className="min-w-0">
                    <h1 className="flex items-center gap-2 text-lg font-black text-slate-900 sm:text-xl">
                        <SettingsIcon size={20} className="text-[#1b4994]" /> 팀 · 지역 관리
                    </h1>
                    <p className="mt-0.5 text-xs text-slate-500">지역을 펼쳐 주간·야간 팀을 추가하고, 이름이나 소속을 편집하세요.</p>
                </div>
            </header>

            <main className={`flex w-full flex-1 flex-col gap-4 ${embedded ? 'mt-4 pb-10' : 'mx-auto max-w-3xl p-3 pb-14 sm:p-5 sm:pb-14'}`}>
                {/* 데스크톱 2열 컨트롤 바: 지역 추가 + 검색 */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
                        <h2 className="mb-1 flex items-center gap-2 text-sm font-black text-slate-800">
                            <MapPin size={17} className="text-[#1b4994]" /> 새 지역 등록
                        </h2>
                        <p className="mb-3 text-xs text-slate-500">지역을 먼저 등록한 뒤, 아래 지역 카드 안에서 주간·야간 팀을 추가합니다.</p>

                        <form onSubmit={handleAddRegion} className="flex gap-2">
                            <input
                                type="text"
                                value={newRegionName}
                                onChange={(event) => setNewRegionName(event.target.value)}
                                placeholder="새 지역 이름 (예: 청주)"
                                aria-label="새 지역 이름"
                                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium outline-none focus:border-[#1b4994] focus:bg-white focus:ring-2 focus:ring-blue-100"
                            />
                            <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#1b4994] px-4 py-2.5 text-xs font-black text-white shadow-sm hover:bg-[#0d2a5c]">
                                <Plus size={16} /> 지역 추가
                            </button>
                        </form>
                    </section>

                    <section className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
                        <p className="mb-2 text-xs font-bold text-slate-500">지역 · 팀 빠른 검색</p>
                        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 transition-colors focus-within:border-[#1b4994] focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                            <Search size={17} className="shrink-0 text-slate-400" />
                            <input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="지역 또는 팀 검색"
                                aria-label="지역 또는 팀 검색"
                                className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-400"
                            />
                            {search && <button type="button" onClick={() => setSearch('')} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="검색어 지우기"><X size={15} /></button>}
                        </label>
                    </section>
                </div>

                {notice && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800" role="status">
                        <span>{notice}</span>
                        <button onClick={() => setNotice('')} className="rounded-md p-1" aria-label="알림 닫기"><X size={15} /></button>
                    </div>
                )}

                <section className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                        <h2 className="text-sm font-black text-slate-800">지역별 팀 관리</h2>
                        <span className="rounded-lg bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600">{regionList.length}개 지역</span>
                    </div>

                    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">

                    {visibleRegions.map((region) => {
                        const regionTeams = teams.filter((team) => getTeamRegion(team) === region);
                        const regionTeamIds = regionTeams.map((team) => String(team.id));
                        const employeeCount = employees.filter((employee) => regionTeamIds.includes(String(employee.team_id))).length;
                        const isExpanded = Boolean(expandedRegions?.[region]);
                        const regionMatchesSearch = Boolean(keyword && region.toLocaleLowerCase().includes(keyword));
                        const visibleTeams = regionTeams.filter((team) =>
                            !keyword || regionMatchesSearch ||
                            String(team.name || '').toLocaleLowerCase().includes(keyword) ||
                            getShiftLabel(getTeamShift(team)).toLocaleLowerCase().includes(keyword)
                        );

                        return (
                            <article key={region} ref={(node) => { regionCardRefs.current[region] = node; }} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                                <div className="flex items-center gap-2 bg-slate-50 px-3 py-3 sm:px-4">
                                    <button
                                        type="button"
                                        onClick={() => setExpandedRegions((previous) => ({ ...(previous || {}), [region]: !previous?.[region] }))}
                                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                                        aria-expanded={isExpanded}
                                    >
                                        <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600"><MapPin size={18} /></span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-black text-slate-800">{region}</span>
                                            <span className="mt-0.5 block text-xs text-slate-500">{regionTeams.length}개 팀 · 직원 {employeeCount}명</span>
                                        </span>
                                        {isExpanded ? <ChevronUp size={19} className="shrink-0 text-slate-400" /> : <ChevronDown size={19} className="shrink-0 text-slate-400" />}
                                    </button>
                                    <button type="button" onClick={() => openRegionEditor(region)} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600" aria-label={region + ' 지역 편집'} title="지역 편집">
                                        <Pencil size={16} />
                                    </button>
                                    <button type="button" onClick={() => handleDeleteRegion(region)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={region + ' 지역 삭제'} title="지역 삭제">
                                        <Trash2 size={16} />
                                    </button>
                                </div>

                                {isExpanded && (
                                    <div className="space-y-2 p-3 sm:p-4">
                                        {visibleTeams.map((team) => {
                                            const teamEmployeeCount = employees.filter((employee) => String(employee.team_id) === String(team.id)).length;
                                            const teamRouteCount = routes.filter((route) => String(route.team_id) === String(team.id)).length;
                                            return (
                                                <div key={team.id} ref={(node) => { teamRowRefs.current[team.id] = node; }} className="flex items-center gap-2 rounded-xl border border-slate-100 bg-white p-3">
                                                    <span className="rounded-lg bg-slate-100 p-2 text-slate-500"><Users size={17} /></span>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                            <p className="min-w-0 break-words text-sm font-bold text-slate-800">{team.name}</p>
                                                            <span className={'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black ' + (getTeamShift(team) === 'night' ? 'bg-teal-50 text-teal-700' : 'bg-indigo-50 text-indigo-700')}>{getShiftLabel(getTeamShift(team))}</span>
                                                        </div>
                                                        <p className="mt-0.5 text-xs text-slate-500">직원 {teamEmployeeCount}명 · 노선 {teamRouteCount}개</p>
                                                    </div>
                                                    <button type="button" onClick={() => openTeamEditor(team)} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600" aria-label={team.name + ' 팀 편집'} title="팀 편집">
                                                        <Pencil size={16} />
                                                    </button>
                                                    <button type="button" onClick={() => handleDeleteTeam(team)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={team.name + ' 팀 삭제'} title="팀 삭제">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            );
                                        })}

                                        {visibleTeams.length === 0 && regionTeams.length > 0 && (
                                            <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">검색어와 일치하는 팀이 없습니다.</p>
                                        )}
                                        {regionTeams.length === 0 && (
                                            <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">아직 등록된 팀이 없습니다. 아래 버튼으로 첫 팀을 추가하세요.</p>
                                        )}

                                        {addingTeamRegion === region ? (
                                            <form ref={(node) => { teamFormRefs.current[region] = node; }} onSubmit={(event) => handleAddTeam(event, region)} className="scroll-mt-[15px] rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
                                                <label className="mb-1.5 block text-xs font-bold text-slate-600" htmlFor={'new-team-' + region}>{region}에 추가할 팀 이름</label>
                                                <input
                                                    id={'new-team-' + region}
                                                    ref={(node) => { teamInputRefs.current[region] = node; }}
                                                    value={newTeamName}
                                                    onChange={(event) => setNewTeamName(event.target.value)}
                                                    placeholder="팀 이름 입력"
                                                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                                                />
                                                <div className="mt-3">
                                                    <label className="mb-1.5 block text-xs font-bold text-slate-600">근무조</label>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        {['day', 'night'].map((shift) => (
                                                            <button key={shift} type="button" onClick={() => setNewTeamShift(shift)} aria-pressed={newTeamShift === shift}
                                                                className={'rounded-lg border px-3 py-2.5 text-sm font-bold ' + (newTeamShift === shift ? (shift === 'night' ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-indigo-300 bg-indigo-50 text-indigo-800') : 'border-slate-200 bg-white text-slate-600')}>
                                                                {getShiftLabel(shift)}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="mt-2 flex gap-2">
                                                    <button type="submit" className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-black text-white hover:bg-indigo-700">
                                                        <Check size={16} /> 팀 저장
                                                    </button>
                                                    <button type="button" onClick={() => { setAddingTeamRegion(''); setNewTeamName(''); setNewTeamShift('day'); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50">
                                                        취소
                                                    </button>
                                                </div>
                                            </form>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => { window.__adminSettingsHasOverlay = true; setAddingTeamRegion(region); setNewTeamName(''); setNewTeamShift('day'); }}
                                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 px-3 py-3 text-sm font-black text-indigo-700 hover:border-indigo-400 hover:bg-indigo-50"
                                            >
                                                <Plus size={17} /> {region}에 팀 추가
                                            </button>
                                        )}
                                    </div>
                                )}
                            </article>
                        );
                    })}
                    </div>

                    {visibleRegions.length === 0 && (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                            <MapPin size={25} className="mx-auto mb-2 text-slate-300" />
                            <p className="text-sm font-bold text-slate-700">{keyword ? '검색 결과가 없습니다.' : '등록된 지역이 없습니다.'}</p>
                            <p className="mt-1 text-xs text-slate-500">{keyword ? '검색어를 바꾸거나 지워보세요.' : '위에서 지역을 추가하면 팀을 등록할 수 있습니다.'}</p>
                        </div>
                    )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <h2 className="mb-4 font-black text-slate-800">관리자 정보</h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-bold text-slate-500">팀 이름 (계정 정보)</label>
                            <input type="text" value={profile?.team_name || '팀 이름 없음'} disabled className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-3 text-sm text-slate-500 outline-none" />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-bold text-slate-500">관리자</label>
                            <input type="text" value={profile?.full_name || '관리자'} disabled className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-3 text-sm text-slate-500 outline-none" />
                        </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-700">팀 초대 코드</p>
                     <p className="mt-0.5 break-all text-lg font-black tracking-widest text-slate-800">
    {vendorInfo?.invite_code || '초대코드 없음'}
</p>
                        </div>
                        <button type="button" onClick={() => window.alert('초대 코드 재발급은 서버 업데이트 로직 연결 후 사용할 수 있습니다.')} className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-indigo-600 hover:bg-indigo-50">
                            <RefreshCw size={14} /> 재발급
                        </button>
                    </div>
                </section>

                <AutoScheduleSettingsCard
                    teams={teams}
                    isSharedMode={scope === 'shared' && Boolean(currentUser?.id)}
                />
            </main>



            {editing && (
                <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-3 sm:items-center" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}>
                    <div ref={editDialogRef} className="my-0 w-full max-w-md max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-2xl sm:my-auto" role="dialog" aria-modal="true" aria-labelledby="edit-dialog-title">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <h2 id="edit-dialog-title" className="font-black text-slate-800">{editing.type === 'region' ? '지역 편집' : '팀 편집'}</h2>
                            <button type="button" onClick={() => setEditing(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="편집 창 닫기"><X size={20} /></button>
                        </div>
                        <form onSubmit={handleSaveEdit} className="space-y-4 p-4">
                            <div>
                                <label className="mb-1.5 block text-xs font-bold text-slate-600">{editing.type === 'region' ? '지역 이름' : '팀 이름'}</label>
                                <input
                                    ref={editNameInputRef}
                                    value={editing.name}
                                    onChange={(event) => setEditing((previous) => ({ ...previous, name: event.target.value }))}
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-medium outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                                />
                            </div>
                            {editing.type === 'team' && (
                                <div>
                                    <label className="mb-1.5 block text-xs font-bold text-slate-600">근무조</label>
                                    <div className="grid grid-cols-2 gap-2">
                                        {['day', 'night'].map((shift) => (
                                            <button key={shift} type="button" onClick={() => setEditing((previous) => ({ ...previous, shift }))} aria-pressed={(editing.shift || 'day') === shift}
                                                className={'rounded-lg border px-3 py-2.5 text-sm font-bold ' + ((editing.shift || 'day') === shift ? (shift === 'night' ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-indigo-300 bg-indigo-50 text-indigo-800') : 'border-slate-200 bg-white text-slate-600')}>
                                                {getShiftLabel(shift)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {editing.type === 'team' && (
                                <div>
                                    <label className="mb-1.5 block text-xs font-bold text-slate-600">소속 지역</label>
                                    <select
                                        value={editing.region}
                                        onChange={(event) => setEditing((previous) => ({ ...previous, region: event.target.value }))}
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-medium outline-none focus:border-indigo-500"
                                    >
                                        {[...new Set([...regionList, editing.region])].map((region) => <option key={region} value={region}>{region}</option>)}
                                    </select>
                                </div>
                            )}
                            {editing.type === 'region' && (
                                <p className="text-xs leading-5 text-slate-500">지역 이름을 바꾸면 해당 지역에 속한 모든 팀의 소속 지역도 함께 변경됩니다.</p>
                            )}
                            {editing.type === 'team' && (
                                <p className="text-xs leading-5 text-slate-500">팀의 이름, 근무조 또는 소속 지역을 바꿔도 직원·노선의 팀 연결 ID는 유지됩니다.</p>
                            )}
                            <div className="flex gap-2 pt-1">
                                <button type="submit" className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-black text-white hover:bg-indigo-700">
                                    <Check size={17} /> 변경 저장
                                </button>
                                <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">
                                    취소
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* 팀 삭제 경고 · 정리 방식 선택 및 자동 백업 안내 모달 */}
            {teamDeleteDialog && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
                    role="presentation"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget && !isDeletingTeam) {
                            window.__adminSettingsHasOverlay = false;
                            setTeamDeleteDialog(null);
                        }
                    }}
                >
                    <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="delete-team-dialog-title">
                        <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50 px-5 py-4">
                            <div className="flex items-center gap-2.5">
                                <div className="rounded-xl bg-rose-100 p-2 text-rose-600">
                                    <AlertTriangle size={20} />
                                </div>
                                <div>
                                    <h2 id="delete-team-dialog-title" className="text-base font-black text-rose-950">
                                        팀 삭제 경고 · 확인
                                    </h2>
                                    <p className="text-xs font-semibold text-rose-700">
                                        {getTeamRegion(teamDeleteDialog.team)} · {getShiftLabel(getTeamShift(teamDeleteDialog.team))} · {teamDeleteDialog.team.name}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={isDeletingTeam}
                                onClick={() => {
                                    window.__adminSettingsHasOverlay = false;
                                    setTeamDeleteDialog(null);
                                }}
                                aria-label="팀 삭제 창 닫기"
                                className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-100 hover:text-rose-700"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="space-y-4 p-5">
                            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 text-xs leading-5 text-rose-900">
                                <p className="font-black">
                                    이 팀을 삭제하면 연결된 소속 정보와 노선 배치가 변경됩니다.
                                </p>
                                <p className="mt-1">
                                    현재 연결됨: <strong>소속 직원 {teamDeleteDialog.employeeCount}명</strong> · <strong>노선 {teamDeleteDialog.routeCount}개</strong>
                                    {teamDeleteDialog.supportCount > 0 ? ` · 겸직 참조 ${teamDeleteDialog.supportCount}명` : ''}
                                </p>
                                {teamDeleteDialog.otherTeams.length === 0 && (
                                    <p className="mt-1.5 font-bold text-amber-800">
                                        ※ 마지막 남은 팀입니다. 삭제 후에도 언제든 새 팀을 만들거나 엑셀 업로드로 다시 구성할 수 있습니다.
                                    </p>
                                )}
                            </div>

                            {(teamDeleteDialog.employeeCount > 0 || teamDeleteDialog.routeCount > 0) && (
                                <div className="space-y-2.5">
                                    <p className="text-xs font-black text-slate-700">연결된 직원·노선 처리 방식 선택</p>

                                    <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                                        teamDeleteDialog.action === 'unassign'
                                            ? 'border-[#1b4994] bg-blue-50/50'
                                            : 'border-slate-200 bg-white hover:bg-slate-50'
                                    }`}>
                                        <input
                                            type="radio"
                                            name="teamDeleteAction"
                                            checked={teamDeleteDialog.action === 'unassign'}
                                            onChange={() => setTeamDeleteDialog((prev) => ({ ...prev, action: 'unassign' }))}
                                            className="mt-0.5 h-4 w-4 text-[#1b4994]"
                                        />
                                        <div className="text-xs">
                                            <p className="font-black text-slate-900">직원 배정 취소(미배정 전환) 후 팀·노선 삭제</p>
                                            <p className="mt-0.5 text-slate-500">
                                                직원 {teamDeleteDialog.employeeCount}명은 삭제하지 않고 <strong>미배정(팀 없음)</strong> 상태로 보관하며, 이 팀의 노선 {teamDeleteDialog.routeCount}개만 삭제합니다.
                                            </p>
                                        </div>
                                    </label>

                                    {teamDeleteDialog.otherTeams.length > 0 && (
                                        <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                                            teamDeleteDialog.action === 'transfer'
                                                ? 'border-[#1b4994] bg-blue-50/50'
                                                : 'border-slate-200 bg-white hover:bg-slate-50'
                                        }`}>
                                            <input
                                                type="radio"
                                                name="teamDeleteAction"
                                                checked={teamDeleteDialog.action === 'transfer'}
                                                onChange={() => setTeamDeleteDialog((prev) => ({ ...prev, action: 'transfer' }))}
                                                className="mt-0.5 h-4 w-4 text-[#1b4994]"
                                            />
                                            <div className="min-w-0 flex-1 text-xs">
                                                <p className="font-black text-slate-900">다른 팀으로 직원·노선 일괄 이동 후 팀 삭제</p>
                                                <p className="mt-0.5 text-slate-500">선택한 팀으로 모든 소속 직원과 노선을 그대로 이관합니다.</p>
                                                {teamDeleteDialog.action === 'transfer' && (
                                                    <select
                                                        value={teamDeleteDialog.transferTeamId}
                                                        onChange={(e) => setTeamDeleteDialog((prev) => ({ ...prev, transferTeamId: e.target.value }))}
                                                        className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-[#1b4994]"
                                                    >
                                                        {teamDeleteDialog.otherTeams.map((other) => (
                                                            <option key={other.id} value={String(other.id)}>
                                                                {getTeamRegion(other)} · {getShiftLabel(getTeamShift(other))} · {other.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>
                                        </label>
                                    )}
                                </div>
                            )}

                            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-[11px] leading-4 text-emerald-900">
                                <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                                <span>
                                    삭제 실행 직전 현재 전체 데이터가 <strong>[백업 · 감사 로그]</strong>에 자동 백업되므로, 실수로 삭제하더라도 언제든 1클릭으로 되돌릴 수 있습니다.
                                </span>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={isDeletingTeam}
                                    onClick={() => {
                                        window.__adminSettingsHasOverlay = false;
                                        setTeamDeleteDialog(null);
                                    }}
                                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    취소
                                </button>
                                <button
                                    type="button"
                                    disabled={isDeletingTeam}
                                    onClick={handleConfirmDeleteTeam}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
                                >
                                    <Trash2 size={14} />
                                    {isDeletingTeam ? '백업 기록 및 삭제 중...' : '백업 기록 후 팀 삭제하기'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
