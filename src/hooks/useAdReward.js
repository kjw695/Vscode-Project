// src/hooks/useAdReward.js
import { AdMob } from '@capacitor-community/admob';
import { Capacitor } from '@capacitor/core';
import { initializeAdMobWithConsent } from '../services/adMobConsentService';

export const useAdReward = ({ 
    showConfirmation, 
    showMessage, 
    setIsLoading, 
    setLoadingMessage, 
    setStatisticsView 
}) => {
    
    // ⏳ 연간/누적 통계가 함께 사용하는 3시간 광고 이용권
    const AD_COOLDOWN_KEY = 'ad_cooldown_statistics';
    const AD_COOLDOWN_MINUTES = 180;

    const checkAdCooldown = () => {
        const now = Date.now();
        const sharedLastWatched = Number(localStorage.getItem(AD_COOLDOWN_KEY)) || 0;

        // 기존 연간/누적 개별 기록도 읽어 업데이트 직후 이용권이 사라지지 않게 합니다.
        const legacyYearly = Number(localStorage.getItem('ad_cooldown_yearly')) || 0;
        const legacyCumulative = Number(localStorage.getItem('ad_cooldown_cumulative')) || 0;
        const lastWatched = Math.max(sharedLastWatched, legacyYearly, legacyCumulative);

        return lastWatched > 0 && (now - lastWatched) / (1000 * 60) < AD_COOLDOWN_MINUTES;
    };

    const setAdCooldown = () => {
        localStorage.setItem(AD_COOLDOWN_KEY, Date.now().toString());
    };

    // 📺 3. 연간/누적/비교 버튼을 누를 때 실행될 핵심 함수 (별도 콜백이 있으면 탭 전환 대신 콜백 실행)
    const handleProtectedTabClick = async (targetTab, onUnlocked) => { 
        const isExempt = checkAdCooldown(); 
        const tabTitle = targetTab === 'yearly' ? '연간' : targetTab === 'compare' ? '비교' : '누적';
        const completeUnlock = () => {
            if (typeof onUnlocked === 'function') {
                onUnlocked();
            } else {
                setStatisticsView(targetTab);
            }
        };

        if (isExempt) {
            // 공통 3시간 이용권이 남아 있으면 광고 없이 바로 이동!
            completeUnlock();
        } else {
            // 공통 3시간 이용권이 없으면 광고 시청 안내 표시
            showConfirmation(
                `${tabTitle} 통계를 확인하려면 짧은 광고 시청이 필요합니다.\n(1회 시청 시 연간·누적·비교 통계 모두 3시간 이용 가능! 🎫)`,
                async () => {
                    try {
                        setIsLoading(true);
                        setLoadingMessage('광고를 준비 중입니다...');

                        // 웹(브라우저) 환경에서는 애드몹이 작동하지 않으므로 바로 넘겨주는 안전장치
                        if (Capacitor.getPlatform() === 'web') {
                            setIsLoading(false);
                            console.log("웹 환경: 광고가 스킵되고 바로 이동합니다.");
                            setAdCooldown();
                            completeUnlock();
                            return;
                        }

                        // Refresh consent and confirm that an ad request is permitted.
                        const canRequestAds = await initializeAdMobWithConsent();
                        if (!canRequestAds) {
                            setIsLoading(false);
                            showMessage("현재 광고를 표시할 수 없습니다. 잠시 후 다시 시도해주세요.");
                            return;
                        }

                        // 보상형 광고 로드
                        await AdMob.prepareRewardVideoAd({
                            adId: Capacitor.getPlatform() === 'android' 
                                ? 'ca-app-pub-9892155087017006/6106659870'  
                                : 'ca-app-pub-3940256099942544/1712480198', 
                            isTesting: false 
                        });

                        setIsLoading(false); 
                        await AdMob.showRewardVideoAd(); 

                        // 광고 시청이 무사히 끝나면
                        setAdCooldown(); 
                        completeUnlock(); 

                    } catch (error) {
                        console.error('광고 실행 실패:', error);
                        setIsLoading(false);
                        showMessage("광고를 불러올 수 없습니다. 인터넷 연결을 확인해주세요.");
                    }
                }
            );
        }
    };

    // 밖에서 쓸 수 있게 함수를 반환합니다.
    return { handleProtectedTabClick };
};
