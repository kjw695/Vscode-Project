import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
    Home,
    Calendar,
    CalendarDays,
    Send,
    Truck,
    MapPin,
    Users,
    BarChart3,
    Layers,
    Building2,
    Database,
    UserCircle2,
    Menu,
    RefreshCw,
    LogIn,
    LogOut,
    ChevronDown,
    ChevronRight,
    Copy,
    Check,
    X,
    ShieldCheck,
    Smartphone
} from 'lucide-react';
import logoImage from '../logo.png';
import { showToast } from '../utils/toast';
import { useAuth } from '../contexts/AuthContext';

/**
 * Shiftee 스타일의 상단 글로벌 헤더 + 좌측 딥네이비 사이드바 + 우측 메인 워크스페이스를 제공하는
 * 택배메이트 관리자 홈페이지 공통 레이아웃 셸 컴포넌트입니다.
 */
export default function AdminLayoutShell({
    currentView,
    scheduleSubMode,
    offSubMode = 'fixed',
    onNavigate,
    onBack,
    profile,
    user,
    vendorInfo,
    scope,
    syncStatus,
    sharedVersion,
    organizationRole,
    adminAccess = null,
    scopedTeams = [],
    onRefreshShared,
    isRefreshing,
    badges = {},
    children
}) {
    const isNative = Capacitor.isNativePlatform();
    const {
        signInWithGoogle,
        signInWithKakao,
        sendEmailOtp,
        verifyEmailOtp,
        signInWithEmailPassword,
        signOut
    } = useAuth();
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
    const [isScheduleGroupOpen, setIsScheduleGroupOpen] = useState(true);
    const [isOffGroupOpen, setIsOffGroupOpen] = useState(true);
    const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
    const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
    const [loginTab, setLoginTab] = useState('otp'); // 'otp' | 'password' | 'social'
    const [loginEmail, setLoginEmail] = useState('');
    const [loginOtpCode, setLoginOtpCode] = useState('');
    const [loginPassword, setLoginPassword] = useState('');
    const [otpSent, setOtpSent] = useState(false);
    const [loginBusy, setLoginBusy] = useState(false);
    const [loginNotice, setLoginNotice] = useState('');
    const [loginError, setLoginError] = useState('');
    const [oauthFallbackUrl, setOauthFallbackUrl] = useState('');
    const [copiedAdminUrl, setCopiedAdminUrl] = useState(false);
    const [copiedCode, setCopiedCode] = useState(false);
    const [copiedInstallLink, setCopiedInstallLink] = useState(false);
    const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
    const [isPwaInstalled, setIsPwaInstalled] = useState(false);
    const [isInstallGuideOpen, setIsInstallGuideOpen] = useState(false);
    const workspaceScrollRef = useRef(null);
    const isLoginRequired = !user;
    const adminInstallUrl = 'https://delivery-mate-admin.pages.dev';
    const adminQrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=168x168&margin=6&data=${encodeURIComponent(adminInstallUrl)}`;

    // 웹 브라우저에서 관리자 PWA 서비스 워커를 등록하고, 안드로이드/PC 원클릭 설치 이벤트를 감지합니다.
    useEffect(() => {
        if (isNative || typeof window === 'undefined') return undefined;

        const checkStandalone = () => {
            const standaloneMedia = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
            const iosStandalone = window.navigator && window.navigator.standalone === true;
            setIsPwaInstalled(Boolean(standaloneMedia || iosStandalone));
        };
        checkStandalone();

        if (window.__adminDeferredInstallPrompt) {
            setDeferredInstallPrompt(window.__adminDeferredInstallPrompt);
        }

        const handleReady = () => {
            if (window.__adminDeferredInstallPrompt) {
                setDeferredInstallPrompt(window.__adminDeferredInstallPrompt);
            }
        };
        const handleBeforeInstall = (event) => {
            event.preventDefault();
            window.__adminDeferredInstallPrompt = event;
            setDeferredInstallPrompt(event);
        };
        const handleAppInstalled = () => {
            window.__adminDeferredInstallPrompt = null;
            setDeferredInstallPrompt(null);
            setIsPwaInstalled(true);
            setIsInstallGuideOpen(false);
            showToast('택배메이트 관리자 앱이 홈 화면에 설치되었습니다!');
        };

        window.addEventListener('admin-pwa-install-ready', handleReady);
        window.addEventListener('beforeinstallprompt', handleBeforeInstall);
        window.addEventListener('appinstalled', handleAppInstalled);

        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw-admin.js').catch(() => {
                // 로컬 HTTP 등 서비스 워커 미지원 환경에서는 조용히 건너뜁니다.
            });
        }

        return () => {
            window.removeEventListener('admin-pwa-install-ready', handleReady);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, [isNative]);

    const handleClickInstallApp = () => {
        setCopiedInstallLink(false);
        setIsInstallGuideOpen(true);
    };

    const handleTriggerNativeInstall = async () => {
        const promptEvent = deferredInstallPrompt || (typeof window !== 'undefined' ? window.__adminDeferredInstallPrompt : null);
        if (!promptEvent || typeof promptEvent.prompt !== 'function') return;
        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice?.outcome === 'accepted') {
                window.__adminDeferredInstallPrompt = null;
                setDeferredInstallPrompt(null);
                setIsInstallGuideOpen(false);
            }
        } catch (err) {
            // 네이티브 설치 창 실패 시 안내 모달을 유지합니다.
        }
    };

    const handleCopyInstallLinkForKakao = async () => {
        const shareText = `[택배메이트 관리자 앱]\n${adminInstallUrl}\n\n휴대폰 브라우저(Safari·Chrome)에서 열고 '홈 화면에 추가'를 누르면 앱처럼 바로 사용할 수 있습니다.`;
        try {
            await navigator.clipboard.writeText(shareText);
            setCopiedInstallLink(true);
            showToast('카카오톡 전송용 링크와 설치 안내를 복사했습니다.');
            window.setTimeout(() => setCopiedInstallLink(false), 2500);
        } catch (err) {
            showToast(adminInstallUrl);
        }
    };

    // Supabase 영어 인증 오류 메시지를 한국어 안내 문구로 변환합니다.
    const formatAuthErrorMessage = (err, fallback) => {
        const raw = String(err?.message || '').trim();
        const lower = raw.toLowerCase();
        if (lower.includes('signups not allowed for otp')) {
            return '가입된 계정을 찾을 수 없습니다. 앱에서 구글·카카오로 가입할 때 사용한 정확한 이메일 주소를 입력해주세요.';
        }
        if (lower.includes('invalid login credentials')) {
            return '이메일 또는 비밀번호가 올바르지 않습니다. 구글·카카오로 가입한 계정은 비밀번호가 없으므로 [이메일 인증코드] 또는 [구글 · 카카오] 탭을 이용해주세요.';
        }
        if (lower.includes('token has expired') || (lower.includes('invalid') && lower.includes('otp'))) {
            return '인증코드가 만료되었거나 일치하지 않습니다. 인증코드를 다시 받아 입력해주세요.';
        }
        if (lower.includes('rate limit') || lower.includes('security purposes')) {
            return '요청이 잠시 제한되었습니다. 약 60초 뒤에 다시 시도해주세요.';
        }
        return raw || fallback;
    };

    // 소셜 OAuth 로그인 시도: 내장 미리보기 창에서 외부 이동이 차단되더라도 즉시 시각적 안내와 대안을 표시합니다.
    const handleSocialOAuthLogin = async (providerLabel, signInFn) => {
        setLoginError('');
        setLoginNotice('');
        setOauthFallbackUrl('');
        setLoginBusy(true);
        try {
            const result = await signInFn?.({ skipBrowserRedirect: true, silentAlert: true });
            const authUrl = result?.url || '';
            if (!authUrl) {
                throw new Error(`${providerLabel} 로그인 주소를 받아오지 못했습니다. Supabase 인증 설정을 확인해주세요.`);
            }
            setOauthFallbackUrl(authUrl);
            setLoginNotice(`${providerLabel} 로그인 페이지로 이동을 시도하고 있습니다...`);

            // 일반 브라우저에서는 즉시 소셜 인증 페이지로 이동합니다.
            window.location.assign(authUrl);

            // 내장 미리보기 창 등에서 외부 도메인 이동이 차단되어 페이지가 그대로 남아 있는 경우 명확히 안내합니다.
            window.setTimeout(() => {
                setLoginBusy(false);
                setLoginNotice('');
                setLoginError(
                    `현재 보고 계신 에디터 내장 미리보기 창에서는 ${providerLabel} 외부 로그인 이동이 브라우저 보안 정책상 차단됩니다. 아래 [이메일 인증코드로 로그인]을 사용하거나, 일반 크롬·사파리에서 현재 주소를 열어 로그인해주세요.`
                );
            }, 900);
        } catch (err) {
            setLoginBusy(false);
            setLoginError(formatAuthErrorMessage(err, `${providerLabel} 로그인 연결에 실패했습니다.`));
        }
    };

    const handleCopyAdminUrl = async () => {
        const currentUrl = typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/admin';
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(currentUrl);
                setCopiedAdminUrl(true);
                window.setTimeout(() => setCopiedAdminUrl(false), 2000);
            } else {
                window.prompt('크롬이나 사파리 주소창에 붙여넣어 접속하세요.', currentUrl);
            }
        } catch (err) {
            window.prompt('크롬이나 사파리 주소창에 붙여넣어 접속하세요.', currentUrl);
        }
    };

    // 로그인 완료 시 로그인 모달을 자동으로 닫고 입력값을 초기화합니다.
    useEffect(() => {
        if (user && isLoginModalOpen) {
            setIsLoginModalOpen(false);
            setOtpSent(false);
            setLoginOtpCode('');
            setLoginPassword('');
            setLoginNotice('');
            setLoginError('');
        }
    }, [user, isLoginModalOpen]);

    // 메뉴 전환 시 우측 워크스페이스 스크롤을 최상단으로 초기화합니다.
    useEffect(() => {
        if (workspaceScrollRef.current) {
            workspaceScrollRef.current.scrollTop = 0;
            workspaceScrollRef.current.scrollLeft = 0;
        }
    }, [currentView, scheduleSubMode]);

    // 근무일정 메뉴 진입 시 하위 메뉴(주간 근무표 / 월간 휴무 분포)를 자동으로 펼칩니다.
    useEffect(() => {
        if (currentView === 'schedule') {
            setIsScheduleGroupOpen(true);
        }
    }, [currentView]);

    const handleSelectMenu = (viewKey, subMode = null) => {
        onNavigate(viewKey, subMode);
        setIsMobileDrawerOpen(false);
    };

    const handleToggleSidebar = () => {
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setIsMobileDrawerOpen((open) => !open);
        } else {
            setIsSidebarCollapsed((collapsed) => !collapsed);
        }
    };

    const handleCopyInviteCode = async () => {
        const code = String(vendorInfo?.invite_code || '').trim();
        if (!code) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
                setCopiedCode(true);
                showToast('회사 초대 코드가 복사되었습니다.');
                window.setTimeout(() => setCopiedCode(false), 2000);
            } else {
                window.prompt('초대 코드를 복사하세요.', code);
            }
        } catch (error) {
            window.prompt('초대 코드를 복사하세요.', code);
        }
    };

    const isOwnerRole = organizationRole === 'owner' || scope !== 'shared';
    const isManagerRole = !isOwnerRole && organizationRole === 'manager';
    const perms = adminAccess?.permissions || {};
    const canSchedule = isOwnerRole || Boolean(perms.schedule);
    const canRequests = isOwnerRole || Boolean(perms.requests);
    const canEmployees = isOwnerRole || Boolean(perms.employees);
    const canRoutes = isOwnerRole || Boolean(perms.routes);

    const managerScopeBadgeLabel = (() => {
        if (!isManagerRole) return '';
        if (adminAccess?.scopeType === 'all') return '총괄 팀장';
        if (adminAccess?.scopeType === 'regions') {
            const regs = Array.isArray(adminAccess?.managedRegions) ? adminAccess.managedRegions : [];
            return regs.length > 0 ? `팀장 · ${regs.join(', ')}` : '지역 팀장';
        }
        if (adminAccess?.scopeType === 'teams') {
            const teamNames = (Array.isArray(adminAccess?.managedTeamIds) ? adminAccess.managedTeamIds : [])
                .map((id) => scopedTeams.find((t) => String(t.id) === String(id))?.name || id)
                .filter(Boolean);
            return teamNames.length > 0 ? `팀장 · ${teamNames.join(', ')}` : '팀 관리자';
        }
        return '팀장';
    })();

    const primaryMenus = [
        {
            key: 'home',
            label: '홈',
            icon: Home,
            visible: true
        },
        {
            key: 'schedule',
            label: '근무일정',
            icon: Calendar,
            visible: canSchedule,
            children: [
                { subKey: 'weekly', label: '주간 근무표' },
                { subKey: 'monthly', label: '월간 달력형' }
            ]
        },
        {
            key: 'fixedOff',
            label: '휴무 설정',
            icon: CalendarDays,
            visible: canEmployees || canSchedule,
            children: [
                { subKey: 'fixed', label: '고정 휴무' },
                { subKey: 'preferred', label: '선호 휴무' }
            ]
        },
        {
            key: 'requests',
            label: '요청 내역',
            icon: Send,
            visible: canRequests,
            badge: badges.pendingRequests || 0,
            badgeTone: 'rose'
        },
        {
            key: 'route',
            label: '노선 배치',
            icon: Truck,
            visible: canRoutes,
            badge: badges.unassignedRoutes || 0,
            badgeTone: 'amber'
        },
        {
            key: 'postalMap',
            label: '우편번호 지도',
            icon: MapPin,
            visible: canRoutes
        },
        {
            key: 'employee',
            label: '직원 관리',
            icon: Users,
            visible: canEmployees,
            badge: badges.attentionEmployees || 0,
            badgeTone: 'blue'
        },
        {
            key: 'backupDemand',
            label: '수요 리포트',
            icon: BarChart3,
            visible: canSchedule || canEmployees
        }
    ].filter((item) => item.visible);

    const managementMenus = isOwnerRole
        ? [
            {
                key: 'settings',
                label: '팀 · 지역 관리',
                icon: Layers
            },
            {
                key: 'excelSettings',
                label: '회사 설정',
                icon: Building2
            },
            {
                key: 'adminBackup',
                label: '백업 · 감사 로그',
                icon: Database
            }
        ]
        : [];

    const renderBadge = (count, tone = 'blue', compact = false) => {
        if (!count || count <= 0) return null;
        const toneClass = tone === 'rose'
            ? 'bg-rose-500 text-white'
            : tone === 'amber'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-sky-400 text-slate-950';
        if (compact) {
            return (
                <span className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${toneClass}`} />
            );
        }
        return (
            <span className={`ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${toneClass}`}>
                {count > 99 ? '99+' : count}
            </span>
        );
    };

    const renderSidebarContent = (collapsed = false) => (
        <div className="flex h-full flex-col bg-[#0d2a5c] text-slate-100 select-none">
            <nav aria-label="관리자 주 메뉴" className="flex-1 overflow-y-auto py-3">
                <ul className="space-y-0.5 px-2">
                    {primaryMenus.map((item) => {
                        const Icon = item.icon;
                        const isActive = currentView === item.key;
                        const hasChildren = Array.isArray(item.children) && item.children.length > 0;
                        const isGroupOpen = item.key === 'schedule' ? isScheduleGroupOpen : isOffGroupOpen;
                        const activeSubMode = item.key === 'schedule' ? (scheduleSubMode || 'weekly') : (offSubMode || 'fixed');

                        return (
                            <li key={item.key}>
                                <button
                                    type="button"
                                    title={collapsed ? item.label : undefined}
                                    onClick={() => {
                                        if (hasChildren) {
                                            const setGroupOpen = item.key === 'schedule' ? setIsScheduleGroupOpen : setIsOffGroupOpen;
                                            if (collapsed) {
                                                handleSelectMenu(item.key, activeSubMode);
                                            } else if (currentView === item.key) {
                                                setGroupOpen((open) => !open);
                                            } else {
                                                setGroupOpen(true);
                                                handleSelectMenu(item.key, activeSubMode);
                                            }
                                        } else {
                                            handleSelectMenu(item.key);
                                        }
                                    }}
                                    className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-semibold transition-colors ${
                                        isActive
                                            ? 'bg-[#1b4994] text-white shadow-sm'
                                            : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                                    } ${collapsed ? 'justify-center px-0' : ''}`}
                                >
                                    <Icon size={18} className="shrink-0 opacity-95" />
                                    {!collapsed && (
                                        <>
                                            <span className="truncate">{item.label}</span>
                                            {renderBadge(item.badge, item.badgeTone, false)}
                                            {hasChildren && (
                                                <span className="ml-auto text-blue-200/80">
                                                    {isGroupOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                </span>
                                            )}
                                        </>
                                    )}
                                    {collapsed && renderBadge(item.badge, item.badgeTone, true)}
                                </button>

                                {hasChildren && !collapsed && isGroupOpen && (
                                    <ul className="mt-0.5 space-y-0.5 pl-9 pr-1">
                                        {item.children.map((sub) => {
                                            const isSubActive = currentView === item.key && activeSubMode === sub.subKey;
                                            return (
                                                <li key={sub.subKey}>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSelectMenu(item.key, sub.subKey)}
                                                        className={`flex w-full items-center rounded-md px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                                                            isSubActive
                                                                ? 'bg-white/15 font-bold text-sky-200'
                                                                : 'text-blue-200/75 hover:bg-white/5 hover:text-white'
                                                        }`}
                                                    >
                                                        {sub.label}
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>

                <div className="my-3 border-t border-white/10 mx-3" />

                <ul className="space-y-0.5 px-2">
                    {managementMenus.map((item) => {
                        const Icon = item.icon;
                        const isActive = currentView === item.key;
                        return (
                            <li key={item.key}>
                                <button
                                    type="button"
                                    title={collapsed ? item.label : undefined}
                                    onClick={() => handleSelectMenu(item.key)}
                                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-semibold transition-colors ${
                                        isActive
                                            ? 'bg-[#1b4994] text-white shadow-sm'
                                            : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                                    } ${collapsed ? 'justify-center px-0' : ''}`}
                                >
                                    <Icon size={18} className="shrink-0 opacity-95" />
                                    {!collapsed && <span className="truncate">{item.label}</span>}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </nav>

            {/* 최하단 관리자 프로필 영역 */}
            <div className="border-t border-white/10 p-2">
                <button
                    type="button"
                    onClick={() => setIsProfileModalOpen(true)}
                    title={collapsed ? '프로필' : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs transition-colors hover:bg-white/10 ${
                        collapsed ? 'justify-center px-0' : ''
                    }`}
                >
                    <UserCircle2 size={20} className="shrink-0 text-sky-300" />
                    {!collapsed && (
                        <div className="min-w-0 flex-1">
                            <p className="truncate font-bold text-white">
                                {profile?.full_name || '관리자'}
                            </p>
                            <p className="truncate text-[11px] text-blue-200/75">
                                {vendorInfo?.name || (scope === 'shared' ? '회사 공용 모드' : '기기 단독 모드')}
                            </p>
                        </div>
                    )}
                </button>
            </div>
        </div>
    );

    const isSyncSaving = syncStatus === 'saving';
    const isSharedConnected = scope === 'shared';

    return (
        <div className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-[#f4f6f9] font-sans text-slate-800">
            {/* 상단 글로벌 헤더 바 (Shiftee 스타일 화이트 바 + 내 앱 로고) */}
            <header
                className={`z-40 flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 sm:px-5 ${
                    isNative ? 'admin-safe-top pb-2.5' : 'h-14'
                }`}
            >
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                    <button
                        type="button"
                        onClick={handleToggleSidebar}
                        aria-label="사이드바 메뉴 열기 또는 접기"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                        <Menu size={20} />
                    </button>

                    <button
                        type="button"
                        onClick={() => handleSelectMenu('home')}
                        className="flex min-w-0 items-center gap-2 text-left focus:outline-none"
                    >
                        <img
                            src={logoImage}
                            alt="택배메이트 로고"
                            className="h-7 w-7 shrink-0 rounded-lg object-contain shadow-sm"
                        />
                        <div className="flex min-w-0 items-baseline gap-1.5">
                            <span className="truncate text-base font-black tracking-tight text-[#0d2a5c] sm:text-lg">
                                택배메이트
                            </span>
                            <span className="hidden rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-extrabold text-[#1b4994] sm:inline-block">
                                ADMIN
                            </span>
                        </div>
                    </button>

                    {vendorInfo?.name && (
                        <span className="hidden max-w-[200px] truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-600 md:inline-block">
                            {vendorInfo.name}
                        </span>
                    )}
                    {managerScopeBadgeLabel && (
                        <span className="hidden max-w-[220px] truncate rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-black text-indigo-700 sm:inline-block">
                            {managerScopeBadgeLabel}
                        </span>
                    )}
                </div>

                {/* 우측 상단 상태 표시 · 새로고침 · 요청 알림 · 나가기 */}
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
                    <div
                        className={`hidden items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold sm:inline-flex ${
                            isSharedConnected
                                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                        title={isSharedConnected ? `회사 공용 서버 동기화 버전 ${sharedVersion || 1}` : '기기 로컬 저장소 모드'}
                    >
                        <span
                            className={`h-2 w-2 rounded-full ${
                                isSyncSaving
                                    ? 'animate-pulse bg-amber-500'
                                    : isSharedConnected
                                        ? 'bg-emerald-500'
                                        : 'bg-slate-400'
                            }`}
                        />
                        <span>
                            {isSyncSaving
                                ? '서버 저장 중...'
                                : isSharedConnected
                                    ? `공용 연동중 · v${sharedVersion || 1}`
                                    : '로컬 모드'}
                        </span>
                    </div>

                    {!isNative && !isPwaInstalled && (
                        <button
                            type="button"
                            onClick={handleClickInstallApp}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1.5 text-xs font-black text-[#1b4994] transition-colors hover:bg-blue-100"
                            title="휴대폰·PC 홈 화면에 관리자 앱으로 설치"
                        >
                            <Smartphone size={14} />
                            <span>앱 설치</span>
                        </button>
                    )}

                    {badges.pendingRequests > 0 && (
                        <button
                            type="button"
                            onClick={() => handleSelectMenu('requests')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100"
                            title="승인 대기 중인 추가휴무 요청 확인"
                        >
                            <Send size={14} />
                            <span className="hidden md:inline">요청 대기</span>
                            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                                {badges.pendingRequests}
                            </span>
                        </button>
                    )}

                    {isSharedConnected && typeof onRefreshShared === 'function' && (
                        <button
                            type="button"
                            onClick={onRefreshShared}
                            disabled={isRefreshing}
                            aria-label="공용 데이터 새로고침"
                            title="최신 공용 데이터 및 요청 새로고침"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                        >
                            <RefreshCw size={16} className={isRefreshing ? 'animate-spin text-blue-600' : ''} />
                        </button>
                    )}

                    {user ? (
                        <button
                            type="button"
                            onClick={() => setIsProfileModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 sm:px-3 sm:py-2"
                            title="관리자 계정 정보 및 로그아웃"
                        >
                            <UserCircle2 size={16} className="text-[#1b4994]" />
                            <span className="max-w-[110px] truncate">{profile?.full_name || '관리자 계정'}</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setIsLoginModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b4994] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#0d2a5c] sm:px-3.5 sm:py-2"
                        >
                            <LogIn size={15} />
                            <span>관리자 로그인</span>
                        </button>
                    )}

                    {/* 모바일 기사 앱 내부에서 열었을 때만 복귀 버튼을 표시합니다 (독립 웹 홈페이지에서는 비노출) */}
                    {isNative && onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                            title="이전 화면으로 돌아가기"
                        >
                            <LogOut size={14} />
                        </button>
                    )}
                </div>
            </header>

            {/* 본문 영역: 좌측 네이비 사이드바 + 우측 메인 워크스페이스 */}
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
                {/* 데스크톱(lg 이상) 고정 사이드바 */}
                <aside
                    className={`hidden shrink-0 transition-all duration-200 lg:block ${
                        isSidebarCollapsed ? 'w-16' : 'w-44 xl:w-52'
                    }`}
                >
                    {renderSidebarContent(isSidebarCollapsed)}
                </aside>

                {/* 모바일/태블릿(lg 미만) 슬라이드 드로어 사이드바 */}
                {isMobileDrawerOpen && (
                    <div className="fixed inset-0 z-50 flex lg:hidden">
                        <div
                            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
                            onClick={() => setIsMobileDrawerOpen(false)}
                        />
                        <aside className="relative z-10 flex h-full w-60 max-w-[80vw] flex-col shadow-2xl">
                            <div className="flex items-center justify-between border-b border-white/10 bg-[#091f46] px-4 py-3 text-white">
                                <div className="flex items-center gap-2">
                                    <img src={logoImage} alt="택배메이트" className="h-6 w-6 rounded-md object-contain" />
                                    <span className="text-sm font-black">택배메이트 관리</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsMobileDrawerOpen(false)}
                                    aria-label="메뉴 닫기"
                                    className="rounded-lg p-1 text-blue-200 hover:bg-white/10 hover:text-white"
                                >
                                    <X size={18} />
                                </button>
                            </div>
                            <div className="min-h-0 flex-1">
                                {renderSidebarContent(false)}
                            </div>
                        </aside>
                    </div>
                )}

                {/* 우측 메인 콘텐츠 스크롤 영역 (로그인된 사용자에게만 표시하여 오프라인 비로그인 사용을 차단합니다) */}
                <div
                    ref={workspaceScrollRef}
                    className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-[#f4f6f9] [scrollbar-gutter:stable]"
                >
                    {!isLoginRequired ? children : null}
                </div>
            </div>

            {/* 관리자 프로필 & 회사 정보 요약 모달 */}
            {isProfileModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
                    <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0d2a5c] text-white">
                                    <ShieldCheck size={20} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-900">
                                        {profile?.full_name || '관리자'}
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        {organizationRole === 'owner'
                                            ? '대표 관리자 (Owner)'
                                            : isManagerRole
                                                ? (managerScopeBadgeLabel || '지역 · 팀장')
                                                : '관리자 모드'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(false)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                aria-label="프로필 창 닫기"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="mt-4 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                                <span className="font-semibold text-slate-500">로그인 계정</span>
                                <span className="max-w-[200px] truncate font-bold text-slate-800">
                                    {user?.email || '로컬 게스트'}
                                </span>
                            </div>
                            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                                <span className="font-semibold text-slate-500">소속 업체</span>
                                <span className="font-bold text-slate-800">
                                    {vendorInfo?.name || '미연결 (기기 단독)'}
                                </span>
                            </div>
                            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                                <span className="font-semibold text-slate-500">데이터 동기화</span>
                                <span className="font-bold text-emerald-700">
                                    {isSharedConnected ? `회사 공용 서버 (v${sharedVersion || 1})` : '이 기기 저장소'}
                                </span>
                            </div>

                            {vendorInfo?.invite_code && (
                                <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
                                    <p className="text-[11px] font-bold text-blue-900">직원 초대 코드</p>
                                    <div className="mt-1.5 flex items-center justify-between gap-2">
                                        <code className="text-sm font-black tracking-widest text-[#0d2a5c]">
                                            {vendorInfo.invite_code}
                                        </code>
                                        <button
                                            type="button"
                                            onClick={handleCopyInviteCode}
                                            className="inline-flex items-center gap-1 rounded-lg bg-[#0d2a5c] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#153b7a]"
                                        >
                                            {copiedCode ? <Check size={13} /> : <Copy size={13} />}
                                            {copiedCode ? '복사됨' : '코드 복사'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="mt-4 flex gap-2">
                            {user ? (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        if (!window.confirm('관리자 계정에서 로그아웃할까요?')) return;
                                        try {
                                            await signOut?.();
                                            setIsProfileModalOpen(false);
                                        } catch (err) {
                                            window.alert(err?.message || '로그아웃에 실패했습니다.');
                                        }
                                    }}
                                    className="flex-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                                >
                                    로그아웃
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsProfileModalOpen(false);
                                        setIsLoginModalOpen(true);
                                    }}
                                    className="flex-1 rounded-xl bg-[#1b4994] py-2.5 text-xs font-bold text-white hover:bg-[#0d2a5c]"
                                >
                                    관리자 로그인
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setIsProfileModalOpen(false)}
                                className="flex-1 rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                            >
                                닫기
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 독립 관리자 홈페이지 로그인 화면 (비로그인 시 오프라인 모드를 허용하지 않고 로그인 필수로 안내합니다) */}
            {(isLoginModalOpen || isLoginRequired) && (
                <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${isLoginRequired ? 'bg-[#f4f6f9]' : 'bg-slate-950/50'}`}>
                    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <img src={logoImage} alt="택배메이트" className="h-8 w-8 rounded-lg object-contain shadow-sm" />
                                <div>
                                    <h3 className="text-base font-black text-slate-900">택배메이트 관리자 로그인</h3>
                                    <p className="text-xs text-slate-500">
                                        {isLoginRequired
                                            ? '로그인된 회사 관리자 계정만 이용할 수 있습니다'
                                            : '회사 대표 관리자 계정으로 로그인하세요'}
                                    </p>
                                </div>
                            </div>
                            {!isLoginRequired && (
                                <button
                                    type="button"
                                    onClick={() => setIsLoginModalOpen(false)}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    aria-label="로그인 창 닫기"
                                >
                                    <X size={18} />
                                </button>
                            )}
                        </div>

                        {/* 로그인 방식 탭 전환 */}
                        <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
                            <button
                                type="button"
                                onClick={() => { setLoginTab('otp'); setLoginError(''); setLoginNotice(''); }}
                                className={`rounded-lg py-2 transition ${loginTab === 'otp' ? 'bg-white text-[#0d2a5c] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                            >
                                이메일 인증코드
                            </button>
                            <button
                                type="button"
                                onClick={() => { setLoginTab('social'); setLoginError(''); setLoginNotice(''); }}
                                className={`rounded-lg py-2 transition ${loginTab === 'social' ? 'bg-white text-[#0d2a5c] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                            >
                                구글 · 카카오
                            </button>
                            <button
                                type="button"
                                onClick={() => { setLoginTab('password'); setLoginError(''); setLoginNotice(''); }}
                                className={`rounded-lg py-2 transition ${loginTab === 'password' ? 'bg-white text-[#0d2a5c] shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                            >
                                비밀번호 로그인
                            </button>
                        </div>

                        {loginError && (
                            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold leading-5 text-rose-700">
                                {loginError}
                            </div>
                        )}
                        {loginNotice && (
                            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold leading-5 text-emerald-800">
                                {loginNotice}
                            </div>
                        )}

                        {loginTab === 'otp' && (
                            <form
                                noValidate
                                onSubmit={async (e) => {
                                    e.preventDefault();
                                    setLoginError('');
                                    setLoginNotice('');
                                    if (!loginEmail.trim()) {
                                        setLoginError('가입된 관리자 이메일 주소를 입력해주세요.');
                                        return;
                                    }
                                    if (otpSent && !loginOtpCode.trim()) {
                                        setLoginError('이메일로 받은 6자리 인증코드를 입력해주세요.');
                                        return;
                                    }
                                    setLoginBusy(true);
                                    try {
                                        if (!otpSent) {
                                            await sendEmailOtp(loginEmail);
                                            setOtpSent(true);
                                            setLoginNotice('입력하신 이메일로 로그인 인증코드를 발송했습니다. 메일함(또는 스팸함)에서 숫자 코드를 확인해 입력해주세요.');
                                        } else {
                                            await verifyEmailOtp(loginEmail, loginOtpCode);
                                        }
                                    } catch (err) {
                                        setLoginError(formatAuthErrorMessage(err, '인증코드 처리에 실패했습니다. 가입된 관리자 이메일인지 확인해주세요.'));
                                    } finally {
                                        setLoginBusy(false);
                                    }
                                }}
                                className="mt-4 space-y-3"
                            >
                                <div>
                                    <label className="mb-1 block text-xs font-bold text-slate-600">가입된 관리자 이메일 (구글/카카오 연동 이메일)</label>
                                    <input
                                        type="email"
                                        required
                                        value={loginEmail}
                                        onChange={(e) => { setLoginEmail(e.target.value); if (otpSent) setOtpSent(false); }}
                                        placeholder="example@gmail.com"
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#1b4994] focus:bg-white"
                                    />
                                </div>

                                {otpSent && (
                                    <div>
                                        <label className="mb-1 block text-xs font-bold text-slate-600">이메일로 받은 인증코드</label>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            required
                                            value={loginOtpCode}
                                            onChange={(e) => setLoginOtpCode(e.target.value.replace(/\s+/g, ''))}
                                            placeholder="6자리 숫자 코드 입력"
                                            className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-center text-base font-black tracking-widest outline-none focus:border-[#1b4994]"
                                        />
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={loginBusy}
                                    className="w-full rounded-xl bg-[#1b4994] py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:opacity-50"
                                >
                                    {loginBusy ? '처리 중...' : otpSent ? '인증코드 확인 및 로그인' : '이메일로 인증코드 받기'}
                                </button>

                                {otpSent && (
                                    <button
                                        type="button"
                                        disabled={loginBusy}
                                        onClick={async () => {
                                            setLoginError('');
                                            setLoginBusy(true);
                                            try {
                                                await sendEmailOtp(loginEmail);
                                                setLoginNotice('인증코드를 다시 발송했습니다.');
                                            } catch (err) {
                                                setLoginError(err?.message || '재발송에 실패했습니다.');
                                            } finally {
                                                setLoginBusy(false);
                                            }
                                        }}
                                        className="w-full text-center text-xs font-bold text-slate-500 underline hover:text-slate-800"
                                    >
                                        인증코드 다시 받기
                                    </button>
                                )}
                                <p className="text-[11px] leading-4 text-slate-400">
                                    내장 미리보기 창에서도 외부 팝업 이동 없이 바로 로그인할 수 있습니다.
                                </p>
                            </form>
                        )}

                        {loginTab === 'social' && (
                            <div className="mt-4 space-y-2.5">
                                <button
                                    type="button"
                                    disabled={loginBusy}
                                    onClick={() => handleSocialOAuthLogin('Google', signInWithGoogle)}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-3 text-xs font-bold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
                                >
                                    {loginBusy ? '연결 중...' : 'Google 계정으로 계속하기'}
                                </button>
                                <button
                                    type="button"
                                    disabled={loginBusy}
                                    onClick={() => handleSocialOAuthLogin('카카오', signInWithKakao)}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FEE500] py-3 text-xs font-extrabold text-[#191919] shadow-sm transition hover:brightness-95 disabled:opacity-50"
                                >
                                    {loginBusy ? '연결 중...' : '카카오 계정으로 계속하기'}
                                </button>

                                {oauthFallbackUrl && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setLoginTab('otp');
                                                setLoginError('');
                                                setLoginNotice('');
                                            }}
                                            className="flex-1 rounded-lg bg-[#1b4994] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#0d2a5c]"
                                        >
                                            이메일 인증코드로 로그인
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleCopyAdminUrl}
                                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                                        >
                                            {copiedAdminUrl ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                                            {copiedAdminUrl ? '주소 복사됨' : '크롬용 주소 복사'}
                                        </button>
                                    </div>
                                )}

                                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] leading-4 text-amber-900">
                                    <p className="font-bold">에디터 내장 미리보기 창을 보고 계신가요?</p>
                                    <p className="mt-1">
                                        구글·카카오 보안 정책상 내장 미리보기 창에서는 소셜 페이지 이동이 차단됩니다.
                                        내장 창에서는 위의 <strong>[이메일 인증코드]</strong> 탭을 사용하시거나, 일반 크롬·사파리 브라우저에서 <code className="font-bold">{typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/admin'}</code> 로 접속하면 소셜 로그인이 정상 작동합니다.
                                    </p>
                                </div>
                            </div>
                        )}

                        {loginTab === 'password' && (
                            <form
                                noValidate
                                onSubmit={async (e) => {
                                    e.preventDefault();
                                    setLoginError('');
                                    if (!loginEmail.trim() || !loginPassword) {
                                        setLoginError('관리자 이메일과 비밀번호를 모두 입력해주세요.');
                                        return;
                                    }
                                    setLoginBusy(true);
                                    try {
                                        await signInWithEmailPassword(loginEmail, loginPassword);
                                    } catch (err) {
                                        setLoginError(formatAuthErrorMessage(err, '이메일 또는 비밀번호를 확인해주세요.'));
                                    } finally {
                                        setLoginBusy(false);
                                    }
                                }}
                                className="mt-4 space-y-3"
                            >
                                <div>
                                    <label className="mb-1 block text-xs font-bold text-slate-600">관리자 이메일</label>
                                    <input
                                        type="email"
                                        required
                                        value={loginEmail}
                                        onChange={(e) => setLoginEmail(e.target.value)}
                                        placeholder="example@gmail.com"
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#1b4994] focus:bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-bold text-slate-600">비밀번호</label>
                                    <input
                                        type="password"
                                        required
                                        value={loginPassword}
                                        onChange={(e) => setLoginPassword(e.target.value)}
                                        placeholder="비밀번호 입력"
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#1b4994] focus:bg-white"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    disabled={loginBusy}
                                    className="w-full rounded-xl bg-[#1b4994] py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#0d2a5c] disabled:opacity-50"
                                >
                                    {loginBusy ? '로그인 중...' : '비밀번호로 로그인'}
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* 모바일·PC 홈 화면 앱 설치 안내 모달 (QR 코드 + 카카오톡 전송용 링크 복사) */}
            {isInstallGuideOpen && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="관리자 앱 설치 안내"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                >
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
                                <Smartphone size={18} className="text-[#1b4994]" /> 휴대폰에 관리자 앱으로 설치하기
                            </h2>
                            <button
                                type="button"
                                onClick={() => setIsInstallGuideOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="설치 안내 닫기"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="space-y-3.5 p-5 text-xs leading-5 text-slate-600">
                            {/* QR 코드 + 카톡 링크 복사 영역 */}
                            <div className="flex flex-col items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-center">
                                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
                                    <img
                                        src={adminQrImageUrl}
                                        alt="택배메이트 관리자 앱 QR 코드"
                                        className="h-36 w-36 object-contain"
                                    />
                                </div>
                                <div>
                                    <p className="text-xs font-black text-[#0d2a5c]">휴대폰 카메라로 QR 코드를 비추세요</p>
                                    <p className="mt-0.5 text-[11px] text-slate-500">링크 입력 없이 바로 휴대폰에서 열립니다</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleCopyInstallLinkForKakao}
                                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] px-3.5 py-2.5 text-xs font-black text-[#191919] shadow-sm transition hover:bg-[#f6dc00]"
                                >
                                    {copiedInstallLink ? <Check size={14} /> : <Copy size={14} />}
                                    <span>{copiedInstallLink ? '링크 복사 완료! 카톡에 붙여넣으세요' : '카카오톡 전송용 링크 복사'}</span>
                                </button>
                                {(deferredInstallPrompt || (typeof window !== 'undefined' && window.__adminDeferredInstallPrompt)) && (
                                    <button
                                        type="button"
                                        onClick={handleTriggerNativeInstall}
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#1b4994] bg-white px-3.5 py-2 text-xs font-black text-[#1b4994] transition hover:bg-blue-50"
                                    >
                                        <Smartphone size={14} />
                                        <span>이 기기에 바로 앱 설치</span>
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="rounded-xl border border-slate-200 p-3">
                                    <p className="font-black text-slate-900">아이폰 (Safari)</p>
                                    <p className="mt-1 text-[11px] leading-4 text-slate-500">
                                        하단 <strong>공유 (□↑)</strong> → <strong>홈 화면에 추가</strong> → <strong>추가</strong>
                                    </p>
                                </div>
                                <div className="rounded-xl border border-slate-200 p-3">
                                    <p className="font-black text-slate-900">안드로이드 (Chrome)</p>
                                    <p className="mt-1 text-[11px] leading-4 text-slate-500">
                                        우측 상단 <strong>메뉴 (⋮)</strong> → <strong>홈 화면에 추가 / 앱 설치</strong>
                                    </p>
                                </div>
                            </div>
                            <p className="text-[11px] text-slate-400">
                                ※ 카톡에서 링크를 열었다면 오른쪽 아래 <strong>⋯ → 다른 브라우저로 열기</strong> 후 설치하세요.
                            </p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
