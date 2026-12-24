// src/admin/Calendar.jsx
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
    ArrowLeft,
    Calendar as CalendarIcon,
    Play,
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    Search,
    Save,
    LockKeyhole,
    Users,
    Truck,
    CalendarDays,
    RotateCcw,
    Download,
    Upload,
    Images,
    X
} from 'lucide-react';

import { generateWeeklySchedule, rebalanceWeeklyScheduleDay, validateWeeklySchedule } from './utils/schedulingEngine';
import { useAdminData } from './contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import {
    fetchMyOrganizationWeeklySchedules,
    saveMyOrganizationWeeklySchedule
} from '../services/organizationScheduleService';
import { fetchMyVendorInfo } from '../services/teamService';
import RegionTeamDropdown from './RegionTeamDropdown';
import ExtraDayOffRequestsPanel from './ExtraDayOffRequestsPanel';
import UncoveredRouteAssignModal from './UncoveredRouteAssignModal';
import RoutePhotoPreviewModal from './RoutePhotoPreviewModal';
import { buildWeeklyScheduleExportRows, createWeeklyScheduleXlsxBytes } from './utils/weeklyScheduleExcel';
import { showToast } from '../utils/toast';
import {
    getRouteAssignedEmpIds,
    getRouteSharedOffPolicy,
    isEmployeeAssignedToRoute,
    isRouteAssigned
} from './utils/routeAssignment';
import { fetchMyOrganizationExcelSettings, fetchMyOrganizationMembersWithUsername } from '../services/organizationExcelSettingsService';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const MONTH_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/**
 * 셀 가로폭에 맞춰 줄바꿈이나 생략(...) 없이 글자 크기를 자동으로 축소해 꽉 채워 표시하는 컴포넌트입니다.
 * DOM style.fontSize를 직접 조정해 창 크기 조절 시에도 리렌더링 지연 없이 부드럽게 반응합니다.
 */
function AutoFitText({ text, maxSize = 12, minSize = 6.5, align = 'center', className = '' }) {
    const containerRef = useRef(null);
    const textRef = useRef(null);

    useLayoutEffect(function () {
        const container = containerRef.current;
        const textEl = textRef.current;
        if (!container || !textEl) return undefined;

        const fit = function () {
            const availableWidth = container.clientWidth;
            if (!availableWidth || availableWidth <= 0) return;

            textEl.style.fontSize = maxSize + 'px';
            const contentWidth = textEl.scrollWidth;
            if (contentWidth <= availableWidth) return;

            let nextSize = Math.max(
                minSize,
                Math.floor((maxSize * (availableWidth / contentWidth)) * 10) / 10
            );
            textEl.style.fontSize = nextSize + 'px';

            // 폰트 메트릭 미세 오차로 1~2px 넘칠 경우 정확히 맞을 때까지 0.5px씩 미세 보정합니다.
            let guard = 0;
            while (textEl.scrollWidth > availableWidth && nextSize > minSize && guard < 8) {
                nextSize = Math.max(minSize, Math.round((nextSize - 0.5) * 10) / 10);
                textEl.style.fontSize = nextSize + 'px';
                guard += 1;
            }
        };

        fit();

        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(fit);
            observer.observe(container);
            return function () { observer.disconnect(); };
        }
        window.addEventListener('resize', fit);
        return function () { window.removeEventListener('resize', fit); };
    }, [text, maxSize, minSize]);

    return (
        <span
            ref={containerRef}
            className={'flex w-full items-center overflow-hidden ' + (align === 'left' ? 'justify-start' : 'justify-center')}
        >
            <span
                ref={textRef}
                style={{ fontSize: maxSize + 'px' }}
                className={'inline-block whitespace-nowrap leading-tight ' + className}
            >
                {text}
            </span>
        </span>
    );
}

function getTeamShift(team) {
    const shift = String(team?.shift || team?.workShift || team?.work_shift || '').toLowerCase();
    return shift === 'night' || shift === '야간' ? 'night' : 'day';
}

function getShiftLabel(shift) {
    return shift === 'night' ? '야간' : '주간';
}

function getTeamDisplayName(team) {
    if (!team) return '팀';
    return [team.region || '기본 지역', getShiftLabel(getTeamShift(team)), team.name || '이름 없는 팀'].join(' · ');
}

function pad2(value) {
    return String(value).padStart(2, '0');
}

function formatDate(date) {
    return String(date.getFullYear()) + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function getSunday(date) {
    const value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    value.setDate(value.getDate() - value.getDay());
    return value;
}

function getWeekDates(date) {
    const sunday = getSunday(date);
    return Array.from({ length: 7 }, function (_, index) {
        const day = new Date(sunday);
        day.setDate(sunday.getDate() + index);
        return day;
    });
}

function getEmployeeType(employee) {
    const type = String(employee.type || employee.employee_type || employee.employeeType || '').toLowerCase();
    if (['standby', 'reserve', '예비'].includes(type)) return 'standby';
    return ['sub', 'substitute', 'backup', '대체', '백업'].includes(type) ? 'sub' : 'base';
}

// schedulingEngine.js와 동일한 1970-01-04 일요일 기준으로 이번 주(해당 주차) 목표 근무일수를 정확히 계산합니다.
function getExpectedWorkDaysForWeek(employee, weekSundayDate) {
    const pattern = String(employee?.pattern || employee?.work_pattern || '주 5일');
    const match = pattern.match(/[1-6]/);
    const parsedDays = match ? Number(match[0]) : 5;
    if (pattern.includes('격주') && weekSundayDate instanceof Date) {
        const sundayUtc = Date.UTC(weekSundayDate.getFullYear(), weekSundayDate.getMonth(), weekSundayDate.getDate());
        const anchorUtc = Date.UTC(1970, 0, 4);
        const weekIndex = Math.floor((sundayUtc - anchorUtc) / (7 * 24 * 60 * 60 * 1000));
        const targetDays = Math.min(6, Math.max(1, parsedDays));
        const alternateDays = targetDays + 1;
        const phaseOffset = Number(employee?.biweeklyWeekOffset) === 1 ? 1 : 0;
        const isLongWeek = Math.abs((weekIndex + phaseOffset) % 2) === 0;
        return {
            expectedDays: isLongWeek ? alternateDays : targetDays,
            isBiweekly: true,
            isLongWeek: isLongWeek,
            patternLabel: pattern
        };
    }
    return {
        expectedDays: Math.min(6, Math.max(1, parsedDays)),
        isBiweekly: false,
        isLongWeek: false,
        patternLabel: pattern
    };
}

function getEmployeeRoute(employee, routes, snapshotDetails) {
    if (!employee) return '미지정';
    if (employee._isSupportMember) return '겸직 지원';
    if (getEmployeeType(employee) === 'standby') return '비상 대기';
    // 생성·저장된 근무표에 당시 담당 노선 스냅샷(employeeDetails)이 있으면 그 값을 우선 유지합니다.
    if (
        getEmployeeType(employee) === 'base' &&
        snapshotDetails &&
        typeof snapshotDetails === 'object' &&
        Object.prototype.hasOwnProperty.call(snapshotDetails, String(employee.id)) &&
        typeof snapshotDetails[String(employee.id)]?.route === 'string'
    ) {
        const snapRoute = String(snapshotDetails[String(employee.id)].route || '').trim();
        return snapRoute || '미지정';
    }
    const teamScopedRoutes = (routes || []).filter(function (route) {
        // 타 캠프(겸직) 노선이 현재 팀 근무표에 섞여 나오지 않도록 소속 팀 기준으로 필터링합니다.
        if (employee.team_id != null && employee.team_id !== '' && route.team_id != null && route.team_id !== '') {
            return String(route.team_id) === String(employee.team_id);
        }
        return true;
    });
    const assignedRoutes = teamScopedRoutes.filter(function (route) {
        return isEmployeeAssignedToRoute(route, employee.id);
    });
    if (assignedRoutes.length > 0) {
        return assignedRoutes.map(function (route) { return route.name; }).join(', ');
    }
    if (getEmployeeType(employee) === 'sub') return '백업';
    // 팀에 노선이 등록되어 있다면 노선 배치가 단일 기준이므로, 배정 해제 시 예전 employee.route가 되살아나지 않게 막습니다.
    if (teamScopedRoutes.length > 0) return '미지정';
    return employee.route || employee.routeName || employee.route_name || '미지정';
}

function getEmployeeRouteList(employee, routes, snapshotDetails) {
    if (!employee || employee._isSupportMember || getEmployeeType(employee) === 'standby') return [];
    if (
        getEmployeeType(employee) === 'base' &&
        snapshotDetails &&
        typeof snapshotDetails === 'object' &&
        Object.prototype.hasOwnProperty.call(snapshotDetails, String(employee.id)) &&
        typeof snapshotDetails[String(employee.id)]?.route === 'string'
    ) {
        const ignoreLabels = new Set(['미지정', '미배정', '백업', '겸직 지원', '비상 대기']);
        return String(snapshotDetails[String(employee.id)].route || '')
            .split(',')
            .map(function (item) { return item.trim(); })
            .filter(function (item) { return Boolean(item) && !ignoreLabels.has(item); });
    }
    const teamScopedRoutes = (routes || []).filter(function (route) {
        if (employee.team_id != null && employee.team_id !== '' && route.team_id != null && route.team_id !== '') {
            return String(route.team_id) === String(employee.team_id);
        }
        return true;
    });
    const assignedRoutes = teamScopedRoutes
        .filter(function (route) { return isEmployeeAssignedToRoute(route, employee.id); })
        .map(function (route) { return String(route.name || '').trim(); })
        .filter(Boolean);
    if (assignedRoutes.length > 0) return assignedRoutes;
    if (teamScopedRoutes.length > 0) return [];
    return String(employee.route || employee.routeName || employee.route_name || '')
        .split(',')
        .map(function (item) { return item.trim(); })
        .filter(Boolean);
}

function getExtraAssignmentsForTarget(record, targetEmployee) {
    if (!record || !targetEmployee || !Array.isArray(record.extraRouteAssignments)) return [];
    return record.extraRouteAssignments.filter(function (item) {
        return item && String(item.targetBaseId || '') === String(targetEmployee.id) && item.assigneeId;
    });
}

function getExtraAssignmentsForAssignee(record, assigneeEmployee) {
    if (!record || !assigneeEmployee || !Array.isArray(record.extraRouteAssignments)) return [];
    return record.extraRouteAssignments.filter(function (item) {
        return item && String(item.assigneeId || '') === String(assigneeEmployee.id) && item.routeName;
    });
}

function isBaseEmployeeCoveredOnDate(record, employee, routes) {
    if (!record || !employee) return false;
    const coveredBySub = Array.isArray(record.subs) && record.subs.some(function (subItem) {
        return String(subItem.targetBaseId || '') === String(employee.id) ||
            (subItem.targetBaseName && String(subItem.targetBaseName) === String(employee.name));
    });
    if (coveredBySub) return true;

    const targetRoutes = getEmployeeRouteList(employee, routes);
    const extras = getExtraAssignmentsForTarget(record, employee);
    if (extras.length === 0) return false;
    if (targetRoutes.length === 0) return true;
    return targetRoutes.every(function (rtName) {
        return extras.some(function (item) {
            return String(item.routeName || '').trim() === rtName && Boolean(item.assigneeId);
        });
    });
}

function parseUncoveredBackupWarning(warning) {
    const text = String(warning || '');
    const match = text.match(/\[백업 인원 확인 필요\]\s*(\d{4}-\d{2}-\d{2}):\s*(.+?)\s+담당 노선/);
    if (!match) return null;
    return { dateKey: match[1], employeeName: match[2].trim() };
}

function getDayRecord(schedule, date, year, month) {
    if (!schedule) return null;

    const dateKey = formatDate(date);
    const dateKeyRecord = schedule[dateKey];
    if (dateKeyRecord && dateKeyRecord.date === dateKey) return dateKeyRecord;

    // 이전 버전에서 저장한 월간 일정(일자 숫자 키)도 읽을 수 있게 유지합니다.
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month) return null;
    const legacyRecord = schedule[date.getDate()];
    return legacyRecord && legacyRecord.date === dateKey ? legacyRecord : null;
}

function isOffRecord(record, employee) {
    if (!record) return false;

    const idList = Array.isArray(record.offEmployeeIds) ? record.offEmployeeIds : [];
    if (Array.isArray(record.offEmployeeIds)) {
        return idList.some(function (item) {
            const id = item && typeof item === 'object'
                ? (item.employeeId || item.employee_id || item.id)
                : item;
            return String(id) === String(employee.id);
        });
    }

    const names = []
        .concat(Array.isArray(record.offs) ? record.offs : [])
        .concat(Array.isArray(record.subOffs) ? record.subOffs : []);
    return names.some(function (item) {
        if (item && typeof item === 'object') {
            const id = item.employeeId || item.employee_id || item.id;
            const name = item.name || item.employeeName;
            return (id != null && String(id) === String(employee.id)) ||
                (name != null && String(name) === String(employee.name));
        }
        return String(item) === String(employee.id) || String(item) === String(employee.name);
    });
}

function getAssignment(record, employee) {
    if (!record || !Array.isArray(record.subs)) return null;
    return record.subs.find(function (assignment) {
        return String(assignment.subId) === String(employee.id);
    }) || null;
}

function getCellStatus(employee, date, schedule, year, month) {
    const record = getDayRecord(schedule, date, year, month);
    const isOutsideMonth = date.getFullYear() !== year || date.getMonth() + 1 !== month;
    if (isOutsideMonth && !record) return { status: 'outside', record: null, assignment: null };
    if (!record) return { status: 'pending', record: null, assignment: null };
    if (isOffRecord(record, employee)) {
        return { status: 'off', record: record, assignment: null };
    }
    const assignment = getAssignment(record, employee);
    if (assignment) {
        return { status: 'backup', record: record, assignment: assignment };
    }
    return { status: 'work', record: record, assignment: null };
}

function getRecordOffCount(record) {
    if (!record) return 0;
    if (Array.isArray(record.offEmployeeIds)) return record.offEmployeeIds.length;
    return (Array.isArray(record.offs) ? record.offs.length : 0) +
        (Array.isArray(record.subOffs) ? record.subOffs.length : 0);
}

function getStatusLabel(status) {
    if (status === 'confirmed') return '확정';
    if (status === 'saved') return '임시';
    if (status === 'generated') return '초안 생성';
    if (status === 'processing') return '생성 중';
    return '초안 없음';
}

