// src/admin/utils/schedulingEngine.js
// 직원의 type/pattern과 이전 데이터의 employee_type/work_pattern을 함께 지원합니다.

const WEIGHTS = {
    TOTAL_COUNT: -10,
    SPECIFIC_TARGET: -20
};

/**
 * 기존 월간 생성 함수는 호환성을 위해 유지합니다.
 * 신규 근무표 화면은 generateWeeklySchedule을 사용해 선택한 주만 생성합니다.
 */
export function generateMonthlySchedule(options = {}) {
    const year = Number(options.year);
    const month = Number(options.month);
    const daysInMonth = new Date(year, month, 0).getDate();
    const weeks = getWeeksInMonth(year, month);
    const result = generateScheduleForWeeks({
        weeks,
        employees: options.employees || [],
        substitutePermissions: options.substitutePermissions || [],
        fixedDaysOff: options.fixedDaysOff || [],
        substituteWorkHistory: options.substituteWorkHistory || [],
        weekIndexOffset: getStableWeekIndex(getSunday(new Date(year, month - 1, 1)))
    });

    const monthSchedule = {};
    Object.keys(result.schedule).forEach(function (dateKey) {
        const day = Number(dateKey.slice(-2));
        if (day >= 1 && day <= daysInMonth) monthSchedule[day] = result.schedule[dateKey];
    });

    return { schedule: monthSchedule, warnings: result.warnings };
}

/**
 * weekStart가 속한 일요일~토요일 7일만 생성합니다.
 * 반환 객체의 키는 날짜 충돌을 막기 위해 YYYY-MM-DD 형식입니다.
 */
export function generateWeeklySchedule(options = {}) {
    const startDate = parseDateInput(options.weekStart);
    if (!startDate || Number.isNaN(startDate.getTime())) {
        throw new Error('유효한 주 시작 날짜(YYYY-MM-DD)가 필요합니다.');
    }

    const sunday = getSunday(startDate);
    const weekDates = Array.from({ length: 7 }, function (_, index) {
        const date = new Date(sunday);
        date.setDate(sunday.getDate() + index);
        return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
    });

    return generateScheduleForWeeks({
        weeks: [weekDates],
        employees: options.employees || [],
        routes: options.routes || [],
        substitutePermissions: options.substitutePermissions || [],
        fixedDaysOff: options.fixedDaysOff || [],
        substituteWorkHistory: options.substituteWorkHistory || [],
        externalBusyDatesByEmployee: options.externalBusyDatesByEmployee || {},
        reservedExternalDaysByEmployee: options.reservedExternalDaysByEmployee || {},
        // 격주 패턴은 월이 바뀌어도 초기화하지 않고 주차를 연속해서 계산합니다.
        weekIndexOffset: getStableWeekIndex(sunday)
    });
}

