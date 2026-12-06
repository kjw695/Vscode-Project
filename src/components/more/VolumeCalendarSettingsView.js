import React, { useMemo, useState } from 'react';
import { ArrowLeft, BarChart3, Check, Eye, EyeOff, RotateCcw } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import {
    createDefaultVolumeCalendarGroups,
    createVolumeCalendarItemGroups,
    getTopVolumeCalendarItemGroups,
    MAX_VOLUME_CALENDAR_GROUPS,
    normalizeVolumeCalendarGroups
} from '../../utils/volumeCalendarGroups';

function VolumeCalendarSettingsView({
    isDarkMode,
    onBack,
    volumeGroups,
    incomeConfig = [],
    entries = [],
    currentCalendarDate,
    monthlyStartDay = 1,
    monthlyEndDay = 31,
    onSave
}) {
    const [localGroups, setLocalGroups] = useState(() => (
        normalizeVolumeCalendarGroups(volumeGroups, incomeConfig)
    ));
    const [notice, setNotice] = useState('');

    const availableItems = useMemo(
        () => createVolumeCalendarItemGroups(incomeConfig),
        [incomeConfig]
    );

    const selectedItems = useMemo(
        () => localGroups.map((group) => group.name),
        [localGroups]
    );

    const handleToggleItem = (item) => {
        const isSelected = localGroups.some((group) => (
            group.itemKeys.some((key) => item.itemKeys.includes(key))
        ));

        triggerHaptic('light');
        if (isSelected) {
            setLocalGroups((previous) => previous.filter((group) => (
                !group.itemKeys.some((key) => item.itemKeys.includes(key))
            )));
            setNotice("'" + item.name + "' 항목을 달력 표시에서 숨겼습니다.");
            return;
        }

        if (localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('달력에는 최대 4개 항목까지만 표시할 수 있습니다. 먼저 표시 중인 항목을 끄고 선택해주세요.');
            return;
        }

        setLocalGroups((previous) => normalizeVolumeCalendarGroups(
            [...previous, item],
            incomeConfig
        ));
        setNotice("'" + item.name + "' 항목을 달력에 표시합니다.");
    };

    const handleSelectTopFour = () => {
        const topGroups = getTopVolumeCalendarItemGroups(
            entries,
            incomeConfig,
            currentCalendarDate,
            monthlyStartDay,
            monthlyEndDay
        );

        if (topGroups.length === 0) {
            setNotice('현재 달력의 정산기간에 입력된 물량이 없습니다.');
            return;
        }

        setLocalGroups(topGroups);
        setNotice(`현재 정산기간의 입력 수량 상위 ${topGroups.length}개 항목을 선택했습니다. 저장을 눌러 적용해주세요.`);
        triggerHaptic('success');
    };

    const handleReset = () => {
        setLocalGroups(createDefaultVolumeCalendarGroups(incomeConfig));
        setNotice('기본 물량 항목으로 초기화했습니다. 저장을 눌러 적용해주세요.');
        triggerHaptic('light');
    };

    const handleSave = () => {
        onSave(normalizeVolumeCalendarGroups(localGroups, incomeConfig));
    };

    const surfaceClass = isDarkMode
        ? 'border-gray-700 bg-gray-800 text-gray-100'
        : 'border-gray-200 bg-white text-gray-900';
    const mutedClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';

    return (
        <div className="flex h-full w-full flex-col">
            <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center">
                    <button
                        type="button"
                        onClick={onBack}
                        className={`-ml-2 rounded-full p-2 ${isDarkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-600 hover:bg-gray-200'}`}
                        aria-label="뒤로 가기"
                    >
                        <ArrowLeft size={24} />
                    </button>
                    <h2 className="ml-2 truncate text-xl font-bold">달력 물량 표시 설정</h2>
                </div>
                <button
                    type="button"
                    onClick={handleSave}
                    className={`flex shrink-0 items-center rounded-full px-4 py-2 font-bold shadow-md active:scale-95 ${isDarkMode ? 'bg-yellow-500 text-gray-900' : 'bg-yellow-400 text-yellow-900'}`}
                >
                    <Check size={18} className="mr-1" /> 저장
                </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto pb-10">
                <section className={`rounded-2xl border p-4 shadow-sm ${surfaceClass}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                        <h3 className="text-base font-extrabold">표시할 물량 항목</h3>
                        <span className={`shrink-0 text-xs font-bold ${localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS ? 'text-amber-500' : mutedClass}`}>
                            {localGroups.length} / {MAX_VOLUME_CALENDAR_GROUPS}개 선택
                        </span>
                    </div>
                    <p className={`mb-4 text-xs leading-relaxed ${mutedClass}`}>
                        사용하는 항목만 선택하세요. 최대 4개까지 달력의 물량 보기에 표시됩니다. 선택하지 않은 항목은 숨겨지지만 장부 기록은 그대로 유지됩니다.
                    </p>

                    {availableItems.length === 0 ? (
                        <p className={`rounded-xl p-4 text-center text-sm ${isDarkMode ? 'bg-gray-900 text-gray-400' : 'bg-gray-50 text-gray-500'}`}>
                            선택할 수 있는 물량 항목이 없습니다.
                        </p>
                    ) : (
                        <div className="grid grid-cols-2 gap-2">
                            {availableItems.map((item) => {
                                const isSelected = item.itemKeys.some((key) => (
                                    localGroups.some((group) => group.itemKeys.includes(key))
                                ));

                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() => handleToggleItem(item)}
                                        className={`flex min-h-[58px] items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left transition-colors ${
                                            isSelected
                                                ? (isDarkMode
                                                    ? 'border-yellow-500 bg-yellow-900/25 text-yellow-200'
                                                    : 'border-yellow-500 bg-yellow-50 text-yellow-900')
                                                : (isDarkMode
                                                    ? 'border-gray-700 bg-gray-900 text-gray-300'
                                                    : 'border-gray-200 bg-gray-50 text-gray-700')
                                        }`}
                                    >
                                        <span className="min-w-0 truncate text-sm font-extrabold">{item.name}</span>
                                        <span className={`flex shrink-0 items-center gap-1 text-[10px] font-bold ${isSelected ? 'text-yellow-600 dark:text-yellow-300' : mutedClass}`}>
                                            {isSelected ? <Eye size={15} /> : <EyeOff size={15} />}
                                            {isSelected ? '표시' : '숨김'}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </section>

                <section className={`rounded-2xl border p-4 ${surfaceClass}`}>
                    <h3 className="mb-2 text-sm font-extrabold">현재 달력 표시</h3>
                    {selectedItems.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                            {selectedItems.map((name) => (
                                <span
                                    key={name}
                                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${isDarkMode ? 'bg-yellow-900/40 text-yellow-200' : 'bg-yellow-100 text-yellow-900'}`}
                                >
                                    {name}
                                </span>
                            ))}
                        </div>
                    ) : (
                        <p className={`text-xs ${mutedClass}`}>선택된 항목이 없습니다. 물량 달력에는 개별 항목이 표시되지 않습니다.</p>
                    )}
                </section>

                <div className="grid grid-cols-1 gap-2">
                    <button
                        type="button"
                        onClick={handleSelectTopFour}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 p-3 text-sm font-extrabold text-white shadow-sm active:scale-[0.99]"
                    >
                        <BarChart3 size={17} /> 입력 상위 4개 표시
                    </button>
                    <p className={`px-1 text-[11px] leading-relaxed ${mutedClass}`}>
                        현재 달력의 정산기간에 입력된 수량 합계를 비교해 상위 4개를 자동 선택합니다. 업무가 바뀌면 새 정산기간에서 이 버튼을 다시 누르세요.
                    </p>
                    <button
                        type="button"
                        onClick={handleReset}
                        className={`flex w-full items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold ${surfaceClass}`}
                    >
                        <RotateCcw size={16} /> 기본 항목으로 초기화
                    </button>
                </div>

                {notice && (
                    <div className={`rounded-lg p-3 text-xs font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-amber-50 text-amber-800'}`}>
                        {notice}
                    </div>
                )}

                <p className={`px-1 text-[11px] leading-relaxed ${mutedClass}`}>
                    이 설정은 달력에 보이는 물량 항목만 변경합니다. 기존 장부 기록, 항목별 단가, 수입·지출 금액과 통계 계산에는 영향을 주지 않습니다.
                </p>
            </div>
        </div>
    );
}

export default VolumeCalendarSettingsView;
