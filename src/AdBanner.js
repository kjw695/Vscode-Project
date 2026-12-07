// src/AdBanner.js
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
    AdMob,
    BannerAdSize,
    BannerAdPosition,
    BannerAdPluginEvents
} from '@capacitor-community/admob';
import { initializeAdMobWithConsent } from './services/adMobConsentService';

const TOP_BANNER_INSET_CSS_VARIABLE = '--deliverytracker-top-banner-inset';
const BANNER_HEIGHT_CSS_VARIABLE = '--deliverytracker-banner-height';

const setTopBannerInset = (value) => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty(TOP_BANNER_INSET_CSS_VARIABLE, value);
};

const setBannerHeight = (value) => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty(BANNER_HEIGHT_CSS_VARIABLE, value);
};

const setFallbackTopBannerInset = () => {
    if (Capacitor.getPlatform() === 'android') {
        setBannerHeight('50px');
        return;
    }

    // Keep the existing safe-area behavior for the web fallback.
    setTopBannerInset('calc(max(env(safe-area-inset-top, 0px), 28px) + 50px)');
};

const setMeasuredTopBannerInset = (height) => {
    const measuredHeight = Number(height);
    if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) return;

    const roundedHeight = Math.ceil(measuredHeight);
    if (Capacitor.getPlatform() === 'android') {
        // The native status-bar inset is supplied by WindowInsetsPlugin separately.
        setBannerHeight(`${roundedHeight}px`);
        return;
    }

    setTopBannerInset(`calc(env(safe-area-inset-top, 0px) + ${roundedHeight}px)`);
};

