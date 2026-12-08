jest.mock('../lib/supabaseClient', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

import { supabase } from '../lib/supabaseClient';
import {
  getDeviceDateKey,
  getDeviceDateYearsAgo,
  listDailyInspectionRecordsFromServer,
  listRecentDailyInspectionDatesFromServer,
  saveDailyInspectionProfileIdentityToServer
} from './dailyInspectionCloudService';

describe('dailyInspectionCloudService monthly preview lookup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('fetches each monthly record with its exact signature in one request', async () => {
    const record = {
      id: 'record-1',
      inspection_date: '2026-12-03',
      revision: 2,
      answers: { cleanliness: 'good' },
      action_notes: '',
      transport_company_name: '테스트 운송사',
      driver_name: '테스트 운전자',
      vehicle_number: '12가3456',
      correction_reason: '',
      signature_version_id: 'signature-1',
      completed_at: '2026-12-03T01:00:00.000Z',
      updated_at: '2026-12-03T01:00:00.000Z',
      signature: {
        id: 'signature-1',
        version: 3,
        signature_data_url: 'data:image/png;base64,dGVzdA=='
      }
    };
    const query = {
      select: jest.fn().mockReturnThis(),
      gte: jest.fn().mockReturnThis(),
      lte: jest.fn().mockReturnThis(),
      order: jest.fn().mockResolvedValue({ data: [record], error: null })
    };
    supabase.from.mockReturnValue(query);

    await expect(listDailyInspectionRecordsFromServer(2026, 12)).resolves.toMatchObject([{
      id: 'record-1',
      date: '2026-12-03',
      driverSignature: 'data:image/png;base64,dGVzdA==',
      signatureVersion: 3,
      signatureVersionId: 'signature-1',
      storageMode: 'server'
    }]);

    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from).toHaveBeenCalledWith('daily_inspection_records');
    expect(query.select).toHaveBeenCalledWith(
      '*, signature:daily_inspection_signatures!daily_inspection_records_signature_owner_fkey(id, version, signature_data_url)'
    );
    expect(query.gte).toHaveBeenCalledWith('inspection_date', '2026-12-01');
    expect(query.lte).toHaveBeenCalledWith('inspection_date', '2026-12-31');
    expect(query.order).toHaveBeenCalledWith('inspection_date', { ascending: true });
  });

  test('handles a signature relation returned as a single-item array', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      gte: jest.fn().mockReturnThis(),
      lte: jest.fn().mockReturnThis(),
      order: jest.fn().mockResolvedValue({
        data: [{
          id: 'record-2',
          inspection_date: '2026-12-04',
          signature: [{
            id: 'signature-2',
            version: 4,
            signature_data_url: 'data:image/png;base64,dGVzdA=='
          }]
        }],
        error: null
      })
    };
    supabase.from.mockReturnValue(query);

    await expect(listDailyInspectionRecordsFromServer(2026, 12)).resolves.toMatchObject([{
      id: 'record-2',
      driverSignature: 'data:image/png;base64,dGVzdA==',
      signatureVersion: 4
    }]);
  });
});

describe('dailyInspectionCloudService lightweight legacy migration lookup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('fetches only existing inspection dates without downloading records or signatures', async () => {
    const query = {
      select: jest.fn().mockReturnThis(),
      gte: jest.fn().mockReturnThis(),
      lte: jest.fn().mockResolvedValue({
        data: [
          { inspection_date: '2026-11-20' },
          { inspection_date: '2026-11-21' },
          { inspection_date: null }
        ],
        error: null
      })
    };
    supabase.from.mockReturnValue(query);

    await expect(listRecentDailyInspectionDatesFromServer('2024-12-09'))
      .resolves.toEqual(['2026-11-20', '2026-11-21']);

    expect(supabase.from).toHaveBeenCalledWith('daily_inspection_records');
    expect(query.select).toHaveBeenCalledWith('inspection_date');
    expect(query.gte).toHaveBeenCalledWith('inspection_date', '2024-12-09');
    expect(query.lte).toHaveBeenCalledWith('inspection_date', expect.any(String));
  });
});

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
    expectedUpdatedAt: '2026-12-06T23:30:00.000Z',
    queueId: 'profile-queue-test'
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('sends the last-read server version, not a device timestamp, to the authenticated RPC', async () => {
    supabase.rpc.mockResolvedValue({ data: 'updated', error: null });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).resolves.toEqual({
      updated: true,
      stale: false
    });

    expect(supabase.rpc).toHaveBeenCalledWith('sync_my_daily_inspection_identity', {
      p_full_name: identity.fullName,
      p_transport_company_name: identity.transportCompanyName,
      p_vehicle_number: identity.vehicleNumber,
      p_expected_identity_updated_at: identity.expectedUpdatedAt
    });
  });

  test('allows a null baseline for a profile that has not been versioned yet', async () => {
    supabase.rpc.mockResolvedValue({ data: 'updated', error: null });

    await expect(saveDailyInspectionProfileIdentityToServer({
      ...identity,
      expectedUpdatedAt: null
    })).resolves.toMatchObject({ updated: true });

    expect(supabase.rpc).toHaveBeenCalledWith('sync_my_daily_inspection_identity', expect.objectContaining({
      p_expected_identity_updated_at: null
    }));
  });

  test('reports when another device already saved a newer profile identity', async () => {
    supabase.rpc.mockResolvedValue({ data: 'stale', error: null });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).resolves.toEqual({
      updated: false,
      stale: true
    });
  });

  test('rejects an invalid expected server version before calling the RPC', async () => {
    await expect(saveDailyInspectionProfileIdentityToServer({
      ...identity,
      expectedUpdatedAt: 'not-a-timestamp'
    })).rejects.toThrow('내 정보의 서버 기준 버전이 올바르지 않습니다.');

    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  test('propagates profile sync errors so the local retry queue is retained', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: new Error('network unavailable')
    });

    await expect(saveDailyInspectionProfileIdentityToServer(identity)).rejects.toThrow('network unavailable');
  });
});
