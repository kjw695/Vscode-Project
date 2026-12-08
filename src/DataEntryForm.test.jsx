import React, { useState, useRef, useCallback } from 'react';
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
    ],
    favoriteUnitPrices = [700],
    isNewCustomerPriceSetup = false,
    onOpenUnitPriceSettings = () => {}
}) {
    const draftActiveRef = useRef(false);
    const markDraftActive = useCallback(() => {
        draftActiveRef.current = true;
    }, []);
    const isDraftActive = useCallback(() => draftActiveRef.current, []);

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
            favoriteUnitPrices={favoriteUnitPrices}
            setFormData={setFormData}
            entries={[]}
            isNewCustomerPriceSetup={isNewCustomerPriceSetup}
            onOpenUnitPriceSettings={onOpenUnitPriceSettings}
            onDraftActivity={markDraftActive}
            isDraftActive={isDraftActive}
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

    test('단가설정 버튼을 눌러도 입력 작성 중으로 처리하지 않아 단일 즐겨찾기 단가를 자동 선택한다', () => {
        const handleSubmit = jest.fn();
        const onOpenUnitPriceSettings = jest.fn();
        const { rerender } = render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                initialUnitPrice=""
                favoriteUnitPrices={[]}
                isNewCustomerPriceSetup
                onOpenUnitPriceSettings={onOpenUnitPriceSettings}
            />
        );

        const settingsButton = screen.getByRole('button', { name: '단가설정' });
        fireEvent.focus(settingsButton);
        fireEvent.click(settingsButton);
        expect(onOpenUnitPriceSettings).toHaveBeenCalledTimes(1);

        // 단가설정 화면에서 900을 저장하고 입력 화면으로 돌아온 상태를 재현합니다.
        rerender(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                initialUnitPrice=""
                favoriteUnitPrices={[900]}
                isNewCustomerPriceSetup={false}
                onOpenUnitPriceSettings={onOpenUnitPriceSettings}
            />
        );

        expect(document.getElementById('unit-price-input')).toHaveValue('900');
    });

    test('사용자가 공통 단가를 입력 중이면 이후 즐겨찾기 갱신이 입력값을 덮어쓰지 않는다', () => {
        const handleSubmit = jest.fn();
        const { rerender } = render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                initialUnitPrice="700"
                favoriteUnitPrices={[700]}
            />
        );

        const commonPriceInput = document.getElementById('unit-price-input');
        fireEvent.change(commonPriceInput, { target: { value: '900' } });

        rerender(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                initialUnitPrice="700"
                favoriteUnitPrices={[1000]}
            />
        );

        expect(commonPriceInput).toHaveValue('900');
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
    test('프레시백 100원·200원은 같은 이름의 별도 행과 고유 식별 키로 저장된다', () => {
        const handleSubmit = jest.fn();
        render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                incomeConfig={createDefaultIncomeConfig(true)}
            />
        );

        const quantity100Input = document.getElementById('input-freshBagCount100');
        const quantity200Input = document.getElementById('input-freshBagCount200');
        expect(quantity100Input).toBeInTheDocument();
        expect(quantity200Input).toBeInTheDocument();

        const price100Button = screen.getByRole('button', { name: '100' });
        const price200Button = screen.getByRole('button', { name: '200' });
        const price100Input = price100Button.parentElement.parentElement.querySelector('input[placeholder="단가"]');
        const price200Input = price200Button.parentElement.parentElement.querySelector('input[placeholder="단가"]');

        expect(price100Input).toHaveValue('100');
        expect(price200Input).toHaveValue('200');

        fireEvent.change(quantity100Input, { target: { value: '1' } });
        fireEvent.change(quantity200Input, { target: { value: '2' } });

        fireEvent.click(screen.getByRole('button', { name: /저장하기/ }));
        expect(handleSubmit).toHaveBeenCalledTimes(1);
        expect(handleSubmit.mock.calls[0][2]).toEqual(expect.arrayContaining([
            expect.objectContaining({
                key: 'freshBagCount100',
                name: '프레시백',
                unitPrice: 100,
                count: 1
            }),
            expect.objectContaining({
                key: 'freshBagCount200',
                name: '프레시백',
                unitPrice: 200,
                count: 2
            })
        ]));
    });

    test('구형 장부의 freshBagCount 항목은 기본 설정 초기화 후에도 수정할 수 있다', () => {
        const handleSubmit = jest.fn();
        const entryToEdit = {
            id: 'legacy-freshbag-entry',
            date: '2026-12-02',
            unitPrice: 0,
            round: 1,
            customItems: [{
                key: 'freshBagCount',
                name: '프레시백',
                amount: 0,
                type: 'income',
                unitPrice: 100,
                count: 2
            }]
        };

        render(
            <DataEntryHarness
                onSubmitSpy={handleSubmit}
                entryToEdit={entryToEdit}
                initialFormData={{ freshBagCount: '2' }}
                initialUnitPrice="0"
                incomeConfig={createDefaultIncomeConfig(true)}
            />
        );

        const legacyQuantityInput = document.getElementById('input-freshBagCount');
        expect(legacyQuantityInput).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /수정 완료/ }));

        expect(handleSubmit).toHaveBeenCalledTimes(1);
        expect(handleSubmit.mock.calls[0][2]).toEqual([
            expect.objectContaining({
                key: 'freshBagCount',
                unitPrice: 100,
                count: 2
            })
        ]);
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
    test('공통 단가만 선택하고 수량을 입력하지 않으면 저장 제출을 차단한다', () => {
        const handleSubmit = jest.fn();
        render(<DataEntryHarness onSubmitSpy={handleSubmit} initialUnitPrice="700" />);

        fireEvent.click(screen.getByRole('button', { name: /저장하기/ }));

        expect(window.alert).toHaveBeenCalledWith('수익 항목의 수량을 하나 이상 입력해주세요.');
        expect(handleSubmit).not.toHaveBeenCalled();
    });

    test('수량을 입력하면 정상적인 수익 항목으로 제출한다', () => {
        const handleSubmit = jest.fn();
        render(<DataEntryHarness onSubmitSpy={handleSubmit} initialUnitPrice="700" />);

        fireEvent.change(document.getElementById('input-deliveryCount'), { target: { value: '3' } });
        fireEvent.click(screen.getByRole('button', { name: /저장하기/ }));

        expect(handleSubmit).toHaveBeenCalledTimes(1);
        expect(handleSubmit.mock.calls[0][2]).toEqual([
            expect.objectContaining({
                key: 'deliveryCount',
                type: 'income',
                unitPrice: 700,
                count: 3
            })
        ]);
    });


});
