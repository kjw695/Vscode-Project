// src/utils/adminHost.test.js
// delivery-mate-admin.pages.dev 전용 호스트 판별 및 리다이렉트 URL 단위 테스트

import {
    ADMIN_HOMEPAGE_HOST,
    ADMIN_HOMEPAGE_URL,
    getWebAuthRedirectUrl,
    isStandaloneAdminHost
} from './adminHost';

describe('adminHost 관리자 전용 홈페이지 도메인 판별', () => {
    test('delivery-mate-admin.pages.dev 및 프리뷰 서브도메인을 관리자 전용 호스트로 인식한다', () => {
        expect(isStandaloneAdminHost(ADMIN_HOMEPAGE_HOST)).toBe(true);
        expect(isStandaloneAdminHost('preview-123.delivery-mate-admin.pages.dev')).toBe(true);
        expect(isStandaloneAdminHost('localhost')).toBe(false);
        expect(isStandaloneAdminHost('example.com')).toBe(false);
    });

    test('호스트와 경로에 따라 정확한 웹 인증 리다이렉트 URL을 반환한다', () => {
        expect(
            getWebAuthRedirectUrl(ADMIN_HOMEPAGE_URL, '/', ADMIN_HOMEPAGE_HOST)
        ).toBe('https://delivery-mate-admin.pages.dev');

        expect(
            getWebAuthRedirectUrl('http://localhost:3000', '/admin', 'localhost')
        ).toBe('http://localhost:3000/admin');

        expect(
            getWebAuthRedirectUrl('http://localhost:3000', '/', 'localhost')
        ).toBe('http://localhost:3000');
    });
});
