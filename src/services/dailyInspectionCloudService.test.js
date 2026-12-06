jest.mock('../lib/supabaseClient', () => ({ supabase: {} }));

import { getDeviceDateKey, getDeviceDateYearsAgo } from './dailyInspectionCloudService';

describe('dailyInspectionCloudService device-local date handling', () => {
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