function generateScheduleForWeeks(options) {
    const weeks = options.weeks || [];
    const employees = options.employees || [];
    const routes = options.routes || [];
    const substitutePermissions = options.substitutePermissions || [];
    const fixedDaysOff = options.fixedDaysOff || [];
    const substituteWorkHistory = options.substituteWorkHistory || [];
    const externalBusyDatesByEmployee = options.externalBusyDatesByEmployee || {};
    const reservedExternalDaysByEmployee = options.reservedExternalDaysByEmployee || {};
    const weekIndexOffset = Number(options.weekIndexOffset || 0);

    const activeEmployees = employees.filter(function (employee) {
        return employee && employee.active !== false;
    });
    const baseEmployees = activeEmployees.filter(function (employee) {
        return getEmployeeType(employee) === 'base';
    });
    const substitutes = activeEmployees.filter(function (employee) {
        return getEmployeeType(employee) === 'sub';
    });
    const standbyEmployees = activeEmployees.filter(function (employee) {
        return getEmployeeType(employee) === 'standby';
    });

    const allDateKeys = new Set([].concat.apply([], weeks));
    const scheduleResult = {};
    const warnings = [];
    const allOffs = {};

    // 예비 인원(간부·사장·비상 대기 인원)은 자동 배차에서 제외하고 기본 전일 휴무로 둡니다.
    standbyEmployees.forEach(function (employee) {
        allDateKeys.forEach(function (dateKey) {
            if (!allOffs[dateKey]) allOffs[dateKey] = [];
            if (!containsId(allOffs[dateKey], employee.id)) {
                allOffs[dateKey].push(employee.id);
            }
        });
    });

    // 타 캠프(겸직)에 이미 출근이 확정·저장된 날짜는 이중 배정을 막기 위해 현재 캠프에서 출근 불가(휴무) 처리합니다.
    activeEmployees.forEach(function (employee) {
        const busyDates = externalBusyDatesByEmployee[String(employee.id)];
        if (!Array.isArray(busyDates) || busyDates.length === 0) return;
        busyDates.forEach(function (dateKey) {
            if (!allDateKeys.has(dateKey)) return;
            if (!allOffs[dateKey]) allOffs[dateKey] = [];
            if (!containsId(allOffs[dateKey], employee.id)) {
                allOffs[dateKey].push(employee.id);
            }
        });
    });

    fixedDaysOff.forEach(function (off) {
        if (!off || !off.date || off.employee_id == null) return;
        const dateKey = String(off.date).slice(0, 10);
        if (!allDateKeys.has(dateKey)) return;
        if (!allOffs[dateKey]) allOffs[dateKey] = [];
        if (!containsId(allOffs[dateKey], off.employee_id)) {
            allOffs[dateKey].push(off.employee_id);
        }
    });

    // 직원 설정에서 지정한 고정 휴무 요일을 먼저 반영합니다.
    // 일반 패턴은 매주 같은 요일을, 격주 패턴은 짧은 주/긴 주별 설정을 적용합니다.
    // 요일 번호: 0=일요일, 1=월요일 ... 6=토요일
    activeEmployees.forEach(function (employee) {
        const normalizeWeekdays = function (values) {
            return Array.isArray(values)
                ? Array.from(new Set(values.map(Number).filter(function (day) {
                    return Number.isInteger(day) && day >= 0 && day <= 6;
                })))
                : [];
        };

        const commonFixedWeekdays = normalizeWeekdays(employee.fixedOffWeekdays);
        const fixedByWeek = employee.fixedOffWeekdaysByWeek;
        const employeePattern = String(employee.pattern || employee.work_pattern || '');
        const usesAlternatingWeeks = employeePattern.includes('격주') &&
            fixedByWeek && typeof fixedByWeek === 'object';

        weeks.forEach(function (weekDates, weekIndex) {
            let fixedOffWeekdays = commonFixedWeekdays;

            if (usesAlternatingWeeks) {
                const workDaysThisWeek = getWorkDaysForWeek(employee, weekIndexOffset + weekIndex);
                const match = employeePattern.match(/[1-6]/);
                const targetDays = match ? Number(match[0]) : 6;
                const isShortWorkWeek = workDaysThisWeek === targetDays;
                const selectedWeekdays = isShortWorkWeek ? fixedByWeek.shortWeek : fixedByWeek.longWeek;
                fixedOffWeekdays = normalizeWeekdays(selectedWeekdays);
            }

            if (fixedOffWeekdays.length === 0) return;

            weekDates.forEach(function (dateKey) {
                const match = String(dateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                if (!match) return;
                const weekday = new Date(
                    Number(match[1]),
                    Number(match[2]) - 1,
                    Number(match[3])
                ).getDay();
                if (!fixedOffWeekdays.includes(weekday)) return;

                if (!allOffs[dateKey]) allOffs[dateKey] = [];
                if (!containsId(allOffs[dateKey], employee.id)) {
                    allOffs[dateKey].push(employee.id);
                }
            });
        });
    });

    // 백업 직원의 휴무부터 배치해 대체 가능 인원을 먼저 확보합니다.
    const patternOrder = substitutes.concat(baseEmployees);
    patternOrder.forEach(function (employee) {
        const externalBusySet = new Set(
            Array.isArray(externalBusyDatesByEmployee[String(employee.id)])
                ? externalBusyDatesByEmployee[String(employee.id)]
                : []
        );

        weeks.forEach(function (weekDates, weekIndex) {
            const rawWorkDays = getWorkDaysForWeek(employee, weekIndexOffset + weekIndex);
            // 타 캠프(겸직)에서 이번 주 이미 확정/저장된 출근일수 또는 미생성 겸직 팀의 사전 예약 지원일수만큼
            // 현재 캠프의 목표 근무일수를 차감하여, 어느 캠프를 먼저 생성해도 총 근무일수와 휴무일을 보장합니다.
            const externalWorkDaysInWeek = weekDates.filter(function (dateKey) {
                return externalBusySet.has(dateKey);
            }).length;
            const reservedDays = Math.max(0, Number(reservedExternalDaysByEmployee[String(employee.id)] || 0));
            const effectiveExternalDays = Math.max(externalWorkDaysInWeek, reservedDays);
            const workDays = Math.max(0, rawWorkDays - effectiveExternalDays);
            const targetOffCount = Math.max(0, weekDates.length - Math.min(workDays, weekDates.length));
            if (rawWorkDays >= 7) {
                warnings.push(
                    '[휴무 없음 경고] ' + employee.name + ': ' + weekDates[0] +
                    ' 주간은 격주 6일 패턴에 따라 7일 근무 기준(휴무 0일)이 됩니다. ' +
                    '7일 연속 근무는 허용되지 않으므로 고정 휴무를 지정하거나 근무 패턴을 조정하세요.'
                );
            }
            const alreadyOffCount = weekDates.filter(function (dateKey) {
                return containsId(allOffs[dateKey] || [], employee.id);
            }).length;

            // 고정 휴무일이 격주 패턴의 목표 휴무일보다 많으면 실제 근무일이 목표보다 줄어듭니다.
            if (alreadyOffCount > targetOffCount) {
                warnings.push(
                    '[고정 휴무와 근무 패턴 충돌] ' + employee.name + ': ' + weekDates[0] +
                    ' 주간은 목표 ' + workDays + '일 근무지만 고정 휴무가 ' + alreadyOffCount +
                    '일 지정되어 실제 근무일이 ' + (weekDates.length - alreadyOffCount) +
                    '일로 줄어듭니다.'
                );
            }

            let remainingOffs = Math.max(0, targetOffCount - alreadyOffCount);
            if (remainingOffs === 0) return;

            const candidateDates = weekDates.filter(function (dateKey) {
                return !containsId(allOffs[dateKey] || [], employee.id);
            }).sort(function (a, b) {
                const aCoverage = getAvailableSubstituteCount(a, employee.team_id, substitutes, allOffs);
                const bCoverage = getAvailableSubstituteCount(b, employee.team_id, substitutes, allOffs);
                const aBaseOffs = getBaseOffCount(a, employee.team_id, baseEmployees, allOffs);
                const bBaseOffs = getBaseOffCount(b, employee.team_id, baseEmployees, allOffs);
                const aSubOffs = getTeamSubOffCount(a, employee.team_id, substitutes, allOffs);
                const bSubOffs = getTeamSubOffCount(b, employee.team_id, substitutes, allOffs);
                const aScore = getEmployeeType(employee) === 'base'
                    ? (aCoverage - aBaseOffs)
                    : (-aBaseOffs * 10 - aSubOffs * 2);
                const bScore = getEmployeeType(employee) === 'base'
                    ? (bCoverage - bBaseOffs)
                    : (-bBaseOffs * 10 - bSubOffs * 2);
                return bScore - aScore || a.localeCompare(b);
            });

            candidateDates.forEach(function (dateKey) {
                if (remainingOffs <= 0) return;

                // 휴무는 백업 인원이 부족해도 일정에 지정합니다.
                // 백업 배정은 아래 검증에서 별도 경고로 알려 근무자의 휴무가 사라지지 않게 합니다.

                if (!allOffs[dateKey]) allOffs[dateKey] = [];
                if (!containsId(allOffs[dateKey], employee.id)) {
                    allOffs[dateKey].push(employee.id);
                    remainingOffs -= 1;
                }
            });

            if (remainingOffs > 0) {
                warnings.push(
                    '[휴무 패턴 미충족] ' + employee.name + ': ' + weekDates[0] +
                    ' 주간에 휴무 ' + remainingOffs + '일을 추가 배정하지 못했습니다. 백업 인원을 확인하세요.'
                );
            }
        });
    });

    const totalHistorySubCount = substitutes.length > 0
        ? Math.floor(substituteWorkHistory.length / substitutes.length)
        : 0;
    const sortedDateKeys = Array.from(allDateKeys).sort();

    sortedDateKeys.forEach(function (dateKey) {
        const offIds = allOffs[dateKey] || [];
        const baseOffEmployees = baseEmployees.filter(function (employee) {
            return containsId(offIds, employee.id);
        });
        const subOffEmployees = substitutes.filter(function (employee) {
            return containsId(offIds, employee.id);
        });

        scheduleResult[dateKey] = {
            date: dateKey,
            offs: baseOffEmployees.map(function (employee) { return employee.name; }),
            subOffs: subOffEmployees.map(function (employee) { return employee.name; }),
            offEmployeeIds: offIds.slice(),
            subs: [],
            status: 'ok'
        };

        baseOffEmployees.forEach(function (baseEmployee) {
            const assignedSubstitutes = scheduleResult[dateKey].subs;
            const coverageNeed = getUncoveredRouteNamesForOffBase(
                baseEmployee,
                routes,
                offIds,
                assignedSubstitutes
            );
            if (!coverageNeed.needsBackup) {
                return;
            }
            const candidates = getValidSubstitutes(
                baseEmployee,
                dateKey,
                substitutes,
                substitutePermissions,
                allOffs,
                assignedSubstitutes
            );

            if (candidates.length === 0) {
                scheduleResult[dateKey].status = 'error';
                warnings.push(
                    '[백업 인원 확인 필요] ' + dateKey + ': ' + baseEmployee.name +
                    ' 담당 노선을 맡을 수 있는 근무 가능 백업이 없습니다.'
                );
                return;
            }

            let bestSubstitute = null;
            let highestScore = -Infinity;
            candidates.forEach(function (substitute) {
                const score = calculateSubstituteScore(
                    substitute,
                    baseEmployee,
                    substituteWorkHistory,
                    totalHistorySubCount
                );
                if (score > highestScore) {
                    highestScore = score;
                    bestSubstitute = substitute;
                }
            });

            if (bestSubstitute) {
                assignedSubstitutes.push({
                    subId: bestSubstitute.id,
                    subName: bestSubstitute.name,
                    targetBaseId: baseEmployee.id,
                    targetBaseName: baseEmployee.name,
                    routeName: coverageNeed.routeName || getEmployeeRouteName(baseEmployee),
                    score: highestScore
                });
            }
        });
    });

    return {
        schedule: scheduleResult,
        warnings: Array.from(new Set(warnings))
    };
}

function getEmployeeType(employee) {
    const rawType = String(employee.type || employee.employee_type || employee.employeeType || '').toLowerCase();
    if (rawType === 'standby' || rawType === 'reserve' || rawType === '예비') return 'standby';
    if (rawType === 'sub' || rawType === 'substitute' || rawType === 'backup' || rawType === '대체') return 'sub';
    if (rawType === 'base' || rawType === 'fixed' || rawType === 'fixed_employee' || rawType === '고정') return 'base';
    return 'base';
}

function getWorkDaysForWeek(employee, weekIndex) {
    // 직원관리에서 저장한 pattern을 우선 사용하고, 예전 데이터의 work_pattern은 보조로 읽습니다.
    const pattern = String(employee.pattern || employee.work_pattern || '');
    const match = pattern.match(/[1-6]/);
    const parsedDays = match ? Number(match[0]) : 6;

    // '격주 N일'은 N일 근무 주와 N+1일 근무 주를 번갈아 적용합니다.
    // 격주 짝을 맺은 직원은 biweeklyWeekOffset(0/1)으로 서로 반대 주기를 가집니다.
    // 주차는 1970-01-04(일요일) 기준으로 고정해 월이 바뀌어도 교대가 유지됩니다.
    if (pattern.includes('격주')) {
        const targetDays = Math.min(6, Math.max(1, parsedDays));
        const alternateDays = targetDays + 1;
        const phaseOffset = Number(employee.biweeklyWeekOffset) === 1 ? 1 : 0;
        return Math.abs((weekIndex + phaseOffset) % 2) === 0 ? alternateDays : targetDays;
    }
    return Math.min(6, Math.max(1, parsedDays));
}

function getWeeksInMonth(year, month) {
    const weeks = [];
    let currentWeek = [];
    const daysInMonth = new Date(year, month, 0).getDate();

    for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(year, month - 1, day);
        currentWeek.push(formatDate(year, month, day));
        if (date.getDay() === 6 || day === daysInMonth) {
            weeks.push(currentWeek);
            currentWeek = [];
        }
    }
    return weeks;
}

