import { renderHook, act } from '@testing-library/react';
import { useAdReward } from './useAdReward';

jest.mock('@capacitor/core', () => ({
    Capacitor: { getPlatform: () => 'web' }
}));

jest.mock('@capacitor-community/admob', () => ({
    AdMob: {
        prepareRewardVideoAd: jest.fn(),
        showRewardVideoAd: jest.fn()
    }
}));

jest.mock('../services/adMobConsentService', () => ({
    initializeAdMobWithConsent: jest.fn().mockResolvedValue(true)
}));

describe('useAdReward', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    test('비교 버튼도 연간·누적과 동일한 3시간 광고 이용권을 공유한다', async () => {
        let confirmedAction = null;
        const showConfirmation = jest.fn((msg, onConfirm) => {
            confirmedAction = onConfirm;
        });
        const onCompareUnlocked = jest.fn();
        const setStatisticsView = jest.fn();

        const { result } = renderHook(() => useAdReward({
            showConfirmation,
            showMessage: jest.fn(),
            setIsLoading: jest.fn(),
            setLoadingMessage: jest.fn(),
            setStatisticsView
        }));

        await act(async () => {
            await result.current.handleProtectedTabClick('compare', onCompareUnlocked);
        });

        expect(showConfirmation).toHaveBeenCalledWith(
            expect.stringContaining('비교 통계를 확인하려면'),
            expect.any(Function)
        );

        await act(async () => {
            await confirmedAction();
        });
        expect(onCompareUnlocked).toHaveBeenCalledTimes(1);

        // 이후 3시간 내에는 연간 탭도 광고 확인창 없이 바로 이동된다
        showConfirmation.mockClear();
        await act(async () => {
            await result.current.handleProtectedTabClick('yearly');
        });
        expect(showConfirmation).not.toHaveBeenCalled();
        expect(setStatisticsView).toHaveBeenCalledWith('yearly');
    });
});
