import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DataEntryForm from './DataEntryForm';
import { createDefaultIncomeConfig } from './utils/freshBagIncomeConfig';

jest.mock('./contexts/DeliveryContext', () => ({
    useDelivery: () => ({
        saveEntry: jest.fn(),
        saveInstallmentEntriesBatch: jest.fn(),
        deleteEntry: jest.fn(),
        deleteInstallmentEntries: jest.fn()
    })
}));

jest.mock('./hooks/useKeyboardInset', () => () => ({
    keyboardVisible: false,
    keyboardOverlap: 0
}));

jest.mock('react-router-dom', () => ({
    useNavigate: () => jest.fn()
}));

function DataEntryHarness({
    onSubmitSpy,
    entryToEdit = null,
    initialFormData = {},
    initialUnitPrice = '700',
    incomeConfig = [
        { key: 'deliveryCount', label: '배송', isVisible: true, useCustomPrice: false }
    ]
}) {
    const [formData, setFormData] = useState(initialFormData);
    const [unitPrice, setUnitPrice] = useState(initialUnitPrice);
    const [date, setDate] = useState('2026-12-02');
    const [formType, setFormType] = useState('income');

    return (
        <DataEntryForm
            handleSubmit={onSubmitSpy}
            date={date}
            setDate={setDate}
            handleDateChange={() => {}}
            dateInputRef={{ current: null }}
            formType={formType}
            setFormType={setFormType}
            isDarkMode={false}
            entryToEdit={entryToEdit}
            unitPrice={unitPrice}
            setUnitPrice={setUnitPrice}
            formData={formData}
            handleInputChange={(key, value) => setFormData((prev) => ({ ...prev, [key]: value }))}
            incomeConfig={incomeConfig}
            expenseConfig={[]}
            favoriteUnitPrices={[700]}
            setFormData={setFormData}
            entries={[]}
        />
    );
}

describe('DataEntryForm numeric validation', () => {
    beforeEach(() => {
        jest.spyOn(window, 'alert').mockImplementation(() => {});
        window.HTMLElement.prototype.scrollIntoView = jest.fn();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('숫자 입력 칸에 문자를 넣으면 즉시 경고를 띄우고 저장을 차단한다', () => {
        const handleSubmit = jest.fn();
        render(<DataEntryHarness onSubmitSpy={handleSubmit} />);

        const qtyInput = document.getElementById('input-deliveryCount');
        fireEvent.change(qtyInput, { target: { value: '12abc' } });

        expect(screen.getByRole('alert')).toHaveTextContent('숫자만 입력할 수 있습니다.');

        fireEvent.click(screen.getByRole('button', { name: /저장하기/ }));
        expect(window.alert).toHaveBeenCalled();
        expect(handleSubmit).not.toHaveBeenCalled();

        // 문자를 지우고 정상 숫자로 고치면 경고가 사라지고 저장이 허용된다
        fireEvent.change(qtyInput, { target: { value: '12' } });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /저장하기/ }));
        expect(handleSubmit).toHaveBeenCalledTimes(1);
    });
    test('기본 프레시백 한 항목에 개별 단가 100원과 200원 선택지를 제공한다', () => {
        render(
            <DataEntryHarness
                onSubmitSpy={jest.fn()}
                incomeConfig={createDefaultIncomeConfig(true)}
            />
        );

        expect(document.getElementById('input-freshBagCount')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '100' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '200' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: '100' }));
        expect(document.getElementById('input-freshBagCount')).toHaveValue('100');

        fireEvent.click(screen.getByRole('button', { name: '200' }));
        expect(document.getElementById('input-freshBagCount')).toHaveValue('200');
    });

    test('수정 모드에서 기존 공통 단가와 같았던 항목은 새 공통 단가로 다시 계산한다', () => {
        const handleSubmit = jest.fn();
        const entryToEdit = {
            id: 'entry-1',
            date: '2026-12-02',
            unitPrice: 600,
            round: 1,
            customItems: [{
                key: 'deliveryCount',
                name: '배송',
                amount: 0,
                type: 'income',
                unitPrice: 600,
                count: 10
            }]
        };

        render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                entryToEdit={entryToEdit}
                initialFormData={{ deliveryCount: '10' }}
                initialUnitPrice="600"
            />
        );

        fireEvent.change(document.getElementById('unit-price-input'), { target: { value: '700' } });
        fireEvent.click(screen.getByRole('button', { name: /수정 완료/ }));

        expect(handleSubmit).toHaveBeenCalledTimes(1);
        expect(handleSubmit.mock.calls[0][2]).toEqual([
            expect.objectContaining({ key: 'deliveryCount', unitPrice: 700, count: 10 })
        ]);
    });

    test('수정 모드에서 공통 단가와 달랐던 개별 단가는 공통 단가 변경 후에도 보존한다', () => {
        const handleSubmit = jest.fn();
        const entryToEdit = {
            id: 'entry-2',
            date: '2026-12-02',
            unitPrice: 600,
            round: 1,
            customItems: [{
                key: 'deliveryCount',
                name: '배송',
                amount: 0,
                type: 'income',
                unitPrice: 550,
                count: 10
            }]
        };

        render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                entryToEdit={entryToEdit}
                initialFormData={{ deliveryCount: '10' }}
                initialUnitPrice="600"
            />
        );

        fireEvent.change(document.getElementById('unit-price-input'), { target: { value: '700' } });
        fireEvent.click(screen.getByRole('button', { name: /수정 완료/ }));

        expect(handleSubmit).toHaveBeenCalledTimes(1);
        expect(handleSubmit.mock.calls[0][2]).toEqual([
            expect.objectContaining({ key: 'deliveryCount', unitPrice: 550, count: 10 })
        ]);
    });

});