function getValidSubstitutes(baseEmployee, dateKey, substitutes, permissions, allOffs, alreadyAssignedSubs) {
    return substitutes.filter(function (substitute) {
        if (String(substitute.team_id) !== String(baseEmployee.team_id)) return false;
        if (containsId(allOffs[dateKey] || [], substitute.id)) return false;
        if (alreadyAssignedSubs.some(function (item) {
            return String(item.subId) === String(substitute.id);
        })) return false;
        return isSubstituteAllowedForBase(substitute, baseEmployee, permissions);
    });
}

function isSubstituteAllowedForBase(substitute, baseEmployee, permissions) {
    const explicitRulesForSub = permissions.filter(function (permission) {
        return String(permission.substitute_employee_id) === String(substitute.id);
    });

    if (explicitRulesForSub.length > 0) {
        return explicitRulesForSub.some(function (permission) {
            return String(permission.base_employee_id) === String(baseEmployee.id);
        });
    }

    const target = String(substitute.target || '').trim().toLowerCase();
    if (!target) return true;

    const routeName = getEmployeeRouteName(baseEmployee).toLowerCase();
    const baseName = String(baseEmployee.name || '').toLowerCase();
    const broadScopeWords = ['전지역', '전체', '모든', '백업', '대체', '팀 전체', 'all'];
    if (broadScopeWords.some(function (word) { return target.indexOf(word) >= 0; })) return true;

    return target.indexOf(baseName) >= 0 || (routeName && routeName !== '미지정' && target.indexOf(routeName) >= 0);
}

