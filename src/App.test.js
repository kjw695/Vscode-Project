import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';

// This suite checks App startup and primary tab navigation only.
// Detailed behavior of these secondary pages is covered by their own tests.
jest.mock('./components/statistics/StatisticsComparePage', () => () => null);
jest.mock('./components/more/PrivacyPolicy', () => () => null);
jest.mock('./components/more/OpenSourceLicenses', () => () => null);
jest.mock('./CalculatorPage', () => () => null);
jest.mock('./components/more/AccountView', () => () => null);
jest.mock('./components/more/UnitPriceView', () => () => null);
jest.mock('./components/more/PeriodView', () => () => null);
jest.mock('./components/more/DataSettingsView', () => () => null);
jest.mock('./components/more/UserGuideView', () => () => null);
jest.mock('./components/more/LegalInfoView', () => () => null);
jest.mock('./components/more/ContactView', () => () => null);
jest.mock('./components/more/ExpenseSettingsView', () => () => null);
jest.mock('./components/more/GoalSettingsView', () => () => null);
jest.mock('./components/more/InsuranceView', () => () => null);
jest.mock('./InstallmentPage', () => () => null);
jest.mock('./components/more/AverageItemsView', () => () => null);
jest.mock('./components/more/VolumeCalendarSettingsView', () => () => null);
jest.mock('./components/more/HomeLayoutSettingsView', () => () => null);
jest.mock('./components/team/TeamManagementView', () => () => null);
jest.mock('./admin/Main', () => () => null);

jest.mock('./contexts/AuthContext', () => ({
    useAuth: () => ({
        isAuthLoading: false,
        isLoggedIn: false,
        user: null,
        profile: null
    })
}));

jest.mock('./contexts/DeliveryContext', () => ({
    useDelivery: () => ({
        entries: [],
        saveEntry: jest.fn().mockResolvedValue({ success: true }),
        deleteEntry: jest.fn().mockResolvedValue({ success: true }),
        deletePersonalData: jest.fn().mockResolvedValue({ success: true }),
        importStrictly: jest.fn(),
        isDataLoaded: true,
        pendingSyncCount: 0,
        syncPendingData: jest.fn().mockResolvedValue({ success: true, message: '' }),
        saveInstallmentEntriesBatch: jest.fn().mockResolvedValue({ success: true, synced: true, count: 0 }),
        deleteInstallmentEntries: jest.fn().mockResolvedValue({ success: true })
    })
}));

jest.mock('./hooks/useMigrationOnLogin', () => ({
    useMigrationOnLogin: jest.fn()
}));

jest.mock('./utils/dataHandlers', () => ({
    exportDataAsCsv: jest.fn().mockResolvedValue(undefined),
    parseCsvData: jest.fn().mockResolvedValue([])
}));

jest.mock('./hooks/useKeyboardInset', () => () => ({
    keyboardVisible: false,
    keyboardOverlap: 0
}));

jest.mock('./hooks/useAppBackButton', () => jest.fn());

jest.mock('./hooks/useAdReward', () => ({
    useAdReward: () => ({ handleProtectedTabClick: jest.fn() })
}));

jest.mock('./components/BluecoinsDailySummaryPreview', () => () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'app-home-screen' }, '홈 요약 화면');
});

jest.mock('./StatsDisplay', () => () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'app-statistics-screen' }, '통계 화면');
});

jest.mock('./components/SearchView', () => () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'app-search-screen' }, '검색 화면');
});

jest.mock('./components/more/CampReturnNumberingView', () => () => null);

jest.mock('./components/more/MoreView', () => () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'app-more-screen' }, '더보기 화면');
});

jest.mock('./components/dailyInspection/DailyInspectionView', () => () => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'app-daily-inspection-screen' }, '일상점검표 화면');
});

jest.mock('./components/common/SystemThemeManager', () => () => null);
jest.mock('./components/common/MessageModal', () => () => null);
jest.mock('./components/DataScreen/FilterModal', () => () => null);
jest.mock('./components/DataScreen/EntriesList', () => () => null);
jest.mock('./components/common/LoadingOverlay', () => () => null);
jest.mock('./AdBanner', () => () => null);
jest.mock('./components/dayOff/DayOffModal', () => ({
    DayOffModal: () => null
}));

