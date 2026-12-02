import {
    fetchCloudSettings,
    mapCloudSettingsToLocal,
    mapLocalSettingsToCloud,
    saveCloudSettings,
} from './settingsCloudService';
import { supabase } from '../lib/supabaseClient';

jest.mock('../lib/supabaseClient', () => ({
    supabase: {
        from: jest.fn(),
    },
}));

describe('settingsCloudService', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('로컬 설정과 서버 settings 테이블 행을 상호 변환한다', () => {
        const local = {
            incomeConfig: [{ key: 'deliveryCount', label: '배송', isVisible: true }],
            expenseConfig: [{ key: 'fuelCost', label: '유류비', isVisible: true }],
            goalAmount: 8500000,
            monthlyPeriod: { startDay: 1, endDay: 31 },
            favoriteUnitPrices: [750, 800],
            selectedInsurance: '삼성화재',
            selectedItemsForAverage: ['배송'],
            homeCalendarDesign: 'classic',
            homeCalendarVolumeItems: { deliveryCount: true, returnCount: false },
            homeSummaryLayout: {
                topRow: { slots: ['workingDays', 'dayOff', null, 'inspection'], emptyMode: 'keep' },
                bottomRow: { slots: ['dailyAvgIncome', 'avgVolume', 'totalVolume', 'estimatedSalary'], emptyMode: 'fill' },
                pullDownPanel: { enabled: true },
            },
        };

        const cloudPayload = mapLocalSettingsToCloud('user-1', local);
        expect(cloudPayload).toEqual(expect.objectContaining({
            user_id: 'user-1',
            goal_amount: 8500000,
            monthly_start_day: 1,
            monthly_end_day: 31,
            favorite_unit_prices: [750, 800],
            selected_insurance: '삼성화재',
            selected_items_for_average: ['배송'],
            dashboard_config: {
                homeCalendarDesign: 'classic',
                homeCalendarVolumeItems: { deliveryCount: true, returnCount: false },
                homeSummaryLayout: local.homeSummaryLayout,
            },
        }));

        const restored = mapCloudSettingsToLocal(cloudPayload);
        expect(restored).toEqual(expect.objectContaining({
            incomeConfig: local.incomeConfig,
            expenseConfig: local.expenseConfig,
            goalAmount: 8500000,
            monthlyPeriod: { startDay: 1, endDay: 31 },
            favoriteUnitPrices: [750, 800],
            selectedInsurance: '삼성화재',
            selectedItemsForAverage: ['배송'],
            homeCalendarDesign: 'classic',
            homeCalendarVolumeItems: { deliveryCount: true, returnCount: false },
            homeSummaryLayout: local.homeSummaryLayout,
        }));
    });

    test('기존 설정이 없으면 insert를, 있으면 update를 호출한다', async () => {
        const insert = jest.fn().mockResolvedValue({ error: null });
        const updateEq = jest.fn().mockResolvedValue({ error: null });
        const update = jest.fn(() => ({ eq: updateEq }));

        supabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
                }),
            }),
            insert,
            update,
        }));

        const firstSave = await saveCloudSettings('user-1', { goalAmount: 5000000 });
        expect(firstSave.success).toBe(true);
        expect(insert).toHaveBeenCalledTimes(1);
        expect(update).not.toHaveBeenCalled();

        jest.clearAllMocks();
        supabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: jest.fn().mockResolvedValue({ data: { user_id: 'user-1' }, error: null }),
                }),
            }),
            insert,
            update,
        }));

        const secondSave = await saveCloudSettings('user-1', { goalAmount: 6000000 });
        expect(secondSave.success).toBe(true);
        expect(update).toHaveBeenCalledTimes(1);
        expect(updateEq).toHaveBeenCalledWith('user_id', 'user-1');
    });

    test('서버 조회 실패 시 예외를 던지지 않고 null과 error를 반환한다', async () => {
        supabase.from.mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: { message: 'forbidden' } }),
                }),
            }),
        }));

        const result = await fetchCloudSettings('user-1');
        expect(result.data).toBeNull();
        expect(result.error).toEqual({ message: 'forbidden' });
    });
});