function calculateSubstituteScore(substitute, baseEmployee, history, averageHistory) {
    const ownHistory = history.filter(function (item) {
        return String(item.substitute_employee_id) === String(substitute.id);
    });
    let totalCount = ownHistory.length;
    if (substitute.is_new) totalCount = averageHistory + totalCount;

    const specificTargetCount = history.filter(function (item) {
        return String(item.substitute_employee_id) === String(substitute.id) &&
            String(item.base_employee_id) === String(baseEmployee.id);
    }).length;

    return (totalCount * WEIGHTS.TOTAL_COUNT) + (specificTargetCount * WEIGHTS.SPECIFIC_TARGET);
}

function getAvailableSubstituteCount(dateKey, teamId, substitutes, allOffs) {
    return substitutes.filter(function (substitute) {
        return String(substitute.team_id) === String(teamId) &&
            !containsId(allOffs[dateKey] || [], substitute.id);
    }).length;
}

function getBaseOffCount(dateKey, teamId, baseEmployees, allOffs) {
    return baseEmployees.filter(function (employee) {
        return String(employee.team_id) === String(teamId) &&
            containsId(allOffs[dateKey] || [], employee.id);
    }).length;
}

function getTeamSubOffCount(dateKey, teamId, substitutes, allOffs) {
    return substitutes.filter(function (substitute) {
        return String(substitute.team_id) === String(teamId) &&
            containsId(allOffs[dateKey] || [], substitute.id);
    }).length;
}

