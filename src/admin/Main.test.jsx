import React from 'react';
import { TextDecoder, TextEncoder } from 'util';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Main from './Main';

if (typeof global.TextEncoder === 'undefined') {
    global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === 'undefined') {
    global.TextDecoder = TextDecoder;
}

let mockAuthState = {
    isAuthLoading: false,
    isLoggedIn: true,
    user: { id: 'mock-admin-user', email: 'owner@example.com' },
    profile: { full_name: '김대표' },
    sendEmailOtp: jest.fn().mockResolvedValue({}),
    verifyEmailOtp: jest.fn().mockResolvedValue({}),
    signInWithEmailPassword: jest.fn().mockResolvedValue({}),
    signInWithOAuth: jest.fn().mockResolvedValue({})
};

jest.mock('../contexts/AuthContext', () => ({
    useAuth: () => mockAuthState
}));

jest.mock('@capacitor/core', () => ({
    Capacitor: {
        getPlatform: () => 'web',
        isNativePlatform: () => false
    },
    registerPlugin: () => ({})
}));

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: () => Promise.resolve({ value: null }),
        set: () => Promise.resolve({}),
        remove: () => Promise.resolve({})
    }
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

jest.mock('@capacitor/filesystem', () => ({
    Filesystem: {
        writeFile: () => Promise.resolve({ uri: 'file://mock' })
    },
    Directory: {
        Documents: 'DOCUMENTS'
    }
}));

jest.mock('@capacitor/share', () => ({
    Share: {
        share: () => Promise.resolve({})
    }
}));

jest.mock('@capacitor/app', () => ({
    App: {
        addListener: () => Promise.resolve({ remove: () => {} })
    }
}));

