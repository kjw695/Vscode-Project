// 홈 화면 상단/중단 요약 줄에 배치할 수 있는 8개 위젯 정의입니다.
export const HOME_WIDGET_IDS = [
    'workingDays',
    'dayOff',
    'remainingWork',
    'inspection',
    'dailyAvgIncome',
    'avgVolume',
    'totalVolume',
    'estimatedSalary'
];

export const HOME_WIDGET_META = {
    workingDays: {
        id: 'workingDays',
        label: '출근일',
        shortDesc: '이번 달 근무한 일수',
        sampleValue: '22일',
        toneClass: ''
    },
    dayOff: {
        id: 'dayOff',
        label: '휴무일',
        shortDesc: '이번 달 휴무 일수',
        sampleValue: '4일',
        toneClass: 'text-rose-500'
    },
    remainingWork: {
        id: 'remainingWork',
        label: '남은 출근일',
        shortDesc: '정산일까지 남은 근무일',
        sampleValue: '5일',
        toneClass: 'text-purple-500'
    },
    inspection: {
        id: 'inspection',
        label: '일상점검표',
        shortDesc: '오늘 점검 완료 여부 및 바로가기',
        sampleValue: '완료',
        toneClass: 'text-emerald-600'
    },
    dailyAvgIncome: {
        id: 'dailyAvgIncome',
        label: '일 평균',
        shortDesc: '하루 평균 수익 금액',
        sampleValue: '22만원',
        toneClass: ''
    },
    avgVolume: {
        id: 'avgVolume',
        label: '평균 물량',
        shortDesc: '하루 평균 배송·수거 건수',
        sampleValue: '142건',
        toneClass: ''
    },
    totalVolume: {
        id: 'totalVolume',
        label: '총 물량',
        shortDesc: '이번 달 누적 물량 건수',
        sampleValue: '3,124건',
        toneClass: ''
    },
    estimatedSalary: {
        id: 'estimatedSalary',
        label: '예상월급',
        shortDesc: '현재 수익 + 남은 출근일 예상액',
        sampleValue: '595만원',
        toneClass: 'text-blue-600 dark:text-blue-400'
    }
};

export const HOME_SLOT_COUNT = 4;

// 기존 회원의 미설정 상태에 적용하는 이전 기본 배치입니다.
export const DEFAULT_HOME_SUMMARY_LAYOUT = {
    topRow: {
        slots: ['workingDays', 'dayOff', 'remainingWork', 'inspection'],
        emptyMode: 'fill'
    },
    bottomRow: {
        slots: ['dailyAvgIncome', 'avgVolume', null, null],
        emptyMode: 'fill'
    },
    pullDownPanel: {
        enabled: true
    }
};

// 신규 회원에게만 적용할 기본 배치입니다.
// 적용 기준 시각 이전에 가입한 회원은 기존 기본 배치를 그대로 사용합니다.
export const NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM = '2026-12-07T18:07:20.239Z';
export const NEW_MEMBER_DEFAULT_HOME_SUMMARY_LAYOUT = {
    topRow: {
        slots: ['workingDays', 'dayOff', 'remainingWork', 'inspection'],
        emptyMode: 'fill'
    },
    bottomRow: {
        slots: ['dailyAvgIncome', 'avgVolume', 'totalVolume', 'estimatedSalary'],
        emptyMode: 'fill'
    },
    pullDownPanel: {
        enabled: true
    }
};

/**
 * 저장된 사용자 배치를 우선하고, 배치가 없는 경우 가입 시점으로 기본값을 구분합니다.
 * 가입 시점을 확인할 수 없으면 기존 회원의 화면을 보호하기 위해 이전 기본값을 사용합니다.
 */