function containsId(ids, targetId) {
    return (ids || []).some(function (id) {
        if (id && typeof id === 'object') {
            id = id.employeeId || id.employee_id || id.id;
        }
        return String(id) === String(targetId);
    });
}

function getEmployeeRouteName(employee) {
    const route = employee.route || employee.routeName || employee.route_name || '';
    return String(route || '미지정');
}

/**
 * 노선에 배정된 모든 직원 ID 목록을 반환합니다(assigned_emp_ids 우선, 없으면 assigned_emp_id).
 */
function getRouteAssignedIds(route) {
    if (!route || typeof route !== 'object') return [];
    const list = Array.isArray(route.assigned_emp_ids)
        ? route.assigned_emp_ids
        : (route.assigned_emp_id != null && route.assigned_emp_id !== '' ? [route.assigned_emp_id] : []);
    return list.filter(function (id) { return id != null && String(id).trim() !== ''; });
}

/**
 * 휴무 중인 고정 기사가 해당 날짜에 백업 투입이 필요한 노선 목록을 계산합니다.
 * - 일반 노선 및 'backup_each' 공동 노선: 휴무한 기사마다 각각 백업 배정
 * - 'solo_cover' 공동 노선: 같은 노선의 공동 담당자 중 출근 중인 기사가 있으면 백업 생략,
 *   전원 휴무인 경우에도 이미 다른 백업이 해당 노선을 맡았다면 중복 배정하지 않음
 */
function getUncoveredRouteNamesForOffBase(baseEmployee, routes, offIds, assignedSubstitutes) {
    const teamRoutes = (Array.isArray(routes) ? routes : []).filter(function (rt) {
        if (!rt) return false;
        if (baseEmployee.team_id != null && baseEmployee.team_id !== '' && rt.team_id != null && rt.team_id !== '') {
            if (String(rt.team_id) !== String(baseEmployee.team_id)) return false;
        }
        return getRouteAssignedIds(rt).some(function (id) { return String(id) === String(baseEmployee.id); });
    });

    if (teamRoutes.length === 0) {
        return { needsBackup: true, routeName: getEmployeeRouteName(baseEmployee) };
    }

    const neededRouteNames = [];
    teamRoutes.forEach(function (rt) {
        const rtName = String(rt.name || '').trim();
        if (!rtName) return;
        const assignedIds = getRouteAssignedIds(rt);
        const isSoloCover = assignedIds.length >= 2 && rt.sharedOffPolicy === 'solo_cover';
        if (isSoloCover) {
            const hasWorkingCoDriver = assignedIds.some(function (coId) {
                return String(coId) !== String(baseEmployee.id) && !containsId(offIds, coId);
            });
            if (hasWorkingCoDriver) return;

            const alreadyCoveredByBackup = (Array.isArray(assignedSubstitutes) ? assignedSubstitutes : []).some(function (subItem) {
                return String(subItem.routeName || '')
                    .split(',')
                    .some(function (part) { return part.trim() === rtName; });
            });
            if (alreadyCoveredByBackup) return;
        }
        neededRouteNames.push(rtName);
    });

    if (neededRouteNames.length === 0) {
        return { needsBackup: false, routeName: '' };
    }
    return { needsBackup: true, routeName: neededRouteNames.join(', ') };
}

