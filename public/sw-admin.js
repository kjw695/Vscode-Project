// public/sw-admin.js
// 택배메이트 관리자 홈페이지 PWA 설치(홈 화면에 추가)를 지원하는 경량 서비스 워커입니다.
// 최신 근무표·배차 데이터가 항상 반영되도록 네트워크 우선(패스스루) 방식으로 동작합니다.

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
    // 네트워크 요청을 가로채지 않고 브라우저 기본 네트워크 동작을 유지합니다.
});