export function resolveHomeSummaryLayoutForMember(rawLayout, memberCreatedAt) {
    if (rawLayout && typeof rawLayout === 'object' && !Array.isArray(rawLayout)) {
        return normalizeHomeSummaryLayout(rawLayout);
    }

    const createdAt = memberCreatedAt ? new Date(memberCreatedAt).getTime() : NaN;
    const cutoff = new Date(NEW_MEMBER_HOME_LAYOUT_EFFECTIVE_FROM).getTime();
    const isNewMember = Number.isFinite(createdAt) && createdAt >= cutoff;

    return normalizeHomeSummaryLayout(
        isNewMember
            ? NEW_MEMBER_DEFAULT_HOME_SUMMARY_LAYOUT
            : DEFAULT_HOME_SUMMARY_LAYOUT
    );
}

const VALID_WIDGET_SET = new Set(HOME_WIDGET_IDS);

const normalizePullDownPanel = (rawPanel) => {
    const fallback = DEFAULT_HOME_SUMMARY_LAYOUT.pullDownPanel;
    if (!rawPanel || typeof rawPanel !== 'object') {
        return { ...fallback };
    }
    const enabled = typeof rawPanel.enabled === 'boolean' ? rawPanel.enabled : fallback.enabled;
    return { enabled };
};

const normalizeRowSlots = (rawSlots, fallbackSlots, usedIds) => {
    const source = Array.isArray(rawSlots) ? rawSlots : fallbackSlots;
    const result = [];

    for (let i = 0; i < HOME_SLOT_COUNT; i++) {
        const candidate = source[i];
        if (typeof candidate === 'string' && VALID_WIDGET_SET.has(candidate) && !usedIds.has(candidate)) {
            usedIds.add(candidate);
            result.push(candidate);
        } else {
            result.push(null);
        }
    }

    return result;
};

const normalizeEmptyMode = (mode, fallback) => (
    mode === 'keep' || mode === 'fill' ? mode : fallback
);

/**
 * 저장되거나 서버에서 내려온 홈 레이아웃 설정을 안전한 4칸+4칸 구조로 정규화합니다.
 */
export function normalizeHomeSummaryLayout(rawLayout) {
    if (!rawLayout || typeof rawLayout !== 'object') {
        return {
            topRow: {
                slots: [...DEFAULT_HOME_SUMMARY_LAYOUT.topRow.slots],
                emptyMode: DEFAULT_HOME_SUMMARY_LAYOUT.topRow.emptyMode
            },
            bottomRow: {
                slots: [...DEFAULT_HOME_SUMMARY_LAYOUT.bottomRow.slots],
                emptyMode: DEFAULT_HOME_SUMMARY_LAYOUT.bottomRow.emptyMode
            },
            pullDownPanel: { ...DEFAULT_HOME_SUMMARY_LAYOUT.pullDownPanel }
        };
    }

    const usedIds = new Set();
    const hasTopRow = rawLayout.topRow && typeof rawLayout.topRow === 'object';
    const hasBottomRow = rawLayout.bottomRow && typeof rawLayout.bottomRow === 'object';

    const topSlots = normalizeRowSlots(
        hasTopRow ? rawLayout.topRow.slots : undefined,
        DEFAULT_HOME_SUMMARY_LAYOUT.topRow.slots,
        usedIds
    );
    const bottomSlots = normalizeRowSlots(
        hasBottomRow ? rawLayout.bottomRow.slots : undefined,
        DEFAULT_HOME_SUMMARY_LAYOUT.bottomRow.slots,
        usedIds
    );

    return {
        topRow: {
            slots: topSlots,
            emptyMode: normalizeEmptyMode(rawLayout.topRow?.emptyMode, DEFAULT_HOME_SUMMARY_LAYOUT.topRow.emptyMode)
        },
        bottomRow: {
            slots: bottomSlots,
            emptyMode: normalizeEmptyMode(rawLayout.bottomRow?.emptyMode, DEFAULT_HOME_SUMMARY_LAYOUT.bottomRow.emptyMode)
        },
        pullDownPanel: normalizePullDownPanel(rawLayout.pullDownPanel)
    };
}

/**
 * 두 칸(같은 줄 또는 윗줄↔아랫줄)의 내용을 서로 맞바꿉니다.
 */
