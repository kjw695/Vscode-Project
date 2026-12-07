import React from 'react';
import { render, screen } from '@testing-library/react';
import DataMigrationTool, { hasLegacyDataToMigrate } from './DataMigrationTool';

describe('DataMigrationTool visibility', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    test('구버전 장부가 없으면 변환 메뉴를 표시하지 않는다', () => {
        expect(hasLegacyDataToMigrate()).toBe(false);
        const { container } = render(<DataMigrationTool isDarkMode={false} />);
        expect(container.firstChild).toBeNull();
    });

    test('최신 형식 customItems만 있으면 변환 메뉴를 표시하지 않는다', () => {
        localStorage.setItem('deliveryEntries', JSON.stringify([
            { id: 'new-1', customItems: [{ key: 'deliveryCount', count: 4 }] }
        ]));

        expect(hasLegacyDataToMigrate()).toBe(false);
        const { container } = render(<DataMigrationTool isDarkMode={false} />);
        expect(container.firstChild).toBeNull();
    });

    test('변환 대상인 구버전 필드가 있으면 변환 메뉴를 표시한다', () => {
        localStorage.setItem('deliveryEntries', JSON.stringify([
            { id: 'legacy-1', deliveryCount: 4 }
        ]));

        expect(hasLegacyDataToMigrate()).toBe(true);
        render(<DataMigrationTool isDarkMode={false} />);
        expect(screen.getByText('구버전 데이터 최신화')).toBeInTheDocument();
    });

    test('값이 0이어도 구버전 필드가 남아 있으면 변환 메뉴를 표시한다', () => {
        localStorage.setItem('deliveryEntries', JSON.stringify([
            { id: 'legacy-2', fuelCost: 0 }
        ]));

        expect(hasLegacyDataToMigrate()).toBe(true);
    });
});
