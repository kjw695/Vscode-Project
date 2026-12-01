import { GUEST_ENTRIES_STORAGE_KEY } from './guestLedgerImport';

const UNCLASSIFIED_KEY = 'legacy_unclassified:v2';

// 개발 환경에서 게스트·미분류 장부 및 통계 비교 화면을 실험하기 위한 임시 데이터를 생성합니다.
export function buildDemoGuestEntries() {
    return [
        {
            id: 's_demo_guest_1',
            ownerId: null,
            date: '2026-12-01',
            type: 'income',
            unitPrice: 800,
            round: 1,
            memo: '[테스트] 게스트 12월 배송',
            customItems: [
                { key: 'deliveryCount', name: '배송', type: 'income', count: 120, unitPrice: 800, amount: 0 },
                { key: 'returnCount', name: '반품', type: 'income', count: 5, unitPrice: 800, amount: 0 },
                { key: 'freshBagCount100', name: '프레시백', type: 'income', count: 20, unitPrice: 100, amount: 0 }
            ],
            timestamp: '2026-12-01T02:00:00.000Z',
            isEdited: false,
            isSynced: false
        },
        {
            id: 'z_demo_guest_2',
            ownerId: null,
            date: '2026-12-01',
            type: 'expense',
            unitPrice: 0,
            round: 0,
            memo: '[테스트] 게스트 12월 유류비',
            customItems: [
                { key: 'fuelCost', name: '유류비', type: 'expense', amount: 25000 }
            ],
            timestamp: '2026-12-01T02:05:00.000Z',
            isEdited: false,
            isSynced: false
        },
        {
            id: 's_demo_guest_3',
            ownerId: null,
            date: '2026-11-15',
            type: 'income',
            unitPrice: 800,
            round: 1,
            memo: '[테스트] 게스트 11월 배송',
            customItems: [
                { key: 'deliveryCount', name: '배송', type: 'income', count: 100, unitPrice: 800, amount: 0 },
                { key: 'freshBagCount100', name: '프레시백', type: 'income', count: 15, unitPrice: 100, amount: 0 }
            ],
            timestamp: '2026-11-15T10:00:00.000Z',
            isEdited: false,
            isSynced: false
        },
        {
            id: 'z_demo_guest_4',
            ownerId: null,
            date: '2026-11-15',
            type: 'expense',
            unitPrice: 0,
            round: 0,
            memo: '[테스트] 게스트 11월 유류비',
            customItems: [
                { key: 'fuelCost', name: '유류비', type: 'expense', amount: 30000 }
            ],
            timestamp: '2026-11-15T10:05:00.000Z',
            isEdited: false,
            isSynced: false
        },
        {
            id: 's_demo_guest_5',
            ownerId: null,
            date: '2025-11-20',
            type: 'income',
            unitPrice: 750,
            round: 1,
            memo: '[테스트] 게스트 2025년 배송',
            customItems: [
                { key: 'deliveryCount', name: '배송', type: 'income', count: 90, unitPrice: 750, amount: 0 }
            ],
            timestamp: '2025-11-20T10:00:00.000Z',
            isEdited: false,
            isSynced: false
        }
    ];
}

export function buildDemoUnclassifiedEntries() {
    return [
        {
            id: 's_demo_legacy_1',
            date: '2026-11-28',
            type: 'income',
            unitPrice: 800,
            round: 1,
            memo: '[테스트] 미분류 장부 1',
            customItems: [
                { key: 'deliveryCount', name: '배송', type: 'income', count: 110, unitPrice: 800, amount: 0 }
            ],
            timestamp: '2026-11-28T10:00:00.000Z',
            isEdited: false
        },
        {
            id: 'z_demo_legacy_2',
            date: '2026-11-29',
            type: 'expense',
            unitPrice: 0,
            round: 0,
            memo: '[테스트] 미분류 장부 2',
            customItems: [
                { key: 'maintenanceCost', name: '유지보수비', type: 'expense', amount: 15000 }
            ],
            timestamp: '2026-11-29T10:00:00.000Z',
            isEdited: false
        }
    ];
}

export function applyDevDemoSeed(userId = null) {
    const demoGuests = buildDemoGuestEntries();
    const demoIds = new Set(demoGuests.map((entry) => entry.id));

    let existingGuests = [];
    try {
        const parsed = JSON.parse(localStorage.getItem(GUEST_ENTRIES_STORAGE_KEY) || '[]');
        if (Array.isArray(parsed)) {
            existingGuests = parsed.filter((entry) => !demoIds.has(entry?.id));
        }
    } catch (_) {
        existingGuests = [];
    }

    localStorage.setItem(
        GUEST_ENTRIES_STORAGE_KEY,
        JSON.stringify([...demoGuests, ...existingGuests])
    );

    const demoLegacy = buildDemoUnclassifiedEntries();
    localStorage.setItem(
        UNCLASSIFIED_KEY,
        JSON.stringify({
            reviewUserId: userId || 'device',
            status: userId ? 'pending' : 'device_only',
            createdAt: new Date().toISOString(),
            entries: demoLegacy,
            hasSettings: false
        })
    );

    if (userId) {
        localStorage.removeItem(`deliverytracker:legacy-data-prompt:v2:${userId}`);
    }
}

export function clearDevDemoSeed() {
    const demoGuestIds = new Set(buildDemoGuestEntries().map((entry) => entry.id));
    try {
        const parsed = JSON.parse(localStorage.getItem(GUEST_ENTRIES_STORAGE_KEY) || '[]');
        if (Array.isArray(parsed)) {
            const remaining = parsed.filter((entry) => !demoGuestIds.has(entry?.id));
            localStorage.setItem(GUEST_ENTRIES_STORAGE_KEY, JSON.stringify(remaining));
        }
    } catch (_) {}

    const demoLegacyIds = new Set(buildDemoUnclassifiedEntries().map((entry) => entry.id));
    try {
        const bucket = JSON.parse(localStorage.getItem(UNCLASSIFIED_KEY) || 'null');
        if (bucket && Array.isArray(bucket.entries)) {
            const remaining = bucket.entries.filter((entry) => !demoLegacyIds.has(entry?.id));
            if (remaining.length === 0 && !bucket.hasSettings) {
                localStorage.removeItem(UNCLASSIFIED_KEY);
            } else {
                localStorage.setItem(UNCLASSIFIED_KEY, JSON.stringify({ ...bucket, entries: remaining }));
            }
        }
    } catch (_) {}
}
