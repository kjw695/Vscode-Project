jest.mock('../lib/supabaseClient', () => ({ supabase: { rpc: jest.fn() } }));

import { supabase } from '../lib/supabaseClient';
import {
  getDeviceDateKey,
  getDeviceDateYearsAgo,
  saveDailyInspectionProfileIdentityToServer
} from './dailyInspectionCloudService';

describe('dailyInspectionCloudService device-local date handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  test('uses the device local calendar date, not a fixed Korea timezone', () => {
    const localDate = new Date(2026, 10, 24, 0, 30, 0);
    const expected = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`;
    expect(getDeviceDateKey(localDate)).toBe(expected);
  });

  test('calculates a two-year cutoff using device-local calendar date', () => {
    const localDate = new Date(2026, 10, 24, 0, 30, 0);
    const expectedYear = localDate.getFullYear() - 2;
    const expected = `${expectedYear}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`;
    expect(getDeviceDateYearsAgo(2, localDate)).toBe(expected);
  });

  test('clamps leap day when the two-year cutoff is not a leap year', () => {
    const leapDay = new Date(2024, 1, 29, 12, 0, 0);
    expect(getDeviceDateYearsAgo(2, leapDay)).toBe('2022-02-28');
  });
});

describe('dailyInspectionCloudService profile identity sync', () => {
  const identity = {
    fullName: '테스트 운전자',
    transportCompanyName: '테스트 운송사',
    vehicleNumber: '12가3456',
    updatedAt: '2026-12-07T00:30:00.000Z'
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('sends all three identity fields and the local update timestamp to the authenticated RPC', async () => {
    supabase.rpc.mockResolvedValue({ data: 'updated', error: null });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).resolves.toEqual({
      updated: true,
      stale: false
    });

    expect(supabase.rpc).toHaveBeenCalledWith('sync_my_daily_inspection_identity', {
      p_full_name: identity.fullName,
      p_transport_company_name: identity.transportCompanyName,
      p_vehicle_number: identity.vehicleNumber,
      p_identity_updated_at: identity.updatedAt
    });
  });

  test('reports when another device already saved a newer profile identity', async () => {
    supabase.rpc.mockResolvedValue({ data: 'stale', error: null });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).resolves.toEqual({
      updated: false,
      stale: true
    });
  });

  test('propagates profile sync errors so the local retry queue is retained', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: new Error('network unavailable')
    });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).rejects.toThrow('network unavailable');
  });
});
