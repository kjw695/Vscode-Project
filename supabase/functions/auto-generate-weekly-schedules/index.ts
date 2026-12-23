// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateWeeklySchedule } from "./schedulingEngine.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function pad2(val: number) {
  return String(val).padStart(2, "0");
}

function formatDateKey(date: Date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

// 현재 한국 시각(KST, UTC+9) 기준 요일(0=일~6=토), 시각(0~23), 다가오는 다음 주(일~토) 계산
function getKstClockAndNextWeek(now = new Date()) {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const kstDate = new Date(kstMs);
  const kstWeekday = kstDate.getUTCDay();
  const kstHour = kstDate.getUTCHours();

  // 이번 주 일요일을 구한 뒤 +7일 = 다가오는 다음 주 일요일
  const thisSunday = new Date(Date.UTC(kstDate.getUTCFullYear(), kstDate.getUTCMonth(), kstDate.getUTCDate() - kstWeekday));
  const nextSunday = new Date(thisSunday.getTime() + 7 * 24 * 60 * 60 * 1000);
  const nextSaturday = new Date(nextSunday.getTime() + 6 * 24 * 60 * 60 * 1000);

  const weekDateKeys: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    weekDateKeys.push(formatDateKey(new Date(nextSunday.getTime() + i * 24 * 60 * 60 * 1000)));
  }

  return {
    kstWeekday,
    kstHour,
    nextWeekStart: formatDateKey(nextSunday),
    nextWeekEnd: formatDateKey(nextSaturday),
    weekDateKeys,
  };
}

function getTeamShiftLabel(team: Record<string, unknown>) {
  const shift = String(team?.shift || team?.workShift || team?.work_shift || "").toLowerCase();
  return shift === "night" || shift === "야간" ? "야간" : "주간";
}

function getTeamDisplayName(team: Record<string, unknown>) {
  return [team?.region || "기본 지역", getTeamShiftLabel(team), team?.name || "이름 없는 팀"].join(" · ");
}

function getEmployeeType(emp: Record<string, unknown>) {
  const type = String(emp?.type || emp?.employee_type || emp?.employeeType || "").toLowerCase();
  if (["standby", "reserve", "예비"].includes(type)) return "standby";
  return ["sub", "substitute", "backup", "대체", "백업"].includes(type) ? "sub" : "base";
}

function getEmployeeRoute(emp: Record<string, unknown>, routes: Record<string, unknown>[]) {
  if (!emp) return "미지정";
  if (emp._isSupportMember) return "겸직 지원";
  if (getEmployeeType(emp) === "standby") return "비상 대기";
  const teamScopedRoutes = (routes || []).filter((rt) => {
    if (emp.team_id != null && emp.team_id !== "" && rt.team_id != null && rt.team_id !== "") {
      return String(rt.team_id) === String(emp.team_id);
    }
    return true;
  });
  const assigned = teamScopedRoutes.filter((rt) => {
    const assignedIds = Array.isArray(rt.assigned_emp_ids)
      ? rt.assigned_emp_ids
      : (rt.assigned_emp_id != null && rt.assigned_emp_id !== "" ? [rt.assigned_emp_id] : []);
    return assignedIds.some((id) => String(id) === String(emp.id));
  });
  if (assigned.length > 0) return assigned.map((r) => String(r.name || "")).filter(Boolean).join(", ");
  if (getEmployeeType(emp) === "sub") return "백업";
  if (teamScopedRoutes.length > 0) return "미지정";
  return String(emp.route || emp.routeName || emp.route_name || "미지정");
}

function isOffRecord(record: Record<string, unknown>, emp: Record<string, unknown>) {
  if (!record || !emp) return false;
  const ids = Array.isArray(record.offEmployeeIds) ? record.offEmployeeIds : [];
  if (ids.some((item) => {
    const id = item && typeof item === "object" ? (item.employeeId || item.employee_id || item.id) : item;
    return String(id) === String(emp.id);
  })) return true;
  const names = [
    ...(Array.isArray(record.offs) ? record.offs : []),
    ...(Array.isArray(record.subOffs) ? record.subOffs : []),
  ];
  return names.some((item) => {
    if (item && typeof item === "object") {
      return String(item.employeeId || item.id || "") === String(emp.id) ||
        String(item.name || "") === String(emp.name || "");
    }
    return String(item) === String(emp.id) || String(item) === String(emp.name);
  });
}

