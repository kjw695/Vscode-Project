// src/components/more/UserGuideView.js

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Lightbulb, List, X } from 'lucide-react';
import UserGuidePhoneMockup, { PinBadge } from './UserGuidePhoneMockup';

// 가이드북 전체 장(페이지) 정의입니다. 각 항목의 번호는 핸드폰 화면 목업의 번호 핀과 1:1로 연결됩니다.
const GUIDE_BOOK_PAGES = [
    {
        id: 'cover',
        chapter: 'GUIDE 01 · 시작하기',
        title: '택배메이트 사용 가이드북',
        subtitle: '배송 수익·지출 기록부터 통계 비교, 휴무 관리까지 한 권으로 익혀보세요.',
        points: [
            {
                num: 1,
                color: 'amber',
                title: '하단 5개 핵심 탭',
                desc: '데이터(입력·목록), 통계(분석·비교), 홈(요약·달력), 검색, 더보기(설정·업무도구)로 구성됩니다.'
            },
            {
                num: 2,
                color: 'blue',
                title: '책처럼 넘겨보기',
                desc: '화면을 좌우로 밀거나 아래 이전·다음 버튼을 눌러 페이지를 넘길 수 있습니다.'
            }
        ],
        tip: '처음 설치하셨다면 4페이지(단가·정산 기간 설정)를 먼저 맞춰두시면 입력이 훨씬 빨라집니다.'
    },
    {
        id: 'home',
        chapter: 'GUIDE 02 · 홈 화면',
        title: '이번 달 수익과 달력을 한눈에',
        subtitle: '상단 근무 현황부터 목표 달성률, 일별 금액·물량 달력까지 바로 확인합니다.',
        points: [
            {
                num: 1,
                color: 'blue',
                title: '근무일 · 휴무일 · 남은 근무 · 일상점검표',
                desc: '상단 4칸에서 이번 달 근무 현황을 확인하고, 오른쪽 일상점검표 칸을 눌러 바로 점검표를 작성합니다.'
            },
            {
                num: 2,
                color: 'amber',
                title: '이번 달 총 금액 · 목표 바 · 당겨서 시간별 날씨',
                desc: '전월 대비 증감, 현재 날씨, 목표 대비 트럭 게이지를 확인하며 맨 위에서 아래로 당기면 시간별 비·눈 예보 패널이 열립니다.'
            },
            {
                num: 3,
                color: 'blue',
                title: '금액 · 물량 전환 달력',
                desc: '왼쪽 ⇄ 금액/물량 버튼을 눌러 일별 금액과 배송·반품·프레시백 건수를 바꿔 볼 수 있습니다.'
            },
            {
                num: 4,
                color: 'purple',
                title: '휴무 · 오늘 빠른 이동 버튼',
                desc: '오른쪽 휴무 버튼으로 개인 휴무·팀 근무표를 관리하고, 오늘 버튼으로 현재 날짜 달력으로 돌아옵니다.'
            }
        ],
        tip: '달력 날짜를 누르면 해당 날짜의 상세 내역을 확인·수정하거나 바로 기록을 추가할 수 있습니다.'
    },
    {
        id: 'entry',
        chapter: 'GUIDE 03 · 데이터 입력',
        title: '회전별 입력과 고정 지출·할부',
        subtitle: '매일의 배송 수량과 유류비·차량 유지비 같은 지출을 빠르게 남깁니다.',
        points: [
            {
                num: 1,
                color: 'blue',
                title: '수익 · 지출 전환',
                desc: '상단 토글로 수익과 지출 입력을 오가며 기록합니다. 위 예시 화면에서 수익·지출 버튼을 눌러 두 화면을 모두 볼 수 있습니다.'
            },
            {
                num: 2,
                color: 'amber',
                title: '회전 선택 및 물량 계산기',
                desc: '1회전~6회전을 선택해 나누어 입력하고, 계산하기 버튼으로 총합·차이를 바로 계산합니다.'
            },
            {
                num: 3,
                color: 'emerald',
                title: '실시간 예상 합계 · 저장',
                desc: '하단 바에서 예상 합계를 확인한 뒤 저장하기를 누릅니다. 지출 탭에서는 할부/정기결제도 일괄 등록할 수 있습니다.'
            }
        ],
        tip: '데이터 탭 상단의 [데이터] 하위 탭으로 이동하면 입력한 전체 목록을 수정·삭제할 수 있습니다.'
    },
    {
        id: 'settings',
        chapter: 'GUIDE 04 · 배송 및 정산 설정',
        title: '내 근무 조건에 맞춘 초기 설정',
        subtitle: '더보기 > 배송 및 정산 메뉴에서 단가, 항목, 정산일을 내 기준으로 맞춥니다.',
        points: [
            {
                num: 1,
                color: 'amber',
                title: '단가 설정',
                desc: '자주 쓰는 공통 단가(예: 750원, 800원)와 프레시백·프로모션 같은 개별 단가를 등록합니다.'
            },
            {
                num: 2,
                color: 'blue',
                title: '항목 관리',
                desc: '수익·지출 항목을 새로 추가하거나 순서를 바꾸고, 안 쓰는 항목은 숨길 수 있습니다.'
            },
            {
                num: 3,
                color: 'emerald',
                title: '월별 집계 기간 설정',
                desc: '정산 주기가 26일~25일, 1일~말일 등 업체마다 달라도 내 정산일에 맞춰 통계를 집계합니다.'
            },
            {
                num: 4,
                color: 'purple',
                title: '홈 화면 배치 설정',
                desc: '장부 화면 설정 > 홈 화면 배치 설정에서 윗줄·아랫줄 4칸 위젯 배치, 여백 유지/자동 맞춤, 당겨서 시간별 날씨 패널을 커스텀합니다.'
            }
        ],
        tip: '목표 금액과 보험사 설정, 홈 물량·달력 표시 항목도 더보기 메뉴에서 자유롭게 바꿀 수 있습니다.'
    },
    {
        id: 'compare',
        chapter: 'GUIDE 05 · 통계 및 비교',
        title: '월·연·누적 통계와 기간별 비교',
        subtitle: '실제 장부 기록을 바탕으로 지난 기간 대비 매출·지출 변화를 확인합니다.',
        points: [
            {
                num: 1,
                color: 'blue',
                title: '월간 · 연간 · 누적 및 비교 버튼',
                desc: '통계 상단 오른쪽의 비교 버튼을 누르면 매출·지출 비교 화면이 열립니다. (예시 화면의 ←·통계 탭 버튼으로 오갈 수 있습니다.)'
            },
            {
                num: 2,
                color: 'amber',
                title: '연간 · 월간 · 주간 · 일간 · 직접 설정',
                desc: '원하는 비교 단위를 고르거나 직접 시작·종료일을 지정해 두 기간을 비교할 수 있습니다.'
            },
            {
                num: 3,
                color: 'emerald',
                title: '증감 배지 및 항목별 막대 그래프',
                desc: '증가는 빨강, 감소는 파랑으로 표시되며 배송·반품·유류비 등 항목별 차이를 그래프로 보여줍니다.'
            }
        ],
        tip: '화면이 작은 폰에서는 연간~직접 설정 칩 영역을 좌우로 밀어 선택할 수 있습니다.'
    },
    {
        id: 'searchData',
        chapter: 'GUIDE 06 · 검색 및 데이터 관리',
        title: '과거 기록 검색과 CSV 파일 백업',
        subtitle: '필요한 내역을 빠르게 찾고 엑셀 호환 파일(CSV)로 안전하게 보관합니다.',
        points: [
            {
                num: 1,
                color: 'blue',
                title: '키워드 검색 및 메모만 보기',
                desc: '검색 탭에서 항목명이나 메모 단어로 과거 기록을 찾고 바로 수정·삭제할 수 있습니다.'
            },
            {
                num: 2,
                color: 'emerald',
                title: 'CSV 내보내기 · 가져오기',
                desc: '더보기 > 데이터 관리에서 전체 장부를 CSV 파일로 저장하거나 백업 파일을 다시 불러옵니다. (예시 상단 탭으로 화면 전환)'
            },
            {
                num: 3,
                color: 'amber',
                title: '설정 초기화 vs 내 데이터 삭제',
                desc: '설정 초기화는 단가·항목 설정만 되돌리고, 내 데이터 삭제는 장부와 점검표·채번 이력을 삭제합니다.'
            }
        ],
        tip: '중요한 정산 기간이 끝날 때마다 CSV 내보내기로 휴대폰이나 클라우드에 백업해두면 더욱 안전합니다.'
    },
    {
        id: 'inspection',
        chapter: 'GUIDE 07 · 업무 도구',
        title: '일상점검표와 반품 채번 요청',
        subtitle: '매일 쓰는 차량 점검표 작성과 캠프별 반품 채번 요청을 간편하게 처리합니다.',
        points: [
            {
                num: 1,
                color: 'emerald',
                title: '일상점검표 전자서명 · PDF',
                desc: '점검 항목 체크 후 서명을 등록해두면 매일 빠르게 저장하고 PDF 출력·미리보기를 할 수 있습니다.'
            },
            {
                num: 2,
                color: 'blue',
                title: '반품 채번 요청',
                desc: '더보기 > 반품 채번 요청에서 기사 ID와 캠프 양식을 설정하고 요청 내역을 관리합니다. (예시 상단 탭으로 화면 전환)'
            }
        ],
        tip: '일상점검표 화면 안에서 출발 전 지정 시간에 알림을 받도록 점검 알림을 설정할 수 있습니다.'
    },
    {
        id: 'accountTeam',
        chapter: 'GUIDE 08 · 계정 백업 및 팀·휴무',
        title: '클라우드 자동 동기화와 팀 근무표',
        subtitle: '로그인해 기기를 바꿔도 데이터를 유지하고, 팀원과 휴무 일정을 맞춥니다.',
        points: [
            {
                num: 1,
                color: 'blue',
                title: '계정 연동 및 자동 동기화',
                desc: 'Google·카카오 로그인 시 장부와 단가·항목 설정이 서버에 저장되며, 오프라인 기록도 재연결 시 자동 백업됩니다.'
            },
            {
                num: 2,
                color: 'amber',
                title: '팀 관리 및 휴무 교환·신청',
                desc: '초대코드로 팀에 가입하면 확정된 팀 근무표와 연동되어 휴무 교환·추가 휴무 신청을 이용할 수 있습니다. (예시 상단 탭으로 화면 전환)'
            }
        ],
        tip: '비로그인 상태로 사용하던 장부가 있다면 로그인 후 계정 관리의 게스트 장부 가져오기로 합칠 수 있습니다.'
    }
];