describe('택배메이트 관리자 홈페이지(Shiftee 스타일 레이아웃) 통합 테스트', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('my_regions', JSON.stringify(['청주']));
        localStorage.setItem('my_teams', JSON.stringify([
            { id: 'T1', name: '1팀', region: '청주', shift: 'day' }
        ]));
        localStorage.setItem('my_employees', JSON.stringify([
            { id: 'E1', name: '홍길동', team_id: 'T1', type: 'base', pattern: '주 5일', active: true },
            { id: 'E2', name: '이백업', team_id: 'T1', type: 'sub', pattern: '주 5일', active: true }
        ]));
        localStorage.setItem('my_routes', JSON.stringify([
            { id: 'R1', name: '206A', team_id: 'T1', assigned_emp_id: 'E1' },
            { id: 'R2', name: '207B', team_id: 'T1', assigned_emp_id: null }
        ]));
    });

    test('내 앱 로고와 네이비 사이드바 메뉴 및 실시간 홈 운영 지표를 표시한다', async () => {
        const handleBack = jest.fn();
        render(<Main onBack={handleBack} />);

        expect(await screen.findByAltText('택배메이트 로고')).toBeInTheDocument();
        expect(screen.getByText('택배메이트')).toBeInTheDocument();
        expect(screen.getByText('ADMIN')).toBeInTheDocument();
        expect(screen.getByText('관리자 운영 대시보드')).toBeInTheDocument();

        const nav = screen.getByLabelText('관리자 주 메뉴');
        expect(within(nav).getByText('홈')).toBeInTheDocument();
        expect(within(nav).getByText('근무일정')).toBeInTheDocument();
        expect(within(nav).getByText('주간 근무표')).toBeInTheDocument();
        expect(within(nav).getByText('월간 달력형')).toBeInTheDocument();
        expect(within(nav).getByText('고정 휴무')).toBeInTheDocument();
        expect(within(nav).getByText('요청 내역')).toBeInTheDocument();
        expect(within(nav).getByText('노선 배치')).toBeInTheDocument();
        expect(within(nav).getByText('직원 관리')).toBeInTheDocument();
        expect(within(nav).getByText('수요 리포트')).toBeInTheDocument();
        expect(within(nav).getByText('팀 · 지역 관리')).toBeInTheDocument();
        expect(within(nav).getByText('회사 설정')).toBeInTheDocument();
        expect(within(nav).getByText('백업 · 감사 로그')).toBeInTheDocument();

        // 실시간 미배정 노선(1개) 표시 확인
        expect(screen.getByText('미배정 노선 1개 확인 필요')).toBeInTheDocument();
    });

    test('사이드바에서 근무일정·요청 내역·노선 배치·직원 관리 화면으로 즉시 전환한다', async () => {
        render(<Main onBack={jest.fn()} />);

        const nav = await screen.findByLabelText('관리자 주 메뉴');

        // 1. 주간 근무표 전환 및 Shiftee 스타일 [오늘]·[다운로드]·직무 필터 확인
        fireEvent.click(within(nav).getByText('주간 근무표'));
        expect(await screen.findByText('다운로드')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '오늘' })).toBeInTheDocument();
        expect(screen.getByLabelText('직무 구분 필터')).toBeInTheDocument();
        expect(screen.getByText('홍길동')).toBeInTheDocument();

        // 2. 월간 달력형 하위 메뉴 전환 확인
        fireEvent.click(within(nav).getByText('월간 달력형'));
        expect(await screen.findByText('월간 휴무 분포')).toBeInTheDocument();

        // 3. 통합 요청 내역 화면 전환 확인
        fireEvent.click(within(nav).getByText('요청 내역'));
        expect(await screen.findByText('승인 대기 요청')).toBeInTheDocument();

        // 4. 노선 배치 화면 전환 확인
        fireEvent.click(within(nav).getByText('노선 배치'));
        expect(await screen.findByText('206A')).toBeInTheDocument();
        expect(screen.getByText('207B')).toBeInTheDocument();

        // 5. 직원 관리 화면 전환 확인
        fireEvent.click(within(nav).getByText('직원 관리'));
        expect(await screen.findByText('격주 짝 관리')).toBeInTheDocument();
        expect(screen.getByText('직원 등록')).toBeInTheDocument();

        // 6. 회사 설정으로 이동된 엑셀 · CSV 일괄 등록 버튼 확인
        fireEvent.click(within(nav).getByText('회사 설정'));
        expect(await screen.findByText('엑셀 · CSV 일괄 등록')).toBeInTheDocument();
    });

    test('비로그인 상태에서는 오프라인 대시보드를 차단하고 3종 인증 로그인 화면만 표시한다', async () => {
        const prevAuth = mockAuthState;
        mockAuthState = { ...prevAuth, isLoggedIn: false, user: null };
        try {
            render(<Main />);
            expect(await screen.findByText('택배메이트 관리자 로그인')).toBeInTheDocument();
            expect(screen.getByText('로그인된 회사 관리자 계정만 이용할 수 있습니다')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: '이메일 인증코드' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: '구글 · 카카오' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: '비밀번호 로그인' })).toBeInTheDocument();
            expect(screen.queryByLabelText('로그인 창 닫기')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /엑셀·CSV 자동 등록/ })).not.toBeInTheDocument();
        } finally {
            mockAuthState = prevAuth;
        }
    });

    test('로그인 상태에서 엑셀·CSV 업로드 마법사로 팀과 직원을 일괄 등록한다', async () => {
        render(<Main />);

        // 홈 화면의 [엑셀·CSV 자동 등록] 클릭 -> CSV 업로드 -> 분석 결과 검토 -> 일괄 등록
        fireEvent.click(await screen.findByRole('button', { name: /엑셀·CSV 자동 등록/ }));
        expect(await screen.findByText('근무표 엑셀 · CSV 업로드 자동 등록')).toBeInTheDocument();

        const csvContent = [
            '업무일,사업자등록번호,캠프명,웨이브,아이디,업무상태,회전,업무라우트',
            '2024-11-24,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"',
            '2024-11-25,8011400958,천안1,WAVE2,wjddn32,출근,"1회전,2회전","016A,016B"',
            '2024-11-26,8011400958,천안1,WAVE2,wjddn32,휴무,,',
            '2024-11-26,8011400958,천안1,WAVE2,backup01,출근,"1회전,2회전","016A,016B"'
        ].join('\n');

        const fileInput = screen.getByLabelText('근무표 파일 선택');
        const mockFile = new File([csvContent], 'sample_schedule.csv', { type: 'text/csv' });
        fireEvent.change(fileInput, { target: { files: [mockFile] } });

        expect(await screen.findByText('감지된 사업자등록번호')).toBeInTheDocument();
        expect(screen.getByDisplayValue('1팀')).toBeInTheDocument();
        expect(screen.getByDisplayValue('016A, 016B')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /선택한 팀 · 노선 · 직원 일괄 등록/ }));
        expect(await screen.findByText('팀 · 노선 · 직원 자동 등록이 완료되었습니다!')).toBeInTheDocument();
    });
});
