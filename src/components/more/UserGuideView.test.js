import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import UserGuideView from './UserGuideView';

describe('UserGuideView', () => {
    test('책 넘김 버튼과 목차로 페이지를 이동하고 마지막 장에서 처음으로 돌아갈 수 있다', () => {
        render(<UserGuideView onBack={jest.fn()} isDarkMode={false} />);

        expect(screen.getByText('배송 가이드북')).toBeInTheDocument();
        expect(screen.getByText('1 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('택배메이트 사용 가이드북')).toBeInTheDocument();

        // 다음 장 버튼으로 2페이지(홈 화면) 이동
        fireEvent.click(screen.getByRole('button', { name: '다음 장' }));
        expect(screen.getByText('2 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('이번 달 수익과 달력을 한눈에')).toBeInTheDocument();

        // 목차를 열어 3페이지(데이터 입력)에서 수익/지출 전환 동작 확인
        fireEvent.click(screen.getByRole('button', { name: '목차' }));
        fireEvent.click(screen.getByRole('button', { name: /3\. 회전별 입력과 고정 지출·할부/ }));
        expect(screen.getByText('3 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('공통 단가 (원)')).toBeInTheDocument();
        expect(screen.getByText('계산하기')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: '지출' }));
        expect(screen.getByText('할부/정기결제 관리')).toBeInTheDocument();
        expect(screen.getByText('고정 지출 / 할부 등록')).toBeInTheDocument();
        expect(screen.getByText('유류비')).toBeInTheDocument();

        // 목차를 열어 4페이지(배송 및 정산 설정) 확인
        fireEvent.click(screen.getByRole('button', { name: '목차' }));
        fireEvent.click(screen.getByRole('button', { name: /4\. 내 근무 조건에 맞춘 초기 설정/ }));
        expect(screen.getByText('4 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('계정 및 회사')).toBeInTheDocument();
        expect(screen.getByText('장부 화면 설정')).toBeInTheDocument();
        expect(screen.getAllByText('월별 집계 기간 설정').length).toBeGreaterThanOrEqual(2);

        // 목차를 열어 5페이지(통계 및 비교)로 이동 후 통계/비교/매출/지출 전환 확인
        fireEvent.click(screen.getByRole('button', { name: '목차' }));
        fireEvent.click(screen.getByRole('button', { name: /5\. 월·연·누적 통계와 기간별 비교/ }));
        expect(screen.getByText('5 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('월·연·누적 통계와 기간별 비교')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '지출' }));
        expect(screen.getByText('지출 항목 비교')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '통계 기본 화면 보기' }));
        expect(screen.getByText('순 수익')).toBeInTheDocument();

        // 목차를 열어 6페이지(검색/데이터 관리) 전환 확인
        fireEvent.click(screen.getByRole('button', { name: '목차' }));
        fireEvent.click(screen.getByRole('button', { name: /6\. 과거 기록 검색과 CSV 파일 백업/ }));
        expect(screen.getByText('메모만 보기')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /데이터 관리 화면/ }));
        expect(screen.getByText('CSV 파일 내보내기')).toBeInTheDocument();
        expect(screen.getAllByText('내 데이터 삭제').length).toBeGreaterThanOrEqual(1);

        // 목차를 열어 7페이지(업무 도구) 전환 확인
        fireEvent.click(screen.getByRole('button', { name: '목차' }));
        fireEvent.click(screen.getByRole('button', { name: /7\. 일상점검표와 반품 채번 요청/ }));
        expect(screen.getByText('차량 점검 항목')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /2\s*반품 채번 요청$/ }));
        expect(screen.getByText('양식 등록/관리')).toBeInTheDocument();
        expect(screen.getByText('채번 설문지 열기')).toBeInTheDocument();

        // 크게 보기 모달 열기/닫기 및 번호 핀 선택 확인
        fireEvent.click(screen.getByRole('button', { name: '실제 핸드폰 크기로 크게 보기' }));
        expect(screen.getByRole('dialog', { name: '가이드 화면 크게 보기' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '큰 화면 닫기' }));
        expect(screen.queryByRole('dialog', { name: '가이드 화면 크게 보기' })).not.toBeInTheDocument();

        // 마지막 페이지(8페이지: 계정/팀·휴무)로 이동 후 전환 및 처음으로 버튼 동작 확인
        fireEvent.click(screen.getByRole('button', { name: '8페이지로 이동' }));
        expect(screen.getByText('8 / 8 페이지')).toBeInTheDocument();
        expect(screen.getByText('✓ Google 연결됨')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /팀 · 휴무 관리/ }));
        expect(screen.getByText('팀 및 벤더 관리')).toBeInTheDocument();
        expect(screen.getByText('나의 스케줄')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '처음으로' }));
        expect(screen.getByText('1 / 8 페이지')).toBeInTheDocument();
    });

    test('터치 스와이프와 마우스 드래그 및 1:1 보기 슬라이드로 페이지를 넘길 수 있다', () => {
        const { container } = render(<UserGuideView onBack={jest.fn()} isDarkMode={false} />);
        const bookArticle = container.querySelector('article');
        expect(bookArticle).toBeInTheDocument();

        // 1 -> 2 페이지 터치 슬라이드 (왼쪽으로 밀기)
        fireEvent.touchStart(bookArticle, { touches: [{ clientX: 260, clientY: 200 }] });
        fireEvent.touchMove(bookArticle, { touches: [{ clientX: 160, clientY: 205 }] });
        fireEvent.touchEnd(bookArticle, { changedTouches: [{ clientX: 150, clientY: 205 }] });
        expect(screen.getByText('2 / 8 페이지')).toBeInTheDocument();

        // 2 -> 3 페이지 마우스 드래그 슬라이드 (왼쪽으로 밀기)
        fireEvent.mouseDown(bookArticle, { button: 0, clientX: 260, clientY: 200 });
        fireEvent.mouseMove(bookArticle, { clientX: 160, clientY: 202 });
        fireEvent.mouseUp(bookArticle, { clientX: 150, clientY: 202 });
        expect(screen.getByText('3 / 8 페이지')).toBeInTheDocument();

        // 3 -> 2 페이지 오른쪽 슬라이드로 이전 장 이동
        fireEvent.mouseDown(bookArticle, { button: 0, clientX: 120, clientY: 200 });
        fireEvent.mouseMove(bookArticle, { clientX: 220, clientY: 204 });
        fireEvent.mouseUp(bookArticle, { clientX: 230, clientY: 204 });
        expect(screen.getByText('2 / 8 페이지')).toBeInTheDocument();

        // 1:1 보기 모달 안에서도 마우스/터치 슬라이드로 페이지 넘김 가능
        fireEvent.click(screen.getByRole('button', { name: '실제 핸드폰 크기로 크게 보기' }));
        const modal = screen.getByRole('dialog', { name: '가이드 화면 크게 보기' });
        const modalSlideArea = modal.querySelector('.overflow-y-auto');
        fireEvent.mouseDown(modalSlideArea, { button: 0, clientX: 260, clientY: 300 });
        fireEvent.mouseMove(modalSlideArea, { clientX: 150, clientY: 302 });
        fireEvent.mouseUp(modalSlideArea, { clientX: 140, clientY: 302 });
        expect(screen.getByText('3 / 8 · 좌우로 밀어 넘기기')).toBeInTheDocument();
    });
});
