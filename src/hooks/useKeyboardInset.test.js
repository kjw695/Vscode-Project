import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import useKeyboardInset from './useKeyboardInset';

jest.mock('@capacitor/core', () => ({
    Capacitor: {
        isNativePlatform: jest.fn(() => false)
    }
}));

jest.mock('@capacitor/keyboard', () => ({
    Keyboard: {
        addListener: jest.fn()
    }
}));

function HookProbe() {
    const { keyboardVisible, keyboardOverlap } = useKeyboardInset();
    return (
        <div>
            <input aria-label="테스트 입력" type="text" />
            <span data-testid="visible">{String(keyboardVisible)}</span>
            <span data-testid="overlap">{String(keyboardOverlap)}</span>
        </div>
    );
}

describe('useKeyboardInset', () => {
    const originalVisualViewport = window.visualViewport;
    const originalInnerHeight = window.innerHeight;

    beforeEach(() => {
        jest.clearAllMocks();
        Capacitor.isNativePlatform.mockReturnValue(false);
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 780 });
    });

    afterEach(() => {
        Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: originalVisualViewport });
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
    });

    test('브라우저 visualViewport가 줄어들면 키보드 가림 높이를 계산하고 닫히면 초기화한다', () => {
        const listeners = {};
        const mockViewport = {
            height: 780,
            offsetTop: 0,
            addEventListener: jest.fn((event, cb) => { listeners[event] = cb; }),
            removeEventListener: jest.fn()
        };
        Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: mockViewport });

        render(<HookProbe />);
        expect(screen.getByTestId('visible')).toHaveTextContent('false');
        expect(screen.getByTestId('overlap')).toHaveTextContent('0');

        act(() => {
            mockViewport.height = 460;
            listeners.resize();
        });
        expect(screen.getByTestId('visible')).toHaveTextContent('true');
        expect(screen.getByTestId('overlap')).toHaveTextContent('320');

        act(() => {
            mockViewport.height = 780;
            listeners.resize();
        });
        expect(screen.getByTestId('visible')).toHaveTextContent('false');
        expect(screen.getByTestId('overlap')).toHaveTextContent('0');
    });

    test('네이티브 환경에서 WebView가 줄지 않는 Edge-to-Edge 모드면 keyboardHeight만큼 올리고 adjustResize면 0을 유지한다', async () => {
        Capacitor.isNativePlatform.mockReturnValue(true);
        const nativeListeners = {};
        Keyboard.addListener.mockImplementation(async (eventName, cb) => {
            nativeListeners[eventName] = cb;
            return { remove: jest.fn() };
        });
        Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: undefined });

        render(<HookProbe />);
        await act(async () => {});

        // 1) WebView 크기가 780 그대로일 때(Edge-to-Edge/오버레이) -> keyboardHeight(300) 반영
        act(() => {
            nativeListeners.keyboardDidShow({ keyboardHeight: 300 });
        });
        expect(screen.getByTestId('visible')).toHaveTextContent('true');
        expect(screen.getByTestId('overlap')).toHaveTextContent('300');

        // 2) 이후 OS adjustResize로 window.innerHeight가 줄어들면 이중 상승 방지를 위해 0으로 재계산
        act(() => {
            window.innerHeight = 480;
            window.dispatchEvent(new Event('resize'));
        });
        expect(screen.getByTestId('visible')).toHaveTextContent('true');
        expect(screen.getByTestId('overlap')).toHaveTextContent('0');

        // 3) 키보드가 닫히면 초기화
        act(() => {
            window.innerHeight = 780;
            nativeListeners.keyboardDidHide();
        });
        expect(screen.getByTestId('visible')).toHaveTextContent('false');
        expect(screen.getByTestId('overlap')).toHaveTextContent('0');
    });
});
