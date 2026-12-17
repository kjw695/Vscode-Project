// src/utils/adminHost.js
// 관리자 전용 홈페이지 도메인(delivery-mate-admin.pages.dev) 판별 및 웹 인증 리다이렉트 URL 계산 유틸리티입니다.

export const ADMIN_HOMEPAGE_HOST = 'delivery-mate-admin.pages.dev';
export const ADMIN_HOMEPAGE_URL = `https://${ADMIN_HOMEPAGE_HOST}`;

/**
 * 현재 접속한 호스트가 관리자 전용 웹 홈페이지(delivery-mate-admin.pages.dev 및 프리뷰 서브도메인)인지 판별합니다.
 */
export function isStandaloneAdminHost(customHostname) {
    if (process.env.REACT_APP_ADMIN_ONLY === 'true') {
        return true;
    }

    const hostname = String(
        customHostname !== undefined
            ? customHostname
            : (typeof window !== 'undefined' ? window.location.hostname : '')
    )
        .trim()
        .toLowerCase();

    if (!hostname) return false;
    return hostname === ADMIN_HOMEPAGE_HOST || hostname.endsWith(`.${ADMIN_HOMEPAGE_HOST}`);
}

/**
 * 웹 환경에서 Supabase OAuth 및 이메일 인증 완료 후 복귀할 정확한 리다이렉트 URL을 계산합니다.
 * - 관리자 전용 도메인(delivery-mate-admin.pages.dev): 루트 origin(https://delivery-mate-admin.pages.dev)
 * - 로컬 개발 서버의 /admin 경로: http://localhost:3000/admin
 * - 그 외 일반 웹 경로: window.location.origin
 */
export function getWebAuthRedirectUrl(customOrigin, customPathname, customHostname) {
    const origin = customOrigin !== undefined
        ? String(customOrigin)
        : (typeof window !== 'undefined' ? window.location.origin : ADMIN_HOMEPAGE_URL);
    const pathname = customPathname !== undefined
        ? String(customPathname)
        : (typeof window !== 'undefined' ? window.location.pathname : '/');

    if (isStandaloneAdminHost(customHostname)) {
        return origin;
    }
    if (pathname.startsWith('/admin')) {
        return `${origin}/admin`;
    }
    return origin;
}
