import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ExpenseSettingsView from './ExpenseSettingsView';

describe('ExpenseSettingsView duplicate item names', () => {
    test('같은 이름을 여러 번 추가하면 화면 이름은 유지하고 식별 키에 #1, #2를 붙인다', () => {
        const setIncomeConfig = jest.fn();

        render(
            <ExpenseSettingsView
                initialTab="income"
                onBack={jest.fn()}
                isDarkMode={false}
                expenseConfig={[]}
                setExpenseConfig={jest.fn()}
                incomeConfig={[]}
                setIncomeConfig={setIncomeConfig}
            />
        );

        const nameInput = screen.getByPlaceholderText('새 항목 이름 입력');

        fireEvent.change(nameInput, { target: { value: '주유비' } });
        fireEvent.keyPress(nameInput, { key: 'Enter', code: 'Enter', charCode: 13 });

        expect(setIncomeConfig).toHaveBeenCalledTimes(1);
        expect(setIncomeConfig.mock.calls[0][0]).toEqual([
            expect.objectContaining({ key: '주유비', label: '주유비' })
        ]);

        fireEvent.change(nameInput, { target: { value: '주유비' } });
        fireEvent.keyPress(nameInput, { key: 'Enter', code: 'Enter', charCode: 13 });

        expect(setIncomeConfig).toHaveBeenCalledTimes(2);
        expect(setIncomeConfig.mock.calls[1][0]).toEqual([
            expect.objectContaining({ key: '주유비', label: '주유비' }),
            expect.objectContaining({ key: '주유비#1', label: '주유비' })
        ]);

        fireEvent.change(nameInput, { target: { value: '주유비' } });
        fireEvent.keyPress(nameInput, { key: 'Enter', code: 'Enter', charCode: 13 });

        expect(setIncomeConfig).toHaveBeenCalledTimes(3);
        expect(setIncomeConfig.mock.calls[2][0]).toEqual([
            expect.objectContaining({ key: '주유비', label: '주유비' }),
            expect.objectContaining({ key: '주유비#1', label: '주유비' }),
            expect.objectContaining({ key: '주유비#2', label: '주유비' })
        ]);

        jest.spyOn(window, 'confirm').mockReturnValue(true);
        const duplicateLabel = screen.getAllByText('주유비')[1];
        const duplicateRow = duplicateLabel.parentElement.parentElement.parentElement;
        fireEvent.click(duplicateRow.querySelector('button:last-of-type'));

        expect(setIncomeConfig).toHaveBeenCalledTimes(4);
        expect(setIncomeConfig.mock.calls[3][0]).toEqual([
            expect.objectContaining({ key: '주유비', label: '주유비' }),
            expect.objectContaining({ key: '주유비#2', label: '주유비' })
        ]);
    });
});