function UserGuideView({ onBack, isDarkMode }) {
    const [pageIndex, setPageIndex] = useState(0);
    const [showToc, setShowToc] = useState(false);
    const [activePin, setActivePin] = useState(null);
    const [isPhoneExpanded, setIsPhoneExpanded] = useState(false);
    const [dragOffset, setDragOffset] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const containerRef = useRef(null);
    const gestureRef = useRef({
        active: false,
        source: null,
        startX: 0,
        startY: 0,
        lastX: 0,
        lastY: 0,
        axisLocked: null
    });
    const suppressClickRef = useRef(false);

    const totalPages = GUIDE_BOOK_PAGES.length;
    const currentPage = GUIDE_BOOK_PAGES[pageIndex] || GUIDE_BOOK_PAGES[0];
    const dark = Boolean(isDarkMode);

    const scrollGuideToTop = () => {
        const scrollContainer = containerRef.current?.closest('.overflow-y-auto');
        if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
            scrollContainer.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        }
    };

    // 더보기 하단에서 가이드북에 진입할 때도 항상 첫 페이지 상단부터 보이도록 초기화합니다.
    useEffect(() => {
        scrollGuideToTop();
    }, []);

    const goToPage = (nextIndex) => {
        const clamped = Math.max(0, Math.min(totalPages - 1, nextIndex));
        setPageIndex(clamped);
        setActivePin(null);
        setShowToc(false);
        setDragOffset(0);
        setIsDragging(false);
        scrollGuideToTop();
    };

    const isInsideHorizontalScroller = (target) => {
        const scroller = target?.closest?.('.overflow-x-auto');
        if (!scroller) return false;
        return scroller.scrollWidth > scroller.clientWidth + 2;
    };

    const beginSlideGesture = (source, clientX, clientY, target) => {
        if (isInsideHorizontalScroller(target)) return;
        gestureRef.current = {
            active: true,
            source,
            startX: clientX,
            startY: clientY,
            lastX: clientX,
            lastY: clientY,
            axisLocked: null
        };
        suppressClickRef.current = false;
    };

    const moveSlideGesture = (source, clientX, clientY) => {
        const g = gestureRef.current;
        if (!g.active || g.source !== source) return;

        g.lastX = clientX;
        g.lastY = clientY;
        const deltaX = clientX - g.startX;
        const deltaY = clientY - g.startY;

        if (!g.axisLocked) {
            if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
            if (Math.abs(deltaX) > Math.abs(deltaY)) {
                g.axisLocked = 'x';
                setIsDragging(true);
            } else {
                g.axisLocked = 'y';
                g.active = false;
                return;
            }
        }

        if (g.axisLocked === 'x') {
            const atStartEdge = pageIndex === 0 && deltaX > 0;
            const atEndEdge = pageIndex === totalPages - 1 && deltaX < 0;
            const damped = (atStartEdge || atEndEdge) ? deltaX * 0.25 : deltaX * 0.85;
            setDragOffset(Math.max(-140, Math.min(140, damped)));
            if (Math.abs(deltaX) > 12) {
                suppressClickRef.current = true;
            }
        }
    };

    const endSlideGesture = (source, clientX, clientY) => {
        const g = gestureRef.current;
        if (!g.active || g.source !== source) return;

        const endX = Number.isFinite(clientX) ? clientX : g.lastX;
        const endY = Number.isFinite(clientY) ? clientY : g.lastY;
        const deltaFromRightToLeft = g.startX - endX;
        const deltaY = g.startY - endY;
        const wasHorizontal = g.axisLocked === 'x' || (Math.abs(deltaFromRightToLeft) > 36 && Math.abs(deltaFromRightToLeft) > Math.abs(deltaY) * 1.15);

        g.active = false;
        g.source = null;
        g.axisLocked = null;
        setIsDragging(false);
        setDragOffset(0);

        if (wasHorizontal && Math.abs(deltaFromRightToLeft) > 36 && Math.abs(deltaFromRightToLeft) > Math.abs(deltaY) * 1.1) {
            suppressClickRef.current = { x: endX, y: endY, expiresAt: Date.now() + 80 };
            if (deltaFromRightToLeft > 0 && pageIndex < totalPages - 1) {
                goToPage(pageIndex + 1);
            } else if (deltaFromRightToLeft < 0 && pageIndex > 0) {
                goToPage(pageIndex - 1);
            }
        } else {
            suppressClickRef.current = null;
        }
    };

    const handleTouchStart = (event) => {
        const touch = event.touches?.[0];
        if (!touch) return;
        beginSlideGesture('touch', touch.clientX, touch.clientY, event.target);
    };

    const handleTouchMove = (event) => {
        const touch = event.touches?.[0];
        if (!touch) return;
        moveSlideGesture('touch', touch.clientX, touch.clientY);
    };

    const handleTouchEnd = (event) => {
        const touch = event.changedTouches?.[0];
        endSlideGesture('touch', touch?.clientX, touch?.clientY);
    };

    const handleTouchCancel = () => {
        gestureRef.current.active = false;
        gestureRef.current.source = null;
        gestureRef.current.axisLocked = null;
        setIsDragging(false);
        setDragOffset(0);
    };

    const handleMouseDown = (event) => {
        if (event.button !== 0) return;
        beginSlideGesture('mouse', event.clientX, event.clientY, event.target);
    };

    const handleMouseMove = (event) => {
        moveSlideGesture('mouse', event.clientX, event.clientY);
    };

    const handleMouseUp = (event) => {
        endSlideGesture('mouse', event.clientX, event.clientY);
    };

    const handleClickCapture = (event) => {
        const suppressed = suppressClickRef.current;
        if (!suppressed) return;
        suppressClickRef.current = null;
        if (Date.now() > suppressed.expiresAt) return;
        // 드래그 직후 동일 좌표에서 발생하는 브라우저 합성 click만 차단하고, 키보드/다른 버튼 클릭은 허용합니다.
        if ((event.clientX !== 0 || event.clientY !== 0) && event.clientX === suppressed.x && event.clientY === suppressed.y) {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    const mutedClass = dark ? 'text-gray-400' : 'text-gray-500';
    const cardSurface = dark
        ? 'border-gray-600 bg-gray-900/80 text-gray-100'
        : 'border-amber-200/80 bg-[#fffdf8] text-gray-900';

    return (
        <div ref={containerRef} className="mx-auto w-full max-w-lg pt-3 pb-6">
            {/* 상단 헤더 */}
            <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={onBack}
                        aria-label="더보기 화면으로 돌아가기"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                            dark ? 'bg-gray-700 text-gray-100 hover:bg-gray-600' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                    >
                        <ChevronLeft size={20} />
                    </button>
                    <div className="min-w-0">
                        <h2 className="truncate text-lg font-black">배송 가이드북</h2>
                        <p className={`text-[11px] ${mutedClass}`}>
                            {pageIndex + 1} / {totalPages} 페이지
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => setShowToc((prev) => !prev)}
                    aria-expanded={showToc}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                        showToc
                            ? 'border-amber-500 bg-amber-500 text-black'
                            : (dark
                                ? 'border-gray-600 bg-gray-700 text-gray-200 hover:bg-gray-600'
                                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50')
                    }`}
                >
                    <List size={14} />
                    목차
                </button>
            </div>

            {/* 목차 패널 */}
            {showToc && (
                <nav
                    aria-label="가이드북 목차"
                    className={`mb-3 rounded-2xl border p-2.5 shadow-sm ${
                        dark ? 'border-gray-600 bg-gray-900/90' : 'border-gray-200 bg-gray-50'
                    }`}
                >
                    <p className={`mb-2 px-1 text-[11px] font-bold ${mutedClass}`}>원하는 장을 눌러 바로 이동하세요</p>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {GUIDE_BOOK_PAGES.map((page, idx) => {
                            const isCurrent = idx === pageIndex;
                            return (
                                <button
                                    key={page.id}
                                    type="button"
                                    onClick={() => goToPage(idx)}
                                    className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                                        isCurrent
                                            ? 'bg-amber-500 font-bold text-black'
                                            : (dark ? 'bg-gray-800 text-gray-200 hover:bg-gray-700' : 'bg-white text-gray-800 hover:bg-amber-50')
                                    }`}
                                >
                                    <span className="truncate">
                                        {idx + 1}. {page.title}
                                    </span>
                                    <ChevronRight size={14} className="shrink-0 opacity-60" />
                                </button>
                            );
                        })}
                    </div>
                </nav>
            )}

            {/* 책 페이지 본문 (왼쪽 책등 + 겹친 종이 카드 효과) */}
            <div className="relative w-full overflow-hidden pr-1">
                {/* 뒷장 책 페이지 겹침 효과 */}
                <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-2 right-0 left-3 translate-x-1 rounded-2xl border ${
                        dark ? 'border-gray-700 bg-gray-800/70' : 'border-amber-200/70 bg-amber-50/70'
                    }`}
                />

                <article
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchCancel}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onClickCapture={handleClickCapture}
                    style={{
                        touchAction: 'pan-y',
                        transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
                        transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                    }}
                    className={`relative flex select-none overflow-hidden rounded-2xl border shadow-md ${cardSurface}`}
                >
                    {/* 책등(바인딩) 표현 */}
                    <div
                        aria-hidden="true"
                        className={`w-2 shrink-0 ${
                            dark
                                ? 'bg-gradient-to-r from-gray-950 via-gray-800 to-gray-900 border-r border-gray-700'
                                : 'bg-gradient-to-r from-amber-200 via-amber-100 to-[#fffdf8] border-r border-amber-200/80'
                        }`}
                    />

                    <div key={currentPage.id} className="min-w-0 flex-1 p-2.5 sm:p-4">
                        {/* 챕터 헤더 */}
                        <div className="mb-2.5 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                    <BookOpen size={11} />
                                    {currentPage.chapter}
                                </span>
                                <h3 className="mt-1.5 text-base font-black leading-snug sm:text-lg">
                                    {currentPage.title}
                                </h3>
                                <p className={`mt-0.5 text-xs leading-relaxed ${mutedClass}`}>
                                    {currentPage.subtitle}
                                </p>
                            </div>
                        </div>

                        {/* 실제 S26 비율(360×780) 화면 목업 */}
                        <div className="my-2">
                            <UserGuidePhoneMockup
                                pageId={currentPage.id}
                                isDarkMode={dark}
                                activePin={activePin}
                                onSelectPin={(num) => setActivePin((prev) => (prev === num ? null : num))}
                                onExpand={() => setIsPhoneExpanded(true)}
                            />
                            <p className={`mt-1.5 text-center text-[10px] ${mutedClass}`}>
                                한눈에 보는 요약 본 · 상단 &quot;1:1 보기&quot;로 실제 크기로 확대
                            </p>
                        </div>

                        {/* 표지 페이지일 때는 바로가기 목차 버튼 제공 */}
                        {currentPage.id === 'cover' && (
                            <div className="mb-3">
                                <p className={`mb-1.5 text-[11px] font-bold ${mutedClass}`}>챕터 바로가기</p>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {GUIDE_BOOK_PAGES.slice(1).map((page, offset) => (
                                        <button
                                            key={page.id}
                                            type="button"
                                            onClick={() => goToPage(offset + 1)}
                                            className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left text-[11px] font-bold transition-colors ${
                                                dark
                                                    ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700'
                                                    : 'border-gray-200 bg-white text-gray-800 hover:bg-amber-50'
                                            }`}
                                        >
                                            <span className="truncate">{offset + 2}. {page.title}</span>
                                            <ChevronRight size={13} className="shrink-0 opacity-50" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* 번호별 상세 설명 (클릭 시 목업 내 해당 영역 강조) */}
                        <div className="space-y-2">
                            {currentPage.points.map((point) => {
                                const isSelected = activePin === point.num;
                                return (
                                    <button
                                        key={point.num}
                                        type="button"
                                        onClick={() => setActivePin((prev) => (prev === point.num ? null : point.num))}
                                        className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                                            isSelected
                                                ? (dark ? 'border-amber-400 bg-amber-950/30' : 'border-amber-400 bg-amber-50/70')
                                                : (dark ? 'border-gray-700 bg-gray-800/80' : 'border-gray-200/80 bg-white')
                                        }`}
                                    >
                                        <div className="mt-0.5">
                                            <PinBadge num={point.num} color={point.color} active={isSelected} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-extrabold">{point.title}</p>
                                            <p className={`mt-0.5 text-[11.5px] leading-relaxed ${mutedClass}`}>
                                                {point.desc}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* 한 줄 팁 */}
                        {currentPage.tip && (
                            <div className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-relaxed ${
                                dark ? 'bg-amber-950/40 text-amber-200' : 'bg-amber-50 text-amber-900'
                            }`}>
                                <Lightbulb size={15} className="mt-0.5 shrink-0 text-amber-500" />
                                <span>{currentPage.tip}</span>
                            </div>
                        )}
                    </div>
                </article>
            </div>

            {/* 하단 책장 넘김 컨트롤 */}
            <div className="mt-3 flex items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={() => goToPage(pageIndex - 1)}
                    disabled={pageIndex === 0}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-35 ${
                        dark
                            ? 'border-gray-600 bg-gray-700 text-gray-100 hover:bg-gray-600'
                            : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                >
                    <ChevronLeft size={16} />
                    이전 장
                </button>

                <div className="flex items-center gap-1.5" aria-label="페이지 인디케이터">
                    {GUIDE_BOOK_PAGES.map((page, idx) => (
                        <button
                            key={page.id}
                            type="button"
                            onClick={() => goToPage(idx)}
                            aria-label={`${idx + 1}페이지로 이동`}
                            className={`h-2 rounded-full transition-all ${
                                idx === pageIndex
                                    ? 'w-5 bg-amber-500'
                                    : (dark ? 'w-2 bg-gray-600 hover:bg-gray-500' : 'w-2 bg-gray-300 hover:bg-gray-400')
                            }`}
                        />
                    ))}
                </div>

                {pageIndex < totalPages - 1 ? (
                    <button
                        type="button"
                        onClick={() => goToPage(pageIndex + 1)}
                        className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-black shadow-sm transition-colors hover:bg-amber-400"
                    >
                        다음 장
                        <ChevronRight size={16} />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => goToPage(0)}
                        className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-500"
                    >
                        처음으로
                    </button>
                )}
            </div>

            {/* 전체 화면으로 크게 보는 모달 (상단 광고 배너와 겹치지 않도록 상단 여백 확보) */}
            {isPhoneExpanded && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="가이드 화면 크게 보기"
                    style={{ paddingTop: 'max(5.5rem, calc(env(safe-area-inset-top) + 4.75rem))' }}
                    className="fixed inset-0 z-[10000] flex flex-col bg-black/90 px-2 pb-3 sm:px-4 backdrop-blur-sm"
                >
                    <div className="mx-auto mb-2 flex w-full max-w-[380px] items-center justify-between gap-2 text-white">
                        <div className="min-w-0">
                            <span className="block truncate text-xs font-bold">
                                {currentPage.chapter} · {currentPage.title}
                            </span>
                            <span className="block text-[10px] text-gray-300">
                                전체 화면 크게 보기 (원본 비율 유지)
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsPhoneExpanded(false)}
                            aria-label="큰 화면 닫기"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    <div
                        onTouchStart={handleTouchStart}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleTouchEnd}
                        onTouchCancel={handleTouchCancel}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={handleMouseUp}
                        onClickCapture={handleClickCapture}
                        style={{ touchAction: 'pan-y' }}
                        className="flex-1 overflow-y-auto overflow-x-hidden pb-3"
                    >
                        <div
                            style={{
                                transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
                                transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                            }}
                        >
                            <UserGuidePhoneMockup
                                pageId={currentPage.id}
                                isDarkMode={dark}
                                activePin={activePin}
                                onSelectPin={(num) => setActivePin((prev) => (prev === num ? null : num))}
                                expanded
                            />
                        </div>

                        <div className="mx-auto mt-2 flex w-full max-w-[360px] items-center justify-between gap-2 text-xs text-white">
                            <button
                                type="button"
                                onClick={() => goToPage(pageIndex - 1)}
                                disabled={pageIndex === 0}
                                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 font-bold hover:bg-white/25 disabled:opacity-35"
                            >
                                <ChevronLeft size={15} />
                                이전
                            </button>
                            <span className="text-[11px] font-semibold text-gray-300">
                                {pageIndex + 1} / {totalPages} · 좌우로 밀어 넘기기
                            </span>
                            <button
                                type="button"
                                onClick={() => goToPage(pageIndex + 1)}
                                disabled={pageIndex === totalPages - 1}
                                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 font-bold hover:bg-white/25 disabled:opacity-35"
                            >
                                다음
                                <ChevronRight size={15} />
                            </button>
                        </div>

                        {activePin && (
                            <div className="mx-auto mt-2.5 w-full max-w-[360px] rounded-2xl bg-white p-3 text-gray-900 shadow-lg dark:bg-gray-800 dark:text-gray-100">
                                {currentPage.points
                                    .filter((point) => point.num === activePin)
                                    .map((point) => (
                                        <div key={point.num} className="flex items-start gap-2">
                                            <PinBadge num={point.num} color={point.color} active />
                                            <div>
                                                <p className="text-xs font-extrabold">{point.title}</p>
                                                <p className={`mt-0.5 text-xs ${mutedClass}`}>{point.desc}</p>
                                            </div>
                                        </div>
                                    ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default UserGuideView;
