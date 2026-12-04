import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DataEntryForm from './DataEntryForm';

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

function DataEntryHarness({ onSubmitSpy }) {
    const [formData, setFormData] = useState({});
    const [unitPrice, setUnitPrice] = useState('700');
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
            entryToEdit={null}
            unitPrice={unitPrice}
            setUnitPrice={setUnitPrice}
            formData={formData}
            handleInputChange={(key, value) => setFormData((prev) => ({ ...prev, [key]: value }))}
            incomeConfig={[
                { key: 'deliveryCount', label: '배송', isVisible: true, useCustomPrice: false }
            ]}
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
});
