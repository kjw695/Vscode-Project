import React from 'react';
import { render, screen } from '@testing-library/react';
import DataSettingsView from './DataSettingsView';
import { getAvailableGuestEntries } from '../../utils/guestLedgerImport';

jest.mock('./DataMigrationTool', () => () => null);
jest.mock('../../utils/guestLedgerImport', () => ({
    getAvailableGuestEntries: jest.fn(),
    isGuestLedgerImportCardHidden: jest.fn(() => false),
    setGuestLedgerImportCardHidden: jest.fn(() => true)
}));

const defaultProps = {
    onBack: jest.fn(),
    isDarkMode: false,
    handleExportCsv: jest.fn(),
    handleImportCsv: jest.fn(),
    handleResetSettings: jest.fn(),
    handleDeleteAllData: jest.fn(),
    handleDeleteGuestLedger: jest.fn(),
    userId: 'member-1',
    isLoggedIn: true
};

describe('DataSettingsView guest ledger visibility', () => {
    beforeEach(() => {
        localStorage.clear();
        getAvailableGuestEntries.mockReset();
    });

    test('가져올 게스트 장부가 없으면 게스트 장부 관리 메뉴를 숨긴다', () => {
        getAvailableGuestEntries.mockReturnValue([]);

        render(<DataSettingsView {...defaultProps} />);

        expect(screen.queryByText('게스트 장부 관리')).not.toBeInTheDocument();
    });

    test('가져올 게스트 장부가 있으면 게스트 장부 관리 메뉴를 표시한다', () => {
        getAvailableGuestEntries.mockReturnValue([{ id: 'guest-1' }]);

        render(<DataSettingsView {...defaultProps} />);

        expect(screen.getByText('게스트 장부 관리')).toBeInTheDocument();
    });

    test('로그아웃 상태에서는 게스트 장부 관리 메뉴를 표시하지 않는다', () => {
        getAvailableGuestEntries.mockReturnValue([{ id: 'guest-1' }]);

        render(<DataSettingsView {...defaultProps} isLoggedIn={false} />);

        expect(screen.queryByText('게스트 장부 관리')).not.toBeInTheDocument();
    });
});
