import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';

const NON_KEYBOARD_INPUT_TYPES = new Set([
    'button',
    'checkbox',
    'color',
    'file',
    'hidden',
    'image',
    'radio',
    'range',
    'reset',
    'submit'
]);

const isEditableElementFocused = () => {
    if (typeof document === 'undefined') return false;
    const active = document.activeElement;
    if (!active) return false;
    if (active.isContentEditable) return true;
    const tag = String(active.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') return !active.readOnly && !active.disabled;
    if (tag === 'INPUT') {
        const type = String(active.type || 'text').toLowerCase();
        return !NON_KEYBOARD_INPUT_TYPES.has(type) && !active.readOnly && !active.disabled;
    }
    return false;
};

/**
 * 네이티브 키보드(@capacitor/keyboard)와 브라우저 visualViewport를 함께 감지해
 * 현재 키보드 열림 여부와 하단 가림 높이(px)를 계산합니다.
 * adjustResize가 이미 동작한 경우에는 이중으로 띄우지 않도록 0을 유지합니다.
 */
export default function useKeyboardInset() {
    const [inset, setInset] = useState({ keyboardVisible: false, keyboardOverlap: 0 });

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;

        let isActive = true;
        const nativePlatform = Capacitor.isNativePlatform();
        const viewport = window.visualViewport;
        const listeners = [];

        let restingWindowHeight = window.innerHeight || 0;
        let nativeKeyboardVisible = false;
        let nativeKeyboardHeight = 0;

        const computeAndUpdate = () => {
            const innerHeight = window.innerHeight || 0;
            const viewportOverlap = viewport
                ? Math.max(0, Math.round(innerHeight - viewport.height - (viewport.offsetTop || 0)))
                : 0;
            const windowDelta = Math.max(0, restingWindowHeight - innerHeight);
            const webViewResized = windowDelta > 80;

            const keyboardVisible =
                nativeKeyboardVisible ||
                viewportOverlap > 80 ||
                (webViewResized && isEditableElementFocused());

            if (!keyboardVisible) {
                if (innerHeight > 0) {
                    restingWindowHeight = innerHeight;
                }
                setInset((prev) => (
                    !prev.keyboardVisible && prev.keyboardOverlap === 0
                        ? prev
                        : { keyboardVisible: false, keyboardOverlap: 0 }
                ));
                return;
            }

            // WebView 높이가 이미 줄어든 상태(adjustResize)라면 하단이 이미 키보드 위이므로 viewport 차이만 반영합니다.
            const keyboardOverlap = webViewResized
                ? viewportOverlap
                : Math.max(viewportOverlap, nativeKeyboardHeight);

            const roundedOverlap = Math.max(0, Math.round(keyboardOverlap));
            setInset((prev) => (
                prev.keyboardVisible && prev.keyboardOverlap === roundedOverlap
                    ? prev
                    : { keyboardVisible: true, keyboardOverlap: roundedOverlap }
            ));
        };

        const addNativeListener = async (eventName, callback) => {
            try {
                const handle = await Keyboard.addListener(eventName, callback);
                if (isActive) {
                    listeners.push(handle);
                } else {
                    handle.remove();
                }
            } catch (error) {
                console.warn('[KeyboardInset] 키보드 이벤트 등록 실패:', error);
            }
        };

        const handleNativeShow = (info = {}) => {
            nativeKeyboardVisible = true;
            nativeKeyboardHeight = Math.max(0, Number(info?.keyboardHeight) || 0);
            computeAndUpdate();
        };

        const handleNativeHide = () => {
            nativeKeyboardVisible = false;
            nativeKeyboardHeight = 0;
            computeAndUpdate();
        };

        if (nativePlatform) {
            addNativeListener('keyboardWillShow', handleNativeShow);
            addNativeListener('keyboardDidShow', handleNativeShow);
            addNativeListener('keyboardWillHide', handleNativeHide);
            addNativeListener('keyboardDidHide', handleNativeHide);
        }

        const handleFocusChange = () => {
            computeAndUpdate();
        };

        computeAndUpdate();
        viewport?.addEventListener('resize', computeAndUpdate);
        viewport?.addEventListener('scroll', computeAndUpdate);
        window.addEventListener('resize', computeAndUpdate);
        window.addEventListener('focusin', handleFocusChange);
        window.addEventListener('focusout', handleFocusChange);

        return () => {
            isActive = false;
            listeners.forEach((handle) => handle?.remove?.());
            viewport?.removeEventListener('resize', computeAndUpdate);
            viewport?.removeEventListener('scroll', computeAndUpdate);
            window.removeEventListener('resize', computeAndUpdate);
            window.removeEventListener('focusin', handleFocusChange);
            window.removeEventListener('focusout', handleFocusChange);
        };
    }, []);

    return inset;
}