function parseDateInput(value) {
    if (value instanceof Date) {
        return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    if (typeof value === 'string') {
        const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
    if (value == null) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getSunday(date) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    result.setDate(result.getDate() - result.getDay());
    return result;
}

function getStableWeekIndex(sunday) {
    const weekMilliseconds = 7 * 24 * 60 * 60 * 1000;
    const currentSundayUtc = Date.UTC(sunday.getFullYear(), sunday.getMonth(), sunday.getDate());
    const anchorSundayUtc = Date.UTC(1970, 0, 4);
    return Math.floor((currentSundayUtc - anchorSundayUtc) / weekMilliseconds);
}

function formatDate(year, month, day) {
    return String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

/**
 * Rebuilds one day after a manager manually changes an employee's off status.
 * Keeps still-valid assignments, then uses the same permission and historical
 * workload score as the automatic generator for newly uncovered routes.
 */
export function rebalanceWeeklyScheduleDay(options = {}) {
    const dateKey = String(options.dateKey || '');
    const employees = (options.employees || []).filter(function (employee) {
        return employee && employee.active !== false;
    });
    const permissions = options.substitutePermissions || [];
    const history = options.substituteWorkHistory || [];
    const existingRecord = options.existingRecord || {};
    const requestedOffIds = Array.from(new Map(
        (options.offEmployeeIds || []).map(function (id) {
            const normalized = id && typeof id === 'object'
                ? (id.employeeId || id.employee_id || id.id)
                : id;
            return [String(normalized), normalized];
        })
    ).values());

    const baseEmployees = employees.filter(function (employee) {
        return getEmployeeType(employee) === 'base';
    });
    const substitutes = employees.filter(function (employee) {
        return getEmployeeType(employee) === 'sub';
    });
    const baseOffEmployees = baseEmployees.filter(function (employee) {
        return containsId(requestedOffIds, employee.id);
    });
    const subOffEmployees = substitutes.filter(function (employee) {
        return containsId(requestedOffIds, employee.id);
    });
    const allOffs = {};
    allOffs[dateKey] = requestedOffIds;
    const assignments = [];
    const assignedIds = [];

    // Keep valid assignments first so changing one person's day does not
    // unnecessarily reshuffle every other route.
    baseOffEmployees.forEach(function (baseEmployee) {
        const existing = (Array.isArray(existingRecord.subs) ? existingRecord.subs : [])
            .find(function (assignment) {
                return String(assignment.targetBaseId) === String(baseEmployee.id);
            });
        if (!existing) return;

        const backup = substitutes.find(function (employee) {
            return String(employee.id) === String(existing.subId);
        });
        if (!backup ||
            containsId(requestedOffIds, backup.id) ||
            containsId(assignedIds, backup.id) ||
            !isSubstituteAllowedForBase(backup, baseEmployee, permissions)) {
            return;
        }

        assignments.push(existing);
        assignedIds.push(backup.id);
    });

    const averageHistory = substitutes.length > 0
        ? Math.floor(history.length / substitutes.length)
        : 0;
    const warnings = [];

    baseOffEmployees.forEach(function (baseEmployee) {
        const alreadyCovered = assignments.some(function (assignment) {
            return String(assignment.targetBaseId) === String(baseEmployee.id);
        });
        if (alreadyCovered) return;

        const candidates = getValidSubstitutes(
            baseEmployee,
            dateKey,
            substitutes,
            permissions,
            allOffs,
            assignments
        ).sort(function (a, b) {
            const scoreA = calculateSubstituteScore(a, baseEmployee, history, averageHistory);
            const scoreB = calculateSubstituteScore(b, baseEmployee, history, averageHistory);
            return scoreB - scoreA ||
                String(a.name || a.id).localeCompare(String(b.name || b.id), 'ko');
        });

        const chosen = candidates[0];
        if (!chosen) {
            warnings.push(
                '[백업 인원 확인 필요] ' + dateKey + ': ' + baseEmployee.name +
                ' 휴무가 지정됐지만 허용 범위와 근무 가능 조건을 만족하는 백업이 없습니다.'
            );
            return;
        }

        assignments.push({
            subId: chosen.id,
            subName: chosen.name,
            targetBaseId: baseEmployee.id,
            targetBaseName: baseEmployee.name,
            routeName: getEmployeeRouteName(baseEmployee),
            score: calculateSubstituteScore(chosen, baseEmployee, history, averageHistory)
        });
        assignedIds.push(chosen.id);
    });

    const nextRecord = Object.assign({}, existingRecord, {
        date: dateKey,
        offEmployeeIds: requestedOffIds,
        offs: baseOffEmployees.map(function (employee) { return employee.name; }),
        subOffs: subOffEmployees.map(function (employee) { return employee.name; }),
        subs: assignments,
        status: warnings.length > 0 ? 'error' : 'ok'
    });

    return {
        record: nextRecord,
        warnings: warnings
    };
}

/**
 * Pre-confirmation checks for alternating work patterns, missing days,
 * duplicate backup assignments, invalid backup eligibility and route coverage.
 */
export function validateWeeklySchedule(options = {}) {
    const startDate = parseDateInput(options.weekStart);
    if (!startDate || Number.isNaN(startDate.getTime())) {
        return ['[근무표 검증] 주 시작 날짜가 올바르지 않습니다.'];
    }

    const sunday = getSunday(startDate);
    const weekDates = Array.from({ length: 7 }, function (_, index) {
        const date = new Date(sunday);
        date.setDate(sunday.getDate() + index);
        return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
    });
    const schedule = options.schedule || {};
    const employees = (options.employees || []).filter(function (employee) {
        return employee && employee.active !== false;
    });
    const permissions = options.substitutePermissions || [];
    const warnings = [];
    const weekIndex = getStableWeekIndex(sunday);

    weekDates.forEach(function (dateKey) {
        if (!schedule[dateKey]) {
            warnings.push('[주간 일정 누락] ' + dateKey + ': 일정이 생성되지 않았습니다.');
        }
    });

    employees.filter(function (employee) {
        return String(employee.pattern || employee.work_pattern || '').includes('격주');
    }).forEach(function (employee) {
        const expectedWorkDays = getWorkDaysForWeek(employee, weekIndex);
        const actualOffDays = weekDates.filter(function (dateKey) {
            return containsId(
                Array.isArray(schedule[dateKey]?.offEmployeeIds) ? schedule[dateKey].offEmployeeIds : [],
                employee.id
            );
        }).length;
        const actualWorkDays = 7 - actualOffDays;
        if (actualWorkDays !== expectedWorkDays) {
            warnings.push(
                '[격주 근무 검증] ' + employee.name + ': ' + dateKeyForWeek(sunday) +
                ' 주간 목표 ' + expectedWorkDays + '일 근무, 현재 ' + actualWorkDays +
                '일 근무입니다. 격주 짝과 휴무 지정 상태를 확인하세요.'
            );
        }
    });

    weekDates.forEach(function (dateKey) {
        const day = schedule[dateKey];
        if (!day) return;

        const offIds = Array.isArray(day.offEmployeeIds) ? day.offEmployeeIds : [];
        const assignments = Array.isArray(day.subs) ? day.subs : [];
        const baseEmployees = employees.filter(function (employee) {
            return getEmployeeType(employee) === 'base';
        });
        const substitutes = employees.filter(function (employee) {
            return getEmployeeType(employee) === 'sub';
        });
        const assignedIds = [];

        assignments.forEach(function (assignment) {
            const backup = substitutes.find(function (employee) {
                return String(employee.id) === String(assignment.subId);
            });
            const target = baseEmployees.find(function (employee) {
                return String(employee.id) === String(assignment.targetBaseId);
            });

            if (!backup) {
                warnings.push(
                    '[백업 배정 오류] ' + dateKey + ': 등록되지 않았거나 비활성인 백업 직원이 배정되어 있습니다.'
                );
                return;
            }
            if (containsId(offIds, backup.id)) {
                warnings.push(
                    '[백업 배정 충돌] ' + dateKey + ': ' + backup.name + ' 직원이 휴무인데 백업으로 배정되어 있습니다.'
                );
            }
            if (assignedIds.some(function (id) { return String(id) === String(backup.id); })) {
                warnings.push(
                    '[백업 중복 배정] ' + dateKey + ': ' + backup.name + ' 직원이 같은 날 여러 노선에 배정되어 있습니다.'
                );
            }
            assignedIds.push(backup.id);

            if (!target || !containsId(offIds, target.id)) {
                warnings.push(
                    '[백업 배정 대상 오류] ' + dateKey + ': 휴무가 아닌 직원에게 백업이 배정되어 있습니다.'
                );
            } else if (!isSubstituteAllowedForBase(backup, target, permissions)) {
                warnings.push(
                    '[백업 노선 권한 오류] ' + dateKey + ': ' + backup.name +
                    ' 직원은 ' + target.name + ' 담당 노선을 대체할 수 없습니다.'
                );
            }
        });

        baseEmployees.filter(function (employee) {
            return containsId(offIds, employee.id);
        }).forEach(function (employee) {
            const count = assignments.filter(function (assignment) {
                return String(assignment.targetBaseId) === String(employee.id);
            }).length;
            if (count === 0) {
                warnings.push(
                    '[백업 인원 확인 필요] ' + dateKey + ': ' + employee.name +
                    ' 담당 노선에 배정 가능한 백업이 없습니다.'
                );
            } else if (count > 1) {
                warnings.push(
                    '[백업 중복 배정] ' + dateKey + ': ' + employee.name +
                    ' 담당 노선에 백업이 여러 명 배정되어 있습니다.'
                );
            }
        });
    });

    return Array.from(new Set(warnings));
}

function dateKeyForWeek(sunday) {
    return formatDate(sunday.getFullYear(), sunday.getMonth() + 1, sunday.getDate());
}

/**
 * Sanitizes a copied weekly schedule against the current active roster.
 * Stale employee IDs are removed and backup assignments are rebalanced
 * before a previous week or a saved template is used as a new draft.
 */
export function prepareCopiedWeeklySchedule(options = {}) {
    const employees = (options.employees || []).filter(function (employee) {
        return employee && employee.active !== false;
    });
    const activeById = new Map(employees.map(function (employee) {
        return [String(employee.id), employee];
    }));
    const permissions = options.substitutePermissions || [];
    const history = options.substituteWorkHistory || [];
    const sourceSchedule = options.schedule || {};
    const schedule = {};
    const allocationWarnings = [];

    Object.entries(sourceSchedule).forEach(function ([dateKey, dayRecord]) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !dayRecord || typeof dayRecord !== 'object') {
            return;
        }

        let sourceOffIds = [];
        if (Array.isArray(dayRecord.offEmployeeIds)) {
            sourceOffIds = dayRecord.offEmployeeIds.map(function (item) {
                return item && typeof item === 'object'
                    ? (item.employeeId || item.employee_id || item.id)
                    : item;
            });
        } else {
            const offNames = []
                .concat(Array.isArray(dayRecord.offs) ? dayRecord.offs : [])
                .concat(Array.isArray(dayRecord.subOffs) ? dayRecord.subOffs : []);
            sourceOffIds = employees
                .filter(function (employee) {
                    return offNames.some(function (item) {
                        const name = item && typeof item === 'object'
                            ? (item.name || item.employeeName)
                            : item;
                        return name != null && String(name) === String(employee.name);
                    });
                })
                .map(function (employee) { return employee.id; });
        }

        const validOffIds = Array.from(new Set(
            sourceOffIds
                .filter(function (id) {
                    return id != null && activeById.has(String(id));
                })
                .map(function (id) {
                    return activeById.get(String(id)).id;
                })
        ));

        const result = rebalanceWeeklyScheduleDay({
            dateKey: dateKey,
            employees: employees,
            offEmployeeIds: validOffIds,
            existingRecord: dayRecord,
            substitutePermissions: permissions,
            substituteWorkHistory: history
        });

        schedule[dateKey] = result.record;
        allocationWarnings.push.apply(allocationWarnings, result.warnings);
    });

    const staleWarningPrefixes = [
        '[백업 인원 확인 필요]',
        '[백업 배정 오류]',
        '[백업 배정 충돌]',
        '[백업 중복 배정]',
        '[백업 배정 대상 오류]',
        '[백업 노선 권한 오류]',
        '[격주 근무 검증]',
        '[주간 일정 누락]'
    ];
    const retainedWarnings = (Array.isArray(options.warnings) ? options.warnings : [])
        .filter(function (warning) {
            const value = String(warning);
            return !staleWarningPrefixes.some(function (prefix) {
                return value.startsWith(prefix);
            });
        });

    const weekStart = options.weekStart ||
        Object.keys(schedule).filter(function (date) {
            return /^\d{4}-\d{2}-\d{2}$/.test(date);
        }).sort()[0];

    const validationWarnings = validateWeeklySchedule({
        weekStart: weekStart,
        schedule: schedule,
        employees: employees,
        substitutePermissions: permissions
    });

    return {
        schedule: schedule,
        warnings: Array.from(new Set(
            retainedWarnings.concat(allocationWarnings, validationWarnings)
        ))
    };
}
