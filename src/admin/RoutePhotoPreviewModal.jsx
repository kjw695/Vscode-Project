// src/admin/RoutePhotoPreviewModal.jsx
import React, { useMemo, useState } from 'react';
import { Truck, X, Copy, Check, Share2, Download } from 'lucide-react';
import { showToast } from '../utils/toast';

/**
 * Data URL 또는 이미지 URL을 PNG Blob으로 변환합니다.
 * (PC 브라우저 클립보드 복사는 image/png 형식만 공식 지원하므로 PNG로 변환합니다.)
 */
function imageUrlToPngBlob(imageUrl) {
    return new Promise((resolve, reject) => {
        const img = new window.Image();
        img.crossOrigin = 'anonymous';
        img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('이미지 변환에 실패했습니다.'));
                return;
            }
            ctx.drawImage(img, 0, 0);
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error('PNG 변환에 실패했습니다.'));
            }, 'image/png');
        };
        img.src = imageUrl;
    });
}

/**
 * 모바일(터치 기기 + Web Share API 지원) 여부를 판별합니다.
 */
function isMobileShareSupported() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const isTouchMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    return isTouchMobile && typeof navigator.share === 'function';
}

/**
 * 노선 구역 사진 확대 보기 + PC 사진 복사(카톡 붙여넣기) / 모바일 공유하기 공통 모달
 */
export default function RoutePhotoPreviewModal({ route, onClose }) {
    const [copied, setCopied] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    const showMobileShare = useMemo(() => isMobileShareSupported(), []);

    if (!route || !route.photoUrl) return null;

    const handleCopyPhoto = async () => {
        if (isBusy) return;
        setIsBusy(true);
        try {
            if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
                window.alert('이 브라우저에서는 이미지 직접 복사를 지원하지 않습니다. [이미지 저장]을 이용해 주세요.');
                return;
            }
            const pngBlob = await imageUrlToPngBlob(route.photoUrl);
            await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
            setCopied(true);
            showToast('사진이 복사되었습니다. 카톡방에서 Ctrl+V(Cmd+V)로 바로 붙여넣으세요!');
            window.setTimeout(() => setCopied(false), 2500);
        } catch (error) {
            console.error('[RoutePhotoPreviewModal] 사진 복사 실패:', error);
            window.alert('사진 복사에 실패했습니다. [이미지 저장] 버튼으로 저장해 공유해 주세요.');
        } finally {
            setIsBusy(false);
        }
    };

    const handleSharePhoto = async () => {
        if (isBusy) return;
        setIsBusy(true);
        try {
            const pngBlob = await imageUrlToPngBlob(route.photoUrl);
            const safeName = String(route.name || 'route').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
            const file = new File([pngBlob], `${safeName}_구역사진.png`, { type: 'image/png' });
            const shareText = route.description
                ? `${route.name} 구역 안내 (${route.description})`
                : `${route.name} 구역 사진`;

            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                await navigator.share({
                    title: `${route.name} 구역 사진`,
                    text: shareText,
                    files: [file]
                });
            } else {
                await navigator.share({
                    title: `${route.name} 구역 사진`,
                    text: shareText
                });
            }
        } catch (error) {
            // 사용자가 공유 창을 닫은 경우(AbortError)는 무시합니다.
            if (error?.name !== 'AbortError') {
                console.error('[RoutePhotoPreviewModal] 모바일 공유 실패:', error);
                window.alert('공유에 실패했습니다. [이미지 저장]으로 저장해 전송해 주세요.');
            }
        } finally {
            setIsBusy(false);
        }
    };

    const handleDownloadPhoto = () => {
        const link = document.createElement('a');
        const safeName = String(route.name || 'route').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
        link.href = route.photoUrl;
        link.download = `${safeName}_구역사진.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('구역 사진을 저장했습니다.');
    };

    return (
        <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-6"
            onClick={onClose}
        >
            <div
                className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <div className="min-w-0 flex-1">
                        <h2 className="flex items-center gap-1.5 text-base font-black text-slate-900">
                            <Truck size={17} className="shrink-0 text-[#1b4994]" />
                            <span className="truncate">{route.name} 구역 사진</span>
                        </h2>
                        {route.description && (
                            <p className="mt-0.5 truncate text-xs text-slate-500">{route.description}</p>
                        )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                        {showMobileShare ? (
                            <button
                                type="button"
                                onClick={handleSharePhoto}
                                disabled={isBusy}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b4994] px-3 py-1.5 text-xs font-black text-white shadow-sm hover:bg-[#0d2a5c] disabled:opacity-50"
                            >
                                <Share2 size={14} /> {isBusy ? '준비 중...' : '공유'}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={handleCopyPhoto}
                                disabled={isBusy}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black text-white shadow-sm transition disabled:opacity-50 ${
                                    copied ? 'bg-emerald-600' : 'bg-[#1b4994] hover:bg-[#0d2a5c]'
                                }`}
                            >
                                {copied ? <Check size={14} /> : <Copy size={14} />}
                                {copied ? '복사됨 (카톡 Ctrl+V)' : isBusy ? '복사 중...' : '사진 복사'}
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={handleDownloadPhoto}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            title="이미지 저장"
                        >
                            <Download size={14} />
                            <span className="hidden sm:inline">저장</span>
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            aria-label="사진 닫기"
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-slate-900/95 p-3">
                    <img
                        src={route.photoUrl}
                        alt={`${route.name} 구역 사진 확대`}
                        className="max-h-[74dvh] max-w-full rounded-lg object-contain"
                    />
                </div>
            </div>
        </div>
    );
}