async function processOrganization(
  adminClient: ReturnType<typeof createClient>,
  configRow: Record<string, unknown>,
  nextWeekStart: string,
  nextWeekEnd: string,
  weekDateKeys: string[],
  actorUserIdOverride: string | null = null,
) {
  const orgId = String(configRow.organization_id);
  const autoConfirm = configRow.auto_confirm_when_no_warnings !== false;
  const disabledSet = new Set(
    (Array.isArray(configRow.disabled_team_ids) ? configRow.disabled_team_ids : []).map(String),
  );

  // 1) 회사 소유자 및 최신 관리자 데이터(팀·직원·노선) 조회
  const [{ data: orgRow }, { data: stateRow }, { data: existingRows }] = await Promise.all([
    adminClient.from("organizations").select("id, owner_id").eq("id", orgId).maybeSingle(),
    adminClient.from("organization_admin_state").select("teams, employees, routes, updated_by").eq("organization_id", orgId).maybeSingle(),
    adminClient.from("organization_weekly_schedules")
      .select("id, team_id, status, version, schedule")
      .eq("organization_id", orgId)
      .eq("week_start", nextWeekStart),
  ]);

  const actorUserId = actorUserIdOverride || stateRow?.updated_by || orgRow?.owner_id || null;
  if (!stateRow || !actorUserId) {
    return {
      organizationId: orgId,
      status: "skipped",
      reason: "관리자 데이터 또는 소유자 계정이 없습니다.",
      confirmedCount: 0,
      draftCount: 0,
      skippedCount: 0,
      teamResults: [],
    };
  }

  const teams = Array.isArray(stateRow.teams) ? stateRow.teams : [];
  const employees = Array.isArray(stateRow.employees) ? stateRow.employees : [];
  const routes = Array.isArray(stateRow.routes) ? stateRow.routes : [];
  const existingByTeamId = new Map<string, Record<string, unknown>>();
  (existingRows || []).forEach((row: Record<string, unknown>) => {
    existingByTeamId.set(String(row.team_id), row);
  });

  // 겸직 지원 인원이 투입되는 팀을 먼저 생성해 실제 지원 날짜를 확정한 뒤 주 소속 팀을 생성합니다.
  const orderedTeams = teams
    .filter((team: Record<string, unknown>) => !disabledSet.has(String(team.id)))
    .slice()
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
      const supA = employees.filter((e: Record<string, unknown>) =>
        e.active !== false && Array.isArray(e.supportTeamIds) && e.supportTeamIds.some((id: unknown) => String(id) === String(a.id)),
      ).length;
      const supB = employees.filter((e: Record<string, unknown>) =>
        e.active !== false && Array.isArray(e.supportTeamIds) && e.supportTeamIds.some((id: unknown) => String(id) === String(b.id)),
      ).length;
      return supB - supA;
    });

  // 이미 확정된 팀들의 출근일을 먼저 누적해 타 캠프 충돌을 방지합니다.
  const accumulatedBusyDatesByEmp: Record<string, string[]> = {};
  const addBusyDate = (empId: unknown, dKey: string) => {
    const key = String(empId);
    if (!accumulatedBusyDatesByEmp[key]) accumulatedBusyDatesByEmp[key] = [];
    if (!accumulatedBusyDatesByEmp[key].includes(dKey)) {
      accumulatedBusyDatesByEmp[key].push(dKey);
    }
  };

  const teamResults: Record<string, unknown>[] = [];
  let confirmedCount = 0;
  let draftCount = 0;
  let skippedCount = 0;

  for (const teamObj of orderedTeams) {
    const teamIdStr = String(teamObj.id);
    const teamLabel = getTeamDisplayName(teamObj);
    const existing = existingByTeamId.get(teamIdStr);

    // 이미 확정된 팀은 덮어쓰지 않고 건너뜁니다.
    if (existing && existing.status === "confirmed") {
      skippedCount += 1;
      teamResults.push({
        teamId: teamIdStr,
        teamLabel,
        resultStatus: "skipped_confirmed",
        warningCount: 0,
      });
      // 확정된 팀의 출근일을 누적해 다음 팀과 충돌 방지
      const exSchedule = (existing.schedule || {}) as Record<string, Record<string, unknown>>;
      const exRoster = employees.filter((emp: Record<string, unknown>) =>
        emp.active !== false && (
          String(emp.team_id) === teamIdStr ||
          (Array.isArray(emp.supportTeamIds) && emp.supportTeamIds.some((id: unknown) => String(id) === teamIdStr))
        ),
      );
      weekDateKeys.forEach((dKey) => {
        const rec = exSchedule[dKey];
        if (!rec) return;
        exRoster.forEach((emp: Record<string, unknown>) => {
          if (!isOffRecord(rec, emp) && emp.type !== "standby") addBusyDate(emp.id, dKey);
        });
      });
      continue;
    }

    const roster = employees
      .filter((emp: Record<string, unknown>) => {
        if (emp.active === false) return false;
        const isPrimary = String(emp.team_id) === teamIdStr;
        const isSupport = Array.isArray(emp.supportTeamIds) &&
          emp.supportTeamIds.some((id: unknown) => String(id) === teamIdStr);
        return isPrimary || isSupport;
      })
      .map((emp: Record<string, unknown>) => {
        if (String(emp.team_id) === teamIdStr) return emp;
        return {
          ...emp,
          _isSupportMember: true,
          _primaryTeamId: emp.team_id,
          _originalType: emp.type,
          team_id: teamObj.id,
          type: "sub",
        };
      });

    if (roster.length === 0) {
      skippedCount += 1;
      teamResults.push({ teamId: teamIdStr, teamLabel, resultStatus: "skipped_empty", warningCount: 0 });
      continue;
    }

    const teamEmployeesWithRoutes = roster.map((emp: Record<string, unknown>) => {
      const effectiveType = emp._isSupportMember
        ? (emp.includeSupportInAutoSchedule ? "sub" : "standby")
        : emp.type;
      return {
        ...emp,
        type: effectiveType,
        team_id: teamObj.id,
        route: getEmployeeRoute(emp, routes),
      };
    });

    const result = generateWeeklySchedule({
      weekStart: nextWeekStart,
      employees: teamEmployeesWithRoutes,
      routes: routes.filter((rt) => String(rt.team_id) === String(teamObj.id)),
      substitutePermissions: [],
      fixedDaysOff: [],
      substituteWorkHistory: [],
      externalBusyDatesByEmployee: accumulatedBusyDatesByEmp,
    });

    // 겸직 지원자는 대타 배정이 없는 날 자동으로 휴무 처리합니다.
    const supportMembers = roster.filter((emp: Record<string, unknown>) => Boolean(emp._isSupportMember));
    const cleanedSchedule: Record<string, Record<string, unknown>> = { ...(result.schedule || {}) };
    if (supportMembers.length > 0) {
      Object.keys(cleanedSchedule).forEach((dKey) => {
        const rec = cleanedSchedule[dKey];
        if (!rec) return;
        const assignedSubIds = new Set(
          (Array.isArray(rec.subs) ? rec.subs : []).map((s: Record<string, unknown>) => String(s.subId)),
        );
        const nextOffIds = Array.isArray(rec.offEmployeeIds) ? rec.offEmployeeIds.slice() : [];
        const nextSubOffs = Array.isArray(rec.subOffs) ? rec.subOffs.slice() : [];
        let changed = false;
        supportMembers.forEach((supEmp: Record<string, unknown>) => {
          const idStr = String(supEmp.id);
          const alreadyOff = nextOffIds.some((id: unknown) => String(id) === idStr);
          if (!alreadyOff && !assignedSubIds.has(idStr)) {
            nextOffIds.push(supEmp.id);
            if (supEmp.name && !nextSubOffs.includes(supEmp.name)) nextSubOffs.push(supEmp.name);
            changed = true;
          }
        });
        if (changed) {
          cleanedSchedule[dKey] = { ...rec, offEmployeeIds: nextOffIds, subOffs: nextSubOffs };
        }
      });
    }

    // 생성된 출근일을 누적해 다음 팀과 충돌 방지
    weekDateKeys.forEach((dKey) => {
      const rec = cleanedSchedule[dKey];
      if (!rec) return;
      roster.forEach((emp: Record<string, unknown>) => {
        if (!isOffRecord(rec, emp) && emp.type !== "standby") addBusyDate(emp.id, dKey);
      });
    });

    const employeeDetails: Record<string, unknown> = {};
    roster.forEach((emp: Record<string, unknown>) => {
      employeeDetails[String(emp.id)] = {
        name: emp.name || "",
        type: emp.type || "base",
        route: getEmployeeRoute(emp, routes),
        pattern: emp.pattern || emp.work_pattern || "주 5일",
      };
    });

    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    // 안전 확정 모드: 경고가 0건일 때만 confirmed로 확정하고, 경고가 1건이라도 있으면 draft로 임시 저장합니다.
    const nextStatus = (autoConfirm && warnings.length === 0) ? "confirmed" : "draft";
    const nowIso = new Date().toISOString();
    const nextVersion = existing ? Number(existing.version || 1) + 1 : 1;

    const { error: upsertError } = await adminClient
      .from("organization_weekly_schedules")
      .upsert(
        {
          organization_id: orgId,
          team_id: teamIdStr,
          team_label: teamLabel,
          week_start: nextWeekStart,
          week_end: nextWeekEnd,
          status: nextStatus,
          version: nextVersion,
          schedule: cleanedSchedule,
          employee_details: employeeDetails,
          warnings,
          created_by: existing ? undefined : actorUserId,
          updated_by: actorUserId,
          confirmed_at: nextStatus === "confirmed" ? nowIso : null,
          updated_at: nowIso,
        },
        { onConflict: "organization_id,team_id,week_start" },
      );

    if (upsertError) {
      throw upsertError;
    }

    if (nextStatus === "confirmed") confirmedCount += 1;
    else draftCount += 1;

    teamResults.push({
      teamId: teamIdStr,
      teamLabel,
      resultStatus: nextStatus,
      warningCount: warnings.length,
    });
  }

  const runStatus = draftCount > 0 && confirmedCount > 0
    ? "partial"
    : (confirmedCount === 0 && draftCount === 0 ? "skipped" : (draftCount > 0 ? "partial" : "success"));

  const summary = {
    weekStart: nextWeekStart,
    weekEnd: nextWeekEnd,
    confirmedCount,
    draftCount,
    skippedCount,
    teamResults,
  };

  await adminClient
    .from("organization_auto_schedule_configs")
    .upsert(
      {
        organization_id: orgId,
        last_run_at: new Date().toISOString(),
        last_target_week_start: nextWeekStart,
        last_run_status: runStatus,
        last_run_summary: summary,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id" },
    );

  return { organizationId: orgId, status: runStatus, ...summary };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ success: false, error: "POST 요청만 허용됩니다." }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const cronSecret = Deno.env.get("AUTO_SCHEDULE_CRON_SECRET") ?? "";
  if (!url || !anon || !service) {
    return jsonResponse({ success: false, error: "서버 환경 변수가 누락되었습니다." }, 500);
  }

  const adminClient = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const headerCronSecret = request.headers.get("x-cron-secret") ?? "";
  const isCronCall = Boolean(
    (cronSecret && headerCronSecret === cronSecret) ||
    authorization === `Bearer ${service}`,
  );

  const { kstWeekday, kstHour, nextWeekStart, nextWeekEnd, weekDateKeys } = getKstClockAndNextWeek();

  try {
    // 1) 서버 크론 무인 자동 실행 모드
    if (isCronCall && body?.mode !== "manual") {
      const { data: configs, error: cfgError } = await adminClient
        .from("organization_auto_schedule_configs")
        .select("*")
        .eq("enabled", true)
        .eq("run_weekday", kstWeekday)
        .eq("run_hour", kstHour);

      if (cfgError) throw cfgError;

      const results = [];
      for (const cfg of (configs || [])) {
        // 같은 다음 주에 대해 이미 자동 실행을 마친 회사는 중복 실행하지 않습니다.
        if (cfg.last_target_week_start && String(cfg.last_target_week_start) >= nextWeekStart) {
          continue;
        }
        const res = await processOrganization(adminClient, cfg, nextWeekStart, nextWeekEnd, weekDateKeys);
        results.push(res);
      }

      return jsonResponse({
        success: true,
        mode: "cron",
        kstWeekday,
        kstHour,
        nextWeekStart,
        nextWeekEnd,
        processedCount: results.length,
        results,
      });
    }

    // 2) 로그인한 관리자의 즉시 수동/테스트 실행 모드
    if (!authorization.startsWith("Bearer ")) {
      return jsonResponse({ success: false, error: "로그인이 필요합니다." }, 401);
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user) {
      return jsonResponse({ success: false, error: "로그인 정보를 확인할 수 없습니다." }, 401);
    }

    const { data: profileRow } = await adminClient
      .from("profiles")
      .select("organization_id, role")
      .eq("id", user.id)
      .maybeSingle();

    const orgId = profileRow?.organization_id;
    if (!orgId) {
      return jsonResponse({ success: false, error: "소속된 회사가 없습니다." }, 400);
    }

    const { data: orgRow } = await adminClient
      .from("organizations")
      .select("owner_id")
      .eq("id", orgId)
      .maybeSingle();

    const isAdmin = orgRow?.owner_id === user.id ||
      ["owner", "admin", "manager"].includes(String(profileRow?.role || "").toLowerCase());
    if (!isAdmin) {
      return jsonResponse({ success: false, error: "관리자 권한이 필요합니다." }, 403);
    }

    const { data: cfgRow } = await adminClient
      .from("organization_auto_schedule_configs")
      .select("*")
      .eq("organization_id", orgId)
      .maybeSingle();

    const effectiveConfig = cfgRow || {
      organization_id: orgId,
      enabled: true,
      auto_confirm_when_no_warnings: true,
      disabled_team_ids: [],
    };

    const result = await processOrganization(
      adminClient,
      effectiveConfig,
      nextWeekStart,
      nextWeekEnd,
      weekDateKeys,
      user.id,
    );

    return jsonResponse({
      success: true,
      mode: "manual",
      result,
    });
  } catch (error) {
    console.error("[auto-generate-weekly-schedules] Error:", error);
    return jsonResponse(
      { success: false, error: error instanceof Error ? error.message : "자동 근무표 생성 중 오류가 발생했습니다." },
      500,
    );
  }
});
