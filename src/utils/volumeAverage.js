export const getSelectedVolume = (profit, selectedItems) => {
    const details = profit?.revenueDetails || {};
    const selected = Array.isArray(selectedItems) ? selectedItems : [];

    return selected.reduce((total, itemName) => {
        if (itemName === '프레시백') {
            const freshBagCount = Object.entries(details).reduce((sum, [name, value]) => (
                String(name).includes('프레시백') ? sum + (Number(value?.count) || 0) : sum
            ), 0);
            return total + freshBagCount;
        }

        return total + (Number(details[itemName]?.count) || 0);
    }, 0);
};

export const getAverageRevenueColorClass = (dailyRevenue, averageDailyRevenue, isDarkMode = false) => {
    const revenue = Number(dailyRevenue) || 0;
    const average = Number(averageDailyRevenue) || 0;
    const normalTextColor = isDarkMode ? 'text-white' : 'text-black';

    if (average <= 0) return normalTextColor;
    if (revenue > average * 1.1) return 'text-red-500';
    if (revenue < average * 0.9) return 'text-blue-500';
    return normalTextColor;
};