export function swapHomeSummarySlots(layout, first, second) {
    const normalized = normalizeHomeSummaryLayout(layout);
    if (!first || !second) return normalized;
    const validRow = (key) => key === 'topRow' || key === 'bottomRow';
    const validIndex = (idx) => Number.isInteger(idx) && idx >= 0 && idx < HOME_SLOT_COUNT;

    if (!validRow(first.rowKey) || !validRow(second.rowKey) || !validIndex(first.index) || !validIndex(second.index)) {
        return normalized;
    }
    if (first.rowKey === second.rowKey && first.index === second.index) {
        return normalized;
    }

    const firstVal = normalized[first.rowKey].slots[first.index];
    const secondVal = normalized[second.rowKey].slots[second.index];

    normalized[first.rowKey].slots[first.index] = secondVal;
    normalized[second.rowKey].slots[second.index] = firstVal;
    return normalized;
}

/**
 * 특정 칸에 위젯을 넣거나(이미 다른 칸에 있으면 자동 맞교환) 비웁니다(null).
 */
export function placeHomeSummaryWidget(layout, rowKey, index, widgetId) {
    const normalized = normalizeHomeSummaryLayout(layout);
    if ((rowKey !== 'topRow' && rowKey !== 'bottomRow') || !Number.isInteger(index) || index < 0 || index >= HOME_SLOT_COUNT) {
        return normalized;
    }

    if (widgetId === null) {
        normalized[rowKey].slots[index] = null;
        return normalized;
    }

    if (!VALID_WIDGET_SET.has(widgetId)) {
        return normalized;
    }

    // 이미 다른 슬롯에 배치된 항목이라면 두 칸을 자연스럽게 맞바꿉니다.
    for (const candidateRow of ['topRow', 'bottomRow']) {
        const existingIndex = normalized[candidateRow].slots.indexOf(widgetId);
        if (existingIndex !== -1) {
            return swapHomeSummarySlots(
                normalized,
                { rowKey, index },
                { rowKey: candidateRow, index: existingIndex }
            );
        }
    }

    normalized[rowKey].slots[index] = widgetId;
    return normalized;
}

/**
 * 줄별 빈칸 표시 방식('keep' | 'fill')을 변경합니다.
 */
export function setHomeRowEmptyMode(layout, rowKey, emptyMode) {
    const normalized = normalizeHomeSummaryLayout(layout);
    if ((rowKey !== 'topRow' && rowKey !== 'bottomRow') || (emptyMode !== 'keep' && emptyMode !== 'fill')) {
        return normalized;
    }
    normalized[rowKey].emptyMode = emptyMode;
    return normalized;
}

/**
 * 홈 최상단에서 아래로 당겼을 때 나타나는 시간별 날씨 패널 사용 여부를 변경합니다.
 */
export function setHomePullDownEnabled(layout, enabled) {
    const normalized = normalizeHomeSummaryLayout(layout);
    normalized.pullDownPanel.enabled = Boolean(enabled);
    return normalized;
}

/**
 * 현재 어떤 칸에도 배치되지 않은 위젯 목록을 반환합니다.
 */
export function getUnusedHomeWidgets(layout) {
    const normalized = normalizeHomeSummaryLayout(layout);
    const placed = new Set([
        ...normalized.topRow.slots.filter(Boolean),
        ...normalized.bottomRow.slots.filter(Boolean)
    ]);
    return HOME_WIDGET_IDS.filter((id) => !placed.has(id));
}

/**
 * 특정 줄을 실제 홈/미리보기에서 어떤 칸 배열로 그릴지 계산합니다.
 * - 모든 칸이 비어 있으면 빈 배열(줄 자체 숨김)
 * - 'fill'이면 채워진 위젯만 남겨 자동 등분
 * - 'keep'이면 null 포함 4칸 유지
 */
export function resolveVisibleRowCells(rowConfig) {
    if (!rowConfig || !Array.isArray(rowConfig.slots)) return [];
    const filled = rowConfig.slots.filter(Boolean);
    if (filled.length === 0) return [];
    return rowConfig.emptyMode === 'keep' ? [...rowConfig.slots] : filled;
}