export default function Calendar({
    onBack,
    embedded = false,
    externalViewMode = null,
    onExternalViewModeChange = null,
    initialTeamId = null,
    initialWeekStart = null,
    onOpenImportModal = null,
    onPendingRequestsChanged = null
}) {
    const {
        employees = [],
        teams = [],
        routes = [],
        setRoutes,
        substitutePermissions = [],
        fixedDaysOff = [],
        substituteWorkHistory = []
    } = useAdminData();
    const { user, profile } = useAuth();
    const [organizationId, setOrganizationId] = useState(profile?.organization_id || null);
    const [organizationLookupStatus, setOrganizationLookupStatus] = useState(user?.id ? 'loading' : 'ready');

    useEffect(function () {
        if (!user?.id) {
            setOrganizationId(null);
            setOrganizationLookupStatus('ready');
            return undefined;
        }
        if (profile?.organization_id) {
            setOrganizationId(profile.organization_id);
            setOrganizationLookupStatus('ready');
            return undefined;
        }

        let isActive = true;
        setOrganizationLookupStatus('loading');
        fetchMyVendorInfo(user.id)
            .then(function (info) {
                if (!isActive) return;
                setOrganizationId(info?.vendor?.id || null);
                setOrganizationLookupStatus('ready');
            })
            .catch(function (error) {
                console.error('회사 소속 정보를 확인하지 못했습니다.', error);
                if (isActive) setOrganizationLookupStatus('error');
            });

        return function () {
            isActive = false;
        };
    }, [user?.id, profile?.organization_id]);

    const [currentDate, setCurrentDate] = useState(function () { return new Date(); });
    const [selectedDay, setSelectedDay] = useState(function () { return new Date().getDate(); });
    const [selectedTeam, setSelectedTeam] = useState(function () {
        if (initialTeamId && teams.some(function (team) { return String(team.id) === String(initialTeamId); })) {
            return initialTeamId;
        }
        return teams && teams.length > 0 ? 'all' : '';
    });
    const [selectedShift, setSelectedShift] = useState(function () {
        const matched = initialTeamId
            ? teams.find(function (team) { return String(team.id) === String(initialTeamId); })
            : (teams.find(function (team) { return getTeamShift(team) === 'day'; }) || (teams && teams[0]));
        return getTeamShift(matched);
    });
    const [view, setView] = useState(externalViewMode === 'monthly' ? 'monthly' : 'weekly');
    const [search, setSearch] = useState('');
    const [employeeTypeFilter, setEmployeeTypeFilter] = useState('all');
    const [cellDisplayMode, setCellDisplayMode] = useState('detailed');
    const [isDayOffManageOpen, setIsDayOffManageOpen] = useState(false);
    const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
    const [scheduleStatus, setScheduleStatus] = useState('ready');

    // 사이드바에서 주간 근무표 / 월간 달력형을 전환하면 현재 화면 모드와 동기화합니다.
    useEffect(function () {
        if (externalViewMode === 'weekly' || externalViewMode === 'monthly') {
            setView(externalViewMode);
        }
    }, [externalViewMode]);

    // 홈 대시보드 또는 엑셀 업로드 완료 후 특정 팀·주차로 진입하면 즉시 해당 팀과 날짜로 이동합니다.
    useEffect(function () {
        if (!initialTeamId) return;
        const matched = teams.find(function (team) { return String(team.id) === String(initialTeamId); });
        if (matched) {
            setSelectedShift(getTeamShift(matched));
            setSelectedTeam(matched.id);
        }
    }, [initialTeamId, teams]);

    useEffect(function () {
        if (!initialWeekStart || typeof initialWeekStart !== 'string') return;
        const parts = initialWeekStart.split('-').map(Number);
        if (parts.length === 3 && parts[0] >= 2000) {
            const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);
            setCurrentDate(targetDate);
            setSelectedDay(targetDate.getDate());
        }
    }, [initialWeekStart]);

    const handleChangeViewMode = function (nextMode) {
        setView(nextMode);
        if (typeof onExternalViewModeChange === 'function') {
            onExternalViewModeChange(nextMode);
        }
    };
    const [generatedSchedule, setGeneratedSchedule] = useState({});
    const [warnings, setWarnings] = useState([]);
    const [savedRecord, setSavedRecord] = useState(null);
    const [scheduleEmployeeDetails, setScheduleEmployeeDetails] = useState(null);
    const [remoteWeekRows, setRemoteWeekRows] = useState([]);
    const [remoteMonthRows, setRemoteMonthRows] = useState([]);
    const [localRefreshTick, setLocalRefreshTick] = useState(0);
    const [warningsAcknowledged, setWarningsAcknowledged] = useState(false);
    const [routeAssignTarget, setRouteAssignTarget] = useState(null);
    const [routeAuditModal, setRouteAuditModal] = useState(null); // 'uncovered' | 'duplicate' | null
    const [previewPhotoRoute, setPreviewPhotoRoute] = useState(null);

    // 공동 노선(2명 이상) 중복 경고를 정상 운행으로 확인하여 해당 인원수까지 경고를 숨깁니다.
    const handleApproveSharedDuplicateRoute = function (routeId, driverCount, routeName) {
        if (!routeId || typeof setRoutes !== 'function') return;
        const safeCount = Math.max(2, Number(driverCount) || 2);
        setRoutes(function (previous) {
            return previous.map(function (rt) {
                if (String(rt.id) !== String(routeId)) return rt;
                return Object.assign({}, rt, { approvedSharedCount: safeCount });
            });
        });
        showToast(routeName + ' 노선을 ' + safeCount + '명 공동 운행으로 확인했습니다. (' + (safeCount + 1) + '명 이상 겹치면 다시 경고)');
    };

    // 중복 배정 모달에서 특정 직원의 중복 배정(추가 지원 해제 · 백업 대타 해제 · 고정 기사 휴무 전환)을 바로 수정합니다.
    const handleResolveDuplicateDriver = function (item, drv) {
        if (!item || !drv) return;
        const targetSec = isMultiTeamView && item.teamId
            ? (multiTeamSections.find(function (s) { return String(s.team.id) === String(item.teamId); }) || null)
            : null;
        const currentStatus = targetSec ? targetSec.status : scheduleStatus;
        if (currentStatus === 'confirmed') {
            window.alert('확정된 근무표입니다. 수정하려면 먼저 [확정 해제]를 눌러주세요.');
            return;
        }

        const scheduleMap = targetSec ? targetSec.schedule : generatedSchedule;
        const dayRec = scheduleMap ? scheduleMap[item.dateKey] : null;
        if (!dayRec) return;

        if (drv.roleLabel === '고정') {
            const rosterList = targetSec ? (targetSec.roster || []) : activeTeamEmployees;
            const empObj = rosterList.find(function (e) { return String(e.id) === String(drv.id); });
            const parts = String(item.dateKey).split('-').map(Number);
            if (!empObj || parts.length !== 3) return;
            const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);
            if (targetSec) {
                handleMultiTeamToggleOff(targetSec, empObj, targetDate);
            } else {
                handleToggleOff(empObj, targetDate);
            }
            return;
        }

        if (drv.roleLabel === '추가 지원') {
            if (!window.confirm(drv.name + '의 ' + item.dateLabel + ' ' + item.routeName + ' 추가 지원을 해제할까요?')) return;
            const prevExtras = Array.isArray(dayRec.extraRouteAssignments) ? dayRec.extraRouteAssignments : [];
            const removedItems = prevExtras.filter(function (ex) {
                return ex && String(ex.assigneeId) === String(drv.id) && String(ex.routeName || '').trim() === String(item.routeName || '').trim();
            });
            const nextExtras = prevExtras.filter(function (ex) {
                return !(ex && String(ex.assigneeId) === String(drv.id) && String(ex.routeName || '').trim() === String(item.routeName || '').trim());
            });
            const stillHasExtraForDriver = nextExtras.some(function (ex) {
                return ex && String(ex.assigneeId) === String(drv.id);
            });
            const shouldRestoreOff = removedItems.some(function (ex) { return Boolean(ex.assigneeWasOff); }) && !stillHasExtraForDriver;
            const nextOffIds = Array.isArray(dayRec.offEmployeeIds) ? dayRec.offEmployeeIds.slice() : [];
            if (shouldRestoreOff && !nextOffIds.some(function (id) { return String(id) === String(drv.id); })) {
                nextOffIds.push(drv.id);
            }
            const updatedRec = {
                ...dayRec,
                offEmployeeIds: nextOffIds,
                extraRouteAssignments: nextExtras
            };
            const nextSchedule = { ...scheduleMap, [item.dateKey]: updatedRec };
            if (targetSec) {
                persistMultiTeamScheduleUpdate(targetSec, nextSchedule, []);
            } else {
                setGeneratedSchedule(nextSchedule);
                setScheduleStatus('generated');
                setWarningsAcknowledged(false);
            }
            showToast(drv.name + '의 ' + item.routeName + ' 추가 지원을 해제했습니다.');
            return;
        }

        if (drv.roleLabel === '백업 대타') {
            if (!window.confirm(drv.name + '의 ' + item.dateLabel + ' ' + item.routeName + ' 백업 대타 배정을 해제할까요?')) return;
            const nextSubs = (Array.isArray(dayRec.subs) ? dayRec.subs : []).filter(function (sub) {
                return String(sub.subId) !== String(drv.id);
            });
            const updatedRec = { ...dayRec, subs: nextSubs };
            const nextSchedule = { ...scheduleMap, [item.dateKey]: updatedRec };
            if (targetSec) {
                persistMultiTeamScheduleUpdate(targetSec, nextSchedule, []);
            } else {
                setGeneratedSchedule(nextSchedule);
                setScheduleStatus('generated');
                setWarningsAcknowledged(false);
            }
            showToast(drv.name + '의 ' + item.routeName + ' 백업 대타를 해제했습니다.');
        }
    };
    const [isScheduleSectionCollapsed, setIsScheduleSectionCollapsed] = useState(function () {
        try {
            const saved = localStorage.getItem('admin_schedule_section_collapsed');
            if (saved !== null) return saved === 'true';
            // 이전 버전의 팀별 접힘 기록이 있다면 접힘 상태를 공통 설정으로 이어받습니다.
            const legacy = JSON.parse(localStorage.getItem('admin_schedule_collapsed_teams') || '{}');
            return Object.values(legacy).some(Boolean);
        } catch (error) {
            return false;
        }
    });

    const isAllScope = String(selectedTeam) === 'all';
    const isRegionScope = String(selectedTeam || '').startsWith('region::');
    const selectedRegionName = isRegionScope ? String(selectedTeam).slice('region::'.length) : '';
    const isMultiTeamView = isAllScope || isRegionScope;
    const selectedTeamRecord = isMultiTeamView
        ? null
        : (teams.find(function (team) { return String(team.id) === String(selectedTeam); }) || null);
    const scopeTeams = useMemo(function () {
        const shiftTeams = teams.filter(function (team) { return getTeamShift(team) === selectedShift; });
        const filteredScope = isAllScope
            ? shiftTeams
            : isRegionScope
                ? shiftTeams.filter(function (team) {
                    return (String(team.region || '기본 지역').trim() || '기본 지역') === selectedRegionName;
                })
                : (selectedTeamRecord ? [selectedTeamRecord] : []);
        return filteredScope.slice().sort(function (a, b) {
            const regA = String(a.region || '기본 지역');
            const regB = String(b.region || '기본 지역');
            const regDiff = regA.localeCompare(regB, 'ko');
            if (regDiff !== 0) return regDiff;
            return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
        });
    }, [teams, selectedShift, isAllScope, isRegionScope, selectedRegionName, selectedTeamRecord]);
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;
    const monthKey = String(year) + '-' + pad2(month);
    const weekStartKey = formatDate(getSunday(currentDate));
    const weekDates = useMemo(function () {
        const parts = weekStartKey.split('-').map(Number);
        return getWeekDates(new Date(parts[0], parts[1] - 1, parts[2]));
    }, [weekStartKey]);
    const scheduleKey = 'my_schedule_' + String(selectedTeam) + '_' + weekStartKey;
    const isSelectedTeamCollapsed = isScheduleSectionCollapsed;
    const toggleSelectedTeamSchedule = function () {
        setIsScheduleSectionCollapsed(function (previous) {
            const next = !previous;
            try { localStorage.setItem('admin_schedule_section_collapsed', String(next)); }
            catch (error) { console.warn('접힘 상태를 저장하지 못했습니다.', error); }
            return next;
        });
    };

    useEffect(function () {
        const teamsInShift = teams.filter(function (team) { return getTeamShift(team) === selectedShift; });
        if (teamsInShift.length === 0) {
            if (selectedTeam !== '') setSelectedTeam('');
            return;
        }
        if (String(selectedTeam) === 'all') return;
        if (String(selectedTeam || '').startsWith('region::')) {
            const regName = String(selectedTeam).slice('region::'.length);
            const hasRegion = teamsInShift.some(function (team) {
                return (String(team.region || '기본 지역').trim() || '기본 지역') === regName;
            });
            if (hasRegion) return;
        }
        if (teamsInShift.some(function (team) { return String(team.id) === String(selectedTeam); })) return;
        setSelectedTeam('all');
    }, [teams, selectedShift, selectedTeam]);

    useEffect(function () {
        let isActive = true;

        const applyRecord = function (record, status) {
            if (!isActive) return;
            setSavedRecord(record || null);
            setScheduleEmployeeDetails(record?.employeeDetails || null);
            setGeneratedSchedule(record?.schedule || {});
            setWarnings(record?.warnings || []);
            setScheduleStatus(status);
            setWarningsAcknowledged(false);
        };

        const loadSchedule = async function () {
            let localRecord = null;
            let legacyDraft = null;

            try {
                const raw = localStorage.getItem(scheduleKey);
                if (raw) {
                    localRecord = JSON.parse(raw);
                } else {
                    // 이전 버전의 월간 저장 자료가 있다면 현재 선택한 주만 가져옵니다.
                    const legacyKey = 'my_schedule_' + String(selectedTeam) + '_' + monthKey;
                    const legacyRaw = localStorage.getItem(legacyKey);
                    if (legacyRaw) {
                        const legacyRecord = JSON.parse(legacyRaw);
                        const migratedWeek = {};
                        weekDates.forEach(function (date) {
                            if (date.getFullYear() !== year || date.getMonth() + 1 !== month) return;
                            const oldDayRecord = legacyRecord.schedule && legacyRecord.schedule[date.getDate()];
                            if (oldDayRecord && oldDayRecord.date === formatDate(date)) {
                                migratedWeek[formatDate(date)] = oldDayRecord;
                            }
                        });
                        if (Object.keys(migratedWeek).length > 0) {
                            const migratedWarnings = (legacyRecord.warnings || []).filter(function (warning) {
                                return weekDates.some(function (date) {
                                    return String(warning).indexOf(formatDate(date)) >= 0;
                                });
                            });
                            legacyDraft = {
                                teamId: selectedTeam,
                                weekStart: weekStartKey,
                                schedule: migratedWeek,
                                warnings: migratedWarnings,
                                updatedAt: legacyRecord.updatedAt || null
                            };
                        }
                    }
                }
            } catch (error) {
                console.error('기기에 저장된 근무표를 불러오지 못했습니다.', error);
            }

            let sharedRecord = null;
            let fetchedRemoteRows = [];
            if (user?.id && organizationId) {
                try {
                    const rows = await fetchMyOrganizationWeeklySchedules(
                        formatDate(weekDates[0]),
                        formatDate(weekDates[6])
                    );
                    fetchedRemoteRows = Array.isArray(rows) ? rows : [];
                    const remote = fetchedRemoteRows.find(function (item) {
                        return String(item.team_id) === String(selectedTeam) &&
                            String(item.week_start) === weekStartKey;
                    });
                    if (remote) {
                        sharedRecord = {
                            teamId: remote.team_id,
                            teamLabel: remote.team_label,
                            year: Number(String(remote.week_start).slice(0, 4)),
                            month: Number(String(remote.week_start).slice(5, 7)),
                            weekStart: remote.week_start,
                            weekEnd: remote.week_end,
                            status: remote.status,
                            version: remote.version,
                            updatedAt: remote.updated_at,
                            confirmedAt: remote.confirmed_at,
                            schedule: remote.schedule || {},
                            employeeDetails: remote.employee_details || {},
                            warnings: remote.warnings || [],
                            sharedScheduleId: remote.id
                        };
                    }
                } catch (error) {
                    // 기존 로컬 근무표는 사용할 수 있게 두고, 공유 저장소 연결 오류만 기록합니다.
                    console.warn('공유 근무표를 불러오지 못했습니다. Supabase 마이그레이션 적용 여부를 확인해주세요.', error);
                }
            }

            if (!isActive) return;
            setRemoteWeekRows(fetchedRemoteRows);

            const localCandidate = localRecord || legacyDraft;
            const localTime = localCandidate?.updatedAt ? Date.parse(localCandidate.updatedAt) : 0;
            const remoteTime = sharedRecord?.updatedAt ? Date.parse(sharedRecord.updatedAt) : 0;
            const useSharedRecord = Boolean(sharedRecord) &&
                (!localCandidate || !Number.isFinite(localTime) || remoteTime >= localTime);

            if (useSharedRecord) {
                applyRecord(sharedRecord, sharedRecord.status === 'confirmed' ? 'confirmed' : 'saved');
            } else if (localRecord) {
                applyRecord(localRecord, localRecord.status === 'confirmed' ? 'confirmed' : 'saved');
            } else if (legacyDraft) {
                applyRecord(legacyDraft, 'generated');
            } else {
                applyRecord(null, 'ready');
            }
        };

        loadSchedule();

        return function () {
            isActive = false;
        };
    }, [scheduleKey, monthKey, weekDates, year, month, selectedTeam, weekStartKey, user?.id, organizationId]);

    // 직원 휴무 교환/추가휴무 승인으로 서버 근무표가 바뀌면 관리자 화면도 자동 동기화합니다.
    useEffect(function () {
        if (!organizationId || !user?.id || scheduleStatus !== 'confirmed' || !selectedTeam) {
            return undefined;
        }

        let isActive = true;
        const refreshConfirmedSchedule = async function () {
            try {
                const rows = await fetchMyOrganizationWeeklySchedules(
                    formatDate(weekDates[0]),
                    formatDate(weekDates[6])
                );
                const remote = rows.find(function (item) {
                    return String(item.team_id) === String(selectedTeam) &&
                        String(item.week_start) === weekStartKey &&
                        item.status === 'confirmed';
                });
                if (!isActive || !remote ||
                    Number(remote.version || 0) <= Number(savedRecord?.version || 0)) return;

                const updatedRecord = {
                    ...(savedRecord || {}),
                    teamId: remote.team_id,
                    teamLabel: remote.team_label,
                    weekStart: remote.week_start,
                    weekEnd: remote.week_end,
                    status: 'confirmed',
                    version: Number(remote.version || 1),
                    updatedAt: remote.updated_at,
                    confirmedAt: remote.confirmed_at,
                    schedule: remote.schedule || {},
                    employeeDetails: remote.employee_details || {},
                    warnings: remote.warnings || [],
                    sharedScheduleId: remote.id
                };

                try {
                    localStorage.setItem(scheduleKey, JSON.stringify(updatedRecord));
                } catch (storageError) {
                    console.warn('변경된 근무표 사본을 저장하지 못했습니다.', storageError);
                }
                setSavedRecord(updatedRecord);
                setGeneratedSchedule(updatedRecord.schedule);
                setWarnings(updatedRecord.warnings);
                setWarningsAcknowledged(true);
            } catch (error) {
                console.warn('서버 확정 근무표 새로고침 실패:', error);
            }
        };

        refreshConfirmedSchedule();
        const timer = window.setInterval(function () {
            if (document.visibilityState === 'visible') refreshConfirmedSchedule();
        }, 60000);
        return function () {
            isActive = false;
            window.clearInterval(timer);
        };
    }, [
        organizationId,
        user?.id,
        scheduleStatus,
        selectedTeam,
        weekStartKey,
        scheduleKey,
        savedRecord,
        weekDates
    ]);

    const activeTeamEmployees = useMemo(function () {
        const primary = [];
        const supporting = [];
        employees.forEach(function (employee) {
            if (employee.active === false) return;
            if (String(employee.team_id) === String(selectedTeam)) {
                primary.push(employee);
                return;
            }
            if (
                Array.isArray(employee.supportTeamIds) &&
                employee.supportTeamIds.some(function (supId) { return String(supId) === String(selectedTeam); })
            ) {
                // 겸직 지원 직원은 현재 캠프에서 고정 기사가 아닌 '백업 지원자(sub)'로 동작하도록 정규화합니다.
                supporting.push(Object.assign({}, employee, {
                    _isSupportMember: true,
                    _originalType: employee.type,
                    _originalTeamId: employee.team_id,
                    team_id: selectedTeam,
                    type: 'sub',
                    target: '전지역 백업',
                    route: ''
                }));
            }
        });
        return primary.concat(supporting);
    }, [employees, selectedTeam]);

    // 같은 주차에 다른 캠프(겸직 팀)에서 이미 출근이 잡혀 있는 날짜를 집계하여
    // 이중 배정 방지 및 주간 총 근무일수(휴무일) 차감 계산에 활용합니다.
    const externalBusyInfo = useMemo(function () {
        const datesByEmployee = {};
        const teamLabelByEmployeeDate = {};
        if (!selectedTeam || !weekStartKey || activeTeamEmployees.length === 0) {
            return { datesByEmployee, teamLabelByEmployeeDate };
        }

        const relevantEmpIds = new Set(activeTeamEmployees.map(function (emp) { return String(emp.id); }));
        const weekDateKeys = weekDates.map(function (d) { return formatDate(d); });

        teams.forEach(function (otherTeam) {
            if (String(otherTeam.id) === String(selectedTeam)) return;
            let otherRecord = null;
            // 회사 공용 서버 연결 시에는 서버에 실제 저장된 해당 주차 근무표를 우선 기준으로 삼습니다.
            if (user?.id && organizationId) {
                const remoteMatch = remoteWeekRows.find(function (row) {
                    return String(row.team_id) === String(otherTeam.id) &&
                        String(row.week_start) === weekStartKey;
                });
                if (remoteMatch) {
                    otherRecord = {
                        status: remoteMatch.status,
                        schedule: remoteMatch.schedule || {},
                        employeeDetails: remoteMatch.employee_details || {}
                    };
                }
            } else {
                try {
                    const raw = localStorage.getItem('my_schedule_' + String(otherTeam.id) + '_' + weekStartKey);
                    if (raw) otherRecord = JSON.parse(raw);
                } catch (err) {
                    return;
                }
            }
            const otherSchedule = otherRecord && otherRecord.schedule;
            if (!otherSchedule || typeof otherSchedule !== 'object') return;
            const otherDetails = otherRecord.employeeDetails && typeof otherRecord.employeeDetails === 'object'
                ? otherRecord.employeeDetails
                : null;

            const otherLabel = otherTeam.excelCampName || otherTeam.name || '타 캠프';
            weekDateKeys.forEach(function (dateKey) {
                const dayRecord = otherSchedule[dateKey];
                if (!dayRecord) return;

                activeTeamEmployees.forEach(function (emp) {
                    const empIdStr = String(emp.id);
                    if (!relevantEmpIds.has(empIdStr)) return;

                    // 해당 직원이 otherTeam의 주 소속이거나 겸직 팀 목록에 포함된 경우에만 출근 여부를 판정합니다.
                    const primaryTeamId = emp._originalTeamId !== undefined ? emp._originalTeamId : emp.team_id;
                    const primaryType = emp._originalType !== undefined ? emp._originalType : emp.type;
                    const belongsToOther = String(primaryTeamId) === String(otherTeam.id) ||
                        (Array.isArray(emp.supportTeamIds) &&
                            emp.supportTeamIds.some(function (id) { return String(id) === String(otherTeam.id); }));
                    if (!belongsToOther) return;

                    const isAssignedSubInOther = Array.isArray(dayRecord.subs) &&
                        dayRecord.subs.some(function (item) { return String(item.subId) === empIdStr; });
                    const isOffInOther = isOffRecord(dayRecord, emp);
                    const isPrimaryInOther = String(primaryTeamId) === String(otherTeam.id);
                    // 타 캠프 저장 시점에 이 직원이 실제로 명단(employeeDetails)에 포함되어 있었는지 확인하여
                    // 과거 캐시나 미등록 시점의 근무표 때문에 출근으로 오감지되는 현상을 차단합니다.
                    const wasIncludedInOtherRecord = otherDetails
                        ? Boolean(otherDetails[empIdStr])
                        : false;

                    const workedInOther = isAssignedSubInOther ||
                        (isPrimaryInOther && wasIncludedInOtherRecord && !isOffInOther && primaryType !== 'standby');
                    if (workedInOther) {
                        if (!datesByEmployee[empIdStr]) datesByEmployee[empIdStr] = [];
                        if (datesByEmployee[empIdStr].indexOf(dateKey) < 0) {
                            datesByEmployee[empIdStr].push(dateKey);
                        }
                        teamLabelByEmployeeDate[empIdStr + '__' + dateKey] = otherLabel;
                    }
                });
            });
        });

        return { datesByEmployee, teamLabelByEmployeeDate };
    }, [activeTeamEmployees, organizationId, remoteWeekRows, selectedTeam, teams, user?.id, weekDates, weekStartKey]);

    const teamRoutes = useMemo(function () {
        return routes.filter(function (route) {
            return String(route.team_id) === String(selectedTeam);
        });
    }, [routes, selectedTeam]);

    const unassignedRoutes = teamRoutes.filter(function (route) {
        return !isRouteAssigned(route);
    });

    const calendarDays = useMemo(function () {
        // 일요일 시작 달력: 앞·뒤 달 날짜도 표시해 주간 근무 기록(일~토)을 달력에서 이어서 확인합니다.
        const firstDayOffset = new Date(year, month - 1, 1).getDay();
        const daysInMonth = new Date(year, month, 0).getDate();
        const totalCells = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;
        return Array.from({ length: totalCells }, function (_, index) {
            const date = new Date(year, month - 1, 1 - firstDayOffset + index);
            return {
                date: date,
                isCurrentMonth: date.getFullYear() === year && date.getMonth() === month - 1
            };
        });
    }, [year, month]);

    // 월간 달력형 보기 시 표시되는 전체 날짜 범위의 서버 저장 근무표를 함께 불러옵니다.
    useEffect(function () {
        if (view !== 'monthly' || !user?.id || !organizationId || calendarDays.length === 0) {
            return undefined;
        }
        let isActive = true;
        const startKey = formatDate(calendarDays[0].date);
        const endKey = formatDate(calendarDays[calendarDays.length - 1].date);
        fetchMyOrganizationWeeklySchedules(startKey, endKey)
            .then(function (rows) {
                if (isActive) setRemoteMonthRows(Array.isArray(rows) ? rows : []);
            })
            .catch(function () {
                if (isActive) setRemoteMonthRows([]);
            });
        return function () { isActive = false; };
    }, [view, user?.id, organizationId, calendarDays]);

    const monthSchedule = useMemo(function () {
        const targetTeamIds = isMultiTeamView
            ? scopeTeams.map(function (t) { return String(t.id); })
            : (selectedTeam ? [String(selectedTeam)] : []);

        const readTeamMonthSchedule = function (teamIdStr) {
            const map = {};
            // 주차별(weekStart) 최신본을 정확히 고르기 위해 updatedAt 기준으로 로컬·월간서버·주간서버를 비교합니다.
            const bestByWeek = new Map();
            const considerWeekRecord = function (weekKey, scheduleObj, updatedAtStr, priorityRank) {
                if (!weekKey || !scheduleObj || typeof scheduleObj !== 'object') return;
                const ts = updatedAtStr ? Date.parse(updatedAtStr) : 0;
                const safeTs = Number.isFinite(ts) ? ts : 0;
                const prev = bestByWeek.get(weekKey);
                if (!prev || safeTs > prev.ts || (safeTs === prev.ts && priorityRank >= prev.priorityRank)) {
                    bestByWeek.set(weekKey, { schedule: scheduleObj, ts: safeTs, priorityRank: priorityRank });
                }
            };

            try {
                [-1, 0, 1].forEach(function (offset) {
                    const legacyMonth = new Date(year, month - 1 + offset, 1);
                    const legacyMonthKey = String(legacyMonth.getFullYear()) + '-' + pad2(legacyMonth.getMonth() + 1);
                    const legacyKey = 'my_schedule_' + teamIdStr + '_' + legacyMonthKey;
                    const legacyRaw = localStorage.getItem(legacyKey);
                    if (!legacyRaw) return;
                    const legacyRecord = JSON.parse(legacyRaw);
                    Object.keys(legacyRecord.schedule || {}).forEach(function (dayKey) {
                        const record = legacyRecord.schedule[dayKey];
                        if (record && record.date) map[record.date] = record;
                    });
                });

                const scanDate = getSunday(new Date(year, month - 1, 1));
                const lastDate = new Date(year, month - 1, new Date(year, month, 0).getDate());
                while (scanDate <= lastDate) {
                    const wkStr = formatDate(scanDate);
                    const weeklyKey = 'my_schedule_' + teamIdStr + '_' + wkStr;
                    const weeklyRaw = localStorage.getItem(weeklyKey);
                    if (weeklyRaw) {
                        const weeklyRecord = JSON.parse(weeklyRaw);
                        considerWeekRecord(wkStr, weeklyRecord.schedule || {}, weeklyRecord.updatedAt, 1);
                    }
                    scanDate.setDate(scanDate.getDate() + 7);
                }
            } catch (error) {
                console.error('월간 휴무 분포를 불러오지 못했습니다.', error);
            }

            (remoteMonthRows || []).forEach(function (row) {
                if (String(row.team_id) !== teamIdStr) return;
                considerWeekRecord(String(row.week_start || ''), row.schedule, row.updated_at, 2);
            });
            (remoteWeekRows || []).forEach(function (row) {
                if (String(row.team_id) !== teamIdStr) return;
                considerWeekRecord(String(row.week_start || ''), row.schedule, row.updated_at, 3);
            });

            bestByWeek.forEach(function (entry) {
                Object.assign(map, entry.schedule || {});
            });
            return map;
        };

        if (!isMultiTeamView) {
            const singleCombined = targetTeamIds[0] ? readTeamMonthSchedule(targetTeamIds[0]) : {};
            Object.assign(singleCombined, generatedSchedule || {});
            return singleCombined;
        }

        // 전체 / 지역 모드에서는 범위 내 모든 팀의 월간 일정을 날짜별로 합산합니다.
        // 타 캠프 겸직 지원자가 미투입(휴무) 처리된 기록이 주 소속 팀의 정상 출근을 휴무로 덮어쓰지 않도록
        // 각 직원의 주 소속 팀(emp.team_id) 일정에서만 휴무(offEmployeeIds)를 집계합니다.
        const primaryTeamIdByEmpId = new Map();
        employees.forEach(function (emp) {
            if (emp && emp.id != null) {
                primaryTeamIdByEmpId.set(String(emp.id), String(emp.team_id || ''));
            }
        });

        const aggregated = {};
        targetTeamIds.forEach(function (teamIdStr) {
            const teamMap = readTeamMonthSchedule(teamIdStr);
            Object.keys(teamMap).forEach(function (dKey) {
                const rec = teamMap[dKey];
                if (!rec || !rec.date) return;
                if (!aggregated[dKey]) {
                    aggregated[dKey] = {
                        date: rec.date,
                        offEmployeeIds: [],
                        offs: [],
                        subOffs: [],
                        subs: [],
                        extraRouteAssignments: [],
                        status: rec.status || 'ok'
                    };
                }
                const bucket = aggregated[dKey];
                if (rec.status === 'error') bucket.status = 'error';

                const existingOffIds = new Set(bucket.offEmployeeIds.map(String));
                (Array.isArray(rec.offEmployeeIds) ? rec.offEmployeeIds : []).forEach(function (idItem) {
                    const idStr = String(idItem && typeof idItem === 'object' ? (idItem.employeeId || idItem.id || '') : idItem);
                    const primaryTeamId = primaryTeamIdByEmpId.get(idStr);
                    // 겸직 지원 팀에서 미투입 처리된 휴무 기록은 제외하고, 주 소속 팀의 휴무만 반영합니다.
                    if (primaryTeamId && primaryTeamId !== teamIdStr) return;
                    if (idStr && !existingOffIds.has(idStr)) {
                        existingOffIds.add(idStr);
                        bucket.offEmployeeIds.push(idItem);
                    }
                });

                (Array.isArray(rec.subs) ? rec.subs : []).forEach(function (subItem) {
                    if (!subItem) return;
                    const dup = bucket.subs.some(function (s) {
                        return String(s.subId) === String(subItem.subId) && String(s.targetBaseId) === String(subItem.targetBaseId);
                    });
                    if (!dup) bucket.subs.push(subItem);
                });

                (Array.isArray(rec.extraRouteAssignments) ? rec.extraRouteAssignments : []).forEach(function (exItem) {
                    if (!exItem) return;
                    const dupEx = bucket.extraRouteAssignments.some(function (x) {
                        return String(x.assigneeId) === String(exItem.assigneeId) &&
                            String(x.targetBaseId) === String(exItem.targetBaseId) &&
                            String(x.routeName) === String(exItem.routeName);
                    });
                    if (!dupEx) bucket.extraRouteAssignments.push(exItem);
                });
            });
        });

        return aggregated;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedTeam, isMultiTeamView, scopeTeams, year, month, generatedSchedule, remoteMonthRows, remoteWeekRows, localRefreshTick]);

    const currentRecord = getDayRecord(generatedSchedule, currentDate, year, month);
    const selectedDate = new Date(year, month - 1, Math.min(selectedDay, new Date(year, month, 0).getDate()));
    const selectedRecord = getDayRecord(monthSchedule, selectedDate, year, month);
    const isScheduleGenerated = Object.keys(generatedSchedule).length > 0;

    // 주간 미배정(빈) 노선 및 동일 날짜·동일 노선 중복 배정 현황을 실시간 집계합니다.
    const weeklyRouteAudit = useMemo(function () {
        const uncoveredEntries = [];
        const duplicateEntries = [];
        if (!isScheduleGenerated) {
            return { uncoveredEntries, duplicateEntries };
        }

        weekDates.forEach(function (date) {
            const dKey = formatDate(date);
            const dateLabel = (date.getMonth() + 1) + '/' + date.getDate() + ' (' + WEEKDAYS[date.getDay()] + ')';
            const dayRecord = getDayRecord(generatedSchedule, date, year, month);
            if (!dayRecord) return;

            // 1) 미배정(빈) 노선 집계: 휴무 중인 고정 기사의 노선 중 subs와 extraRouteAssignments 어디에도 배정되지 않은 노선
            activeTeamEmployees.forEach(function (emp) {
                if (emp._isSupportMember || getEmployeeType(emp) !== 'base') return;
                if (!isOffRecord(dayRecord, emp)) return;
                const coveredBySub = Array.isArray(dayRecord.subs) && dayRecord.subs.some(function (subItem) {
                    return String(subItem.targetBaseId || '') === String(emp.id) ||
                        (subItem.targetBaseName && String(subItem.targetBaseName) === String(emp.name));
                });
                if (coveredBySub) return;

                const extras = getExtraAssignmentsForTarget(dayRecord, emp);
                const empRoutes = getEmployeeRouteList(emp, teamRoutes, scheduleEmployeeDetails);
                empRoutes.forEach(function (rtName) {
                    const isRtCovered = extras.some(function (item) {
                        return String(item.routeName || '').trim() === rtName && Boolean(item.assigneeId);
                    });
                    if (isRtCovered) return;

                    // 공동 노선이 '남은 1명 단독 커버' 정책이면, 같은 노선의 공동 담당자 중 출근 중인 인원이 있거나
                    // 이미 해당 노선에 백업·추가 지원이 들어가 있으면 미배정(빈) 노선으로 잡지 않습니다.
                    const matchedRoute = teamRoutes.find(function (rt) {
                        return String(rt.name || '').trim() === rtName;
                    });
                    if (matchedRoute && getRouteSharedOffPolicy(matchedRoute) === 'solo_cover') {
                        const coDriverIds = getRouteAssignedEmpIds(matchedRoute);
                        const hasWorkingCoDriver = coDriverIds.some(function (coId) {
                            const coEmp = activeTeamEmployees.find(function (candidate) {
                                return String(candidate.id) === String(coId);
                            });
                            return coEmp && !isOffRecord(dayRecord, coEmp);
                        });
                        const coveredByAnySub = Array.isArray(dayRecord.subs) && dayRecord.subs.some(function (subItem) {
                            return String(subItem.routeName || '')
                                .split(',')
                                .some(function (part) { return part.trim() === rtName; });
                        });
                        if (hasWorkingCoDriver || coveredByAnySub) return;
                    }

                    uncoveredEntries.push({
                        dateKey: dKey,
                        dateLabel: dateLabel,
                        routeName: rtName,
                        employee: emp
                    });
                });
            });

            // 2) 중복 배정 노선 집계: 같은 날짜에 출근한 2명 이상의 직원이 동일한 노선에 배정된 경우
            const driversByRoute = new Map();
            const pushRouteDriver = function (rtName, emp, roleLabel) {
                const cleanRt = String(rtName || '').trim();
                if (!cleanRt) return;
                if (!driversByRoute.has(cleanRt)) {
                    driversByRoute.set(cleanRt, []);
                }
                const list = driversByRoute.get(cleanRt);
                if (!list.some(function (entry) { return String(entry.id) === String(emp.id); })) {
                    list.push({ id: emp.id, name: emp.name || '이름 미등록', roleLabel: roleLabel });
                }
            };

            activeTeamEmployees.forEach(function (emp) {
                if (isOffRecord(dayRecord, emp)) return;
                const empType = getEmployeeType(emp);
                const isBase = !emp._isSupportMember && empType === 'base';
                const extraItems = getExtraAssignmentsForAssignee(dayRecord, emp);
                const isOffDaySupportOnly = extraItems.length > 0 &&
                    extraItems.every(function (item) { return Boolean(item.assigneeWasOff); });

                if (isBase && !isOffDaySupportOnly) {
                    getEmployeeRouteList(emp, teamRoutes, scheduleEmployeeDetails).forEach(function (rtName) {
                        pushRouteDriver(rtName, emp, '고정');
                    });
                }

                (Array.isArray(dayRecord.subs) ? dayRecord.subs : [])
                    .filter(function (sub) { return String(sub.subId) === String(emp.id); })
                    .forEach(function (sub) {
                        String(sub.routeName || '').split(',').forEach(function (rtName) {
                            pushRouteDriver(rtName, emp, '백업 대타');
                        });
                    });

                extraItems.forEach(function (item) {
                    pushRouteDriver(item.routeName, emp, '추가 지원');
                });
            });

            driversByRoute.forEach(function (drivers, rtName) {
                if (drivers.length >= 2) {
                    const matchedRoute = teamRoutes.find(function (rt) {
                        return String(rt.name || '').trim() === rtName;
                    });
                    const approvedCount = Number(matchedRoute?.approvedSharedCount || 0);
                    if (approvedCount >= 2 && drivers.length <= approvedCount) {
                        return;
                    }
                    duplicateEntries.push({
                        dateKey: dKey,
                        dateLabel: dateLabel,
                        routeId: matchedRoute ? matchedRoute.id : null,
                        routeName: rtName,
                        approvedSharedCount: approvedCount,
                        drivers: drivers
                    });
                }
            });
        });

        return { uncoveredEntries, duplicateEntries };
    }, [activeTeamEmployees, generatedSchedule, isScheduleGenerated, month, scheduleEmployeeDetails, teamRoutes, weekDates, year]);

    const filteredEmployees = useMemo(function () {
        const normalisedSearch = search.trim().toLowerCase();
        const filtered = activeTeamEmployees.filter(function (employee) {
            const matchesName = !normalisedSearch ||
                String(employee.name || '').toLowerCase().includes(normalisedSearch) ||
                getEmployeeRoute(employee, routes).toLowerCase().includes(normalisedSearch);
            const type = getEmployeeType(employee);
            const matchesType = employeeTypeFilter === 'all' || employeeTypeFilter === type;
            if (!matchesName || !matchesType) return false;

            // 예비 인원은 해당 주에 실제 출근(배정)이 있는 경우에만 메인 주간 근무표에 표시합니다.
            // (단, 직무 필터에서 '예비 인원'을 직접 선택한 경우에는 목록을 확인할 수 있도록 표시합니다.)
            if (type === 'standby' && employeeTypeFilter !== 'standby') {
                if (!isScheduleGenerated) return false;
                const workedAnyDayInWeek = weekDates.some(function (date) {
                    const info = getCellStatus(employee, date, generatedSchedule, year, month);
                    return info.status === 'work' || info.status === 'backup';
                });
                if (!workedAnyDayInWeek) return false;
            }
            return true;
        });

        // 고정 기사(노선순) → 백업·겸직(이름순) → 예비 인원(항상 맨 뒤, 이름순)으로 고정 정렬합니다.
        const getGroupRank = function (emp) {
            const empType = getEmployeeType(emp);
            if (empType === 'standby') return 2;
            if (emp._isSupportMember || empType === 'sub') return 1;
            return 0;
        };

        return filtered.slice().sort(function (a, b) {
            const rankA = getGroupRank(a);
            const rankB = getGroupRank(b);
            if (rankA !== rankB) return rankA - rankB;
            if (rankA === 0) {
                const routeA = getEmployeeRouteList(a, routes, scheduleEmployeeDetails)[0] || '';
                const routeB = getEmployeeRouteList(b, routes, scheduleEmployeeDetails)[0] || '';
                if (routeA && !routeB) return -1;
                if (!routeA && routeB) return 1;
                if (routeA && routeB) {
                    const routeDiff = routeA.localeCompare(routeB, 'ko', { numeric: true });
                    if (routeDiff !== 0) return routeDiff;
                }
            }
            return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
        });
    }, [activeTeamEmployees, search, routes, scheduleEmployeeDetails, employeeTypeFilter, isScheduleGenerated, weekDates, generatedSchedule, year, month]);

    // 전체 / 지역 통합 조회 모드에서 범위 내 모든 팀의 주간 근무표와 미배정·중복 현황을 집계합니다.
    const multiTeamSections = useMemo(function () {
        if (!isMultiTeamView) return [];

        const getTeamScheduleBundle = function (teamObj) {
            const teamIdStr = String(teamObj.id);
            const remote = (remoteWeekRows || []).find(function (row) {
                return String(row.team_id) === teamIdStr && String(row.week_start) === weekStartKey;
            });
            let localRec = null;
            try {
                const raw = localStorage.getItem('my_schedule_' + teamIdStr + '_' + weekStartKey);
                if (raw) localRec = JSON.parse(raw);
            } catch (err) {
                localRec = null;
            }
            const localTime = localRec?.updatedAt ? Date.parse(localRec.updatedAt) : 0;
            const remoteTime = remote?.updated_at ? Date.parse(remote.updated_at) : 0;
            if (remote && (!localRec || !Number.isFinite(localTime) || remoteTime >= localTime)) {
                return {
                    schedule: remote.schedule || {},
                    employeeDetails: remote.employee_details || null,
                    status: remote.status === 'confirmed' ? 'confirmed' : 'saved'
                };
            }
            if (localRec && localRec.schedule) {
                return {
                    schedule: localRec.schedule || {},
                    employeeDetails: localRec.employeeDetails || null,
                    status: localRec.status === 'confirmed' ? 'confirmed' : 'saved'
                };
            }
            return { schedule: {}, employeeDetails: null, status: 'ready' };
        };

        const bundleByTeamId = new Map();
        teams.forEach(function (teamObj) {
            bundleByTeamId.set(String(teamObj.id), getTeamScheduleBundle(teamObj));
        });

        const normalisedSearch = search.trim().toLowerCase();

        return scopeTeams.map(function (teamObj) {
            const teamIdStr = String(teamObj.id);
            const bundle = bundleByTeamId.get(teamIdStr) || { schedule: {}, employeeDetails: null, status: 'ready' };
            const teamSchedule = bundle.schedule || {};
            const hasSchedule = Object.keys(teamSchedule).length > 0;
            const teamRoutesForTeam = routes.filter(function (rt) { return String(rt.team_id) === teamIdStr; });

            const roster = employees
                .filter(function (emp) {
                    if (emp.active === false) return false;
                    const isPrimary = String(emp.team_id) === teamIdStr;
                    const isSupport = Array.isArray(emp.supportTeamIds) &&
                        emp.supportTeamIds.some(function (id) { return String(id) === teamIdStr; });
                    return isPrimary || isSupport;
                })
                .map(function (emp) {
                    const isPrimary = String(emp.team_id) === teamIdStr;
                    if (isPrimary) return emp;
                    return {
                        ...emp,
                        _isSupportMember: true,
                        _primaryTeamId: emp.team_id,
                        _originalType: emp.type,
                        team_id: teamObj.id,
                        type: 'sub'
                    };
                });

            // 타 캠프 출근 감지 맵 (현재 팀 외 다른 팀 저장 근무표 기준)
            const externalLabelMap = {};
            teams.forEach(function (otherTeam) {
                if (String(otherTeam.id) === teamIdStr) return;
                const otherBundle = bundleByTeamId.get(String(otherTeam.id));
                if (!otherBundle || Object.keys(otherBundle.schedule || {}).length === 0) return;
                const otherLabel = otherTeam.name || otherTeam.region || '타 캠프';
                weekDates.forEach(function (dt) {
                    const dKey = formatDate(dt);
                    const otherDayRec = otherBundle.schedule[dKey];
                    if (!otherDayRec) return;
                    roster.forEach(function (emp) {
                        const empIdStr = String(emp.id);
                        const primaryTeamId = emp._primaryTeamId !== undefined ? emp._primaryTeamId : emp.team_id;
                        const primaryType = emp._originalType !== undefined ? emp._originalType : emp.type;
                        const isAssignedSubInOther = Array.isArray(otherDayRec.subs) &&
                            otherDayRec.subs.some(function (item) { return String(item.subId) === empIdStr; });
                        const isOffInOther = isOffRecord(otherDayRec, emp);
                        const isPrimaryInOther = String(primaryTeamId) === String(otherTeam.id);
                        const wasIncluded = otherBundle.employeeDetails ? Boolean(otherBundle.employeeDetails[empIdStr]) : false;
                        const workedInOther = isAssignedSubInOther ||
                            (isPrimaryInOther && wasIncluded && !isOffInOther && primaryType !== 'standby');
                        if (workedInOther) {
                            externalLabelMap[empIdStr + '__' + dKey] = otherLabel;
                        }
                    });
                });
            });

            // 필터 및 노선순(고정) → 이름순(백업·겸직) → 예비 맨 뒤 정렬
            const visibleEmployees = roster.filter(function (emp) {
                const matchesName = !normalisedSearch ||
                    String(emp.name || '').toLowerCase().includes(normalisedSearch) ||
                    getEmployeeRoute(emp, routes).toLowerCase().includes(normalisedSearch);
                const empType = getEmployeeType(emp);
                const matchesType = employeeTypeFilter === 'all' || employeeTypeFilter === empType;
                if (!matchesName || !matchesType) return false;
                if (empType === 'standby' && employeeTypeFilter !== 'standby') {
                    if (!hasSchedule) return false;
                    const workedAny = weekDates.some(function (dt) {
                        const info = getCellStatus(emp, dt, teamSchedule, year, month);
                        return info.status === 'work' || info.status === 'backup';
                    });
                    if (!workedAny) return false;
                }
                return true;
            }).sort(function (a, b) {
                const rank = function (e) {
                    const t = getEmployeeType(e);
                    if (t === 'standby') return 2;
                    if (e._isSupportMember || t === 'sub') return 1;
                    return 0;
                };
                const rA = rank(a);
                const rB = rank(b);
                if (rA !== rB) return rA - rB;
                if (rA === 0) {
                    const rtA = getEmployeeRouteList(a, routes, bundle.employeeDetails)[0] || '';
                    const rtB = getEmployeeRouteList(b, routes, bundle.employeeDetails)[0] || '';
                    if (rtA && !rtB) return -1;
                    if (!rtA && rtB) return 1;
                    if (rtA && rtB) {
                        const diff = rtA.localeCompare(rtB, 'ko', { numeric: true });
                        if (diff !== 0) return diff;
                    }
                }
                return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
            });

            // 팀별 미배정 및 중복 노선 집계
            const uncoveredEntries = [];
            const duplicateEntries = [];
            const teamDisplayName = getTeamDisplayName(teamObj);
            if (hasSchedule) {
                weekDates.forEach(function (dt) {
                    const dKey = formatDate(dt);
                    const dateLabel = (dt.getMonth() + 1) + '/' + dt.getDate() + ' (' + WEEKDAYS[dt.getDay()] + ')';
                    const dayRec = getDayRecord(teamSchedule, dt, year, month);
                    if (!dayRec) return;

                    roster.forEach(function (emp) {
                        if (emp._isSupportMember || getEmployeeType(emp) !== 'base') return;
                        if (!isOffRecord(dayRec, emp)) return;
                        const coveredBySub = Array.isArray(dayRec.subs) && dayRec.subs.some(function (s) {
                            return String(s.targetBaseId || '') === String(emp.id) ||
                                (s.targetBaseName && String(s.targetBaseName) === String(emp.name));
                        });
                        if (coveredBySub) return;
                        const extras = getExtraAssignmentsForTarget(dayRec, emp);
                        getEmployeeRouteList(emp, teamRoutesForTeam, bundle.employeeDetails).forEach(function (rtName) {
                            const isRtCovered = extras.some(function (item) {
                                return String(item.routeName || '').trim() === rtName && Boolean(item.assigneeId);
                            });
                            if (isRtCovered) return;

                            const matchedRoute = teamRoutesForTeam.find(function (rt) {
                                return String(rt.name || '').trim() === rtName;
                            });
                            if (matchedRoute && getRouteSharedOffPolicy(matchedRoute) === 'solo_cover') {
                                const coDriverIds = getRouteAssignedEmpIds(matchedRoute);
                                const hasWorkingCoDriver = coDriverIds.some(function (coId) {
                                    const coEmp = roster.find(function (candidate) {
                                        return String(candidate.id) === String(coId);
                                    });
                                    return coEmp && !isOffRecord(dayRec, coEmp);
                                });
                                const coveredByAnySub = Array.isArray(dayRec.subs) && dayRec.subs.some(function (subItem) {
                                    return String(subItem.routeName || '')
                                        .split(',')
                                        .some(function (part) { return part.trim() === rtName; });
                                });
                                if (hasWorkingCoDriver || coveredByAnySub) return;
                            }

                            uncoveredEntries.push({
                                teamId: teamObj.id,
                                teamName: teamDisplayName,
                                dateKey: dKey,
                                dateLabel: dateLabel,
                                routeName: rtName,
                                employee: emp
                            });
                        });
                    });

                    const driversByRoute = new Map();
                    const pushDriver = function (rtName, emp, roleLabel) {
                        const cleanRt = String(rtName || '').trim();
                        if (!cleanRt) return;
                        if (!driversByRoute.has(cleanRt)) driversByRoute.set(cleanRt, []);
                        const arr = driversByRoute.get(cleanRt);
                        if (!arr.some(function (d) { return String(d.id) === String(emp.id); })) {
                            arr.push({ id: emp.id, name: emp.name || '이름 미등록', roleLabel: roleLabel });
                        }
                    };
                    roster.forEach(function (emp) {
                        if (isOffRecord(dayRec, emp)) return;
                        const isBase = !emp._isSupportMember && getEmployeeType(emp) === 'base';
                        const extraItems = getExtraAssignmentsForAssignee(dayRec, emp);
                        const isOffOnly = extraItems.length > 0 && extraItems.every(function (i) { return Boolean(i.assigneeWasOff); });
                        if (isBase && !isOffOnly) {
                            getEmployeeRouteList(emp, teamRoutesForTeam, bundle.employeeDetails).forEach(function (rt) { pushDriver(rt, emp, '고정'); });
                        }
                        (Array.isArray(dayRec.subs) ? dayRec.subs : [])
                            .filter(function (s) { return String(s.subId) === String(emp.id); })
                            .forEach(function (s) {
                                String(s.routeName || '').split(',').forEach(function (rt) { pushDriver(rt, emp, '백업 대타'); });
                            });
                        extraItems.forEach(function (item) { pushDriver(item.routeName, emp, '추가 지원'); });
                    });
                    driversByRoute.forEach(function (drivers, rtName) {
                        if (drivers.length >= 2) {
                            const matchedRoute = teamRoutesForTeam.find(function (rt) {
                                return String(rt.name || '').trim() === rtName;
                            });
                            const approvedCount = Number(matchedRoute?.approvedSharedCount || 0);
                            if (approvedCount >= 2 && drivers.length <= approvedCount) {
                                return;
                            }
                            duplicateEntries.push({
                                teamId: teamObj.id,
                                teamName: teamDisplayName,
                                dateKey: dKey,
                                dateLabel: dateLabel,
                                routeId: matchedRoute ? matchedRoute.id : null,
                                routeName: rtName,
                                approvedSharedCount: approvedCount,
                                drivers: drivers
                            });
                        }
                    });
                });
            }

            const duplicateRoutesByDate = new Map();
            duplicateEntries.forEach(function (entry) {
                if (!duplicateRoutesByDate.has(entry.dateKey)) {
                    duplicateRoutesByDate.set(entry.dateKey, new Set());
                }
                duplicateRoutesByDate.get(entry.dateKey).add(String(entry.routeName || '').trim());
            });

            const todayRec = getDayRecord(teamSchedule, currentDate, year, month);
            return {
                team: teamObj,
                teamDisplayName: teamDisplayName,
                schedule: teamSchedule,
                employeeDetails: bundle.employeeDetails || null,
                hasSchedule: hasSchedule,
                status: bundle.status,
                teamRoutes: teamRoutesForTeam,
                roster: roster,
                visibleEmployees: visibleEmployees,
                externalLabelMap: externalLabelMap,
                uncoveredEntries: uncoveredEntries,
                duplicateEntries: duplicateEntries,
                duplicateRoutesByDate: duplicateRoutesByDate,
                todayOffCount: getRecordOffCount(todayRec)
            };
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isMultiTeamView, scopeTeams, teams, remoteWeekRows, weekStartKey, employees, routes, weekDates, search, employeeTypeFilter, year, month, currentDate, localRefreshTick]);

    const displayRouteAudit = useMemo(function () {
        if (!isMultiTeamView) return weeklyRouteAudit;
        const uncoveredEntries = [];
        const duplicateEntries = [];
        multiTeamSections.forEach(function (sec) {
            sec.uncoveredEntries.forEach(function (item) { uncoveredEntries.push(item); });
            sec.duplicateEntries.forEach(function (item) { duplicateEntries.push(item); });
        });
        return { uncoveredEntries, duplicateEntries };
    }, [isMultiTeamView, multiTeamSections, weeklyRouteAudit]);

    // 개별 팀 보기에서 날짜별 미확인 중복 노선 집합(Set)을 빠르게 조회하기 위한 맵입니다.
    const singleTeamDuplicateRoutesByDate = useMemo(function () {
        const map = new Map();
        (weeklyRouteAudit.duplicateEntries || []).forEach(function (entry) {
            if (!map.has(entry.dateKey)) {
                map.set(entry.dateKey, new Set());
            }
            map.get(entry.dateKey).add(String(entry.routeName || '').trim());
        });
        return map;
    }, [weeklyRouteAudit.duplicateEntries]);

    const multiTeamTotalEmployees = useMemo(function () {
        if (!isMultiTeamView) return activeTeamEmployees.length;
        const uniqueIds = new Set();
        multiTeamSections.forEach(function (sec) {
            sec.roster.forEach(function (emp) { uniqueIds.add(String(emp.id)); });
        });
        return uniqueIds.size;
    }, [isMultiTeamView, multiTeamSections, activeTeamEmployees.length]);

    const multiTeamTotalTodayOff = useMemo(function () {
        if (!isMultiTeamView) return getRecordOffCount(currentRecord);
        return multiTeamSections.reduce(function (sum, sec) { return sum + sec.todayOffCount; }, 0);
    }, [isMultiTeamView, multiTeamSections, currentRecord]);

    const handleJumpToToday = function () {
        const today = new Date();
        setCurrentDate(today);
        setSelectedDay(today.getDate());
    };

    const selectedOffEmployees = useMemo(function () {
        const sourceEmployees = isMultiTeamView
            ? employees.filter(function (emp) {
                if (emp.active === false) return false;
                return scopeTeams.some(function (t) { return String(t.id) === String(emp.team_id); });
            })
            : activeTeamEmployees;
        return sourceEmployees.filter(function (employee) {
            return isOffRecord(selectedRecord, employee);
        });
    }, [isMultiTeamView, employees, scopeTeams, activeTeamEmployees, selectedRecord]);

    const selectedAssignments = selectedRecord && Array.isArray(selectedRecord.subs) ? selectedRecord.subs : [];

    const handleMonthChange = function (offset) {
        const nextDate = new Date(year, currentDate.getMonth() + offset, 1);
        setCurrentDate(nextDate);
        setSelectedDay(1);
    };

    const handleWeekChange = function (offset) {
        const nextDate = new Date(currentDate);
        nextDate.setDate(nextDate.getDate() + (offset * 7));
        setCurrentDate(nextDate);
        setSelectedDay(nextDate.getDate());
    };

    const handleTeamChange = function (teamId) {
        const nextTeam = teams.find(function (team) { return String(team.id) === String(teamId); });
        if (nextTeam) setSelectedShift(getTeamShift(nextTeam));

        // 팀 전환 직후 서버 재조회 완료 전까지 빈 화면('미생성')으로 번쩍이지 않도록
        // 이미 불러온 주간 서버 데이터(remoteWeekRows)와 로컬 캐시를 동기적으로 먼저 채웁니다.
        const nextIdStr = String(teamId || '');
        if (nextIdStr && nextIdStr !== 'all' && !nextIdStr.startsWith('region::')) {
            let localCandidate = null;
            try {
                const raw = localStorage.getItem('my_schedule_' + nextIdStr + '_' + weekStartKey);
                if (raw) localCandidate = JSON.parse(raw);
            } catch (error) {
                localCandidate = null;
            }
            const remote = (remoteWeekRows || []).find(function (item) {
                return String(item.team_id) === nextIdStr && String(item.week_start) === weekStartKey;
            });
            const sharedCandidate = remote ? {
                teamId: remote.team_id,
                teamLabel: remote.team_label,
                year: Number(String(remote.week_start).slice(0, 4)),
                month: Number(String(remote.week_start).slice(5, 7)),
                weekStart: remote.week_start,
                weekEnd: remote.week_end,
                status: remote.status,
                version: remote.version,
                updatedAt: remote.updated_at,
                confirmedAt: remote.confirmed_at,
                schedule: remote.schedule || {},
                employeeDetails: remote.employee_details || {},
                warnings: remote.warnings || [],
                sharedScheduleId: remote.id
            } : null;

            const localTime = localCandidate?.updatedAt ? Date.parse(localCandidate.updatedAt) : 0;
            const remoteTime = sharedCandidate?.updatedAt ? Date.parse(sharedCandidate.updatedAt) : 0;
            const initialRecord = sharedCandidate && (!localCandidate || !Number.isFinite(localTime) || remoteTime >= localTime)
                ? sharedCandidate
                : localCandidate;

            if (initialRecord && initialRecord.schedule) {
                setSavedRecord(initialRecord);
                setScheduleEmployeeDetails(initialRecord.employeeDetails || null);
                setGeneratedSchedule(initialRecord.schedule);
                setWarnings(initialRecord.warnings || []);
                setScheduleStatus(initialRecord.status === 'confirmed' ? 'confirmed' : 'saved');
                setWarningsAcknowledged(false);
            }
        }

        setSelectedTeam(teamId);
        setSearch('');
        setEmployeeTypeFilter('all');
    };

    const handleShiftChange = function (nextShift) {
        const teamsInShift = teams.filter(function (team) { return getTeamShift(team) === nextShift; });
        setSelectedShift(nextShift);
        setSelectedTeam(teamsInShift.length > 0 ? 'all' : '');
        setSearch('');
        setEmployeeTypeFilter('all');
        setGeneratedSchedule({});
        setWarnings([]);
        setSavedRecord(null);
        setScheduleEmployeeDetails(null);
        setWarningsAcknowledged(false);
        setScheduleStatus('ready');
    };

    const handleBatchAutoSchedule = async function () {
        if (scopeTeams.length === 0) {
            window.alert(getShiftLabel(selectedShift) + '에 등록된 팀이 없습니다. 팀 및 지역 설정에서 팀을 추가해주세요.');
            return;
        }
        const confirmedIds = new Set(
            multiTeamSections
                .filter(function (sec) { return sec.status === 'confirmed'; })
                .map(function (sec) { return String(sec.team.id); })
        );
        const targetTeams = scopeTeams.filter(function (t) { return !confirmedIds.has(String(t.id)); });
        if (targetTeams.length === 0) {
            window.alert('선택된 범위의 모든 팀이 이미 확정 상태입니다. 재성성하려면 개별 팀에서 [확정 해제]를 먼저 진행해 주세요.');
            return;
        }
        const confirmMsg = '선택된 범위의 ' + targetTeams.length + '개 팀 주간 근무표를 한 번에 자동 생성하고 임시 저장할까요?' +
            (confirmedIds.size > 0 ? '\n(이미 확정된 ' + confirmedIds.size + '개 팀은 변경하지 않고 건너뜁니다.)' : '');
        if (!window.confirm(confirmMsg)) return;

        setScheduleStatus('processing');
        try {
            // 겸직 지원 인원이 투입되는 팀을 먼저 생성해 실제 지원 날짜를 확정한 뒤, 주 소속 팀이 해당 날짜를 피해 자동 계산되도록 정렬합니다.
            const orderedTeams = targetTeams.slice().sort(function (a, b) {
                const supCountA = employees.filter(function (e) {
                    return e.active !== false && Array.isArray(e.supportTeamIds) && e.supportTeamIds.some(function (id) { return String(id) === String(a.id); });
                }).length;
                const supCountB = employees.filter(function (e) {
                    return e.active !== false && Array.isArray(e.supportTeamIds) && e.supportTeamIds.some(function (id) { return String(id) === String(b.id); });
                }).length;
                return supCountB - supCountA;
            });

            // 이미 저장/확정된 타 팀 출근 일자를 먼저 수집합니다.
            const accumulatedBusyDatesByEmp = {};
            const addBusyDate = function (empId, dKey) {
                const key = String(empId);
                if (!accumulatedBusyDatesByEmp[key]) accumulatedBusyDatesByEmp[key] = [];
                if (accumulatedBusyDatesByEmp[key].indexOf(dKey) < 0) {
                    accumulatedBusyDatesByEmp[key].push(dKey);
                }
            };

            multiTeamSections.forEach(function (sec) {
                if (!confirmedIds.has(String(sec.team.id)) || !sec.hasSchedule) return;
                weekDates.forEach(function (dt) {
                    const dKey = formatDate(dt);
                    const rec = sec.schedule[dKey];
                    if (!rec) return;
                    sec.roster.forEach(function (emp) {
                        if (!isOffRecord(rec, emp) && emp.type !== 'standby') {
                            addBusyDate(emp.id, dKey);
                        }
                    });
                });
            });

            // 기존 서버 근무표의 최신 version을 먼저 확보해야 재성성 시 버전 충돌(40001) 없이 정상 덮어쓰기됩니다.
            let latestRemoteRows = Array.isArray(remoteWeekRows) ? remoteWeekRows : [];
            if (user?.id && organizationId) {
                try {
                    const freshRows = await fetchMyOrganizationWeeklySchedules(
                        formatDate(weekDates[0]),
                        formatDate(weekDates[6])
                    );
                    if (Array.isArray(freshRows)) {
                        latestRemoteRows = freshRows;
                    }
                } catch (err) {
                    console.warn('일괄 자동 생성 전 최신 서버 근무표 조회 실패:', err);
                }
            }

            let generatedCount = 0;
            const failedServerTeams = [];
            for (let idx = 0; idx < orderedTeams.length; idx += 1) {
                const teamObj = orderedTeams[idx];
                const teamIdStr = String(teamObj.id);
                const roster = employees
                    .filter(function (emp) {
                        if (emp.active === false) return false;
                        const isPrimary = String(emp.team_id) === teamIdStr;
                        const isSupport = Array.isArray(emp.supportTeamIds) &&
                            emp.supportTeamIds.some(function (id) { return String(id) === teamIdStr; });
                        return isPrimary || isSupport;
                    })
                    .map(function (emp) {
                        const isPrimary = String(emp.team_id) === teamIdStr;
                        if (isPrimary) return emp;
                        return {
                            ...emp,
                            _isSupportMember: true,
                            _primaryTeamId: emp.team_id,
                            _originalType: emp.type,
                            team_id: teamObj.id,
                            type: 'sub'
                        };
                    });
                if (roster.length === 0) continue;

                const teamEmployeesWithRoutes = roster.map(function (emp) {
                    const effectiveType = emp._isSupportMember
                        ? (emp.includeSupportInAutoSchedule ? 'sub' : 'standby')
                        : emp.type;
                    return Object.assign({}, emp, {
                        type: effectiveType,
                        team_id: teamObj.id,
                        route: getEmployeeRoute(emp, routes)
                    });
                });

                const result = generateWeeklySchedule({
                    weekStart: formatDate(weekDates[0]),
                    employees: teamEmployeesWithRoutes,
                    routes: routes.filter(function (rt) { return String(rt.team_id) === String(teamObj.id); }),
                    substitutePermissions: substitutePermissions || [],
                    fixedDaysOff: fixedDaysOff || [],
                    substituteWorkHistory: substituteWorkHistory || [],
                    externalBusyDatesByEmployee: accumulatedBusyDatesByEmp
                });

                // 겸직 지원자는 대타 배정이 없는 날 자동으로 휴무 처리합니다.
                const supportMembers = roster.filter(function (emp) { return Boolean(emp._isSupportMember); });
                const cleanedSchedule = Object.assign({}, result.schedule || {});
                if (supportMembers.length > 0) {
                    Object.keys(cleanedSchedule).forEach(function (dKey) {
                        const rec = cleanedSchedule[dKey];
                        if (!rec) return;
                        const assignedSubIds = new Set(
                            (Array.isArray(rec.subs) ? rec.subs : []).map(function (s) { return String(s.subId); })
                        );
                        let nextOffIds = Array.isArray(rec.offEmployeeIds) ? rec.offEmployeeIds.slice() : [];
                        let nextSubOffs = Array.isArray(rec.subOffs) ? rec.subOffs.slice() : [];
                        let changed = false;
                        supportMembers.forEach(function (supEmp) {
                            const idStr = String(supEmp.id);
                            const alreadyOff = nextOffIds.some(function (id) { return String(id) === idStr; });
                            if (!alreadyOff && !assignedSubIds.has(idStr)) {
                                nextOffIds.push(supEmp.id);
                                if (supEmp.name && nextSubOffs.indexOf(supEmp.name) < 0) nextSubOffs.push(supEmp.name);
                                changed = true;
                            }
                        });
                        if (changed) {
                            cleanedSchedule[dKey] = { ...rec, offEmployeeIds: nextOffIds, subOffs: nextSubOffs };
                        }
                    });
                }

                // 생성된 출근일을 누적해 다음 팀(예: 청주1) 자동 생성 시 충돌하지 않게 합니다.
                weekDates.forEach(function (dt) {
                    const dKey = formatDate(dt);
                    const rec = cleanedSchedule[dKey];
                    if (!rec) return;
                    roster.forEach(function (emp) {
                        if (!isOffRecord(rec, emp) && emp.type !== 'standby') {
                            addBusyDate(emp.id, dKey);
                        }
                    });
                });

                const employeeDetails = {};
                roster.forEach(function (emp) {
                    employeeDetails[String(emp.id)] = {
                        name: emp.name || '',
                        type: emp.type || 'base',
                        route: getEmployeeRoute(emp, routes),
                        pattern: emp.pattern || emp.work_pattern || '주 5일'
                    };
                });

                const existingRemote = latestRemoteRows.find(function (row) {
                    return String(row.team_id) === teamIdStr && String(row.week_start) === weekStartKey;
                });
                const expectedVersion = existingRemote ? Number(existingRemote.version || 0) : 0;

                const teamLabel = getTeamDisplayName(teamObj);
                const draftRecord = {
                    teamId: teamObj.id,
                    teamLabel: teamLabel,
                    year: year,
                    month: month,
                    weekStart: weekStartKey,
                    weekEnd: formatDate(weekDates[6]),
                    status: 'draft',
                    version: expectedVersion + 1,
                    updatedAt: new Date().toISOString(),
                    confirmedAt: null,
                    schedule: cleanedSchedule,
                    employeeDetails: employeeDetails,
                    warnings: result.warnings || []
                };

                if (user?.id && organizationId) {
                    try {
                        const savedShared = await saveMyOrganizationWeeklySchedule({
                            teamId: teamObj.id,
                            teamLabel: teamLabel,
                            weekStart: weekStartKey,
                            weekEnd: formatDate(weekDates[6]),
                            status: 'draft',
                            schedule: cleanedSchedule,
                            employeeDetails: employeeDetails,
                            warnings: result.warnings || [],
                            expectedVersion: expectedVersion,
                            changeReason: null
                        });
                        if (savedShared) {
                            draftRecord.version = Number(savedShared.version || draftRecord.version);
                            draftRecord.sharedScheduleId = savedShared.id || null;
                            draftRecord.updatedAt = savedShared.updated_at || draftRecord.updatedAt;
                        }
                    } catch (err) {
                        console.warn('서버 근무표 일괄 임시 저장 실패:', err);
                        failedServerTeams.push(teamLabel);
                    }
                }

                try {
                    localStorage.setItem('my_schedule_' + teamIdStr + '_' + weekStartKey, JSON.stringify(draftRecord));
                } catch (err) {
                    console.warn('로컬 근무표 임시 저장 실패:', err);
                }
                generatedCount += 1;
            }

            if (user?.id && organizationId) {
                try {
                    const refreshed = await fetchMyOrganizationWeeklySchedules(
                        formatDate(weekDates[0]),
                        formatDate(weekDates[6])
                    );
                    setRemoteWeekRows(Array.isArray(refreshed) ? refreshed : []);
                } catch (err) {
                    console.warn('갱신된 공유 근무표 조회 실패:', err);
                }
            }
            setLocalRefreshTick(function (prev) { return prev + 1; });
            window.alert(
                '총 ' + generatedCount + '개 팀의 주간 근무표가 자동 생성 및 임시 저장되었습니다.' +
                (confirmedIds.size > 0 ? '\n(확정된 ' + confirmedIds.size + '개 팀은 유지되었습니다.)' : '') +
                (failedServerTeams.length > 0 ? '\n⚠ 서버 저장에 실패한 팀: ' + failedServerTeams.join(', ') + ' (새로고침 후 다시 시도해 주세요.)' : '')
            );
        } catch (error) {
            console.error('일괄 자동 생성 중 오류가 발생했습니다.', error);
            window.alert('일괄 자동 생성 중 오류가 발생했습니다. 직원 및 노선 설정을 확인해 주세요.');
        } finally {
            setScheduleStatus('ready');
        }
    };

    const handleStartAutoSchedule = async function () {
        if (isMultiTeamView) {
            handleBatchAutoSchedule();
            return;
        }
        setWarningsAcknowledged(false);
        if (!selectedTeam) {
            window.alert(getShiftLabel(selectedShift) + '에 등록된 팀이 없습니다. 팀 및 지역 설정에서 팀을 추가해주세요.');
            return;
        }
        if (activeTeamEmployees.length === 0) {
            window.alert('선택한 팀에 등록된 직원이 없습니다.');
            return;
        }
        if (scheduleStatus === 'confirmed' || savedRecord?.status === 'confirmed') {
            window.alert('이미 확정된 주간 근무표입니다. 다시 생성하려면 먼저 [확정 해제]를 눌러주세요.');
            return;
        }
        if (scheduleStatus === 'confirmed' && !window.confirm('이미 확정된 근무표입니다. 새 초안을 생성하면 현재 화면의 일정이 새 초안으로 바뀝니다. 계속할까요?')) {
            return;
        }

        setScheduleStatus('processing');
        try {
            const teamEmployeesWithRoutes = activeTeamEmployees.map(function (employee) {
                // 겸직(지원) 직원은 '타 캠프 자동배차 포함'이 켜져 있을 때만 백업 후보(sub)로 참여하고,
                // 꺼져 있으면 자동 배차에서 제외(standby)되어 수동 배정용으로 대기합니다.
                const effectiveType = employee._isSupportMember
                    ? (employee.includeSupportInAutoSchedule ? 'sub' : 'standby')
                    : employee.type;
                return Object.assign({}, employee, {
                    type: effectiveType,
                    team_id: selectedTeam,
                    route: getEmployeeRoute(employee, routes)
                });
            });
            // 아직 근무표가 저장되지 않은 겸직(지원) 팀이 있는 경우,
            // 주 소속 팀(예: 청주1)을 먼저 생성할 때도 겸직 팀(예: 천안1)에 배정될 지원 일수를 미리 차감합니다.
            const reservedExternalDaysByEmployee = {};
            activeTeamEmployees.forEach(function (employee) {
                if (employee._isSupportMember) return;
                const supIds = Array.isArray(employee.supportTeamIds) ? employee.supportTeamIds : [];
                if (supIds.length === 0) return;

                let totalReserved = 0;
                supIds.forEach(function (supTeamId) {
                    const supIdStr = String(supTeamId);
                    if (supIdStr === String(selectedTeam)) return;
                    // 해당 겸직 팀의 이번 주 근무표가 이미 저장되어 있다면 실제 출근일(externalBusyInfo)이 우선 적용됩니다.
                    const hasSavedSupSchedule = Boolean(
                        (user?.id && organizationId && remoteWeekRows.some(function (r) {
                            return String(r.team_id) === supIdStr && String(r.week_start) === weekStartKey;
                        })) ||
                        (!organizationId && (function () {
                            try {
                                return Boolean(localStorage.getItem('my_schedule_' + supIdStr + '_' + weekStartKey));
                            } catch (e) {
                                return false;
                            }
                        })())
                    );
                    if (hasSavedSupSchedule) return;

                    // 별도 고정 일수 없이 겸직 팀의 현재 고정기사 휴무 수요(부족분)를 실시간 자동 계산하여 사전 차감합니다.
                    if (employee.includeSupportInAutoSchedule) {
                        const supBaseEmps = employees.filter(function (e) {
                            return e.active !== false && String(e.team_id) === supIdStr && getEmployeeType(e) === 'base';
                        });
                        const supLocalSubs = employees.filter(function (e) {
                            return e.active !== false && String(e.team_id) === supIdStr && getEmployeeType(e) === 'sub';
                        });
                        const supTotalBaseOffs = supBaseEmps.reduce(function (sum, baseEmp) {
                            const match = String(baseEmp.pattern || baseEmp.work_pattern || '주 5일').match(/[1-6]/);
                            const baseWorkDays = match ? Number(match[0]) : 5;
                            return sum + Math.max(0, 7 - baseWorkDays);
                        }, 0);
                        const supLocalSubCapacity = supLocalSubs.reduce(function (sum, subEmp) {
                            const match = String(subEmp.pattern || subEmp.work_pattern || '주 5일').match(/[1-6]/);
                            return sum + (match ? Number(match[0]) : 5);
                        }, 0);
                        const uncoveredNeed = Math.max(0, supTotalBaseOffs - supLocalSubCapacity);
                        const activeSupportersCount = Math.max(1, employees.filter(function (e) {
                            return e.active !== false &&
                                e.includeSupportInAutoSchedule &&
                                Array.isArray(e.supportTeamIds) &&
                                e.supportTeamIds.some(function (id) { return String(id) === supIdStr; });
                        }).length);
                        if (uncoveredNeed > 0) {
                            totalReserved += Math.ceil(uncoveredNeed / activeSupportersCount);
                        }
                    }
                });

                if (totalReserved > 0) {
                    reservedExternalDaysByEmployee[String(employee.id)] = totalReserved;
                }
            });

            const result = generateWeeklySchedule({
                weekStart: formatDate(weekDates[0]),
                employees: teamEmployeesWithRoutes,
                routes: teamRoutes,
                substitutePermissions: substitutePermissions || [],
                fixedDaysOff: fixedDaysOff || [],
                substituteWorkHistory: substituteWorkHistory || [],
                externalBusyDatesByEmployee: externalBusyInfo.datesByEmployee,
                reservedExternalDaysByEmployee: reservedExternalDaysByEmployee
            });

            // 겸직 지원자는 대타할 고정기사 배정이 실제로 있는 날에만 출근(주황색 백업)으로 유지하고,
            // 대타 배정이 없는 날에는 '대기/근무' 대신 자동으로 휴무(미투입) 처리합니다.
            const supportMembers = activeTeamEmployees.filter(function (emp) {
                return Boolean(emp._isSupportMember);
            });
            const cleanedSchedule = Object.assign({}, result.schedule || {});
            if (supportMembers.length > 0) {
                Object.keys(cleanedSchedule).forEach(function (dateKey) {
                    const dayRec = cleanedSchedule[dateKey];
                    if (!dayRec) return;
                    const subsList = Array.isArray(dayRec.subs) ? dayRec.subs : [];
                    const offIds = Array.isArray(dayRec.offEmployeeIds) ? dayRec.offEmployeeIds.slice() : [];
                    const subOffNames = Array.isArray(dayRec.subOffs) ? dayRec.subOffs.slice() : [];
                    let changed = false;

                    supportMembers.forEach(function (supEmp) {
                        const isAssignedBackupToday = subsList.some(function (subItem) {
                            return String(subItem.subId) === String(supEmp.id);
                        });
                        if (!isAssignedBackupToday) {
                            const alreadyInOffIds = offIds.some(function (id) {
                                return String(id) === String(supEmp.id);
                            });
                            if (!alreadyInOffIds) {
                                offIds.push(supEmp.id);
                                if (supEmp.name && subOffNames.indexOf(supEmp.name) < 0) {
                                    subOffNames.push(supEmp.name);
                                }
                                changed = true;
                            }
                        }
                    });

                    if (changed) {
                        cleanedSchedule[dateKey] = Object.assign({}, dayRec, {
                            offEmployeeIds: offIds,
                            subOffs: subOffNames
                        });
                    }
                });
            }

            // 자동 생성 시점의 최신 노선 배치를 스냅샷으로 고정하고 즉시 임시 저장합니다.
            const freshEmployeeDetails = buildEmployeeDetails(true);
            const nextWarnings = result.warnings || [];
            const now = new Date().toISOString();
            const record = {
                teamId: selectedTeam,
                year: year,
                month: month,
                weekStart: formatDate(weekDates[0]),
                weekEnd: formatDate(weekDates[6]),
                status: 'draft',
                version: (savedRecord && savedRecord.version ? savedRecord.version : 0) + 1,
                updatedAt: now,
                confirmedAt: null,
                schedule: cleanedSchedule,
                employeeDetails: freshEmployeeDetails,
                warnings: nextWarnings
            };

            let autoSaved = true;
            if (organizationId && (!user?.id || organizationLookupStatus === 'ready')) {
                try {
                    const shared = await saveMyOrganizationWeeklySchedule({
                        teamId: selectedTeam,
                        teamLabel: getTeamDisplayName(selectedTeamRecord),
                        weekStart: record.weekStart,
                        weekEnd: record.weekEnd,
                        status: 'draft',
                        schedule: cleanedSchedule,
                        employeeDetails: freshEmployeeDetails,
                        warnings: nextWarnings,
                        expectedVersion: Number(savedRecord?.version || 0),
                        changeReason: null
                    });
                    record.version = Number(shared?.version || record.version);
                    record.sharedScheduleId = shared?.id || null;
                    record.updatedAt = shared?.updated_at || now;
                    // 개별 팀에서 자동 생성한 최신 결과를 전체/지역 보기 캐시(remoteWeekRows)에도 즉시 동기화합니다.
                    setRemoteWeekRows(function (previous) {
                        const list = Array.isArray(previous) ? previous.slice() : [];
                        const teamIdStr = String(selectedTeam);
                        const idx = list.findIndex(function (r) {
                            return String(r.team_id) === teamIdStr && String(r.week_start) === record.weekStart;
                        });
                        const nextRow = {
                            ...(idx >= 0 ? list[idx] : {}),
                            id: shared?.id || (idx >= 0 ? list[idx].id : null),
                            team_id: selectedTeam,
                            team_label: getTeamDisplayName(selectedTeamRecord),
                            week_start: record.weekStart,
                            week_end: record.weekEnd,
                            status: 'draft',
                            version: record.version,
                            updated_at: record.updatedAt,
                            confirmed_at: null,
                            schedule: cleanedSchedule,
                            employee_details: freshEmployeeDetails,
                            warnings: nextWarnings
                        };
                        if (idx >= 0) {
                            list[idx] = nextRow;
                        } else {
                            list.push(nextRow);
                        }
                        return list;
                    });
                } catch (saveError) {
                    autoSaved = false;
                    console.warn('자동 생성 직후 서버 임시 저장 실패:', saveError);
                }
            }

            try {
                localStorage.setItem(scheduleKey, JSON.stringify(record));
            } catch (storageError) {
                console.warn('기기 저장소에 자동 생성 근무표 사본을 저장하지 못했습니다.', storageError);
            }

            setGeneratedSchedule(cleanedSchedule);
            setScheduleEmployeeDetails(freshEmployeeDetails);
            setWarnings(nextWarnings);
            setWarningsAcknowledged(false);
            if (autoSaved) {
                setSavedRecord(record);
                setScheduleStatus('saved');
                showToast('주간 근무표를 자동 생성하고 임시 저장했습니다.');
            } else {
                setScheduleStatus('generated');
                showToast('자동 생성은 완료되었으나 서버 저장이 보류되었습니다. [변경 저장]을 눌러주세요.');
            }
        } catch (error) {
            console.error('자동 근무표 생성에 실패했습니다.', error);
            setScheduleStatus('ready');
            window.alert('근무표 생성 중 오류가 발생했습니다. 직원의 근무 패턴과 팀 설정을 확인해주세요.');
        }
    };

    // 수동 수정 중인 근무표를 직전에 저장된 상태(savedRecord)로 되돌립니다.
    const handleRevertManualChanges = function () {
        if (!savedRecord || !savedRecord.schedule) return;
        if (!window.confirm('수동으로 변경한 내용을 취소하고 직전에 저장된 근무표로 되돌릴까요?')) return;
        setGeneratedSchedule(savedRecord.schedule);
        setScheduleEmployeeDetails(savedRecord.employeeDetails || null);
        setWarnings(savedRecord.warnings || []);
        setWarningsAcknowledged(false);
        setScheduleStatus(savedRecord.status === 'confirmed' ? 'confirmed' : 'saved');
        showToast('저장된 기존 근무표로 되돌렸습니다.');
    };

    const handleSaveDraft = async function () {
        if (!selectedTeam) {
            window.alert('먼저 근무조에 속한 팀을 선택해주세요.');
            return;
        }
        if (!isScheduleGenerated) {
            window.alert('먼저 자동 생성으로 근무표 초안을 만들어주세요.');
            return;
        }
        if (user?.id && organizationLookupStatus !== 'ready') {
            window.alert('회사 소속 정보를 확인하고 있습니다. 잠시 후 다시 저장해주세요.');
            return;
        }

        let changeReason = null;
        if (organizationId && (savedRecord?.status === 'confirmed' || scheduleStatus === 'confirmed')) {
            const reasonInput = window.prompt('확정된 근무표를 변경합니다. 직원에게도 안내될 변경 사유를 입력해주세요.');
            changeReason = String(reasonInput || '').trim().slice(0, 300);
            if (!changeReason) {
                window.alert('확정된 근무표를 변경하려면 사유를 입력해야 합니다.');
                return;
            }
        }
        const expectedVersion = organizationId ? Number(savedRecord?.version || 0) : 0;

        const now = new Date().toISOString();
        const employeeDetails = buildEmployeeDetails();
        const record = {
            teamId: selectedTeam,
            year: year,
            month: month,
            weekStart: formatDate(weekDates[0]),
            weekEnd: formatDate(weekDates[6]),
            status: 'draft',
            version: (savedRecord && savedRecord.version ? savedRecord.version : 0) + 1,
            updatedAt: now,
            confirmedAt: null,
            schedule: generatedSchedule,
            employeeDetails: employeeDetails,
            warnings: warnings
        };

        if (organizationId) {
            try {
                const shared = await saveMyOrganizationWeeklySchedule({
                    teamId: selectedTeam,
                    teamLabel: getTeamDisplayName(selectedTeamRecord),
                    weekStart: record.weekStart,
                    weekEnd: record.weekEnd,
                    status: 'draft',
                    schedule: generatedSchedule,
                    employeeDetails: employeeDetails,
                    warnings: warnings,
                    expectedVersion: expectedVersion,
                    changeReason: changeReason
                });
                record.version = Number(shared?.version || record.version);
                record.sharedScheduleId = shared?.id || null;
                record.updatedAt = shared?.updated_at || now;
            } catch (error) {
                console.error('공유 근무표 임시 저장에 실패했습니다.', error);
                window.alert(error?.message || '회사 서버에 임시 근무표를 저장하지 못했습니다.');
                return;
            }
        }

        try {
            localStorage.setItem(scheduleKey, JSON.stringify(record));
        } catch (error) {
            console.warn('기기 저장소에 근무표 사본을 저장하지 못했습니다.', error);
        }

        setSavedRecord(record);
        setScheduleStatus('saved');
        window.alert(organizationId
            ? '근무표 초안을 회사 서버에 저장했습니다. 직원 앱에는 아직 공유되지 않습니다.'
            : '근무표 초안을 이 기기의 브라우저 저장소에 저장했습니다.');
    };

    const buildEmployeeDetails = function (forceLiveRoutes) {
        const snapshotSource = forceLiveRoutes ? null : scheduleEmployeeDetails;
        const details = {};
        activeTeamEmployees.forEach(function (employee) {
            const isBackup = getEmployeeType(employee) === 'sub';
            const explicitRules = isBackup
                ? substitutePermissions.filter(function (permission) {
                    return String(permission.substitute_employee_id) === String(employee.id);
                })
                : [];
            const target = String(employee.target || '').trim().toLowerCase();
            const broadScopeWords = ['전지역', '전체', '모든', '백업', '대체', '팀 전체', 'all'];
            const targetRestrictsRoutes = isBackup &&
                explicitRules.length === 0 &&
                Boolean(target) &&
                !broadScopeWords.some(function (word) { return target.indexOf(word) >= 0; });

            const allowedBaseIds = isBackup
                ? explicitRules.length > 0
                    ? explicitRules.map(function (permission) {
                        return String(permission.base_employee_id);
                    })
                    : targetRestrictsRoutes
                        ? activeTeamEmployees
                            .filter(function (baseEmployee) {
                                if (getEmployeeType(baseEmployee) !== 'base') return false;
                                const routeName = getEmployeeRoute(baseEmployee, routes, snapshotSource).toLowerCase();
                                const baseName = String(baseEmployee.name || '').toLowerCase();
                                return target.indexOf(baseName) >= 0 ||
                                    (routeName && routeName !== '미지정' && target.indexOf(routeName) >= 0);
                            })
                            .map(function (baseEmployee) { return String(baseEmployee.id); })
                        : []
                : [];

            details[String(employee.id)] = {
                name: employee.name || '이름 미등록',
                type: getEmployeeType(employee),
                route: getEmployeeRoute(employee, routes, snapshotSource),
                target: employee.target || '',
                shift: getShiftLabel(getTeamShift(selectedTeamRecord)),
                teamId: String(selectedTeam),
                teamLabel: getTeamDisplayName(selectedTeamRecord),
                allowedBaseIds: allowedBaseIds,
                restrictBaseIds: Boolean(explicitRules.length > 0 || targetRestrictsRoutes)
            };
        });
        return details;
    };

    const handleConfirmSchedule = async function () {
        if (!selectedTeam) {
            window.alert('먼저 근무조에 속한 팀을 선택해주세요.');
            return;
        }
        if (!isScheduleGenerated || (scheduleStatus !== 'saved' && scheduleStatus !== 'confirmed')) {
            window.alert('근무표를 먼저 생성한 뒤 임시 저장해주세요.');
            return;
        }
        const preflightWarnings = validateWeeklySchedule({
            weekStart: formatDate(weekDates[0]),
            schedule: generatedSchedule,
            employees: activeTeamEmployees,
            substitutePermissions: substitutePermissions || []
        });
        const missingPreflightWarnings = preflightWarnings.filter(function (warning) {
            return !warnings.includes(warning);
        });
        if (missingPreflightWarnings.length > 0) {
            setWarnings(function (current) {
                return Array.from(new Set(current.concat(missingPreflightWarnings)));
            });
            setWarningsAcknowledged(false);
            window.alert('확정 직전 검증에서 확인할 항목이 발견됐습니다. 경고를 확인한 뒤 다시 확정해주세요.');
            return;
        }
        if (warnings.length > 0 && !warningsAcknowledged) {
            window.alert('경고 내용을 확인하고 아래 확인란에 체크한 뒤 근무표를 확정해주세요.');
            return;
        }
        if (!window.confirm('선택한 팀의 ' + formatDate(weekDates[0]) + ' ~ ' + formatDate(weekDates[6]) + ' 주간 근무표를 확정할까요?')) return;

        if (user?.id && organizationLookupStatus !== 'ready') {
            window.alert('회사 소속 정보를 확인하고 있습니다. 잠시 후 다시 확정해주세요.');
            return;
        }

        const now = new Date().toISOString();
        const employeeDetails = buildEmployeeDetails();
        const record = {
            teamId: selectedTeam,
            year: year,
            month: month,
            weekStart: formatDate(weekDates[0]),
            weekEnd: formatDate(weekDates[6]),
            status: 'confirmed',
            version: (savedRecord && savedRecord.version ? savedRecord.version : 0) + 1,
            updatedAt: now,
            confirmedAt: now,
            schedule: generatedSchedule,
            employeeDetails: employeeDetails,
            warnings: warnings
        };

        if (organizationId) {
            try {
                const shared = await saveMyOrganizationWeeklySchedule({
                    teamId: selectedTeam,
                    teamLabel: getTeamDisplayName(selectedTeamRecord),
                    weekStart: record.weekStart,
                    weekEnd: record.weekEnd,
                    status: 'confirmed',
                    schedule: generatedSchedule,
                    employeeDetails: employeeDetails,
                    warnings: warnings,
                    expectedVersion: organizationId ? Number(savedRecord?.version || 0) : 0,
                    changeReason: null
                });
                record.version = Number(shared?.version || record.version);
                record.sharedScheduleId = shared?.id || null;
                record.updatedAt = shared?.updated_at || now;
                record.confirmedAt = shared?.confirmed_at || now;
            } catch (error) {
                console.error('공유 근무표 확정에 실패했습니다.', error);
                window.alert(error?.message || '공유 근무표를 저장하지 못했습니다. 회사 관리자 권한과 Supabase 마이그레이션을 확인해주세요.');
                return;
            }
        }

        try {
            localStorage.setItem(scheduleKey, JSON.stringify(record));
        } catch (error) {
            // 서버 확정이 완료된 경우 기기 저장 실패가 공유 근무표를 취소하지는 않습니다.
            console.warn('기기 저장소에 근무표 사본을 저장하지 못했습니다.', error);
        }

        setSavedRecord(record);
        setScheduleStatus('confirmed');
        window.alert(organizationId
            ? '근무표를 확정했고 회사 직원용 앱에 공유했습니다.'
            : '근무표를 확정했습니다. 회사에 소속되지 않은 계정이므로 이 기기에만 저장됩니다.');
    };

    const handleReopenDraft = async function () {
        if (!selectedTeam) {
            window.alert('먼저 근무조에 속한 팀을 선택해주세요.');
            return;
        }
        if (user?.id && organizationLookupStatus !== 'ready') {
            window.alert('회사 소속 정보를 확인하고 있습니다. 잠시 후 다시 시도해주세요.');
            return;
        }

        let changeReason = null;
        if (organizationId && savedRecord?.status === 'confirmed') {
            const reasonInput = window.prompt('확정 해제 사유를 입력해주세요. 직원에게도 안내됩니다.');
            changeReason = String(reasonInput || '').trim().slice(0, 300);
            if (!changeReason) {
                window.alert('확정 해제 사유를 입력해야 합니다.');
                return;
            }
        }
        if (!window.confirm('확정 상태를 해제하고 다시 초안으로 편집할 수 있도록 변경할까요?')) return;

        const now = new Date().toISOString();
        const employeeDetails = buildEmployeeDetails();
        const record = {
            teamId: selectedTeam,
            year: year,
            month: month,
            weekStart: formatDate(weekDates[0]),
            weekEnd: formatDate(weekDates[6]),
            status: 'draft',
            version: (savedRecord && savedRecord.version ? savedRecord.version : 0) + 1,
            updatedAt: now,
            confirmedAt: null,
            schedule: generatedSchedule,
            employeeDetails: employeeDetails,
            warnings: warnings
        };

        if (organizationId) {
            try {
                const shared = await saveMyOrganizationWeeklySchedule({
                    teamId: selectedTeam,
                    teamLabel: getTeamDisplayName(selectedTeamRecord),
                    weekStart: record.weekStart,
                    weekEnd: record.weekEnd,
                    status: 'draft',
                    schedule: generatedSchedule,
                    employeeDetails: employeeDetails,
                    warnings: warnings,
                    expectedVersion: organizationId ? Number(savedRecord?.version || 0) : 0,
                    changeReason: changeReason
                });
                record.version = Number(shared?.version || record.version);
                record.sharedScheduleId = shared?.id || null;
                record.updatedAt = shared?.updated_at || now;
            } catch (error) {
                console.error('공유 근무표 확정 해제에 실패했습니다.', error);
                window.alert(error?.message || '공유 근무표 상태를 변경하지 못했습니다.');
                return;
            }
        }

        try {
            localStorage.setItem(scheduleKey, JSON.stringify(record));
        } catch (error) {
            console.warn('기기 저장소에 근무표 사본을 저장하지 못했습니다.', error);
        }
        setSavedRecord(record);
        setScheduleStatus('saved');
        window.alert(profile?.organization_id
            ? '확정을 해제했습니다. 직원 앱에는 확정되지 않은 일정으로 표시됩니다.'
            : '확정을 해제했습니다.');
    };

    const handleToggleOff = function (employee, date) {
        if (!isScheduleGenerated) {
            window.alert('먼저 자동 생성으로 근무표를 만든 뒤, 날짜 칸을 눌러 휴무를 지정해주세요.');
            return;
        }
        const dateKey = formatDate(date);
        const oldRecord = generatedSchedule[dateKey];
        if (!oldRecord) {
            window.alert('선택한 날짜의 일정이 없습니다. 해당 주를 다시 생성해주세요.');
            return;
        }

        const oldOffIds = Array.isArray(oldRecord.offEmployeeIds) ? oldRecord.offEmployeeIds.slice() : [];
        const wasOff = oldOffIds.some(function (id) { return String(id) === String(employee.id); });
        const currentStatus = wasOff ? '휴무' : '근무';
        const nextStatus = wasOff ? '근무' : '휴무';
        if (!window.confirm(employee.name + ' ' + currentStatus + '를 ' + nextStatus + '로 변경하시겠습니까?')) return;
        if (scheduleStatus === 'confirmed' && !window.confirm('확정된 근무표를 수정하면 초안 상태로 바뀝니다. 계속할까요?')) return;
        const nextOffIds = wasOff
            ? oldOffIds.filter(function (id) { return String(id) !== String(employee.id); })
            : oldOffIds.concat([employee.id]);

        const teamEmployeesWithRoutes = activeTeamEmployees.map(function (empItem) {
            return Object.assign({}, empItem, {
                route: getEmployeeRoute(empItem, teamRoutes, scheduleEmployeeDetails)
            });
        });

        const rebalanced = rebalanceWeeklyScheduleDay({
            dateKey: dateKey,
            employees: teamEmployeesWithRoutes,
            offEmployeeIds: nextOffIds,
            existingRecord: oldRecord,
            substitutePermissions: substitutePermissions || [],
            substituteWorkHistory: substituteWorkHistory || []
        });
        const updatedRecord = rebalanced.record;
        // 기존 수동 분할 배정(extraRouteAssignments)을 유지하되, 방금 출근 복귀한 고정 기사 또는 휴무로 전환된 지원자의 항목은 정리합니다.
        const prevExtras = Array.isArray(oldRecord.extraRouteAssignments)
            ? oldRecord.extraRouteAssignments
            : [];
        const nextExtras = prevExtras.filter(function (item) {
            if (!item) return false;
            if (wasOff && String(item.targetBaseId || '') === String(employee.id)) return false;
            if (!wasOff && String(item.assigneeId || '') === String(employee.id)) return false;
            return true;
        });
        if (nextExtras.length > 0) {
            updatedRecord.extraRouteAssignments = nextExtras;
        }
        // 겸직 지원자는 대타할 휴무 고정기사가 없는 날에 '대기/근무' 상태로 투입되지 않도록 차단합니다.
        if (employee._isSupportMember && wasOff) {
            const assignedAsBackup = Array.isArray(updatedRecord.subs) &&
                updatedRecord.subs.some(function (subItem) {
                    return String(subItem.subId) === String(employee.id);
                });
            if (!assignedAsBackup) {
                window.alert('이 날짜에는 대타 배정이 필요한 휴무 고정기사가 없어 겸직 지원자를 투입할 수 없습니다.');
                return;
            }
        }
        const nextSchedule = { ...generatedSchedule, [dateKey]: updatedRecord };
        setWarningsAcknowledged(false);
        setGeneratedSchedule(nextSchedule);
        const validationWarnings = validateWeeklySchedule({
            weekStart: formatDate(weekDates[0]),
            schedule: nextSchedule,
            employees: teamEmployeesWithRoutes,
            substitutePermissions: substitutePermissions || []
        });
        // 수동 분할 배정(extraRouteAssignments)으로 이미 모든 노선이 커버된 경고는 제외합니다.
        const filterAlreadyCoveredWarnings = function (list) {
            return (list || []).filter(function (warning) {
                const parsed = parseUncoveredBackupWarning(warning);
                if (!parsed) return true;
                const rec = nextSchedule[parsed.dateKey];
                const emp = activeTeamEmployees.find(function (item) {
                    return String(item.name || '').trim() === parsed.employeeName;
                });
                if (rec && emp && isBaseEmployeeCoveredOnDate(rec, emp, teamRoutes)) {
                    return false;
                }
                return true;
            });
        };
        setWarnings(function (previousWarnings) {
            const retainedWarnings = previousWarnings.filter(function (warning) {
                const value = String(warning);
                return !value.startsWith('[인력 부족]') &&
                    !value.startsWith('[백업 인원 확인 필요]') &&
                    !value.startsWith('[백업 배정 오류]') &&
                    !value.startsWith('[백업 배정 충돌]') &&
                    !value.startsWith('[백업 중복 배정]') &&
                    !value.startsWith('[백업 배정 대상 오류]') &&
                    !value.startsWith('[백업 노선 권한 오류]') &&
                    !value.startsWith('[격주 근무 검증]') &&
                    !value.startsWith('[주간 일정 누락]');
            });
            return Array.from(new Set(
                filterAlreadyCoveredWarnings(retainedWarnings.concat(rebalanced.warnings, validationWarnings))
            ));
        });
        setScheduleStatus('generated');
    };

    // 전체 / 지역 통합 보기에서 특정 팀의 수정된 주간 근무표를 화면 전환 없이 즉시 반영·저장합니다.
    const persistMultiTeamScheduleUpdate = async function (sec, nextSchedule, nextWarnings) {
        const teamIdStr = String(sec.team.id);
        const now = new Date().toISOString();
        const existingRemote = (remoteWeekRows || []).find(function (row) {
            return String(row.team_id) === teamIdStr && String(row.week_start) === weekStartKey;
        });
        const nextVersion = Number(existingRemote?.version || 0) + 1;
        const nextDetails = sec.employeeDetails || (function () {
            const built = {};
            (sec.roster || []).forEach(function (emp) {
                built[String(emp.id)] = {
                    name: emp.name || '이름 미등록',
                    type: getEmployeeType(emp),
                    route: getEmployeeRoute(emp, routes),
                    pattern: emp.pattern || emp.work_pattern || '주 5일'
                };
            });
            return built;
        })();

        const draftRecord = {
            teamId: sec.team.id,
            teamLabel: sec.teamDisplayName,
            year: year,
            month: month,
            weekStart: weekStartKey,
            weekEnd: formatDate(weekDates[6]),
            status: 'draft',
            version: nextVersion,
            updatedAt: now,
            confirmedAt: null,
            schedule: nextSchedule,
            employeeDetails: nextDetails,
            warnings: nextWarnings || []
        };

        try {
            localStorage.setItem('my_schedule_' + teamIdStr + '_' + weekStartKey, JSON.stringify(draftRecord));
        } catch (err) {
            console.warn('전체 보기 로컬 근무표 저장 실패:', err);
        }

        // 화면이 즉시 갱신되도록 remoteWeekRows를 낙관적으로 먼저 업데이트합니다.
        setRemoteWeekRows(function (previous) {
            const list = Array.isArray(previous) ? previous.slice() : [];
            const idx = list.findIndex(function (r) {
                return String(r.team_id) === teamIdStr && String(r.week_start) === weekStartKey;
            });
            const optimisticRow = {
                ...(idx >= 0 ? list[idx] : {}),
                team_id: sec.team.id,
                team_label: sec.teamDisplayName,
                week_start: weekStartKey,
                week_end: formatDate(weekDates[6]),
                status: 'draft',
                version: nextVersion,
                updated_at: now,
                confirmed_at: null,
                schedule: nextSchedule,
                employee_details: nextDetails,
                warnings: nextWarnings || []
            };
            if (idx >= 0) {
                list[idx] = optimisticRow;
            } else {
                list.push(optimisticRow);
            }
            return list;
        });
        setLocalRefreshTick(function (prev) { return prev + 1; });

        if (user?.id && organizationId) {
            try {
                const saved = await saveMyOrganizationWeeklySchedule({
                    teamId: sec.team.id,
                    teamLabel: sec.teamDisplayName,
                    weekStart: weekStartKey,
                    weekEnd: formatDate(weekDates[6]),
                    status: 'draft',
                    schedule: nextSchedule,
                    employeeDetails: nextDetails,
                    warnings: nextWarnings || [],
                    expectedVersion: Number(existingRemote?.version || 0),
                    changeReason: null
                });
                if (saved) {
                    setRemoteWeekRows(function (previous) {
                        return (Array.isArray(previous) ? previous : []).map(function (r) {
                            if (String(r.team_id) !== teamIdStr || String(r.week_start) !== weekStartKey) return r;
                            return {
                                ...r,
                                id: saved.id || r.id,
                                version: Number(saved.version || r.version),
                                updated_at: saved.updated_at || r.updated_at
                            };
                        });
                    });
                }
            } catch (error) {
                console.warn('전체 보기 서버 근무표 저장 실패:', error);
                showToast('서버 저장에 실패했습니다. 잠시 후 다시 시도해주세요.');
            }
        }
    };

    // 전체 / 지역 통합 보기에서 팀으로 이동하지 않고 그 자리에서 바로 휴무 ↔ 근무를 전환합니다.
    const handleMultiTeamToggleOff = function (sec, employee, date) {
        if (!sec || !sec.hasSchedule) {
            window.alert('먼저 [일괄 자동 생성]으로 근무표를 만든 뒤, 날짜 칸을 눌러 수정해주세요.');
            return;
        }
        const dateKey = formatDate(date);
        const oldRecord = sec.schedule[dateKey];
        if (!oldRecord) {
            window.alert('선택한 날짜의 일정이 없습니다. 해당 주를 다시 생성해주세요.');
            return;
        }

        const oldOffIds = Array.isArray(oldRecord.offEmployeeIds) ? oldRecord.offEmployeeIds.slice() : [];
        const wasOff = oldOffIds.some(function (id) { return String(id) === String(employee.id); });
        const currentStatus = wasOff ? '휴무' : '근무';
        const nextStatus = wasOff ? '근무' : '휴무';
        if (!window.confirm(employee.name + ' ' + currentStatus + '를 ' + nextStatus + '로 변경하시겠습니까?')) return;
        if (sec.status === 'confirmed' && !window.confirm('확정된 근무표를 수정하면 초안 상태로 바뀝니다. 계속할까요?')) return;

        const nextOffIds = wasOff
            ? oldOffIds.filter(function (id) { return String(id) !== String(employee.id); })
            : oldOffIds.concat([employee.id]);

        const teamEmployeesWithRoutes = (sec.roster || []).map(function (empItem) {
            return Object.assign({}, empItem, {
                team_id: sec.team.id,
                route: getEmployeeRoute(empItem, sec.teamRoutes, sec.employeeDetails)
            });
        });

        const rebalanced = rebalanceWeeklyScheduleDay({
            dateKey: dateKey,
            employees: teamEmployeesWithRoutes,
            offEmployeeIds: nextOffIds,
            existingRecord: oldRecord,
            substitutePermissions: substitutePermissions || [],
            substituteWorkHistory: substituteWorkHistory || []
        });
        const updatedRecord = rebalanced.record;
        const prevExtras = Array.isArray(oldRecord.extraRouteAssignments) ? oldRecord.extraRouteAssignments : [];
        const nextExtras = prevExtras.filter(function (item) {
            if (!item) return false;
            if (wasOff && String(item.targetBaseId || '') === String(employee.id)) return false;
            if (!wasOff && String(item.assigneeId || '') === String(employee.id)) return false;
            return true;
        });
        if (nextExtras.length > 0) {
            updatedRecord.extraRouteAssignments = nextExtras;
        }

        if (employee._isSupportMember && wasOff) {
            const assignedAsBackup = Array.isArray(updatedRecord.subs) &&
                updatedRecord.subs.some(function (subItem) {
                    return String(subItem.subId) === String(employee.id);
                });
            if (!assignedAsBackup) {
                window.alert('이 날짜에는 대타 배정이 필요한 휴무 고정기사가 없어 겸직 지원자를 투입할 수 없습니다.');
                return;
            }
        }

        const nextSchedule = { ...sec.schedule, [dateKey]: updatedRecord };
        const validationWarnings = validateWeeklySchedule({
            weekStart: formatDate(weekDates[0]),
            schedule: nextSchedule,
            employees: teamEmployeesWithRoutes,
            substitutePermissions: substitutePermissions || []
        });
        const nextWarnings = Array.from(new Set(rebalanced.warnings.concat(validationWarnings)));
        persistMultiTeamScheduleUpdate(sec, nextSchedule, nextWarnings);
        showToast(employee.name + ' · ' + nextStatus + '로 변경되었습니다.');
    };

    const openUncoveredRouteModal = function (dateKey, employee, multiSec) {
        if (!dateKey || !employee) return;
        const targetStatus = multiSec ? multiSec.status : scheduleStatus;
        if (targetStatus === 'confirmed') {
            window.alert('확정된 근무표입니다. 수정하려면 먼저 [확정 해제]를 눌러주세요.');
            return;
        }
        setRouteAssignTarget({ dateKey, employee, sec: multiSec || null });
    };

    const handleApplyUncoveredRouteAssignments = function ({ dateKey, targetBaseEmployee, assignments, swapReturnBase }) {
        if (!dateKey || !targetBaseEmployee) return;
        const targetSec = routeAssignTarget?.sec || null;
        const baseScheduleMap = targetSec ? targetSec.schedule : generatedSchedule;
        const targetRoutesList = targetSec ? targetSec.teamRoutes : teamRoutes;
        const existingRecord = baseScheduleMap[dateKey];
        if (!existingRecord) return;

        const cleanAssignments = (assignments || [])
            .filter(function (item) { return item && item.routeName && item.assigneeId; })
            .map(function (item) {
                return {
                    routeName: String(item.routeName).trim(),
                    targetBaseId: String(targetBaseEmployee.id),
                    targetBaseName: String(targetBaseEmployee.name || ''),
                    assigneeId: String(item.assigneeId),
                    assigneeName: String(item.assigneeName || ''),
                    assigneeWasOff: Boolean(item.assigneeWasOff)
                };
            });

        const assigneeIdSet = new Set(cleanAssignments.map(function (item) { return String(item.assigneeId); }));
        const assigneeNameSet = new Set(cleanAssignments.map(function (item) { return String(item.assigneeName); }));
        // 휴무 고정 기사 복귀 스왑이 선택된 경우, 해당 고정 기사도 휴무 해제(본인 노선 출근 복귀) 대상에 포함합니다.
        if (swapReturnBase && swapReturnBase.restoredBaseId) {
            assigneeIdSet.add(String(swapReturnBase.restoredBaseId));
            if (swapReturnBase.restoredBaseName) {
                assigneeNameSet.add(String(swapReturnBase.restoredBaseName));
            }
        }

        // 기존 분할 배정에서 해당 휴무 고정 기사의 기록을 새 배정 결과로 교체합니다.
        const retainedExtras = (Array.isArray(existingRecord.extraRouteAssignments) ? existingRecord.extraRouteAssignments : [])
            .filter(function (item) {
                return item && String(item.targetBaseId || '') !== String(targetBaseEmployee.id);
            });
        const nextExtras = retainedExtras.concat(cleanAssignments);

        // 기존 subs에서 대상 고정 기사 및 복귀 스왑된 고정 기사의 대타 기록을 정리합니다.
        const nextSubs = (Array.isArray(existingRecord.subs) ? existingRecord.subs : [])
            .filter(function (subItem) {
                const subTargetId = String(subItem.targetBaseId || '');
                if (subTargetId === String(targetBaseEmployee.id)) return false;
                if (swapReturnBase && swapReturnBase.restoredBaseId && subTargetId === String(swapReturnBase.restoredBaseId)) {
                    return false;
                }
                return true;
            });

        // 배정받은 직원 중 휴무/대기 상태였던 인원은 해당 날짜의 휴무 목록에서 자동 해제(출근 전환)합니다.
        const nextOffEmployeeIds = (Array.isArray(existingRecord.offEmployeeIds) ? existingRecord.offEmployeeIds : [])
            .filter(function (item) {
                const id = item && typeof item === 'object' ? (item.employeeId || item.employee_id || item.id) : item;
                return !assigneeIdSet.has(String(id));
            });
        const filterOffNames = function (list) {
            return (Array.isArray(list) ? list : []).filter(function (item) {
                if (item && typeof item === 'object') {
                    const id = String(item.employeeId || item.employee_id || item.id || '');
                    const name = String(item.name || item.employeeName || '');
                    return !assigneeIdSet.has(id) && !assigneeNameSet.has(name);
                }
                return !assigneeIdSet.has(String(item)) && !assigneeNameSet.has(String(item));
            });
        };

        const updatedRecord = {
            ...existingRecord,
            offEmployeeIds: nextOffEmployeeIds,
            offs: filterOffNames(existingRecord.offs),
            subOffs: filterOffNames(existingRecord.subOffs),
            subs: nextSubs,
            extraRouteAssignments: nextExtras
        };

        const nextSchedule = { ...baseScheduleMap, [dateKey]: updatedRecord };
        const isNowCovered = isBaseEmployeeCoveredOnDate(updatedRecord, targetBaseEmployee, targetRoutesList);
        const warningText = '[백업 인원 확인 필요] ' + dateKey + ': ' + targetBaseEmployee.name + ' 담당 노선에 배정 가능한 백업이 없습니다.';

        if (targetSec) {
            persistMultiTeamScheduleUpdate(targetSec, nextSchedule, isNowCovered ? [] : [warningText]);
            setRouteAssignTarget(null);
            showToast(targetBaseEmployee.name + ' 노선 지원 배정이 저장되었습니다.');
            return;
        }

        setGeneratedSchedule(nextSchedule);
        setWarnings(function (prev) {
            const filtered = prev.filter(function (w) {
                const parsed = parseUncoveredBackupWarning(w);
                if (!parsed) return true;
                return !(parsed.dateKey === dateKey && parsed.employeeName === String(targetBaseEmployee.name || '').trim());
            });
            return isNowCovered ? filtered : filtered.concat([warningText]);
        });
        setWarningsAcknowledged(false);
        setScheduleStatus('generated');
        setRouteAssignTarget(null);
    };

    const handleDownloadScheduleImage = async function () {
        // 전체 팀 / 지역 전체 보기와 개별 팀 보기 모두 동일한 섹션 배열로 통합 렌더링합니다.
        const exportSections = isMultiTeamView
            ? multiTeamSections.filter(function (sec) { return sec.hasSchedule && sec.visibleEmployees.length > 0; })
            : (isScheduleGenerated && filteredEmployees.length > 0
                ? [{
                    team: selectedTeamRecord,
                    teamDisplayName: getTeamDisplayName(selectedTeamRecord),
                    visibleEmployees: filteredEmployees,
                    schedule: generatedSchedule,
                    employeeDetails: scheduleEmployeeDetails,
                    teamRoutes: teamRoutes,
                    externalLabelMap: externalBusyInfo.teamLabelByEmployeeDate
                }]
                : []);

        if (exportSections.length === 0) {
            window.alert('먼저 자동 생성으로 주간 근무표를 만들어주세요.');
            return;
        }
        try {
            const renderItems = [];
            exportSections.forEach(function (sec) {
                if (isMultiTeamView) {
                    renderItems.push({ kind: 'teamHeader', title: sec.teamDisplayName, count: sec.visibleEmployees.length });
                }
                sec.visibleEmployees.forEach(function (emp) {
                    renderItems.push({
                        kind: 'employee',
                        employee: emp,
                        schedule: sec.schedule,
                        employeeDetails: sec.employeeDetails || null,
                        secRoutes: sec.teamRoutes || routes.filter(function (r) { return String(r.team_id) === String(sec.team?.id); }),
                        externalLabelMap: sec.externalLabelMap || {}
                    });
                });
            });

            const allExportEmployees = renderItems.filter(function (it) { return it.kind === 'employee'; });
            const ratio = 2;
            const padding = 28;
            const nameWidth = Math.max(128, Math.min(196, allExportEmployees.reduce(function (max, it) {
                return Math.max(max, String(it.employee.name || '').length * 17 + 34);
            }, 0)));
            const dayWidth = 104;
            const titleHeight = 96;
            // 전체/지역 모드에서는 각 팀 구분 헤더에 요일·날짜를 함께 표시하므로 상단 중복 헤더를 생략합니다.
            const headerHeight = isMultiTeamView ? 0 : 54;
            const rowHeight = 54;
            const teamHeaderHeight = 48;
            const legendHeight = 62;
            const bodyHeight = renderItems.reduce(function (sum, it) {
                return sum + (it.kind === 'teamHeader' ? teamHeaderHeight : rowHeight);
            }, 0);
            const width = padding * 2 + nameWidth + dayWidth * weekDates.length;
            const height = padding * 2 + titleHeight + headerHeight + bodyHeight + legendHeight;
            const canvas = document.createElement('canvas');
            canvas.width = width * ratio;
            canvas.height = height * ratio;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('이미지 캔버스를 사용할 수 없습니다.');
            ctx.scale(ratio, ratio);
            ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, width, height);
            const roundRect = function (x, y, w, h, radius, fill, stroke) {
                ctx.beginPath();
                ctx.moveTo(x + radius, y); ctx.arcTo(x + w, y, x + w, y + h, radius);
                ctx.arcTo(x + w, y + h, x, y + h, radius); ctx.arcTo(x, y + h, x, y, radius);
                ctx.arcTo(x, y, x + w, y, radius); ctx.closePath();
                if (fill) { ctx.fillStyle = fill; ctx.fill(); }
                if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
            };
            const drawDayColumnHeaders = function (baseY, cellH) {
                weekDates.forEach(function (date, index) {
                    const x = tableX + nameWidth + index * dayWidth;
                    const dow = date.getDay();
                    ctx.strokeStyle = '#cbd5e1';
                    ctx.beginPath();
                    ctx.moveTo(x, baseY);
                    ctx.lineTo(x, baseY + cellH);
                    ctx.stroke();
                    ctx.textAlign = 'center';
                    ctx.fillStyle = dow === 0 ? '#be123c' : dow === 6 ? '#1d4ed8' : '#0f172a';
                    ctx.font = '800 14px sans-serif';
                    ctx.fillText(WEEKDAYS[dow] + '요일', x + dayWidth / 2, baseY + Math.round(cellH * 0.43));
                    ctx.fillStyle = dow === 0 ? '#e11d48' : dow === 6 ? '#2563eb' : '#334155';
                    ctx.font = '700 12px sans-serif';
                    ctx.fillText((date.getMonth() + 1) + '/' + date.getDate(), x + dayWidth / 2, baseY + Math.round(cellH * 0.78));
                });
            };
            const scopeTitle = isAllScope
                ? ('전체 팀 (' + getShiftLabel(selectedShift) + ')')
                : isRegionScope
                    ? (selectedRegionName + ' 전체 (' + getShiftLabel(selectedShift) + ')')
                    : getTeamDisplayName(selectedTeamRecord);
            roundRect(padding, padding, width - padding * 2, titleHeight + headerHeight + bodyHeight + legendHeight - 6, 18, '#ffffff', '#e2e8f0');
            ctx.textAlign = 'center'; ctx.fillStyle = '#172033'; ctx.font = 'bold 25px sans-serif';
            ctx.fillText(scopeTitle + ' 근무표', width / 2, padding + 34);
            ctx.fillStyle = '#64748b'; ctx.font = '15px sans-serif';
            ctx.fillText(formatDate(weekDates[0]) + ' ~ ' + formatDate(weekDates[6]), width / 2, padding + 61);
            ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
            ctx.fillText('고정 근무 · 휴무 · 백업 배정', width / 2, padding + 82);
            const tableX = padding;
            const tableY = padding + titleHeight;
            const tableWidth = nameWidth + dayWidth * weekDates.length;
            if (!isMultiTeamView) {
                ctx.fillStyle = '#f1f5f9'; ctx.fillRect(tableX, tableY, tableWidth, headerHeight);
                ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
                ctx.strokeRect(tableX, tableY, tableWidth, headerHeight);
                ctx.fillStyle = '#334155'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText('이름', tableX + nameWidth / 2, tableY + 32);
                drawDayColumnHeaders(tableY, headerHeight);
            }

            let cursorY = tableY + headerHeight;
            renderItems.forEach(function (item) {
                if (item.kind === 'teamHeader') {
                    ctx.fillStyle = '#e2e8f0';
                    ctx.fillRect(tableX, cursorY, tableWidth, teamHeaderHeight);
                    ctx.strokeStyle = '#cbd5e1';
                    ctx.lineWidth = 1;
                    ctx.strokeRect(tableX, cursorY, tableWidth, teamHeaderHeight);

                    // 왼쪽 이름 칸에는 팀명과 인원수, 오른쪽 7일 칸에는 요일과 날짜를 함께 표시합니다.
                    const safeTitle = String(item.title || '');
                    ctx.textAlign = 'center';
                    ctx.fillStyle = '#0d2a5c';
                    ctx.font = 'bold 12px sans-serif';
                    ctx.fillText(
                        safeTitle.length > 13 ? safeTitle.slice(0, 12) + '…' : safeTitle,
                        tableX + nameWidth / 2,
                        cursorY + 21
                    );
                    ctx.fillStyle = '#475569';
                    ctx.font = 'bold 11px sans-serif';
                    ctx.fillText(item.count + '명', tableX + nameWidth / 2, cursorY + 38);

                    drawDayColumnHeaders(cursorY, teamHeaderHeight);
                    cursorY += teamHeaderHeight;
                    return;
                }

                const employee = item.employee;
                const rowSchedule = item.schedule;
                const rowTeamRoutes = item.secRoutes;
                const rowExternalMap = item.externalLabelMap;
                const y = cursorY;
                cursorY += rowHeight;

                const isBackupEmployee = !routes.some(function (route) { return isEmployeeAssignedToRoute(route, employee.id); });
                ctx.fillStyle = isBackupEmployee ? '#fffbeb' : '#ffffff';
                ctx.fillRect(tableX, y, tableWidth, rowHeight);
                ctx.strokeStyle = '#e2e8f0'; ctx.strokeRect(tableX, y, tableWidth, rowHeight);
                ctx.fillStyle = '#172033'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(String(employee.name || ''), tableX + nameWidth / 2, y + 32);
                const routeLabel = getEmployeeRoute(employee, routes, item.employeeDetails);
                // 7일 기본 배경 격자를 먼저 그려 세로 요일 구분선이 유지되도록 합니다.
                weekDates.forEach(function (_, index) {
                    const gx = tableX + nameWidth + index * dayWidth;
                    ctx.fillStyle = isBackupEmployee ? '#fffbeb' : '#ffffff';
                    ctx.fillRect(gx, y, dayWidth, rowHeight);
                    ctx.strokeStyle = '#e2e8f0';
                    ctx.strokeRect(gx, y, dayWidth, rowHeight);
                });

                // 화면과 동일하게 연속 동일 고정 노선(파랑) · 연속 동일 백업 대타 노선(주황)은 긴 가로 막대로 병합해 그립니다.
                const isBaseFixedRow = !employee._isSupportMember && getEmployeeType(employee) === 'base';
                const primaryDisplayRow = routeLabel && routeLabel !== '미지정' ? routeLabel : '근무';
                const empRouteNamesRow = isBaseFixedRow ? getEmployeeRouteList(employee, rowTeamRoutes, item.employeeDetails) : [];
                const isSharedRow = isBaseFixedRow && empRouteNamesRow.some(function (rtName) {
                    const matched = (rowTeamRoutes || []).find(function (rt) { return String(rt.name || '').trim() === rtName; });
                    return matched && getRouteAssignedEmpIds(matched).length >= 2;
                });

                const pngSegments = [];
                weekDates.forEach(function (date, index) {
                    const info = getCellStatus(employee, date, rowSchedule, year, month);
                    const hasExtra = info.record ? getExtraAssignmentsForAssignee(info.record, employee).length > 0 : false;
                    const isMergeableWork = isBaseFixedRow && info.status === 'work' && !hasExtra;
                    const backupRouteText = info.status === 'backup'
                        ? String((info.assignment && info.assignment.routeName) || (info.assignment && info.assignment.targetBaseName) || '').trim()
                        : '';
                    const isMergeableBackup = info.status === 'backup' && !hasExtra && Boolean(backupRouteText);

                    let mergeKey = null;
                    let barKind = 'work';
                    let display = primaryDisplayRow;
                    let sharedFlag = isSharedRow;
                    if (isMergeableWork) {
                        mergeKey = 'work::' + primaryDisplayRow;
                    } else if (isMergeableBackup) {
                        mergeKey = 'backup::' + backupRouteText;
                        barKind = 'backup';
                        display = backupRouteText;
                        sharedFlag = false;
                    }

                    const prev = pngSegments.length > 0 ? pngSegments[pngSegments.length - 1] : null;
                    if (mergeKey && prev && prev.mergeKey === mergeKey) {
                        prev.dates.push(date);
                        prev.span += 1;
                    } else {
                        pngSegments.push({
                            startIndex: index,
                            mergeKey: mergeKey,
                            barKind: barKind,
                            span: 1,
                            dates: [date],
                            routeDisplay: display,
                            isSharedRoute: sharedFlag
                        });
                    }
                });

                pngSegments.forEach(function (seg) {
                    const x = tableX + nameWidth + seg.startIndex * dayWidth;
                    if (seg.span >= 2) {
                        const isBackupBar = seg.barKind === 'backup';
                        const barX = x + 6;
                        const barW = seg.span * dayWidth - 12;
                        const barFill = isBackupBar ? '#ea580c' : '#2563eb';
                        const barStroke = isBackupBar ? '#c2410c' : '#1d4ed8';
                        roundRect(barX, y + 7, barW, rowHeight - 14, 8, barFill, barStroke);

                        // 긴 막대 내부에 요일 경계를 은은한 세로선으로 표시합니다.
                        ctx.save();
                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
                        ctx.lineWidth = 1;
                        for (let s = 1; s < seg.span; s += 1) {
                            const divX = x + s * dayWidth;
                            ctx.beginPath();
                            ctx.moveTo(divX, y + 9);
                            ctx.lineTo(divX, y + rowHeight - 9);
                            ctx.stroke();
                        }
                        ctx.restore();

                        const fullLabel = seg.routeDisplay + (seg.isSharedRoute ? ' [공동]' : '');
                        ctx.textAlign = 'center';
                        ctx.fillStyle = '#ffffff';
                        ctx.font = 'bold 13px sans-serif';
                        ctx.fillText(fullLabel, barX + barW / 2, y + 32);
                        return;
                    }

                    const date = seg.dates[0];
                    const info = getCellStatus(employee, date, rowSchedule, year, month);
                    const dKey = formatDate(date);
                    const externalCampName = rowExternalMap[String(employee.id) + '__' + dKey] || '';
                    const extraAssigned = getExtraAssignmentsForAssignee(info.record, employee);
                    const extraRouteNames = extraAssigned.map(function (ex) { return ex.routeName; });
                    const hasExtraSupport = extraRouteNames.length > 0;
                    const isBaseDriver = !employee._isSupportMember && getEmployeeType(employee) === 'base';
                    const isCoveredOff = isBaseDriver && isBaseEmployeeCoveredOnDate(info.record, employee, rowTeamRoutes);

                    let line1 = '';
                    let line2 = '';
                    let badgeFill = '#f1f5f9';
                    let badgeStroke = '#e2e8f0';
                    let text1Color = '#64748b';
                    let text2Color = '#94a3b8';

                    if (info.status === 'off') {
                        if (externalCampName) {
                            line1 = '타 캠프';
                            line2 = externalCampName + ' 출근';
                            badgeFill = '#eef2ff';
                            badgeStroke = '#c7d2fe';
                            text1Color = '#3730a3';
                            text2Color = '#4f46e5';
                        } else if (isBaseDriver && !isCoveredOff) {
                            line1 = '휴무';
                            line2 = '백업 미배정';
                            badgeFill = '#ffe4e6';
                            badgeStroke = '#fb7185';
                            text1Color = '#be123c';
                            text2Color = '#e11d48';
                        } else {
                            line1 = '휴무';
                            line2 = isCoveredOff ? '노선 지원' : '';
                            badgeFill = '#f1f5f9';
                            badgeStroke = '#cbd5e1';
                            text1Color = '#475569';
                            text2Color = '#059669';
                        }
                    } else if (info.status === 'backup') {
                        const targetBase = (info.assignment && info.assignment.targetBaseName) || '백업';
                        const targetRoute = (info.assignment && info.assignment.routeName) || '';
                        const combinedRt = [targetRoute].concat(extraRouteNames).filter(Boolean).join(', ');
                        line1 = combinedRt || targetBase;
                        line2 = '';
                        badgeFill = hasExtraSupport ? '#059669' : '#ea580c';
                        badgeStroke = hasExtraSupport ? '#047857' : '#c2410c';
                        text1Color = '#ffffff';
                        text2Color = hasExtraSupport ? '#d1fae5' : '#ffedd5';
                    } else if (info.status === 'work') {
                        const isOffDaySupportOnly = hasExtraSupport &&
                            extraAssigned.every(function (ex) { return Boolean(ex.assigneeWasOff); });
                        const isBackupStandby = getEmployeeType(employee) === 'sub';
                        if (hasExtraSupport) {
                            const targetNames = Array.from(new Set(extraAssigned.map(function (ex) { return ex.targetBaseName; }).filter(Boolean)));
                            line1 = (isBackupStandby || isOffDaySupportOnly || employee.type === 'standby' || employee._isSupportMember)
                                ? (targetNames.join(', ') || '추가 지원')
                                : (routeLabel !== '미지정' ? routeLabel : '근무');
                            line2 = (isBackupStandby || isOffDaySupportOnly || employee.type === 'standby' || employee._isSupportMember)
                                ? extraRouteNames.join(', ')
                                : '+' + extraRouteNames.join(', ');
                            badgeFill = '#059669';
                            badgeStroke = '#047857';
                            text1Color = '#ffffff';
                            text2Color = '#d1fae5';
                        } else if (isBackupStandby) {
                            line1 = '대기/근무';
                            line2 = '';
                            badgeFill = '#0d9488';
                            badgeStroke = '#0f766e';
                            text1Color = '#ffffff';
                            text2Color = '#ccfbf1';
                        } else {
                            line1 = routeLabel !== '미지정' ? routeLabel : '근무';
                            line2 = isSharedRow ? '공동' : '';
                            badgeFill = '#2563eb';
                            badgeStroke = '#1d4ed8';
                            text1Color = '#ffffff';
                            text2Color = '#dbeafe';
                        }
                    } else {
                        line1 = info.status === 'outside' ? '—' : '미생성';
                    }

                    roundRect(x + 6, y + 7, dayWidth - 12, rowHeight - 14, 8, badgeFill, badgeStroke);
                    ctx.textAlign = 'center';
                    if (line2) {
                        ctx.fillStyle = text1Color;
                        ctx.font = 'bold 11px sans-serif';
                        ctx.fillText(line1.length > 10 ? line1.slice(0, 9) + '…' : line1, x + dayWidth / 2, y + 24);
                        ctx.fillStyle = text2Color;
                        ctx.font = '600 10px sans-serif';
                        ctx.fillText(line2.length > 12 ? line2.slice(0, 11) + '…' : line2, x + dayWidth / 2, y + 39);
                    } else {
                        ctx.fillStyle = text1Color;
                        ctx.font = 'bold 12px sans-serif';
                        ctx.fillText(line1.length > 10 ? line1.slice(0, 9) + '…' : line1, x + dayWidth / 2, y + 32);
                    }
                });
            });
            const legendY = tableY + headerHeight + bodyHeight + 27;
            ctx.textAlign = 'left'; ctx.font = '12px sans-serif'; ctx.fillStyle = '#475569';
            const legend = [
                { label: '근무', fill: '#2563eb', x: padding + 10 },
                { label: '백업', fill: '#ea580c', x: padding + 88 },
                { label: '추가지원', fill: '#059669', x: padding + 166 },
                { label: '타 캠프', fill: '#eef2ff', x: padding + 266 },
                { label: '휴무', fill: '#f1f5f9', x: padding + 356 }
            ];
            legend.forEach(function (item) {
                roundRect(item.x, legendY - 10, 14, 14, 4, item.fill, '#e2e8f0');
                ctx.fillStyle = '#475569'; ctx.fillText(item.label, item.x + 21, legendY + 2);
            });
            ctx.textAlign = 'right'; ctx.fillStyle = '#94a3b8'; ctx.font = '11px sans-serif';
            ctx.fillText('총 ' + allExportEmployees.length + '명', width - padding - 8, legendY + 2);
            const dataUrl = canvas.toDataURL('image/png');
            const safeScopeTag = isAllScope
                ? '전체'
                : isRegionScope
                    ? (selectedRegionName.replace(/[^가-힣a-zA-Z0-9_-]/g, '_') + '_전체')
                    : String(selectedTeamRecord?.name || '팀').replace(/[^가-힣a-zA-Z0-9_-]/g, '_');
            const fileName = '근무표-' + formatDate(weekDates[0]) + '-' + safeScopeTag + '.png';
            if (Capacitor.isNativePlatform()) {
                const saved = await Filesystem.writeFile({ path: fileName, data: dataUrl.split(',')[1], directory: Directory.Documents, recursive: true });
                await Share.share({ title: '주간 근무표 이미지', text: fileName, url: saved.uri, dialogTitle: '근무표 이미지 저장 또는 공유' });
            } else {
                const link = document.createElement('a');
                link.href = dataUrl; link.download = fileName; link.style.display = 'none';
                document.body.appendChild(link); link.click(); link.remove();
            }
        } catch (error) {
            console.error('근무표 이미지 저장에 실패했습니다.', error);
            window.alert('근무표 이미지 저장에 실패했습니다. 기기 저장 권한과 저장 공간을 확인해주세요.');
        }
    };

    const handleDownloadWeeklyExcel = async function () {
        // 전체 팀 / 지역 전체 보기에서는 생성된 모든 팀의 행(겸직 지원자 포함)을 하나의 엑셀 시트로 통합해 다운로드합니다.
        const skippedUnscheduledTeams = isMultiTeamView
            ? multiTeamSections
                .filter(function (sec) { return !sec.hasSchedule && sec.team; })
                .map(function (sec) { return sec.teamDisplayName; })
            : [];

        const exportTargets = isMultiTeamView
            ? multiTeamSections
                .filter(function (sec) { return sec.hasSchedule && sec.team; })
                .map(function (sec) {
                    return {
                        team: sec.team,
                        employees: Array.isArray(sec.roster) ? sec.roster : [],
                        routes: Array.isArray(sec.teamRoutes)
                            ? sec.teamRoutes
                            : routes.filter(function (rt) { return String(rt.team_id) === String(sec.team.id); }),
                        schedule: sec.schedule,
                        employeeDetails: sec.employeeDetails || null
                    };
                })
            : (isScheduleGenerated && selectedTeamRecord
                ? [{
                    team: selectedTeamRecord,
                    employees: activeTeamEmployees,
                    routes: teamRoutes,
                    schedule: generatedSchedule,
                    employeeDetails: scheduleEmployeeDetails
                }]
                : []);

        if (exportTargets.length === 0) {
            window.alert('먼저 자동 생성으로 주간 근무표를 만들어주세요.');
            return;
        }

        if (skippedUnscheduledTeams.length > 0) {
            const proceed = window.confirm(
                '아래 팀은 이번 주 근무표가 아직 생성되지 않아 엑셀에서 제외됩니다.\n' +
                '• ' + skippedUnscheduledTeams.join('\n• ') + '\n\n' +
                '생성된 ' + exportTargets.length + '개 팀만 먼저 다운로드할까요?'
            );
            if (!proceed) return;
        }

        try {
            const [settings, organizationMembers] = await Promise.all([
                fetchMyOrganizationExcelSettings().catch(() => ({})),
                fetchMyOrganizationMembersWithUsername().catch(() => [])
            ]);
            const localFallbackBiz = (function () {
                try {
                    return localStorage.getItem('local_excel_business_registration_number') || '';
                } catch (err) {
                    return '';
                }
            })();
            const businessRegistrationNumber = String(
                settings?.business_registration_number || localFallbackBiz || ''
            );
            const organizationMembersById = new Map(
                organizationMembers.map((member) => [String(member.member_id), member])
            );

            let combinedRows = [];
            exportTargets.forEach(function (target, idx) {
                const exportEmployees = target.employees.map((employee) => {
                    const linkedUserId = employee.linkedUserId ||
                        (employee.accountMember ? employee.id : null);
                    const linkedMember = linkedUserId
                        ? organizationMembersById.get(String(linkedUserId))
                        : null;
                    return {
                        ...employee,
                        accountUsername: employee.accountUsername || linkedMember?.member_username || ''
                    };
                });
                const campName = String(
                    target.team.excelCampName ??
                    target.team.campName ??
                    target.team.region ??
                    target.team.name ??
                    ''
                ).trim();
                const targetRows = buildWeeklyScheduleExportRows({
                    employees: exportEmployees,
                    routes: target.routes,
                    employeeDetails: target.employeeDetails || null,
                    schedule: target.schedule,
                    weekDates,
                    team: target.team,
                    businessRegistrationNumber,
                    campName
                });
                if (idx === 0) {
                    combinedRows = combinedRows.concat(targetRows);
                } else {
                    // 두 번째 팀부터는 헤더 행(0번)을 제외하고 데이터 행만 이어붙입니다.
                    combinedRows = combinedRows.concat(targetRows.slice(1));
                }
            });

            const bytes = createWeeklyScheduleXlsxBytes(combinedRows, '근무표');
            const wave = selectedShift === 'night' ? 'WAVE1' : 'WAVE2';
            const safeScopeName = isAllScope
                ? '전체'
                : isRegionScope
                    ? (selectedRegionName.replace(/[^가-힣a-zA-Z0-9_-]/g, '_') + '_전체')
                    : String(
                        selectedTeamRecord?.excelCampName ??
                        selectedTeamRecord?.campName ??
                        selectedTeamRecord?.region ??
                        selectedTeamRecord?.name ??
                        '팀'
                    ).replace(/[^가-힣a-zA-Z0-9_-]/g, '_');
            const fileName = '근무표-' + formatDate(weekDates[0]) + '-' + wave + '-' + safeScopeName + '.xlsx';

            if (Capacitor.isNativePlatform()) {
                const binary = Array.from(bytes).map(function (value) {
                    return String.fromCharCode(value);
                }).join('');
                const base64 = window.btoa(binary);
                const saved = await Filesystem.writeFile({
                    path: fileName,
                    data: base64,
                    directory: Directory.Documents,
                    recursive: true
                });
                await Share.share({
                    title: '엑셀 근무표',
                    text: fileName,
                    url: saved.uri,
                    dialogTitle: '엑셀 근무표 저장 또는 공유'
                });
            } else {
                const blob = new Blob([bytes], {
                    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = fileName;
                link.style.display = 'none';
                document.body.appendChild(link);
                link.click();
                link.remove();
                window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
            }
        } catch (error) {
            console.error('엑셀 근무표 생성에 실패했습니다.', error);
            window.alert(error?.message || '엑셀 근무표를 만들지 못했습니다. 사업자번호, 캠프명, 직원 아이디, 직원별 회전 설정을 확인해주세요.');
        }
    };

    const todayKey = formatDate(new Date());

    const getEmployeeWeeklyWorkDays = function (employee) {
        if (!isScheduleGenerated) return null;
        return weekDates.reduce(function (count, date) {
            const info = getCellStatus(employee, date, generatedSchedule, year, month);
            const workedHere = info.status === 'work' || info.status === 'backup';
            // 겸직 기사의 타 캠프 출근일도 실제 주간 근무일수에 합산합니다.
            const workedExternal = Boolean(externalBusyInfo.teamLabelByEmployeeDate[String(employee.id) + '__' + formatDate(date)]);
            return (workedHere || workedExternal) ? count + 1 : count;
        }, 0);
    };

    const renderStatusCell = function (employee, date) {
        const info = getCellStatus(employee, date, generatedSchedule, year, month);
        if (info.status === 'outside') {
            return <span className="text-xs text-slate-300">—</span>;
        }

        const routeLabel = getEmployeeRoute(employee, routes, scheduleEmployeeDetails);
        const isDetailed = cellDisplayMode === 'detailed';

        if (info.status === 'pending') {
            return (
                <button
                    type="button"
                    onClick={function () { handleToggleOff(employee, date); }}
                    title="먼저 자동 생성을 실행해주세요"
                    className="flex min-h-[34px] w-full items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50/70 px-1 py-1 text-[9px] font-semibold text-slate-400 md:min-h-[44px] md:px-2 md:text-xs"
                >
                    <span className="md:hidden">미정</span>
                    <span className="hidden md:inline">미생성</span>
                </button>
            );
        }

        if (info.status === 'off') {
            const externalCampName = externalBusyInfo.teamLabelByEmployeeDate[String(employee.id) + '__' + formatDate(date)] || '';
            if (externalCampName) {
                return (
                    <button
                        type="button"
                        onClick={function () { handleToggleOff(employee, date); }}
                        title={externalCampName + ' 캠프에 출근 예정 (누르면 수동 변경)'}
                        className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-1 text-center transition hover:bg-indigo-100 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                    >
                        <span className="w-full truncate text-center text-[10px] font-black text-indigo-800 sm:text-[11px] xl:text-xs">
                            타 캠프
                        </span>
                        {isDetailed && (
                            <span className="hidden w-full truncate text-center text-[9px] font-semibold text-indigo-600 sm:block xl:text-[10px]">
                                {externalCampName} 출근
                            </span>
                        )}
                    </button>
                );
            }
            const isStandbyOff = employee.type === 'standby';
            const isBaseDriver = !employee._isSupportMember && getEmployeeType(employee) === 'base';
            const isCovered = isBaseDriver && isBaseEmployeeCoveredOnDate(info.record, employee, teamRoutes);
            const extraForTarget = isBaseDriver ? getExtraAssignmentsForTarget(info.record, employee) : [];
            const isCoveredByExtra = isCovered && extraForTarget.length > 0;
            // 고정 기사가 휴무인데 대체할 백업 인원이 배정되지 않은 날짜를 빨간색으로 강조 표시합니다.
            const isUncoveredBaseOff = isBaseDriver && !isCovered;

            if (isUncoveredBaseOff) {
                return (
                    <button
                        type="button"
                        onClick={function () { openUncoveredRouteModal(formatDate(date), employee); }}
                        title="백업 미배정: 클릭하면 빈 노선을 다른 직원에게 배정하거나 휴무를 해제할 수 있습니다."
                        className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border-2 border-rose-400 bg-rose-50 px-1.5 py-1 text-center ring-1 ring-rose-200 transition hover:bg-rose-100 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                    >
                        <span className="flex w-full items-center justify-center gap-1 text-[10px] font-black text-rose-700 sm:text-[11px] xl:text-xs">
                            <span>휴무</span>
                            <span className="hidden rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black leading-none text-white sm:inline">
                                확인
                            </span>
                        </span>
                        {isDetailed && (
                            <span className="hidden w-full truncate text-center text-[9px] font-bold text-rose-600 sm:block xl:text-[10px]">
                                백업 미배정
                            </span>
                        )}
                    </button>
                );
            }

            return (
                <button
                    type="button"
                    onClick={function () {
                        if (isCoveredByExtra) {
                            openUncoveredRouteModal(formatDate(date), employee);
                            return;
                        }
                        handleToggleOff(employee, date);
                    }}
                    title={
                        isCoveredByExtra
                            ? '빈 노선 지원 배정 완료 (클릭하여 배정 수정 또는 휴무 해제)'
                            : (isStandbyOff ? '예비 인원 대기 중 (누르면 비상 투입으로 변경)' : '누르면 근무로 변경')
                    }
                    className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-1 text-center transition hover:bg-slate-200/80 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                >
                    <span className="w-full text-center text-[10px] font-black text-slate-600 sm:text-[11px] xl:text-xs">
                        {isStandbyOff ? '대기' : '휴무'}
                    </span>
                    {isDetailed && (isCoveredByExtra || isStandbyOff) && (
                        <span className={'hidden w-full truncate text-center text-[9px] sm:block xl:text-[10px] ' + (
                            isCoveredByExtra ? 'font-bold text-emerald-600' : 'font-medium text-slate-400'
                        )}>
                            {isCoveredByExtra ? '노선 지원 완료' : '예비'}
                        </span>
                    )}
                </button>
            );
        }

        const dKeySingle = formatDate(date);
        const dayDupSetSingle = singleTeamDuplicateRoutesByDate.get(dKeySingle) || null;
        const extraAssigned = getExtraAssignmentsForAssignee(info.record, employee);
        const extraRouteNames = extraAssigned.map(function (item) { return item.routeName; });
        // 초록색(추가 지원) 셀 클릭 시 휴무 전환 대신 해당 빈 노선 배정 모달을 바로 열어 수정·해제할 수 있게 합니다.
        const handleOpenExtraSupportModal = function () {
            const firstExtra = extraAssigned[0];
            const targetEmp = firstExtra
                ? activeTeamEmployees.find(function (empItem) {
                    return String(empItem.id) === String(firstExtra.targetBaseId);
                })
                : null;
            if (targetEmp) {
                openUncoveredRouteModal(formatDate(date), targetEmp);
                return;
            }
            handleToggleOff(employee, date);
        };

        if (info.status === 'backup') {
            const targetBase = (info.assignment && info.assignment.targetBaseName) || '백업';
            const targetRoute = (info.assignment && info.assignment.routeName) || '';
            const combinedRouteText = [targetRoute].concat(extraRouteNames).filter(Boolean).join(', ');
            const hasExtraSupport = extraRouteNames.length > 0;
            return (
                <button
                    type="button"
                    onClick={function () {
                        if (hasExtraSupport) {
                            handleOpenExtraSupportModal();
                            return;
                        }
                        handleToggleOff(employee, date);
                    }}
                    title={targetBase + (combinedRouteText ? ' (' + combinedRouteText + ')' : '') + (hasExtraSupport ? ' · 클릭하여 추가 지원 수정/해제' : ' · 누르면 휴무 지정')}
                    className={'flex min-h-[34px] w-full flex-col items-center justify-center rounded-md px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px] ' + (
                        hasExtraSupport ? 'bg-emerald-600' : 'bg-[#ea580c]'
                    )}
                >
                    {renderRouteTokens(combinedRouteText || targetBase, dayDupSetSingle, false)}
                </button>
            );
        }

        const isBackupStandby = getEmployeeType(employee) === 'sub';
        const isSupportOrReserve = isBackupStandby || employee.type === 'standby' || Boolean(employee._isSupportMember);
        // 원래 휴무였던 고정 기사가 빈 노선 지원으로만 출근한 경우 본인 고정 노선은 빼고 지원 노선만 표시합니다.
        const isOffDaySupportOnly = extraAssigned.length > 0 &&
            extraAssigned.every(function (item) { return Boolean(item.assigneeWasOff); });
        if ((isSupportOrReserve || isOffDaySupportOnly) && extraRouteNames.length > 0) {
            const targetNames = Array.from(new Set(extraAssigned.map(function (item) { return item.targetBaseName; }).filter(Boolean)));
            const extraRoutesLabel = extraRouteNames.join(', ');
            return (
                <button
                    type="button"
                    onClick={handleOpenExtraSupportModal}
                    title={(targetNames.length > 0 ? targetNames.join(', ') + ' · ' : '') + '추가 지원(' + extraRoutesLabel + ') · 클릭하여 수정/해제'}
                    className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md bg-emerald-600 px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px]"
                >
                    {renderRouteTokens(extraRoutesLabel, dayDupSetSingle, false)}
                </button>
            );
        }

        const hasExtraSupport = extraRouteNames.length > 0;
        const primaryRouteDisplay = routeLabel && routeLabel !== '미지정' ? routeLabel : '근무';
        const isSharedFixedRoute = !isBackupStandby && !hasExtraSupport && isEmployeeOnSharedRoute(employee, teamRoutes, scheduleEmployeeDetails);
        const compactWorkLabel = isBackupStandby
            ? '대기'
            : (hasExtraSupport ? primaryRouteDisplay + ' +' + extraRouteNames.join(',') : primaryRouteDisplay);

        return (
            <button
                type="button"
                onClick={function () {
                    if (hasExtraSupport) {
                        handleOpenExtraSupportModal();
                        return;
                    }
                    handleToggleOff(employee, date);
                }}
                title={hasExtraSupport
                    ? ('기본 노선(' + routeLabel + ') + 추가 지원(' + extraRouteNames.join(', ') + ') · 클릭하여 추가 지원 수정/해제')
                    : (primaryRouteDisplay + (isSharedFixedRoute ? ' (공동 노선)' : '') + ' · 누르면 휴무 지정')}
                className={'flex min-h-[34px] w-full flex-col items-center justify-center rounded-md px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px] ' + (
                    hasExtraSupport
                        ? 'bg-emerald-600'
                        : (isBackupStandby ? 'bg-[#0d9488]' : 'bg-[#2563eb]')
                )}
            >
                {renderRouteTokens(
                    isDetailed ? (isBackupStandby ? '대기/근무' : primaryRouteDisplay) : compactWorkLabel,
                    dayDupSetSingle,
                    false
                )}
                {isSharedFixedRoute && (
                    <span className="mt-0.5 rounded bg-white/20 px-1 py-0 text-[8px] font-black leading-tight text-white">
                        공동
                    </span>
                )}
                {isDetailed && hasExtraSupport && (
                    <span className="mt-0.5 flex w-full items-center justify-center rounded bg-white/95 px-1 py-0.5 text-emerald-800">
                        <AutoFitText
                            text={'+ ' + extraRouteNames.join(', ')}
                            maxSize={10}
                            minSize={6.5}
                            className="font-black"
                        />
                    </span>
                )}
            </button>
        );
    };

    // 직원이 2명 이상 공동 배치된 노선을 담당하고 있는지 확인합니다.
    const isEmployeeOnSharedRoute = function (employee, scopeTeamRoutes, snapshotDetails) {
        if (!employee || employee._isSupportMember || getEmployeeType(employee) !== 'base') return false;
        const empRouteNames = getEmployeeRouteList(employee, scopeTeamRoutes, snapshotDetails);
        if (empRouteNames.length === 0) return false;
        return empRouteNames.some(function (rtName) {
            const matched = (scopeTeamRoutes || []).find(function (rt) {
                return String(rt.name || '').trim() === rtName;
            });
            return matched && getRouteAssignedEmpIds(matched).length >= 2;
        });
    };

    // 셀이나 병합 막대 안에서 여러 노선 중 '중복된 노선'만 빨간색 배지로 강조해 렌더링합니다.
    const renderRouteTokens = function (routeText, dupSet, isMergedBar) {
        const tokens = String(routeText || '')
            .split(',')
            .map(function (t) { return t.trim(); })
            .filter(Boolean);
        const hasDupToken = dupSet && dupSet.size > 0 && tokens.some(function (t) {
            const clean = t.replace(/^\+\s*/, '').trim();
            return dupSet.has(clean);
        });
        if (!hasDupToken) {
            return isMergedBar ? (
                <span className="truncate text-[11px] font-black tracking-tight text-white sm:text-xs xl:text-[13px]">
                    {routeText}
                </span>
            ) : (
                <AutoFitText
                    text={routeText}
                    maxSize={12}
                    minSize={6.5}
                    className="font-black"
                />
            );
        }
        return (
            <span className="flex flex-wrap items-center justify-center gap-1 leading-tight">
                {tokens.map(function (token, idx) {
                    const clean = token.replace(/^\+\s*/, '').trim();
                    const isDup = dupSet.has(clean);
                    return (
                        <span
                            key={token + '-' + idx}
                            className={isDup
                                ? 'rounded bg-rose-600 px-1 py-0.5 text-[10px] font-black leading-none text-white ring-1 ring-white/85 shadow-xs sm:text-[11px]'
                                : 'text-[10px] font-black text-white sm:text-[11px]'}
                        >
                            {token}
                        </span>
                    );
                })}
            </span>
        );
    };

    // 연속된 요일에 동일한 고정 노선(파랑) 또는 동일한 백업 대타 노선(주황)으로 출근하는 구간을
    // 시프티 스타일 가로 막대(colSpan)로 묶습니다.
    // 휴무·추가 지원·타 캠프·미생성은 기존처럼 1칸씩 독립 표시합니다.
    const buildWeeklyRowSegments = function (employee, dates, scheduleMap, scopeTeamRoutes, snapshotDetails, dupRoutesByDate) {
        const isBaseFixed = !employee._isSupportMember && getEmployeeType(employee) === 'base';
        const routeLabel = getEmployeeRoute(employee, routes, snapshotDetails);
        const primaryDisplay = routeLabel && routeLabel !== '미지정' ? routeLabel : '근무';
        const isShared = isBaseFixed && isEmployeeOnSharedRoute(employee, scopeTeamRoutes, snapshotDetails);
        const segments = [];

        dates.forEach(function (date) {
            const dKey = formatDate(date);
            const dayDupSet = dupRoutesByDate ? (dupRoutesByDate.get(dKey) || null) : null;
            const info = getCellStatus(employee, date, scheduleMap, year, month);
            const hasExtra = info.record ? getExtraAssignmentsForAssignee(info.record, employee).length > 0 : false;
            const isMergeableWork = isBaseFixed && info.status === 'work' && !hasExtra;
            const backupRouteDisplay = info.status === 'backup'
                ? String((info.assignment && info.assignment.routeName) || (info.assignment && info.assignment.targetBaseName) || '').trim()
                : '';
            const isMergeableBackup = info.status === 'backup' && !hasExtra && Boolean(backupRouteDisplay);

            let mergeKey = null;
            let barKind = 'work';
            let display = primaryDisplay;
            let sharedFlag = isShared;

            if (isMergeableWork) {
                const dupMatched = dayDupSet
                    ? primaryDisplay.split(',').map(function (t) { return t.trim(); }).filter(function (t) { return dayDupSet.has(t); }).sort().join(',')
                    : '';
                mergeKey = 'work::' + primaryDisplay + '::dup=' + dupMatched;
                barKind = 'work';
                display = primaryDisplay;
                sharedFlag = isShared;
            } else if (isMergeableBackup) {
                const dupMatched = dayDupSet
                    ? backupRouteDisplay.split(',').map(function (t) { return t.trim(); }).filter(function (t) { return dayDupSet.has(t); }).sort().join(',')
                    : '';
                mergeKey = 'backup::' + backupRouteDisplay + '::dup=' + dupMatched;
                barKind = 'backup';
                display = backupRouteDisplay;
                sharedFlag = false;
            }

            const prev = segments.length > 0 ? segments[segments.length - 1] : null;

            if (mergeKey && prev && prev.mergeKey === mergeKey) {
                prev.dates.push(date);
                prev.span += 1;
            } else {
                segments.push({
                    mergeKey: mergeKey,
                    barKind: barKind,
                    span: 1,
                    dates: [date],
                    routeDisplay: display,
                    isSharedRoute: sharedFlag,
                    dupSet: dayDupSet
                });
            }
        });

        return segments;
    };

    // 2일 이상 연속되는 동일 고정 노선(파랑) 또는 동일 백업 대타 노선(주황)을 하나의 긴 가로 막대로 그리되,
    // 내부에 요일별 클릭 영역을 두어 원하는 날짜 하루만 클릭해 휴무·수정할 수 있게 합니다.
    const renderMergedWorkBar = function (employee, segment, onClickDay, readOnlyHint) {
        const isBackupBar = segment.barKind === 'backup';

        return (
            <div className={'relative flex min-h-[34px] w-full overflow-hidden rounded-md text-white shadow-sm sm:min-h-[38px] xl:min-h-[42px] ' + (
                isBackupBar ? 'bg-[#ea580c]' : 'bg-[#2563eb]'
            )}>
                {/* 요일별 개별 클릭 영역 (은은한 세로 구분선 + 호버 하이라이트) */}
                <div
                    className="grid w-full"
                    style={{ gridTemplateColumns: 'repeat(' + segment.span + ', minmax(0, 1fr))' }}
                >
                    {segment.dates.map(function (dayDate, idx) {
                        const dayLabel = (dayDate.getMonth() + 1) + '/' + dayDate.getDate() + ' (' + WEEKDAYS[dayDate.getDay()] + ')';
                        return (
                            <button
                                key={formatDate(dayDate)}
                                type="button"
                                onClick={function () { onClickDay(dayDate); }}
                                title={
                                    dayLabel + ' · ' + segment.routeDisplay +
                                    (isBackupBar ? ' (백업 대타)' : (segment.isSharedRoute ? ' (공동 노선)' : '')) +
                                    (readOnlyHint ? ' · 클릭하여 이 팀 편집으로 이동' : ' · 클릭하여 휴무 지정')
                                }
                                aria-label={employee.name + ' ' + dayLabel + ' ' + segment.routeDisplay}
                                className={'h-full min-h-[34px] w-full transition hover:bg-white/15 focus:bg-white/20 focus:outline-none sm:min-h-[38px] xl:min-h-[42px] ' + (
                                    idx > 0 ? 'border-l border-white/15' : ''
                                )}
                            />
                        );
                    })}
                </div>

                {/* 중앙 고정/백업 노선명 + 중복 노선 빨간 배지 + 공동 배지 (클릭은 아래 요일 버튼으로 통과) */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 px-2 text-center">
                    {renderRouteTokens(segment.routeDisplay, segment.dupSet, true)}
                    {segment.isSharedRoute && (
                        <span className="shrink-0 rounded bg-white/20 px-1.5 py-0.5 text-[9px] font-black leading-none text-white">
                            공동
                        </span>
                    )}
                </div>
            </div>
        );
    };

    // 전체 / 지역 통합 보기 셀 렌더러 (팀으로 이동하지 않고 그 자리에서 바로 휴무 변경 · 빈 노선 배정 가능)
    const renderReadOnlyTeamCell = function (employee, date, sec) {
        const info = getCellStatus(employee, date, sec.schedule, year, month);
        const isDetailed = cellDisplayMode === 'detailed';
        const routeLabel = getEmployeeRoute(employee, routes, sec.employeeDetails);
        const dKeyStr = formatDate(date);
        const dayDupSetMulti = sec.duplicateRoutesByDate ? (sec.duplicateRoutesByDate.get(dKeyStr) || null) : null;
        const onClickToggle = function () { handleMultiTeamToggleOff(sec, employee, date); };

        if (info.status === 'outside') {
            return <span className="text-xs text-slate-300">—</span>;
        }
        if (info.status === 'pending') {
            return (
                <button
                    type="button"
                    onClick={onClickToggle}
                    title="먼저 일괄 자동 생성을 실행해주세요"
                    className="flex min-h-[34px] w-full items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50/70 px-1 py-1 text-[9px] font-semibold text-slate-400 hover:border-blue-300 md:min-h-[42px] md:px-2 md:text-xs"
                >
                    <span className="md:hidden">미정</span>
                    <span className="hidden md:inline">미생성</span>
                </button>
            );
        }
        if (info.status === 'off') {
            const externalCampName = sec.externalLabelMap[String(employee.id) + '__' + dKeyStr] || '';
            if (externalCampName) {
                return (
                    <button
                        type="button"
                        onClick={onClickToggle}
                        title={externalCampName + ' 캠프 출근 예정 (누르면 수동 변경)'}
                        className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-1 text-center transition hover:bg-indigo-100 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                    >
                        <span className="w-full truncate text-center text-[10px] font-black text-indigo-800 sm:text-[11px] xl:text-xs">타 캠프</span>
                        {isDetailed && (
                            <span className="hidden w-full truncate text-center text-[9px] font-semibold text-indigo-600 sm:block xl:text-[10px]">{externalCampName} 출근</span>
                        )}
                    </button>
                );
            }
            const isBaseDriver = !employee._isSupportMember && getEmployeeType(employee) === 'base';
            const isCovered = isBaseDriver && isBaseEmployeeCoveredOnDate(info.record, employee, sec.teamRoutes);
            const extraForTarget = isBaseDriver ? getExtraAssignmentsForTarget(info.record, employee) : [];
            const isCoveredByExtra = isCovered && extraForTarget.length > 0;
            if (isBaseDriver && !isCovered) {
                return (
                    <button
                        type="button"
                        onClick={function () { openUncoveredRouteModal(dKeyStr, employee, sec); }}
                        title="백업 미배정 · 클릭하면 빈 노선을 다른 직원에게 바로 배정하거나 휴무를 해제할 수 있습니다."
                        className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border-2 border-rose-400 bg-rose-50 px-1.5 py-1 text-center ring-1 ring-rose-200 transition hover:bg-rose-100 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                    >
                        <span className="flex w-full items-center justify-center gap-1 text-[10px] font-black text-rose-700 sm:text-[11px] xl:text-xs">
                            <span>휴무</span>
                            <span className="hidden rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black leading-none text-white sm:inline">확인</span>
                        </span>
                        {isDetailed && <span className="hidden w-full truncate text-center text-[9px] font-bold text-rose-600 sm:block xl:text-[10px]">백업 미배정</span>}
                    </button>
                );
            }
            return (
                <button
                    type="button"
                    onClick={function () {
                        if (isCoveredByExtra) {
                            openUncoveredRouteModal(dKeyStr, employee, sec);
                            return;
                        }
                        onClickToggle();
                    }}
                    title={isCoveredByExtra ? '빈 노선 지원 배정 완료 (클릭하여 배정 수정 또는 휴무 해제)' : '누르면 근무로 변경'}
                    className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-1 text-center transition hover:bg-slate-200/80 sm:min-h-[38px] xl:min-h-[42px] xl:px-2"
                >
                    <span className="w-full text-center text-[10px] font-black text-slate-600 sm:text-[11px] xl:text-xs">휴무</span>
                    {isDetailed && isCovered && (
                        <span className="hidden w-full truncate text-center text-[9px] font-bold text-emerald-600 sm:block xl:text-[10px]">
                            노선 지원 완료
                        </span>
                    )}
                </button>
            );
        }

        const extraAssigned = getExtraAssignmentsForAssignee(info.record, employee);
        const extraRouteNames = extraAssigned.map(function (item) { return item.routeName; });
        const hasExtraSupport = extraRouteNames.length > 0;
        const handleOpenMultiExtraModal = function () {
            const firstExtra = extraAssigned[0];
            const targetEmp = firstExtra
                ? (sec.roster || []).find(function (empItem) {
                    return String(empItem.id) === String(firstExtra.targetBaseId);
                })
                : null;
            if (targetEmp) {
                openUncoveredRouteModal(dKeyStr, targetEmp, sec);
                return;
            }
            onClickToggle();
        };

        if (info.status === 'backup') {
            const targetBase = (info.assignment && info.assignment.targetBaseName) || '백업';
            const targetRoute = (info.assignment && info.assignment.routeName) || '';
            const combinedRouteText = [targetRoute].concat(extraRouteNames).filter(Boolean).join(', ');
            return (
                <button
                    type="button"
                    onClick={function () {
                        if (hasExtraSupport) {
                            handleOpenMultiExtraModal();
                            return;
                        }
                        onClickToggle();
                    }}
                    title={targetBase + (combinedRouteText ? ' (' + combinedRouteText + ')' : '') + (hasExtraSupport ? ' · 클릭하여 추가 지원 수정/해제' : ' · 누르면 휴무 지정')}
                    className={'flex min-h-[34px] w-full flex-col items-center justify-center rounded-md px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px] ' + (
                        hasExtraSupport ? 'bg-emerald-600' : 'bg-[#ea580c]'
                    )}
                >
                    {renderRouteTokens(combinedRouteText || targetBase, dayDupSetMulti, false)}
                </button>
            );
        }

        const isBackupStandby = getEmployeeType(employee) === 'sub';
        const isOffDaySupportOnly = hasExtraSupport && extraAssigned.every(function (item) { return Boolean(item.assigneeWasOff); });
        if ((isBackupStandby || employee.type === 'standby' || Boolean(employee._isSupportMember) || isOffDaySupportOnly) && hasExtraSupport) {
            const targetNames = Array.from(new Set(extraAssigned.map(function (item) { return item.targetBaseName; }).filter(Boolean)));
            const extraRoutesLabel = extraRouteNames.join(', ');
            return (
                <button
                    type="button"
                    onClick={handleOpenMultiExtraModal}
                    title={(targetNames.length > 0 ? targetNames.join(', ') + ' · ' : '') + '추가 지원(' + extraRoutesLabel + ') · 클릭하여 수정/해제'}
                    className="flex min-h-[34px] w-full flex-col items-center justify-center rounded-md bg-emerald-600 px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px]"
                >
                    {renderRouteTokens(extraRoutesLabel, dayDupSetMulti, false)}
                </button>
            );
        }

        const primaryRouteDisplay = routeLabel && routeLabel !== '미지정' ? routeLabel : '근무';
        const isSharedFixedRoute = !isBackupStandby && !hasExtraSupport && isEmployeeOnSharedRoute(employee, sec.teamRoutes, sec.employeeDetails);
        const compactWorkLabel = isBackupStandby
            ? '대기'
            : (hasExtraSupport ? primaryRouteDisplay + ' +' + extraRouteNames.join(',') : primaryRouteDisplay);

        return (
            <button
                type="button"
                onClick={function () {
                    if (hasExtraSupport) {
                        handleOpenMultiExtraModal();
                        return;
                    }
                    onClickToggle();
                }}
                title={primaryRouteDisplay + (isSharedFixedRoute ? ' (공동 노선)' : '') + (hasExtraSupport ? ' · 클릭하여 추가 지원 수정/해제' : ' · 누르면 휴무 지정')}
                className={'flex min-h-[34px] w-full flex-col items-center justify-center rounded-md px-1 py-1 text-center text-white shadow-sm transition hover:brightness-95 sm:min-h-[38px] xl:min-h-[42px] ' + (
                    hasExtraSupport ? 'bg-emerald-600' : (isBackupStandby ? 'bg-[#0d9488]' : 'bg-[#2563eb]')
                )}
            >
                {renderRouteTokens(
                    isDetailed ? (isBackupStandby ? '대기/근무' : primaryRouteDisplay) : compactWorkLabel,
                    dayDupSetMulti,
                    false
                )}
                {isSharedFixedRoute && (
                    <span className="mt-0.5 rounded bg-white/20 px-1 py-0 text-[8px] font-black leading-tight text-white">
                        공동
                    </span>
                )}
                {isDetailed && hasExtraSupport && (
                    <span className="mt-0.5 flex w-full items-center justify-center rounded bg-white/95 px-1 py-0.5 text-emerald-800">
                        <AutoFitText
                            text={'+ ' + extraRouteNames.join(', ')}
                            maxSize={10}
                            minSize={6.5}
                            className="font-black"
                        />
                    </span>
                )}
            </button>
        );
    };

    // 다운로드 드롭다운이 열려 있을 때 ESC 키로 닫을 수 있게 합니다.
    useEffect(function () {
        if (!isDownloadMenuOpen) return undefined;
        const handleKeyDown = function (event) {
            if (event.key === 'Escape') setIsDownloadMenuOpen(false);
        };
        window.addEventListener('keydown', handleKeyDown);
        return function () { window.removeEventListener('keydown', handleKeyDown); };
    }, [isDownloadMenuOpen]);

    // 전체 / 지역 보기에서 표시 중인 직원 수와 상단 통합 상태 배지를 계산합니다.
    const multiTeamVisibleEmployeesCount = isMultiTeamView
        ? multiTeamSections.reduce(function (sum, sec) { return sum + sec.visibleEmployees.length; }, 0)
        : 0;
    const multiTeamStatusBadge = (function () {
        if (!isMultiTeamView) {
            return {
                label: getStatusLabel(scheduleStatus),
                className: scheduleStatus === 'confirmed'
                    ? 'bg-emerald-100 text-emerald-700'
                    : scheduleStatus === 'saved'
                        ? 'bg-blue-100 text-[#1b4994]'
                        : scheduleStatus === 'generated'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-600'
            };
        }
        const total = multiTeamSections.length;
        const confirmedCount = multiTeamSections.filter(function (s) { return s.status === 'confirmed'; }).length;
        const savedCount = multiTeamSections.filter(function (s) { return s.hasSchedule; }).length;
        if (total > 0 && confirmedCount === total) {
            return { label: '전체 확정', className: 'bg-emerald-100 text-emerald-700' };
        }
        if (confirmedCount > 0) {
            return { label: '확정 ' + confirmedCount + '/' + total + '팀', className: 'bg-blue-100 text-[#1b4994]' };
        }
        if (savedCount > 0) {
            return { label: '임시 저장 (' + savedCount + '/' + total + '팀)', className: 'bg-blue-100 text-[#1b4994]' };
        }
        return { label: '초안 없음', className: 'bg-slate-100 text-slate-600' };
    })();

    return (
        <div className={(embedded ? '' : 'admin-safe-top min-h-screen ') + 'flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800'}>
            {!embedded && (
                <header className="admin-sticky-safe-header sticky top-0 z-40 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 shadow-sm md:px-6">
                    <div className="flex min-w-0 items-center gap-2">
                        <button onClick={onBack} className="rounded-xl p-2 text-slate-600 hover:bg-slate-100" aria-label="관리자 센터로 돌아가기">
                            <ArrowLeft size={22} />
                        </button>
                        <h1 className="flex items-center gap-2 text-lg font-black md:text-xl">
                            <CalendarIcon size={22} className="shrink-0 text-[#1b4994]" />
                            <span className="truncate">근무일정</span>
                        </h1>
                    </div>
                </header>
            )}

            <main className={`flex w-full flex-1 flex-col gap-3 ${embedded ? 'px-4 py-4 sm:px-6 sm:py-5' : 'mx-auto max-w-[1640px] p-3 sm:p-5'}`}>
                {/* Shiftee 스타일 상단 타이틀 & 휴무 요청 토글 & 우측 액션 바 */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:px-5 sm:py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                                근무일정
                            </h1>
                            <span className={'rounded-full px-2.5 py-1 text-xs font-extrabold ' + multiTeamStatusBadge.className}>
                                {multiTeamStatusBadge.label}
                            </span>

                            {organizationId && selectedTeam && (
                                <label className="ml-1 inline-flex cursor-pointer items-center gap-2 select-none">
                                    <span className="text-xs font-bold text-slate-600">휴무 요청 관리</span>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={isDayOffManageOpen}
                                        onClick={function () { setIsDayOffManageOpen(function (open) { return !open; }); }}
                                        className={'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ' + (
                                            isDayOffManageOpen ? 'bg-[#1b4994]' : 'bg-slate-300'
                                        )}
                                    >
                                        <span
                                            className={'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ' + (
                                                isDayOffManageOpen ? 'translate-x-6' : 'translate-x-1'
                                            )}
                                        />
                                    </button>
                                </label>
                            )}
                        </div>

                        {/* 우측 다운로드 드롭다운 & 생성/임시/확정 액션 버튼 */}
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={function () { setIsDownloadMenuOpen(function (open) { return !open; }); }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                                >
                                    <Download size={15} />
                                    <span>다운로드</span>
                                    <ChevronDown size={14} className="text-slate-400" />
                                </button>

                                {isDownloadMenuOpen && (
                                    <>
                                        <button
                                            type="button"
                                            aria-label="다운로드 메뉴 닫기"
                                            onClick={function () { setIsDownloadMenuOpen(false); }}
                                            className="fixed inset-0 z-40 cursor-default bg-transparent"
                                        />
                                        <div className="absolute right-0 z-50 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                                            <button
                                                type="button"
                                                onClick={function () {
                                                    setIsDownloadMenuOpen(false);
                                                    handleDownloadWeeklyExcel();
                                                }}
                                                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                                <Download size={15} className="text-emerald-600" />
                                                <div>
                                                    <p>엑셀 근무표 (.xlsx)</p>
                                                    <p className="text-[10px] font-normal text-slate-400">8컬럼 업로드 양식</p>
                                                </div>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={function () {
                                                    setIsDownloadMenuOpen(false);
                                                    handleDownloadScheduleImage();
                                                }}
                                                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                                <Images size={15} className="text-[#1b4994]" />
                                                <div>
                                                    <p>근무표 이미지 (.png)</p>
                                                    <p className="text-[10px] font-normal text-slate-400">카톡·갤러리 공유용</p>
                                                </div>
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>

                            {onOpenImportModal && (
                                <button
                                    type="button"
                                    onClick={onOpenImportModal}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                                >
                                    <Upload size={15} className="text-[#1b4994]" />
                                    <span>업로드</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={handleStartAutoSchedule}
                                disabled={scheduleStatus === 'processing' || (isMultiTeamView ? scopeTeams.length === 0 : activeTeamEmployees.length === 0)}
                                title={isMultiTeamView ? '선택된 범위의 모든 팀 주간 근무표를 한 번에 자동 생성합니다.' : undefined}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b4994] bg-blue-50/70 px-3 py-2 text-xs font-bold text-[#1b4994] transition hover:bg-blue-100/80 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
                            >
                                {scheduleStatus === 'processing' ? <RotateCcw size={15} className="animate-spin" /> : <Play size={15} />}
                                {isMultiTeamView ? '일괄 자동 생성' : '자동 생성'}
                            </button>

                            {!isMultiTeamView && scheduleStatus === 'generated' && (
                                <>
                                    {savedRecord && savedRecord.schedule && (
                                        <button
                                            type="button"
                                            onClick={handleRevertManualChanges}
                                            title="수동 수정 내용을 취소하고 직전 저장 상태로 복구합니다."
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                                        >
                                            <RotateCcw size={14} />
                                            되돌리기
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleSaveDraft}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 sm:text-sm"
                                    >
                                        <Save size={15} />
                                        변경 저장
                                    </button>
                                </>
                            )}

                            {!isMultiTeamView && scheduleStatus === 'confirmed' ? (
                                <button
                                    type="button"
                                    onClick={handleReopenDraft}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700 sm:text-sm"
                                >
                                    <LockKeyhole size={15} />
                                    확정 해제
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={handleConfirmSchedule}
                                    disabled={isMultiTeamView || !isScheduleGenerated || scheduleStatus !== 'saved' || (warnings.length > 0 && !warningsAcknowledged)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b4994] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:cursor-not-allowed disabled:bg-slate-300 sm:text-sm"
                                >
                                    <CheckCircle2 size={15} />
                                    확정하기
                                </button>
                            )}
                        </div>
                    </div>

                    {/* 날짜 이동 + 팀·필터·검색 통합 2줄째 툴바 (반응형 자동 줄바꿈) */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                        <div className="flex items-center gap-1.5">
                            <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white">
                                <button
                                    type="button"
                                    onClick={function () { view === 'weekly' ? handleWeekChange(-1) : handleMonthChange(-1); }}
                                    className="px-2 py-1.5 text-slate-600 hover:bg-slate-50"
                                    aria-label={view === 'weekly' ? '이전 주' : '이전 달'}
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <button
                                    type="button"
                                    onClick={function () { view === 'weekly' ? handleWeekChange(1) : handleMonthChange(1); }}
                                    className="border-l border-slate-300 px-2 py-1.5 text-slate-600 hover:bg-slate-50"
                                    aria-label={view === 'weekly' ? '다음 주' : '다음 달'}
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={handleJumpToToday}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            >
                                오늘
                            </button>

                            <span className="ml-0.5 whitespace-nowrap text-xs font-black text-slate-900 sm:text-sm">
                                {view === 'weekly'
                                    ? (formatDate(weekDates[0]) + ' ~ ' + formatDate(weekDates[6]))
                                    : (year + '년 ' + month + '월')}
                            </span>
                        </div>

                        <div className="min-w-[180px] flex-1 sm:max-w-[240px]">
                            <RegionTeamDropdown
                                teams={teams}
                                value={selectedTeam}
                                onChange={handleTeamChange}
                                includeAll
                                includeRegionSelect
                                allLabel="전체 팀"
                                allValue="all"
                                includeShift
                                shiftValue={selectedShift}
                                onShiftChange={handleShiftChange}
                                className="w-full"
                            />
                        </div>

                        {view === 'weekly' && (
                            <>
                                <select
                                    value={employeeTypeFilter}
                                    onChange={function (event) { setEmployeeTypeFilter(event.target.value); }}
                                    aria-label="직무 구분 필터"
                                    className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-6 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994]"
                                >
                                    <option value="all">직무 · 전체</option>
                                    <option value="base">직무 · 고정 기사</option>
                                    <option value="sub">직무 · 백업 기사</option>
                                    <option value="standby">직무 · 예비 인원</option>
                                </select>

                                <select
                                    value={cellDisplayMode}
                                    onChange={function (event) { setCellDisplayMode(event.target.value); }}
                                    aria-label="근무표 셀 보기 방식"
                                    className="hidden min-w-[116px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-6 text-xs font-bold text-slate-700 outline-none focus:border-[#1b4994] md:inline-block"
                                >
                                    <option value="detailed">보기 · 상세</option>
                                    <option value="compact">보기 · 간략히</option>
                                </select>

                                <label className="flex min-w-[140px] flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 sm:max-w-[200px]">
                                    <Search size={13} className="shrink-0 text-slate-400" />
                                    <input
                                        value={search}
                                        onChange={function (event) { setSearch(event.target.value); }}
                                        placeholder="이름 · 노선 검색"
                                        className="w-full bg-transparent text-xs font-medium outline-none placeholder:text-slate-400"
                                    />
                                </label>
                            </>
                        )}

                        <button
                            type="button"
                            onClick={toggleSelectedTeamSchedule}
                            disabled={!selectedTeam}
                            title={isSelectedTeamCollapsed ? '요약 바 펼치기' : '요약 바 접기'}
                            className="ml-auto rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
                        >
                            {isSelectedTeamCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
                        </button>
                    </div>
                </section>

                {/* 휴무 요청 관리 토글이 켜졌을 때만 인라인 승인 패널 노출 */}
                {organizationId && selectedTeam && isDayOffManageOpen && (
                    <ExtraDayOffRequestsPanel
                        teamId={selectedTeam}
                        scopedTeamIds={scopeTeams.map(function (t) { return String(t.id); })}
                        onScheduleUpdated={function (result) {
                            if (typeof onPendingRequestsChanged === 'function') {
                                onPendingRequestsChanged();
                            }
                            if (!result ||
                                String(result.team_id) !== String(selectedTeam) ||
                                String(result.week_start) !== weekStartKey) return;

                            const updatedRecord = {
                                ...(savedRecord || {}),
                                teamId: result.team_id,
                                weekStart: result.week_start,
                                weekEnd: formatDate(weekDates[6]),
                                status: 'confirmed',
                                version: Number(result.version || 1),
                                updatedAt: new Date().toISOString(),
                                schedule: result.schedule || {},
                                warnings: result.warnings || warnings
                            };
                            try {
                                localStorage.setItem(scheduleKey, JSON.stringify(updatedRecord));
                            } catch (error) {
                                console.warn('변경된 근무표 사본을 저장하지 못했습니다.', error);
                            }
                            setSavedRecord(updatedRecord);
                            setGeneratedSchedule(updatedRecord.schedule);
                            setWarnings(updatedRecord.warnings);
                            setScheduleStatus('confirmed');
                            setWarningsAcknowledged(true);
                        }}
                    />
                )}

                {/* 선택 팀 요약 지표 바 (데스크톱·태블릿 1줄 컴팩트 배치, 모바일만 자동 줄바꿈) */}
                {!isSelectedTeamCollapsed && (
                    <section className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-500">
                                <Users size={14} className="shrink-0 text-[#1b4994]" />
                                <span className="truncate">{isMultiTeamView ? '전체 인원' : '팀 인원'}</span>
                            </div>
                            <div className="shrink-0 text-base font-black text-slate-900">
                                {multiTeamTotalEmployees}
                                <span className="ml-0.5 text-[11px] font-semibold text-slate-400">명</span>
                            </div>
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-500">
                                <CalendarDays size={14} className="shrink-0 text-rose-500" />
                                <span className="truncate">휴무 ({formatDate(currentDate).slice(5)})</span>
                            </div>
                            <div className="shrink-0 text-base font-black text-rose-600">
                                {multiTeamTotalTodayOff}
                                <span className="ml-0.5 text-[11px] font-semibold text-slate-400">명</span>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={function () { setRouteAuditModal('uncovered'); }}
                            className={'flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left shadow-sm transition ' + (
                                ((isMultiTeamView || isScheduleGenerated) ? displayRouteAudit.uncoveredEntries.length : unassignedRoutes.length) > 0
                                    ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-100/70'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                            )}
                        >
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-500">
                                <Truck size={14} className="shrink-0 text-amber-500" />
                                <span className="truncate">{(isMultiTeamView || isScheduleGenerated) ? '미배정 노선' : '팀 미배정'}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                                <span className="text-base font-black text-amber-600">
                                    {(isMultiTeamView || isScheduleGenerated) ? displayRouteAudit.uncoveredEntries.length : unassignedRoutes.length}
                                    <span className="ml-0.5 text-[11px] font-semibold text-slate-400">개</span>
                                </span>
                                {((isMultiTeamView || isScheduleGenerated) ? displayRouteAudit.uncoveredEntries.length : unassignedRoutes.length) > 0 && (
                                    <span className="rounded bg-amber-600 px-1.5 py-0.5 text-[9px] font-black text-white">보기</span>
                                )}
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={function () { setRouteAuditModal('duplicate'); }}
                            className={'flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left shadow-sm transition ' + (
                                displayRouteAudit.duplicateEntries.length > 0
                                    ? 'border-rose-300 bg-rose-50/80 hover:bg-rose-100/80'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                            )}
                        >
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-500">
                                <AlertCircle size={14} className={'shrink-0 ' + (displayRouteAudit.duplicateEntries.length > 0 ? 'text-rose-600' : 'text-emerald-600')} />
                                <span className="truncate">중복 노선</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                                <span className={'text-base font-black ' + (displayRouteAudit.duplicateEntries.length > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                                    {displayRouteAudit.duplicateEntries.length}
                                    <span className="ml-0.5 text-[11px] font-semibold text-slate-400">건</span>
                                </span>
                                {displayRouteAudit.duplicateEntries.length > 0 && (
                                    <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-black text-white">확인</span>
                                )}
                            </div>
                        </button>
                    </section>
                )}

                {/* 메인 근무일정 그리드 / 달력 섹션 */}
                <section className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    {!selectedTeam && (
                        <div className="m-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                            <p className="text-sm font-black text-slate-700">{getShiftLabel(selectedShift)} 근무조에 등록된 팀이 없습니다.</p>
                            <p className="mt-1 text-xs text-slate-500">좌측 메뉴의 [팀 · 지역 관리]에서 먼저 팀을 추가해 주세요.</p>
                        </div>
                    )}

                    {view === 'weekly' ? (
                        <div className="weekly-schedule-capture">
                            {!isMultiTeamView && warnings.length > 0 && isScheduleGenerated && (
                                <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 md:m-4">
                                    <h4 className="mb-1 flex items-center gap-2 text-sm font-black text-rose-700">
                                        <AlertCircle size={16} />
                                        {warnings.some(function (warning) { return String(warning).startsWith('[백업 인원 확인 필요]'); })
                                            ? '휴무 지정 완료 · 백업 인원 확인 필요'
                                            : '확인이 필요한 항목'} {warnings.length}건
                                    </h4>
                                    <ul className="max-h-36 space-y-1.5 overflow-y-auto text-xs leading-5 text-rose-700">
                                        {warnings.map(function (warning, index) {
                                            const parsed = parseUncoveredBackupWarning(warning);
                                            const matchedEmployee = parsed
                                                ? activeTeamEmployees.find(function (emp) {
                                                    return String(emp.name || '').trim() === parsed.employeeName;
                                                })
                                                : null;
                                            const missingRoutes = matchedEmployee
                                                ? getEmployeeRouteList(matchedEmployee, teamRoutes)
                                                : [];
                                            return (
                                                <li
                                                    key={index}
                                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-100/40 px-2 py-1"
                                                >
                                                    <span className="min-w-0 flex-1">
                                                        • {warning}
                                                        {missingRoutes.length > 0 && (
                                                            <span className="ml-1.5 inline-block rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-black text-rose-700">
                                                                빈 노선: {missingRoutes.join(', ')}
                                                            </span>
                                                        )}
                                                    </span>
                                                    {parsed && matchedEmployee && scheduleStatus !== 'confirmed' && (
                                                        <button
                                                            type="button"
                                                            onClick={function () {
                                                                openUncoveredRouteModal(parsed.dateKey, matchedEmployee);
                                                            }}
                                                            className="shrink-0 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-black text-rose-700 shadow-sm transition hover:border-rose-600 hover:bg-rose-600 hover:text-white"
                                                        >
                                                            빈 노선 배정 →
                                                        </button>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                    <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-rose-200 bg-white p-2.5 text-xs font-bold leading-5 text-slate-700">
                                        <input
                                            type="checkbox"
                                            checked={warningsAcknowledged}
                                            onChange={function (event) { setWarningsAcknowledged(event.target.checked); }}
                                            className="mt-0.5 h-4 w-4 shrink-0 accent-rose-600"
                                        />
                                        <span>위 경고를 확인했습니다. 백업이 없는 경우에도 휴무는 유지되며, 인력 보완 또는 일정 조정이 필요함을 확인했습니다.</span>
                                    </label>
                                </div>
                            )}

                            <div className="schedule-table-scroll max-h-[72vh] w-full overflow-auto">
                                <table className="w-full min-w-[580px] table-fixed border-separate border-spacing-0 text-[10px] sm:text-[11px] xl:text-xs">
                                    <thead>
                                        <tr>
                                            <th
                                                className="sticky left-0 top-0 z-40 w-[86px] border-b border-r border-slate-200 bg-slate-50 px-1.5 py-2 text-left font-black text-slate-700 sm:w-[100px] sm:px-2 lg:w-[112px] xl:w-[126px] xl:px-2.5"
                                                style={{ left: 0 }}
                                            >
                                                <span>직원</span>
                                            </th>
                                            {weekDates.map(function (date) {
                                                const dateKeyStr = formatDate(date);
                                                const isTodayCol = dateKeyStr === todayKey;
                                                const dayOfWeek = date.getDay();
                                                const dayRecord = getDayRecord(generatedSchedule, date, year, month);
                                                const offCnt = getRecordOffCount(dayRecord);
                                                const workCnt = dayRecord ? Math.max(0, activeTeamEmployees.length - offCnt) : null;

                                                return (
                                                    <th
                                                        key={dateKeyStr}
                                                        className={'sticky top-0 z-30 border-b border-r border-slate-200 px-1 py-2 text-center sm:px-1.5 ' + (
                                                            isTodayCol ? 'bg-blue-50/95' : 'bg-slate-50'
                                                        )}
                                                    >
                                                        <div className="flex items-center justify-center gap-1">
                                                            <span className={'truncate text-[10px] font-black sm:text-[11px] xl:text-xs ' + (
                                                                isTodayCol
                                                                    ? 'text-[#1b4994]'
                                                                    : dayOfWeek === 0
                                                                        ? 'text-rose-600'
                                                                        : dayOfWeek === 6
                                                                            ? 'text-blue-600'
                                                                            : 'text-slate-700'
                                                            )}>
                                                                {date.getMonth() + 1}/{date.getDate()} ({WEEKDAYS[dayOfWeek]})
                                                            </span>
                                                            {isTodayCol && (
                                                                <span className="hidden rounded bg-[#1b4994] px-1 py-0.5 text-[9px] font-extrabold text-white xl:inline">
                                                                    오늘
                                                                </span>
                                                            )}
                                                        </div>
                                                        {!isMultiTeamView && workCnt !== null && (
                                                            <div className="mt-0.5 hidden items-center justify-center gap-1 text-[9px] font-semibold text-slate-500 lg:flex xl:text-[10px]">
                                                                <span className="text-blue-700">근무 {workCnt}</span>
                                                                <span>·</span>
                                                                <span className="text-rose-600">휴무 {offCnt}</span>
                                                            </div>
                                                        )}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {isMultiTeamView ? (
                                            multiTeamSections.length === 0 ? (
                                                <tr>
                                                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">
                                                        선택한 조건에 해당하는 팀이 없습니다.
                                                    </td>
                                                </tr>
                                            ) : multiTeamSections.map(function (sec) {
                                                const teamStatusLabel = sec.status === 'confirmed'
                                                    ? '확정됨'
                                                    : sec.status === 'saved'
                                                        ? '임시저장'
                                                        : '미생성';
                                                const teamStatusStyle = sec.status === 'confirmed'
                                                    ? 'bg-emerald-100 text-emerald-700'
                                                    : sec.status === 'saved'
                                                        ? 'bg-blue-100 text-[#1b4994]'
                                                        : 'bg-slate-200 text-slate-600';

                                                return (
                                                    <React.Fragment key={String(sec.team.id)}>
                                                        <tr className="bg-slate-100/95">
                                                            <td
                                                                colSpan={8}
                                                                className="border-y border-slate-300/80 px-3 py-2 md:px-4"
                                                            >
                                                                <div className="sticky left-3 inline-flex flex-wrap items-center gap-2 md:left-4">
                                                                    <button
                                                                        type="button"
                                                                        onClick={function () { handleTeamChange(sec.team.id); }}
                                                                        title="클릭하여 이 팀만 보기"
                                                                        className="inline-flex items-center gap-1 text-left text-xs font-black text-[#0d2a5c] transition hover:text-[#1b4994] hover:underline md:text-sm"
                                                                    >
                                                                        <span>{sec.teamDisplayName}</span>
                                                                        <ChevronRight size={14} className="text-slate-400" />
                                                                    </button>
                                                                    <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                                                        {sec.visibleEmployees.length}명
                                                                    </span>
                                                                    <span className={'rounded-full px-2 py-0.5 text-[10px] font-extrabold ' + teamStatusStyle}>
                                                                        {teamStatusLabel}
                                                                    </span>
                                                                    {sec.uncoveredEntries.length > 0 && (
                                                                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-black text-rose-700">
                                                                            미배정 {sec.uncoveredEntries.length}개
                                                                        </span>
                                                                    )}
                                                                    {sec.duplicateEntries.length > 0 && (
                                                                        <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                                                                            중복 {sec.duplicateEntries.length}건
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        {sec.visibleEmployees.length === 0 ? (
                                                            <tr>
                                                                <td colSpan={8} className="border-b border-slate-100 px-4 py-4 text-center text-xs text-slate-400">
                                                                    표시할 직원이 없습니다.
                                                                </td>
                                                            </tr>
                                                        ) : sec.visibleEmployees.map(function (employee) {
                                                            const isStandbyType = employee.type === 'standby';
                                                            const isSupportVisitor = Boolean(employee._isSupportMember);
                                                            const isBackupType = !isStandbyType && (isSupportVisitor || getEmployeeType(employee) === 'sub');
                                                            const routeText = getEmployeeRoute(employee, routes, sec.employeeDetails);
                                                            const weekTarget = getExpectedWorkDaysForWeek(employee, weekDates[0]);
                                                            const weeklyDays = sec.hasSchedule
                                                                ? weekDates.reduce(function (cnt, dt) {
                                                                    const cell = getCellStatus(employee, dt, sec.schedule, year, month);
                                                                    const workedHere = cell.status === 'work' || cell.status === 'backup';
                                                                    const workedExternal = Boolean(sec.externalLabelMap[String(employee.id) + '__' + formatDate(dt)]);
                                                                    return (workedHere || workedExternal) ? cnt + 1 : cnt;
                                                                }, 0)
                                                                : null;
                                                            const ratioBadgeStyle = weeklyDays === null
                                                                ? 'bg-slate-100 text-slate-500'
                                                                : weeklyDays > weekTarget.expectedDays
                                                                    ? 'bg-amber-100 text-amber-800'
                                                                    : weeklyDays < weekTarget.expectedDays
                                                                        ? 'bg-blue-50 text-blue-700'
                                                                        : 'bg-slate-100 text-slate-600';
                                                            const ratioTooltip = weekTarget.isBiweekly
                                                                ? (weekTarget.patternLabel + ' · 이번 주 기준 ' + weekTarget.expectedDays + '일(' + (weekTarget.isLongWeek ? '격주 출근주' : '격주 휴무주') + ')')
                                                                : (weekTarget.patternLabel + ' 기준 (타 캠프 출근 포함)');

                                                            return (
                                                                <tr key={String(sec.team.id) + '-' + String(employee.id)} className="group hover:bg-slate-50/60">
                                                                    <th
                                                                        scope="row"
                                                                        title={routeText + ' · ' + ratioTooltip}
                                                                        className={'sticky left-0 z-20 border-b border-r border-slate-200 px-1.5 py-1.5 text-left sm:px-2 xl:px-2.5 ' + (
                                                                            isStandbyType ? 'bg-slate-50/90' : isBackupType ? 'bg-amber-50/70' : 'bg-white'
                                                                        )}
                                                                        style={{ left: 0 }}
                                                                    >
                                                                        <div className="flex items-center justify-between gap-0.5 text-[8px] font-semibold text-slate-400 sm:text-[9px]">
                                                                            <div className="flex min-w-0 items-center gap-0.5">
                                                                                <span className={'shrink-0 rounded px-1 py-0.5 font-extrabold ' + (
                                                                                    isSupportVisitor
                                                                                        ? 'bg-indigo-100 text-indigo-800'
                                                                                        : isStandbyType
                                                                                            ? 'bg-slate-200 text-slate-700'
                                                                                            : isBackupType
                                                                                                ? 'bg-teal-100 text-teal-800'
                                                                                                : 'bg-blue-50 text-[#1b4994]'
                                                                                )}>
                                                                                    {isSupportVisitor ? '겸직' : isStandbyType ? '예비' : isBackupType ? '백업' : '고정'}
                                                                                </span>
                                                                                 {weekTarget.isBiweekly && !isStandbyType && (
                                                                                    <span
                                                                                        title={ratioTooltip}
                                                                                        className={'shrink-0 rounded px-1 py-0.5 text-[8px] font-extrabold ' + (
                                                                                            weekTarget.isLongWeek ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-500'
                                                                                        )}
                                                                                    >
                                                                                        {weekTarget.isLongWeek ? '격·출' : '격·휴'}
                                                                                    </span>
                                                                                )}
                                                                                {(function () {
                                                                                    const photoRt = routes.find(function (rt) {
                                                                                        return isEmployeeAssignedToRoute(rt, employee.id) && Boolean(rt.photoUrl);
                                                                                    });
                                                                                    if (!photoRt) return null;
                                                                                    return (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={function (ev) { ev.stopPropagation(); setPreviewPhotoRoute(photoRt); }}
                                                                                            title={photoRt.name + ' 구역 사진 보기 · 공유'}
                                                                                            className="inline-flex shrink-0 items-center rounded bg-blue-50 p-0.5 text-[#1b4994] hover:bg-blue-100"
                                                                                        >
                                                                                            <Images size={10} />
                                                                                        </button>
                                                                                    );
                                                                                })()}
                                                                            </div>
                                                                            {!isStandbyType && (
                                                                                <span
                                                                                    title={ratioTooltip}
                                                                                    className={'shrink-0 rounded px-1 py-0.5 text-[8px] font-black sm:text-[9px] ' + ratioBadgeStyle}
                                                                                >
                                                                                    {weeklyDays !== null
                                                                                        ? (weeklyDays + '/' + weekTarget.expectedDays)
                                                                                        : ('주' + weekTarget.expectedDays)}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="mt-0.5 text-slate-900">
                                                                            <AutoFitText
                                                                                text={employee.name}
                                                                                maxSize={13}
                                                                                minSize={7.5}
                                                                                align="left"
                                                                                className="font-black"
                                                                            />
                                                                        </div>
                                                                    </th>
                                                                    {buildWeeklyRowSegments(employee, weekDates, sec.schedule, sec.teamRoutes, sec.employeeDetails, sec.duplicateRoutesByDate).map(function (segment) {
                                                                        const firstKey = formatDate(segment.dates[0]);
                                                                        const hasTodayInSeg = segment.dates.some(function (d) { return formatDate(d) === todayKey; });
                                                                        if (segment.span >= 2) {
                                                                            return (
                                                                                <td
                                                                                    key={firstKey + '-span-' + segment.span}
                                                                                    colSpan={segment.span}
                                                                                    className={'border-b border-r border-slate-100 p-1 align-middle md:p-1.5 ' + (
                                                                                        hasTodayInSeg ? 'bg-blue-50/35' : ''
                                                                                    )}
                                                                                >
                                                                                    {renderMergedWorkBar(
                                                                                        employee,
                                                                                        segment,
                                                                                        function (dayDate) { handleMultiTeamToggleOff(sec, employee, dayDate); },
                                                                                        false
                                                                                    )}
                                                                                </td>
                                                                            );
                                                                        }
                                                                        const date = segment.dates[0];
                                                                        const isTodayCell = formatDate(date) === todayKey;
                                                                        return (
                                                                            <td
                                                                                key={firstKey}
                                                                                className={'border-b border-r border-slate-100 p-1 md:p-1.5 ' + (
                                                                                    isTodayCell ? 'bg-blue-50/35' : ''
                                                                                )}
                                                                            >
                                                                                {renderReadOnlyTeamCell(employee, date, sec)}
                                                                            </td>
                                                                        );
                                                                    })}
                                                                </tr>
                                                            );
                                                        })}
                                                    </React.Fragment>
                                                );
                                            })
                                        ) : filteredEmployees.map(function (employee) {
                                            const isStandbyType = employee.type === 'standby';
                                            const isSupportVisitor = Boolean(employee._isSupportMember);
                                            const isBackupType = !isStandbyType && (isSupportVisitor || getEmployeeType(employee) === 'sub');
                                            const routeText = getEmployeeRoute(employee, routes, scheduleEmployeeDetails);
                                            const weekTarget = getExpectedWorkDaysForWeek(employee, weekDates[0]);
                                            const weeklyDays = getEmployeeWeeklyWorkDays(employee);
                                            const ratioBadgeStyle = weeklyDays === null
                                                ? 'bg-slate-100 text-slate-500'
                                                : weeklyDays > weekTarget.expectedDays
                                                    ? 'bg-amber-100 text-amber-800'
                                                    : weeklyDays < weekTarget.expectedDays
                                                        ? 'bg-blue-50 text-blue-700'
                                                        : 'bg-slate-100 text-slate-600';
                                            const ratioTooltip = weekTarget.isBiweekly
                                                ? (weekTarget.patternLabel + ' · 이번 주 기준 ' + weekTarget.expectedDays + '일(' + (weekTarget.isLongWeek ? '격주 출근주' : '격주 휴무주') + ')')
                                                : (weekTarget.patternLabel + ' 기준 (타 캠프 출근 포함)');

                                            return (
                                                <tr key={employee.id} className="group hover:bg-slate-50/60">
                                                    <th
                                                        scope="row"
                                                        title={routeText + ' · ' + ratioTooltip}
                                                        className={'sticky left-0 z-20 border-b border-r border-slate-200 px-1.5 py-1.5 text-left sm:px-2 xl:px-2.5 ' + (
                                                            isStandbyType ? 'bg-slate-50/90' : isBackupType ? 'bg-amber-50/70' : 'bg-white'
                                                        )}
                                                        style={{ left: 0 }}
                                                    >
                                                        <div className="flex items-center justify-between gap-0.5 text-[8px] font-semibold text-slate-400 sm:text-[9px]">
                                                            <div className="flex min-w-0 items-center gap-0.5">
                                                                <span className={'shrink-0 rounded px-1 py-0.5 font-extrabold ' + (
                                                                    isSupportVisitor
                                                                        ? 'bg-indigo-100 text-indigo-800'
                                                                        : isStandbyType
                                                                            ? 'bg-slate-200 text-slate-700'
                                                                            : isBackupType
                                                                                ? 'bg-teal-100 text-teal-800'
                                                                                : 'bg-blue-50 text-[#1b4994]'
                                                                )}>
                                                                    {isSupportVisitor ? '겸직' : isStandbyType ? '예비' : isBackupType ? '백업' : '고정'}
                                                                </span>
                                                                {weekTarget.isBiweekly && !isStandbyType && (
                                                                    <span
                                                                        title={ratioTooltip}
                                                                        className={'shrink-0 rounded px-1 py-0.5 text-[8px] font-extrabold ' + (
                                                                            weekTarget.isLongWeek ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-500'
                                                                        )}
                                                                    >
                                                                        {weekTarget.isLongWeek ? '격·출' : '격·휴'}
                                                                    </span>
                                                                )}
                                                                {(function () {
                                                                    const photoRt = routes.find(function (rt) {
                                                                        return isEmployeeAssignedToRoute(rt, employee.id) && Boolean(rt.photoUrl);
                                                                    });
                                                                    if (!photoRt) return null;
                                                                    return (
                                                                        <button
                                                                            type="button"
                                                                            onClick={function (ev) { ev.stopPropagation(); setPreviewPhotoRoute(photoRt); }}
                                                                            title={photoRt.name + ' 구역 사진 보기 · 공유'}
                                                                            className="inline-flex shrink-0 items-center rounded bg-blue-50 p-0.5 text-[#1b4994] hover:bg-blue-100"
                                                                        >
                                                                            <Images size={10} />
                                                                        </button>
                                                                    );
                                                                })()}
                                                            </div>
                                                            {!isStandbyType && (
                                                                <span
                                                                    title={ratioTooltip}
                                                                    className={'shrink-0 rounded px-1 py-0.5 text-[8px] font-black sm:text-[9px] ' + ratioBadgeStyle}
                                                                >
                                                                    {weeklyDays !== null
                                                                        ? (weeklyDays + '/' + weekTarget.expectedDays)
                                                                        : ('주' + weekTarget.expectedDays)}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="mt-0.5 text-slate-900">
                                                            <AutoFitText
                                                                text={employee.name}
                                                                maxSize={13}
                                                                minSize={7.5}
                                                                align="left"
                                                                className="font-black"
                                                            />
                                                        </div>
                                                    </th>

                                                    {buildWeeklyRowSegments(employee, weekDates, generatedSchedule, teamRoutes, scheduleEmployeeDetails, singleTeamDuplicateRoutesByDate).map(function (segment) {
                                                        const firstKey = formatDate(segment.dates[0]);
                                                        const hasTodayInSeg = segment.dates.some(function (d) { return formatDate(d) === todayKey; });
                                                        if (segment.span >= 2) {
                                                            return (
                                                                <td
                                                                    key={firstKey + '-span-' + segment.span}
                                                                    colSpan={segment.span}
                                                                    className={'border-b border-r border-slate-100 p-1 align-middle md:p-1.5 ' + (
                                                                        hasTodayInSeg ? 'bg-blue-50/30' : ''
                                                                    )}
                                                                >
                                                                    {renderMergedWorkBar(
                                                                        employee,
                                                                        segment,
                                                                        function (dayDate) { handleToggleOff(employee, dayDate); },
                                                                        false
                                                                    )}
                                                                </td>
                                                            );
                                                        }
                                                        const date = segment.dates[0];
                                                        const dateKeyStr = formatDate(date);
                                                        const isTodayCol = dateKeyStr === todayKey;
                                                        return (
                                                            <td
                                                                key={dateKeyStr}
                                                                className={'border-b border-r border-slate-100 p-1 align-middle md:p-1.5 ' + (
                                                                    isTodayCol
                                                                        ? 'bg-blue-50/30'
                                                                        : isBackupType
                                                                            ? 'bg-amber-50/25'
                                                                            : ''
                                                                )}
                                                            >
                                                                {renderStatusCell(employee, date)}
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            );
                                        })}
                                        {(isMultiTeamView ? multiTeamVisibleEmployeesCount === 0 : filteredEmployees.length === 0) && (
                                            <tr>
                                                <td colSpan={8} className="px-4 py-14 text-center text-sm text-slate-400">
                                                    조건에 맞는 직원이 없습니다.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* 하단 범례 및 안내 바 */}
                            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-500">
                                <div className="flex flex-wrap items-center gap-3">
                                    <span className="font-bold text-slate-700">
                                        표시 {isMultiTeamView ? multiTeamVisibleEmployeesCount : filteredEmployees.length}명 / 전체 {isMultiTeamView ? multiTeamTotalEmployees : activeTeamEmployees.length}명
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2.5 w-2.5 rounded-sm bg-[#2563eb]" /> 고정 근무
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2.5 w-2.5 rounded-sm bg-[#ea580c]" /> 백업 배정
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2.5 w-2.5 rounded-sm bg-[#0d9488]" /> 백업 대기/근무
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-slate-200" /> 휴무
                                    </span>
                                </div>
                                <span className="text-[11px] text-slate-400">
                                    각 날짜 셀을 클릭하면 근무 ↔ 휴무 전환 및 백업 자동 재배정이 실행됩니다
                                </span>
                            </div>
                        </div>
                    ) : (
                        <div className="p-4 md:p-5">
                            <div className="mb-4 flex items-center justify-between">
                                <div>
                                    <h3 className="text-base font-black text-slate-900">월간 휴무 분포</h3>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        날짜별 휴무·백업 인원 분포를 확인하고 날짜를 클릭하면 하단에서 상세 명단을 볼 수 있습니다.
                                    </p>
                                </div>
                            </div>
                            <div className="grid grid-cols-7 gap-1.5 text-center">
                                {MONTH_WEEKDAYS.map(function (weekday, index) {
                                    return (
                                        <div
                                            key={weekday}
                                            className={'rounded-lg bg-slate-50 py-2 text-xs font-black ' + (
                                                index === 0 ? 'text-rose-600' : index === 6 ? 'text-blue-600' : 'text-slate-600'
                                            )}
                                        >
                                            {weekday}
                                        </div>
                                    );
                                })}
                                {calendarDays.map(function (calendarDay) {
                                    const date = calendarDay.date;
                                    const day = date.getDate();
                                    const isCurrentMonth = calendarDay.isCurrentMonth;
                                    const dayRecord = getDayRecord(monthSchedule, date, year, month);
                                    const isSelected = isCurrentMonth && selectedDay === day;

                                    // 월간 달력 셀의 휴무 수와 미배정(인력 확인) 건수를 실제 배정 기준으로 실시간 계산합니다.
                                    const scopeTeamIdSetForMonth = new Set(
                                        (isMultiTeamView ? scopeTeams.map(function (t) { return String(t.id); }) : (selectedTeam ? [String(selectedTeam)] : []))
                                    );
                                    const scopedMonthEmployees = employees.filter(function (emp) {
                                        return emp && emp.active !== false && emp.type !== 'standby' && scopeTeamIdSetForMonth.has(String(emp.team_id));
                                    });
                                    const dayOffEmps = dayRecord
                                        ? scopedMonthEmployees.filter(function (emp) { return isOffRecord(dayRecord, emp); })
                                        : [];
                                    const count = dayRecord ? dayOffEmps.length : 0;
                                    const uncoveredBaseCount = dayRecord
                                        ? dayOffEmps.filter(function (emp) {
                                            if (getEmployeeType(emp) !== 'base') return false;
                                            const empTeamRoutes = routes.filter(function (rt) { return String(rt.team_id) === String(emp.team_id); });
                                            return !isBaseEmployeeCoveredOnDate(dayRecord, emp, empTeamRoutes);
                                        }).length
                                        : 0;
                                    const isError = Boolean(dayRecord) && uncoveredBaseCount > 0;
                                    return (
                                        <button
                                            key={formatDate(date)}
                                            onClick={function () { setSelectedDay(day); setCurrentDate(date); }}
                                            aria-label={String(date.getMonth() + 1) + '월 ' + String(day) + '일' + (dayRecord ? ', 휴무 ' + count + '명' : '')}
                                            className={'flex min-h-[68px] flex-col items-start rounded-lg border p-1.5 text-left transition sm:min-h-[84px] sm:rounded-xl sm:p-2.5 md:min-h-[104px] ' + (
                                                isSelected
                                                    ? 'border-[#1b4994] bg-blue-50/70 ring-1 ring-blue-200'
                                                    : isError
                                                        ? 'border-rose-200 bg-rose-50 hover:border-rose-300'
                                                        : dayRecord && count > 0
                                                            ? (isCurrentMonth ? 'border-slate-200 bg-white hover:border-blue-300' : 'border-slate-200 bg-slate-50')
                                                            : isCurrentMonth
                                                                ? 'border-slate-100 bg-slate-50/60 hover:border-slate-300'
                                                                : 'border-slate-100 bg-slate-50/40 text-slate-400'
                                            )}
                                        >
                                            <span className={'text-xs font-black md:text-sm ' + (isSelected ? 'text-[#0d2a5c]' : isCurrentMonth ? 'text-slate-700' : 'text-slate-400')}>
                                                {day}
                                            </span>
                                            {dayRecord ? (
                                                <>
                                                    <span className="mt-auto whitespace-nowrap rounded bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 sm:text-[11px]">
                                                        휴무 {count}
                                                    </span>
                                                    {dayRecord.subs && dayRecord.subs.length > 0 && (
                                                        <span className="mt-1 whitespace-nowrap rounded bg-orange-50 px-1.5 py-0.5 text-[9px] font-bold text-orange-800 sm:text-[11px]">
                                                            백업 {dayRecord.subs.length}
                                                        </span>
                                                    )}
                                                    {isError && (
                                                        <span className="mt-1 whitespace-nowrap text-[9px] font-bold text-rose-600">
                                                            인력 확인 ({uncoveredBaseCount})
                                                        </span>
                                                    )}
                                                </>
                                            ) : (
                                                isCurrentMonth && <span className="mt-auto text-[10px] text-slate-300">미생성</span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <h4 className="font-black text-slate-900">{month}월 {selectedDay}일 휴무 및 백업 배정 명단</h4>
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            {selectedRecord ? '생성된 근무표 기준' : '이 날짜의 근무표가 아직 생성되지 않았습니다.'}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={function () { handleChangeViewMode('weekly'); }}
                                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#1b4994] hover:bg-blue-50"
                                    >
                                        주간 근무표에서 편집
                                    </button>
                                </div>
                                {(function () {
                                    const visibleOffList = selectedOffEmployees.filter(function (emp) {
                                        return emp.type !== 'standby';
                                    });
                                    const baseOffList = visibleOffList
                                        .filter(function (emp) { return getEmployeeType(emp) !== 'sub'; })
                                        .sort(function (a, b) {
                                            return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
                                        });
                                    const subOffList = visibleOffList
                                        .filter(function (emp) { return getEmployeeType(emp) === 'sub'; })
                                        .sort(function (a, b) {
                                            return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
                                        });
                                    const extraList = Array.isArray(selectedRecord?.extraRouteAssignments)
                                        ? selectedRecord.extraRouteAssignments
                                        : [];

                                    if (visibleOffList.length === 0) {
                                        return (
                                            <p className="rounded-xl border border-dashed border-slate-200 bg-white p-4 text-center text-sm text-slate-400">
                                                {selectedRecord ? '이 날짜에 휴무인 직원이 없습니다.' : '자동 생성 후 휴무 명단이 표시됩니다.'}
                                            </p>
                                        );
                                    }

                                    return (
                                        <div className="space-y-3">
                                            {baseOffList.length > 0 && (
                                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                                    {baseOffList.map(function (employee) {
                                                        const matchedSub = selectedAssignments.find(function (asg) {
                                                            return String(asg.targetBaseId || '') === String(employee.id) ||
                                                                (asg.targetBaseName && String(asg.targetBaseName) === String(employee.name));
                                                        }) || null;
                                                        const matchedExtras = extraList.filter(function (ex) {
                                                            return ex && String(ex.targetBaseId || '') === String(employee.id) && ex.assigneeId;
                                                        });
                                                        const teamObj = teams.find(function (team) { return String(team.id) === String(employee.team_id); }) || null;
                                                        const routeSummary = (matchedSub && matchedSub.routeName)
                                                            ? matchedSub.routeName
                                                            : getEmployeeRoute(employee, routes);

                                                        const rightBoxClass = matchedSub
                                                            ? 'border-orange-200 bg-orange-50/90 text-orange-900'
                                                            : matchedExtras.length > 0
                                                                ? 'border-emerald-200 bg-emerald-50/90 text-emerald-900'
                                                                : 'border-rose-200 bg-rose-50/90 text-rose-800';
                                                        const rightLabelClass = matchedSub
                                                            ? 'text-orange-600'
                                                            : matchedExtras.length > 0
                                                                ? 'text-emerald-600'
                                                                : 'text-rose-600';
                                                        const rightLabel = matchedSub
                                                            ? '대신 근무'
                                                            : matchedExtras.length > 0
                                                                ? '추가 지원'
                                                                : '미배정';
                                                        const rightName = matchedSub
                                                            ? matchedSub.subName
                                                            : matchedExtras.length > 0
                                                                ? matchedExtras.map(function (ex) {
                                                                    const assignee = employees.find(function (e) { return String(e.id) === String(ex.assigneeId); });
                                                                    return assignee?.name || ex.assigneeName || '지원';
                                                                }).join(', ')
                                                                : '확인 필요';

                                                        return (
                                                            <div
                                                                key={employee.id}
                                                                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
                                                            >
                                                                {/* 상단 헤더: 소속 팀(좌) · 담당 노선(우) */}
                                                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-1.5">
                                                                    <span className="truncate text-[11px] font-bold text-slate-500">
                                                                        {getTeamDisplayName(teamObj)}
                                                                    </span>
                                                                    <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-black text-[#1b4994]">
                                                                        {routeSummary}
                                                                    </span>
                                                                </div>

                                                                {/* 하단 본문: 좌우 50:50 대칭 + 중앙 › 화살표 */}
                                                                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-2.5">
                                                                    <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-2 text-center">
                                                                        <div className="text-[10px] font-bold text-slate-400">휴무</div>
                                                                        <div className="mt-0.5 truncate text-sm font-black text-slate-800">
                                                                            {employee.name}
                                                                        </div>
                                                                    </div>

                                                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                                                        <ChevronRight size={14} />
                                                                    </span>

                                                                    <div className={'min-w-0 rounded-lg border px-2.5 py-2 text-center ' + rightBoxClass}>
                                                                        <div className={'text-[10px] font-bold ' + rightLabelClass}>
                                                                            {rightLabel}
                                                                        </div>
                                                                        <div className="mt-0.5 truncate text-sm font-black">
                                                                            {rightName}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* 백업 기사 휴무는 아래에 컴팩트한 한 줄 칩으로 분리해 위 카드 정렬을 깔끔하게 유지합니다. */}
                                            {subOffList.length > 0 && (
                                                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2">
                                                    <span className="mr-1 text-[11px] font-black text-slate-500">백업 휴무</span>
                                                    {subOffList.map(function (subEmp) {
                                                        const subTeam = teams.find(function (team) { return String(team.id) === String(subEmp.team_id); }) || null;
                                                        return (
                                                            <span
                                                                key={subEmp.id}
                                                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-bold text-slate-700"
                                                            >
                                                                <span>{subEmp.name}</span>
                                                                {subTeam && (
                                                                    <span className="text-[10px] font-medium text-slate-400">
                                                                        ({subTeam.name})
                                                                    </span>
                                                                )}
                                                            </span>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                    )}
                </section>
            </main>

            {/* 주간 미배정 노선 / 중복 배정 노선 상세 확인 모달 */}
            {routeAuditModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
                    role="presentation"
                    onMouseDown={function (e) { if (e.target === e.currentTarget) setRouteAuditModal(null); }}
                >
                    <div className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true">
                        <div className={'flex items-center justify-between px-5 py-4 text-white ' + (routeAuditModal === 'duplicate' ? 'bg-rose-700' : 'bg-[#0d2a5c]')}>
                            <div>
                                <h3 className="text-sm font-black sm:text-base">
                                    {routeAuditModal === 'duplicate'
                                        ? ('중복 배정 노선 확인 (' + displayRouteAudit.duplicateEntries.length + '건)')
                                        : ('주간 미배정(빈) 노선 (' + displayRouteAudit.uncoveredEntries.length + '개)')}
                                </h3>
                                <p className="mt-0.5 text-xs text-white/80">
                                    {routeAuditModal === 'duplicate'
                                        ? '정상 공동 노선은 [문제없음 · 공동 확인]을 누르면 해당 인원수까지 경고가 숨겨집니다.'
                                        : '항목을 누르면 바로 빈 노선 배정 창으로 이동합니다.'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={function () { setRouteAuditModal(null); }}
                                aria-label="닫기"
                                className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="flex-1 space-y-2 overflow-y-auto p-4">
                            {routeAuditModal === 'uncovered' ? (
                                displayRouteAudit.uncoveredEntries.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/60 px-4 py-8 text-center text-xs font-bold text-emerald-700">
                                        이번 주 미배정(빈) 노선이 없습니다! 모든 노선이 정상 배정되었습니다.
                                    </div>
                                ) : displayRouteAudit.uncoveredEntries.map(function (item, idx) {
                                    return (
                                        <div
                                            key={(item.teamId || '') + '-' + item.dateKey + '-' + item.routeName + '-' + idx}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 px-3.5 py-2.5"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {item.teamName && (
                                                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-extrabold text-[#1b4994]">
                                                            {item.teamName}
                                                        </span>
                                                    )}
                                                    <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                                                        {item.routeName}
                                                    </span>
                                                    <span className="text-xs font-bold text-slate-700">{item.dateLabel}</span>
                                                </div>
                                                <p className="mt-0.5 text-[11px] text-slate-500">
                                                    휴무 기사: <strong className="text-slate-700">{item.employee.name}</strong>
                                                </p>
                                            </div>
                                            {(isMultiTeamView || scheduleStatus !== 'confirmed') && (
                                                <button
                                                    type="button"
                                                    onClick={function () {
                                                        setRouteAuditModal(null);
                                                        if (isMultiTeamView && item.teamId) {
                                                            const matchedSec = multiTeamSections.find(function (s) {
                                                                return String(s.team.id) === String(item.teamId);
                                                            }) || null;
                                                            if (matchedSec) {
                                                                openUncoveredRouteModal(item.dateKey, item.employee, matchedSec);
                                                                return;
                                                            }
                                                        }
                                                        openUncoveredRouteModal(item.dateKey, item.employee);
                                                    }}
                                                    className="shrink-0 rounded-lg bg-[#1b4994] px-3 py-1.5 text-xs font-black text-white hover:bg-[#0d2a5c]"
                                                >
                                                    배정 →
                                                </button>
                                            )}
                                        </div>
                                    );
                                })
                            ) : (
                                displayRouteAudit.duplicateEntries.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/60 px-4 py-8 text-center text-xs font-bold text-emerald-700">
                                        중복 배정된 노선이 없습니다! 모든 노선이 1명씩 정확히 배정되었습니다.
                                    </div>
                                ) : displayRouteAudit.duplicateEntries.map(function (item, idx) {
                                    return (
                                        <div
                                            key={(item.teamId || '') + '-' + item.dateKey + '-' + item.routeName + '-' + idx}
                                            className="rounded-xl border border-rose-200 bg-rose-50/60 px-3.5 py-3"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {item.teamName && (
                                                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-extrabold text-[#1b4994]">
                                                            {item.teamName}
                                                        </span>
                                                    )}
                                                    <span className="rounded bg-rose-600 px-2 py-0.5 text-xs font-black text-white">
                                                        {item.routeName}
                                                    </span>
                                                    <span className="text-xs font-black text-slate-800">{item.dateLabel}</span>
                                                    <span className="text-[11px] font-bold text-rose-700">({item.drivers.length}명 중복)</span>
                                                </div>
                                                {item.routeId && (
                                                    <button
                                                        type="button"
                                                        onClick={function () {
                                                            handleApproveSharedDuplicateRoute(item.routeId, item.drivers.length, item.routeName);
                                                        }}
                                                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-black text-emerald-700 transition hover:bg-emerald-100"
                                                    >
                                                        <CheckCircle2 size={12} />
                                                        문제없음 · {item.drivers.length}명 공동 확인
                                                    </button>
                                                )}
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                {item.drivers.map(function (drv) {
                                                    const actionLabel = drv.roleLabel === '추가 지원'
                                                        ? '지원 해제'
                                                        : drv.roleLabel === '백업 대타'
                                                            ? '대타 해제'
                                                            : '휴무 전환';
                                                    return (
                                                        <span
                                                            key={String(drv.id)}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-800"
                                                        >
                                                            <span>{drv.name}</span>
                                                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-500">
                                                                {drv.roleLabel}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={function () { handleResolveDuplicateDriver(item, drv); }}
                                                                className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-black text-rose-700 transition hover:bg-rose-100"
                                                            >
                                                                {actionLabel}
                                                            </button>
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-3">
                            <button
                                type="button"
                                onClick={function () { setRouteAuditModal(null); }}
                                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                                닫기
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <UncoveredRouteAssignModal
                isOpen={Boolean(routeAssignTarget)}
                dateKey={routeAssignTarget ? routeAssignTarget.dateKey : ''}
                targetBaseEmployee={routeAssignTarget ? routeAssignTarget.employee : null}
                targetRouteNames={routeAssignTarget
                    ? getEmployeeRouteList(
                        routeAssignTarget.employee,
                        routeAssignTarget.sec ? routeAssignTarget.sec.teamRoutes : teamRoutes,
                        routeAssignTarget.sec ? routeAssignTarget.sec.employeeDetails : scheduleEmployeeDetails
                    )
                    : []}
                dayRecord={routeAssignTarget
                    ? (routeAssignTarget.sec ? routeAssignTarget.sec.schedule[routeAssignTarget.dateKey] : generatedSchedule[routeAssignTarget.dateKey])
                    : null}
                weekSchedule={routeAssignTarget?.sec ? routeAssignTarget.sec.schedule : generatedSchedule}
                weekDates={weekDates}
                teamEmployees={routeAssignTarget?.sec ? routeAssignTarget.sec.roster : activeTeamEmployees}
                allTeamRoutes={routeAssignTarget?.sec ? routeAssignTarget.sec.teamRoutes : teamRoutes}
                externalBusyTeamByEmployeeDate={routeAssignTarget?.sec ? routeAssignTarget.sec.externalLabelMap : externalBusyInfo.teamLabelByEmployeeDate}
                isOffEmployeeFn={isOffRecord}
                onClose={function () { setRouteAssignTarget(null); }}
                onApplyAssignments={handleApplyUncoveredRouteAssignments}
                onRestoreBaseToWork={function (emp, dKey) {
                    const targetSec = routeAssignTarget?.sec || null;
                    setRouteAssignTarget(null);
                    if (!emp || !dKey) return;
                    const parts = String(dKey).split('-').map(Number);
                    if (parts.length === 3) {
                        const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);
                        if (targetSec) {
                            handleMultiTeamToggleOff(targetSec, emp, targetDate);
                        } else {
                            handleToggleOff(emp, targetDate);
                        }
                    }
                }}
            />
            <RoutePhotoPreviewModal
                route={previewPhotoRoute}
                onClose={function () { setPreviewPhotoRoute(null); }}
            />
        </div>
    );
}