jest.mock('@capacitor/core', () => ({
    Capacitor: {
        getPlatform: () => 'web',
        isNativePlatform: () => false
    },
    registerPlugin: () => ({})
}));

jest.mock('@capacitor/toast', () => ({
    Toast: {
        show: () => Promise.resolve({})
    }
}));

jest.mock('@capacitor/haptics', () => ({
    Haptics: {
        impact: () => Promise.resolve({}),
        notification: () => Promise.resolve({})
    },
    ImpactStyle: {
        Light: 'LIGHT',
        Medium: 'MEDIUM'
    },
    NotificationType: {
        Success: 'SUCCESS'
    }
}));

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: () => Promise.resolve({ value: null }),
        set: () => Promise.resolve({}),
        remove: () => Promise.resolve({})
    }
}));

jest.mock('@capacitor/app', () => ({
    App: {
        addListener: () => Promise.resolve({ remove: () => {} }),
        getInfo: () => Promise.resolve({ build: '1' }),
        exitApp: () => Promise.resolve({})
    }
}));

jest.mock('@capacitor/local-notifications', () => ({
    LocalNotifications: {
        // react-scripts resets Jest mock implementations between tests.
        // Plain functions keep this listener's Promise contract intact.
        addListener: () => Promise.resolve({ remove: () => {} }),
        cancel: () => Promise.resolve({}),
        schedule: () => Promise.resolve({})
    }
}));


jest.mock('@capacitor-community/admob', () => ({
    AdMob: {
        hideBanner: () => Promise.resolve({}),
        showBanner: () => Promise.resolve({})
    }
}));

jest.mock('@capawesome/capacitor-app-update', () => ({
    AppUpdate: {
        getAppUpdateInfo: () => Promise.resolve({ updateAvailability: 0 }),
        startFlexibleUpdate: () => Promise.resolve({}),
        performImmediateUpdate: () => Promise.resolve({})
    }
}));

jest.mock('./services/dailyInspectionReminderService', () => ({
    refreshDailyInspectionReminder: () => Promise.resolve({})
}));

describe('App main navigation smoke tests', () => {
    beforeEach(() => {
        localStorage.clear();
        window.HTMLElement.prototype.scrollIntoView = jest.fn();
        window.HTMLElement.prototype.scrollTo = jest.fn();
    });

    test('게스트 앱이 홈 화면과 기본 하단 메뉴를 표시한다', async () => {
        render(<App />);

        expect(await screen.findByTestId('app-home-screen')).toBeInTheDocument();

        const navigation = document.getElementById('main-bottom-nav');
        expect(navigation).toBeInTheDocument();
        expect(within(navigation).getByText('데이터')).toBeInTheDocument();
        expect(within(navigation).getByText('통계')).toBeInTheDocument();
        expect(within(navigation).getByText('홈')).toBeInTheDocument();
        expect(within(navigation).getByText('검색')).toBeInTheDocument();
        expect(within(navigation).getByText('더보기')).toBeInTheDocument();
    });

    test('하단 메뉴에서 데이터·통계·검색·더보기·홈 화면으로 이동한다', async () => {
        render(<App />);

        const navigation = document.getElementById('main-bottom-nav');
        expect(await screen.findByTestId('app-home-screen')).toBeInTheDocument();

        fireEvent.click(within(navigation).getByText('데이터'));
        expect(await screen.findByText('공통 단가 (원)')).toBeInTheDocument();
        await waitFor(() => {
            expect(document.getElementById('input-deliveryCount')).toBeInTheDocument();
        });

        fireEvent.click(within(navigation).getByText('통계'));
        expect(await screen.findByTestId('app-statistics-screen')).toBeInTheDocument();

        fireEvent.click(within(navigation).getByText('검색'));
        expect(await screen.findByTestId('app-search-screen')).toBeInTheDocument();

        fireEvent.click(within(navigation).getByText('더보기'));
        expect(await screen.findByTestId('app-more-screen')).toBeInTheDocument();

        fireEvent.click(within(navigation).getByText('홈'));
        expect(await screen.findByTestId('app-home-screen')).toBeInTheDocument();
    });
});
