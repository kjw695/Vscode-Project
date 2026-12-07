import { hasIncomeQuantityItems } from './entryValidation';

describe('hasIncomeQuantityItems', () => {
    test('빈 항목이나 지출 항목만 있으면 false를 반환한다', () => {
        expect(hasIncomeQuantityItems([])).toBe(false);
        expect(hasIncomeQuantityItems(null)).toBe(false);
        expect(hasIncomeQuantityItems([{ type: 'expense', count: 3 }])).toBe(false);
    });

    test('수량이 0, 음수, 숫자가 아닌 값이면 false를 반환한다', () => {
        expect(hasIncomeQuantityItems([{ type: 'income', count: 0 }])).toBe(false);
        expect(hasIncomeQuantityItems([{ type: 'income', count: -1 }])).toBe(false);
        expect(hasIncomeQuantityItems([{ type: 'income', count: 'abc' }])).toBe(false);
        expect(hasIncomeQuantityItems([{ type: 'income' }])).toBe(false);
    });

    test('양수 수량이 입력된 수익 항목이 하나라도 있으면 true를 반환한다', () => {
        expect(hasIncomeQuantityItems([{ type: 'income', count: 1 }])).toBe(true);
        expect(hasIncomeQuantityItems([{ type: 'income', count: '2' }])).toBe(true);
        expect(hasIncomeQuantityItems([
            { type: 'income', count: 0 },
            { type: 'income', count: 4 }
        ])).toBe(true);
    });
});
