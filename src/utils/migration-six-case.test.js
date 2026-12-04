/**
 * 택배메이트 미분류 장부 6건 격리 자동화 테스트
 *
 * 설치된 앱의 localStorage / Supabase에는 접근하지 않습니다.
 * Jest(jsdom)의 테스트 전용 localStorage만 사용합니다.
 *
 * 설치 위치: src/utils/migration-six-case.test.js
 * 실행: CI=true npm test -- --watchAll=false --runInBand src/utils/migration-six-case.test.js
 */

jest.mock('../lib/supabaseClient', () => ({
  supabase: { from: jest.fn() },
}));

import { supabase } from '../lib/supabaseClient';
import { isDuplicateEntry } from './calculator';
import {
  importUnclassifiedLegacyDataToAccount,
  getUnclassifiedLegacyData,
  reserveUnclassifiedLegacyDataForAccount,
} from './migration';

const UNCLASSIFIED_KEY = 'legacy_unclassified:v2';
const TEST_USER_ID = 'jest-test-user-do-not-use-real-account';
const FIXED_DUPLICATE_TIMESTAMP = '2026-11-30T09:00:00.000Z';

const makeDayOff = (id, date, memo = '[휴무]') => ({
  id,
  date,
  type: 'income',
  unitPrice: 0,
  round: 0,
  memo,
  customItems: [
    { key: 'dayOff', name: '휴무', amount: 0, type: 'income', unitPrice: 0, count: 0 },
  ],
  timestamp: `${date}T00:00:00.000Z`,
  isEdited: false,
  isSynced: false,
});

const makeDuplicateIncome = (id) => ({
  id,
  date: '2026-11-30',
  type: 'income',
  unitPrice: 700,
  round: 1,
  memo: '[자동화 테스트] 중복 수익',
  customItems: [
    { key: 'deliveryCount', name: '배송', amount: 0, type: 'income', unitPrice: 700, count: 2 },
  ],
  timestamp: FIXED_DUPLICATE_TIMESTAMP,
  isEdited: false,
  isSynced: false,
});

const makeUniqueIncome = () => ({
  id: 'TEST-UNIQUE-INCOME',
  date: '2026-11-29',
  type: 'income',
  unitPrice: 700,
  round: 2,
  memo: '[자동화 테스트] 단독 수익',
  customItems: [
    { key: 'deliveryCount', name: '배송', amount: 0, type: 'income', unitPrice: 700, count: 1 },
  ],
  timestamp: '2026-11-29T10:00:00.000Z',
  isEdited: false,
  isSynced: false,
});

const makeExpense = () => ({
  id: 'TEST-UNIQUE-EXPENSE',
  date: '2026-11-28',
  type: 'expense',
  unitPrice: 0,
  round: 1,
  memo: '[자동화 테스트] 테스트 지출',
  customItems: [
    { key: 'testParking', name: '주차비', amount: 1500, type: 'expense' },
  ],
  timestamp: '2026-11-28T11:00:00.000Z',
  isEdited: false,
  isSynced: false,
});

// 사용자와 확정한 6건: 휴무 1, 중복 수익 2, 추가 휴무 1, 단독 수익 1, 지출 1.
const createSixTestEntries = () => [
  makeDayOff('TEST-DAYOFF-A', '2026-12-01'),
  makeDuplicateIncome('TEST-DUP-INCOME-A'),
  makeDuplicateIncome('TEST-DUP-INCOME-B'), // A와 ID만 다르고 중복 판정 대상 필드는 동일
  makeDayOff('TEST-DAYOFF-B', '2026-11-27'),
  makeUniqueIncome(),
  makeExpense(),
];

// EntriesList.jsx의 휴무 판정과 금액 계산 규칙을 테스트 데이터 검증에 반영합니다.
const isDayOffItem = (item) => {
  const key = String(item?.key ?? '').trim().toLowerCase();
  const label = String(item?.name ?? item?.label ?? '').trim();
  return ['dayoff', 'day_off', '휴무'].includes(key) || ['휴무', '휴무일'].includes(label);
};

const isStandaloneDayOff = (entry) => {
  const items = Array.isArray(entry?.customItems) ? entry.customItems : [];
  const memo = String(entry?.memo ?? '').trim();
  const hasMarker = memo === '[휴무]' || memo === '휴무' || items.some(isDayOffItem);
  const onlyDayOffItems = items.every(isDayOffItem);
  const unitPrice = Number(entry?.unitPrice ?? 0);
  const round = Number(entry?.round ?? 0);
  return hasMarker && onlyDayOffItems && unitPrice === 0 && round === 0;
};

const calculateLikeEntriesList = (entries) => entries.reduce((total, entry) => {
  (entry.customItems || []).forEach((item) => {
    if (isDayOffItem(item)) return;
    const amount = Number(item.amount) || 0;
    const itemPrice = item.unitPrice !== undefined ? Number(item.unitPrice) || 0 : amount;
    const itemCount = item.count ? Number(item.count) || 0 : 1;
    const finalAmount = item.type === 'expense'
      ? amount
      : (item.unitPrice !== undefined ? itemPrice * itemCount : amount);
    if (item.type === 'income') total.income += finalAmount;
    if (item.type === 'expense') total.expense += finalAmount;
  });
  return total;
}, { income: 0, expense: 0 });

