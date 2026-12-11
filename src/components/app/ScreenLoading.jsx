import React from 'react';

/**
 * 지연 로딩(lazy) 화면을 불러오는 동안 표시하는 공통 폴백 컴포넌트입니다.
 */
export function ScreenLoading() {
    return (
        <div className="flex min-h-[160px] w-full items-center justify-center py-8 text-sm text-gray-500">
            화면을 불러오는 중...
        </div>
    );
}

export default ScreenLoading;
