/**
 * 수익 장부 저장 시 실제 수량이 하나 이상 입력되었는지 확인합니다.
 * 공통 단가만 선택한 빈 장부나 수량이 0인 항목은 유효한 수익 기록으로 보지 않습니다.
 */
export const hasIncomeQuantityItems = (customItems) => (
    Array.isArray(customItems) &&
    customItems.some((item) => {
        if (item?.type !== 'income') return false;
        const count = Number(item.count);
        return Number.isFinite(count) && count > 0;
    })
);