describe('미분류 장부 6건 격리 자동화 테스트', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
  });

  test('테스트 데이터 6건의 유형·휴무·수익·지출 금액이 올바르다', () => {
    const entries = createSixTestEntries();
    const dayOffs = entries.filter(isStandaloneDayOff);
    const normalEntries = entries.filter((entry) => !isStandaloneDayOff(entry));
    const totals = calculateLikeEntriesList(entries);

    expect(entries).toHaveLength(6);
    expect(dayOffs).toHaveLength(2);
    expect(normalEntries.filter((entry) => entry.type === 'income')).toHaveLength(3);
    expect(normalEntries.filter((entry) => entry.type === 'expense')).toHaveLength(1);
    // 중복 수익 2건(각 1,400원) + 단독 수익 1건(700원)
    expect(totals.income).toBe(3500);
    expect(totals.expense).toBe(1500);
  });

  test('앱의 중복 판정 함수는 ID만 다른 동일 수익 2건을 중복으로 판단한다', () => {
    const entries = createSixTestEntries();
    expect(entries[1].id).not.toBe(entries[2].id);
    expect(isDuplicateEntry(entries[1], entries[2])).toBe(true);
    expect(isDuplicateEntry(entries[1], entries[4])).toBe(false);
    expect(isDuplicateEntry(entries[1], entries[5])).toBe(false);
  });

  test('importStrictly에서 사용하는 중복 필터 규칙을 적용하면 6건 중 5건만 남는다', () => {
    const entries = createSixTestEntries();
    const knownRows = [];
    const acceptedRows = [];
    let skippedCount = 0;

    entries.forEach((row) => {
      if (knownRows.some((existing) => isDuplicateEntry(existing, row))) {
        skippedCount += 1;
        return;
      }
      acceptedRows.push(row);
      knownRows.push(row);
    });

    expect(acceptedRows).toHaveLength(5);
    expect(skippedCount).toBe(1);
    expect(acceptedRows.filter(isStandaloneDayOff)).toHaveLength(2);
    expect(calculateLikeEntriesList(acceptedRows)).toEqual({ income: 2100, expense: 1500 });
  });

  test('실제 미분류 귀속 함수의 저장 결과와 중복 처리 여부를 확인한다', () => {
    const sourceEntries = createSixTestEntries();
    const existingAccountEntry = {
      id: 'EXISTING-ACCOUNT-ENTRY',
      ownerId: TEST_USER_ID,
      date: '2026-11-20',
      type: 'income',
      unitPrice: 700,
      round: 1,
      memo: '기존 계정 자료 보존 확인',
      customItems: [
        { key: 'deliveryCount', name: '배송', amount: 0, type: 'income', unitPrice: 700, count: 1 },
      ],
      timestamp: '2026-11-20T09:00:00.000Z',
      isSynced: true,
    };
    const accountKey = `deliveryEntries:v2:user:${TEST_USER_ID}`;

    localStorage.setItem(UNCLASSIFIED_KEY, JSON.stringify({
      reviewUserId: 'device',
      status: 'pending',
      createdAt: '2026-11-30T00:00:00.000Z',
      entries: sourceEntries,
    }));
    localStorage.setItem(accountKey, JSON.stringify([existingAccountEntry]));

    expect(getUnclassifiedLegacyData(TEST_USER_ID)).toHaveLength(0);
    expect(reserveUnclassifiedLegacyDataForAccount(TEST_USER_ID)).toBe(true);
    expect(getUnclassifiedLegacyData(TEST_USER_ID)).toHaveLength(6);
    const result = importUnclassifiedLegacyDataToAccount(TEST_USER_ID);
    const accountRows = JSON.parse(localStorage.getItem(accountKey));
    const bucketAfter = JSON.parse(localStorage.getItem(UNCLASSIFIED_KEY));
    const newlyImported = accountRows.filter((row) => row.ownerId === TEST_USER_ID && row.legacyId);

    // device 미분류함을 로그인 계정이 예약한 뒤 실제 귀속 함수를 호출합니다.
     // 기존 계정 자료와 미분류 묶음 내부의 중복을 제외하고 가져옵니다.
    expect(result.imported).toBe(5);
    expect(result.skipped).toBe(1);
    expect(accountRows).toHaveLength(6);
    expect(accountRows[0]).toEqual(existingAccountEntry);
    expect(newlyImported).toHaveLength(5);
    expect(newlyImported.every((row) => row.isSynced === false)).toBe(true);

    // 가져온 계정 장부에는 동일 기록이 중복으로 들어가지 않아야 합니다.
    const hasDuplicate = accountRows.some((entry, index) =>
      accountRows.slice(index + 1).some((other) => isDuplicateEntry(entry, other))
    );
    expect(hasDuplicate).toBe(false);
    // 원본 검토 데이터는 삭제하지 않고 상태와 함께 보존합니다.
    expect(bucketAfter.status).toBe('imported_locally');
    expect(bucketAfter.entries).toHaveLength(6);

    // 이 함수는 Supabase INSERT를 하지 않습니다.
    expect(supabase.from).not.toHaveBeenCalled();
  });
});