const AdBanner = ({ isVisible, activeTab, androidWindowInsets, androidWindowInsetsReady }) => {
    const isInitialized = useRef(false);
    const isInitializing = useRef(false);
    const bannerReady = useRef(false);
    const isVisibleRef = useRef(isVisible);
    const isMountedRef = useRef(true);
    const loadedListenerRef = useRef(null);
    const failedListenerRef = useRef(null);
    const sizeChangedListenerRef = useRef(null);
    const [showContactFallback, setShowContactFallback] = useState(false);

    useEffect(() => {
        isVisibleRef.current = isVisible;
    }, [isVisible]);

    // 홈·데이터·통계 등 비노출 화면에서는 배너를 아예 생성하지 않고,
    // 더보기·검색·일상점검표처럼 광고가 허용된 화면에 처음 진입할 때만 초기화합니다.
    useEffect(() => {
        if (Capacitor.getPlatform() === 'web') {
            setFallbackTopBannerInset();
            setShowContactFallback(true);
            return undefined;
        }
        if (Capacitor.getPlatform() === 'android' && !androidWindowInsetsReady) {
            return undefined;
        }
        if (!isVisible || isInitialized.current || isInitializing.current) {
            return undefined;
        }

        let fallbackTimer = null;
        let bannerLoaded = false;

        const clearFallbackTimer = () => {
            if (fallbackTimer !== null) {
                window.clearTimeout(fallbackTimer);
                fallbackTimer = null;
            }
        };

        const initializeBanner = async () => {
            isInitializing.current = true;

            try {
                const canRequestAds = await initializeAdMobWithConsent();
                if (!isMountedRef.current) return;

                if (!canRequestAds) {
                    setFallbackTopBannerInset();
                    setShowContactFallback(true);
                    return;
                }

                // Measure the native banner before showing it. Its adaptive height
                // can differ between devices and screen configurations.
                if (!sizeChangedListenerRef.current) {
                    sizeChangedListenerRef.current = await AdMob.addListener(
                        BannerAdPluginEvents.SizeChanged,
                        ({ height }) => {
                            const measuredHeight = Number(height);
                            if (Number.isFinite(measuredHeight) && measuredHeight > 0) {
                                setMeasuredTopBannerInset(measuredHeight);
                            } else if (isVisibleRef.current) {
                                setFallbackTopBannerInset();
                            }
                        }
                    );
                }

                // Register load events before requesting the banner so the
                // first load result is not missed.
                if (!loadedListenerRef.current) {
                    loadedListenerRef.current = await AdMob.addListener(
                        BannerAdPluginEvents.Loaded,
                        () => {
                            bannerLoaded = true;
                            clearFallbackTimer();
                            setShowContactFallback(false);

                            if (!isVisibleRef.current) {
                                AdMob.hideBanner().catch(() => {});
                            }
                        }
                    );
                }

                if (!failedListenerRef.current) {
                    failedListenerRef.current = await AdMob.addListener(
                        BannerAdPluginEvents.FailedToLoad,
                        (error) => {
                            clearFallbackTimer();
                            setFallbackTopBannerInset();
                            setShowContactFallback(true);
                            console.warn(
                                '[AdMob] 배너 로드 실패 상세:',
                                JSON.stringify(error)
                            );
                        }
                    );
                }

                // Google 공식 anchored adaptive banner unit ID.
                const adId = Capacitor.getPlatform() === 'android'
                    ? 'ca-app-pub-9892155087017006/1500730918'
                    : 'ca-app-pub-3940256099942544/2934735716';

                // Show a contact fallback if no load result arrives.
                // A late successful load event automatically hides it.
                fallbackTimer = window.setTimeout(() => {
                    if (isMountedRef.current && !bannerLoaded) {
                        setFallbackTopBannerInset();
                        setShowContactFallback(true);
                    }
                }, 10000);

                await AdMob.showBanner({
                    adId,
                    adSize: BannerAdSize.ADAPTIVE_BANNER,
                    position: BannerAdPosition.TOP_CENTER,
                    // Match the native banner's top edge to the status-bar safe area.
                    // Android 15+ also applies this inset natively; the value is the same,
                    // while earlier Android versions need the explicit margin here.
                    margin: Capacitor.getPlatform() === 'android'
                        ? Math.max(0, Number(androidWindowInsets?.bannerTopMargin) || 0)
                        : 0,
                    isTesting: false
                });

                if (!isMountedRef.current) {
                    clearFallbackTimer();
                    await AdMob.removeBanner().catch(() => {});
                    return;
                }

                isInitialized.current = true;
                bannerReady.current = true;
                if (!isVisibleRef.current) {
                    await AdMob.hideBanner().catch(() => {});
                }
            } catch (error) {
                clearFallbackTimer();
                if (isMountedRef.current) {
                    setFallbackTopBannerInset();
                    setShowContactFallback(true);
                }
                console.error('AdMob 동의 확인 또는 배너 초기화 실패:', error);
            } finally {
                isInitializing.current = false;
            }
        };

        initializeBanner();

        return () => {
            clearFallbackTimer();
        };
    }, [isVisible, androidWindowInsetsReady, androidWindowInsets?.bannerTopMargin]);

    // Toggle an initialized banner when the user changes tabs.
    useEffect(() => {
        if (Capacitor.getPlatform() === 'web' || !bannerReady.current) return;

        const toggleVisibility = async () => {
            try {
                if (isVisible) {
                    await AdMob.resumeBanner().catch(() => {});
                } else {
                    await AdMob.hideBanner().catch(() => {});
                }
            } catch (error) {
                console.warn('AdMob 배너 표시 상태 변경 실패:', error);
            }
        };

        toggleVisibility();
    }, [isVisible]);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            loadedListenerRef.current?.remove?.();
            failedListenerRef.current?.remove?.();
            sizeChangedListenerRef.current?.remove?.();
            setTopBannerInset('0px');
            setBannerHeight('0px');
            if (Capacitor.getPlatform() !== 'web') {
                AdMob.removeBanner().catch(() => {});
            }
        };
    }, []);

    const inquirySubject = encodeURIComponent('[택배메이트] 배너 광고 제휴 문의');
    const inquiryMailto = `mailto:kjw891224@gmail.com?subject=${inquirySubject}`;

    if (!isVisible || !showContactFallback) return null;

    return (
        <div
            className="fixed left-0 right-0 z-[9998] px-0 pointer-events-none"
            style={{
                top: Capacitor.getPlatform() === 'android'
                    ? `${Math.max(0, Number(androidWindowInsets?.statusBarTop) || 0)}px`
                    : 'max(env(safe-area-inset-top, 0px), 28px)'
            }}
            aria-label="배너 광고 제휴 문의"
        >
            <div className="flex h-[50px] w-full items-center justify-between border-y border-gray-200 bg-white/95 px-4 shadow-sm pointer-events-auto dark:border-gray-700 dark:bg-gray-800/95">
                <div className="min-w-0 pr-3">
                    <div className="truncate text-xs font-bold text-gray-800 dark:text-gray-100">
                        택배메이트 배너 광고
                    </div>
                    <div className="truncate text-[10px] text-gray-500 dark:text-gray-300">
                        이 영역에 광고를 게재해 보세요
                    </div>
                </div>
                <a
                    href={inquiryMailto}
                    className="shrink-0 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white active:bg-blue-700"
                >
                    제휴 문의
                </a>
            </div>
        </div>
    );
};

export default AdBanner;
