import { useState, useEffect, useCallback } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { App as CapacitorApp } from '@capacitor/app';
import { AppUpdate } from '@capawesome/capacitor-app-update';
import { AdMob } from '@capacitor-community/admob';
import { initializeAdMobWithConsent } from '../services/adMobConsentService';

// 안드로이드 상태 표시줄·배너 인셋 조회용 네이티브 플러그인
const NativeWindowInsets = registerPlugin('WindowInsets');

/**
 * 네이티브 플랫폼 감지, AdMob 동의 초기화 및 배너 숨김, 안드로이드 인셋,
 * 다크모드 테마 저장/적용, 스토어 앱 업데이트 확인을 담당하는 커스텀 훅입니다.
 */
export function useNativePlatformAndTheme({
    selectedMainTab,
    activeContentTab,
    isLoggedIn
}) {
    // 앱 데이터 로드 중 AdMob 동의 확인 및 SDK 초기화를 미리 시작합니다.
    useEffect(() => {
        if (Capacitor.getPlatform() === 'web') return;

        initializeAdMobWithConsent().catch((error) => {
            console.warn('[AdMob] 앱 시작 시 사전 초기화 실패:', error);
        });
    }, []);

    // 일상점검표 미리보기 모달 오픈 여부 (오픈 시 상단 배너 광고 비노출)
    const [isDailyInspectionPreviewOpen, setIsDailyInspectionPreviewOpen] = useState(false);

    useEffect(() => {
        const handlePreviewOpen = () => setIsDailyInspectionPreviewOpen(true);
        const handlePreviewClose = () => setIsDailyInspectionPreviewOpen(false);
        window.addEventListener('deliverytracker:daily-inspection-preview-open', handlePreviewOpen);
        window.addEventListener('deliverytracker:daily-inspection-preview-close', handlePreviewClose);
        return () => {
            window.removeEventListener('deliverytracker:daily-inspection-preview-open', handlePreviewOpen);
            window.removeEventListener('deliverytracker:daily-inspection-preview-close', handlePreviewClose);
        };
    }, []);

    // 현재 실행 플랫폼(iOS / Android) 판별
    const isIOS = Capacitor.getPlatform() === 'ios';
    const isAndroid = Capacitor.getPlatform() === 'android';

    const [androidWindowInsets, setAndroidWindowInsets] = useState({
        statusBarTop: 0,
        bannerTopMargin: 0
    });
    const [androidWindowInsetsReady, setAndroidWindowInsetsReady] = useState(() => !isAndroid);

    useEffect(() => {
        if (!isAndroid) {
            setAndroidWindowInsetsReady(true);
            return undefined;
        }

        let disposed = false;
        let requestInProgress = false;
        const refreshWindowInsets = async () => {
            if (requestInProgress) return;
            requestInProgress = true;
            try {
                const result = await NativeWindowInsets.getWindowInsets();
                if (disposed) return;
                setAndroidWindowInsets({
                    statusBarTop: Math.max(0, Number(result?.statusBarTop) || 0),
                    bannerTopMargin: Math.max(0, Number(result?.bannerTopMargin) || 0)
                });
            } catch (error) {
                console.warn('[WindowInsets] 실제 상태 표시줄 높이를 읽지 못했습니다:', error);
                if (!disposed) setAndroidWindowInsets({ statusBarTop: 0, bannerTopMargin: 0 });
            } finally {
                requestInProgress = false;
                if (!disposed) setAndroidWindowInsetsReady(true);
            }
        };

        refreshWindowInsets();
        window.addEventListener('resize', refreshWindowInsets);
        return () => {
            disposed = true;
            window.removeEventListener('resize', refreshWindowInsets);
        };
    }, [isAndroid]);

    // 다크모드 테마 상태 및 기기 설정 연동
    const [isDarkMode, setIsDarkMode] = useState(() => (
        Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    ));

    useEffect(() => {
        const loadDarkModeSetting = async () => {
            const { value } = await Preferences.get({ key: 'isDarkMode' });
            if (value !== null) {
                // 두 번째 실행부터는 사용자가 마지막으로 설정한 모드를 적용합니다.
                setIsDarkMode(JSON.parse(value));
            } else {
                // 최초 실행 시 기기 다크/라이트 모드 설정을 따릅니다.
                const systemPrefersDark = Boolean(
                    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
                );
                setIsDarkMode(systemPrefersDark);
            }
        };
        loadDarkModeSetting();
    }, []);

    useEffect(() => {
        const saveAndApplyTheme = async () => {
            await Preferences.set({ key: 'isDarkMode', value: JSON.stringify(isDarkMode) });
            if (isDarkMode) document.documentElement.classList.add('dark');
            else document.documentElement.classList.remove('dark');
        };
        saveAndApplyTheme();
    }, [isDarkMode]);

    const toggleDarkMode = useCallback(() => {
        setIsDarkMode((prevMode) => !prevMode);
    }, []);

    // 안드로이드 스토어 버전 차이에 따른 강제/선택 업데이트 자동 확인
    useEffect(() => {
        const checkForUpdate = async () => {
            if (Capacitor.getPlatform() === 'android') {
                try {
                    const result = await AppUpdate.getAppUpdateInfo();

                    if (result.updateAvailability === 2) {
                        const appInfo = await CapacitorApp.getInfo();
                        const currentVersionCode = parseInt(appInfo.build, 10);
                        const storeVersionCode = result.availableVersionCode;
                        const versionDiff = storeVersionCode - currentVersionCode;

                        if (versionDiff >= 3) {
                            // 버전 코드 차이가 3 이상이면 강제 업데이트 화면을 표시합니다.
                            await AppUpdate.performImmediateUpdate();
                        } else if (versionDiff >= 1) {
                            // 버전 코드 차이가 1~2이면 선택 업데이트 팝업을 표시합니다.
                            await AppUpdate.startFlexibleUpdate();
                        }
                    }
                } catch (err) {
                    console.log('업데이트 확인 중 오류 발생:', err);
                }
            }
        };

        checkForUpdate();
    }, []);

    // 광고 화면은 실제 상태 표시줄 인셋과 광고 배너 실측 높이를 공통으로 사용합니다.
    const isTopBannerVisible = !isDailyInspectionPreviewOpen && (
        selectedMainTab === 'more' ||
        selectedMainTab === 'search' ||
        activeContentTab === 'dailyInspection'
    );

    // 휴무 화면도 공통 앱 콘텐츠와 같은 실제 상단 인셋을 사용합니다.
    const androidMainContentTopInset = isAndroid
        ? (isTopBannerVisible
            ? `calc(${androidWindowInsets.statusBarTop}px + var(--deliverytracker-banner-height, 50px))`
            : `${androidWindowInsets.statusBarTop}px`)
        : undefined;

    // 탭 이동·로그인 상태 전환 시 광고 비노출 화면(홈/데이터/통계)에서는 Android/iOS 모두 배너를 숨깁니다.
    useEffect(() => {
        if (Capacitor.getPlatform() === 'web') return undefined;
        if (isTopBannerVisible) return undefined;

        const hideBannerNow = async () => {
            try {
                await AdMob.hideBanner();
            } catch (error) {
                // 네이티브 배너 미초기화 시 무시
            }
        };
        hideBannerNow();
        const timerId = window.setTimeout(hideBannerNow, 400);
        return () => window.clearTimeout(timerId);
    }, [selectedMainTab, activeContentTab, isDailyInspectionPreviewOpen, isLoggedIn, isTopBannerVisible]);

    return {
        isIOS,
        isAndroid,
        androidWindowInsets,
        androidWindowInsetsReady,
        isDarkMode,
        toggleDarkMode,
        isTopBannerVisible,
        androidMainContentTopInset
    };
}
