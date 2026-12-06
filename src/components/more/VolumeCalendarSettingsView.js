import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Eye, EyeOff } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import {
    createVolumeCalendarItemGroups,
    MAX_VOLUME_CALENDAR_GROUPS,
    normalizeVolumeCalendarGroups
} from '../../utils/volumeCalendarGroups';

function VolumeCalendarSettingsView({
    isDarkMode,
    onBack,
    volumeGroups,
    displayMode = 'dailyTop4',
    incomeConfig = [],
    onSave
}) {
    const [localGroups, setLocalGroups] = useState(() => (
        normalizeVolumeCalendarGroups(volumeGroups, incomeConfig)
    ));
    const [localDisplayMode, setLocalDisplayMode] = useState(
        displayMode === 'fixed' ? 'fixed' : 'dailyTop4'
    );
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

        if (isSelected && localGroups.length <= 1) {
            setNotice('고정 표시 항목은 최소 1개를 선택해야 합니다.');
            return;
        }

        triggerHaptic('light');
        if (isSelected) {
            setLocalGroups((previous) => previous.filter((group) => (
                !group.itemKeys.some((key) => item.itemKeys.includes(key))
            )));
            setNotice("'" + item.name + "' 항목을 고정 표시에서 제외했습니다.");
            return;
        }

        if (localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('고정 표시 항목은 최대 4개까지 선택할 수 있습니다.');
            return;
        }

        setLocalGroups((previous) => normalizeVolumeCalendarGroups(
            [...previous, item],
            incomeConfig
        ));
        setNotice("'" + item.name + "' 항목을 고정 표시합니다.");
    };

    const handleSave = () => {
        if (localDisplayMode === 'fixed' && localGroups.length === 0) {
            setNotice('고정 표시에서는 1개 이상 선택해야 합니다.');
            return;
        }

        onSave({
            displayMode: localDisplayMode,
            groups: normalizeVolumeCalendarGroups(localGroups, incomeConfig)
        });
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
                    <h3 className="mb-3 text-base font-extrabold">달력 물량 표시 방식</h3>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            aria-pressed={localDisplayMode === 'dailyTop4'}
                            onClick={() => {
                                setLocalDisplayMode('dailyTop4');
                                setNotice('각 날짜에 실제 입력된 수량 상위 4개 항목을 각각 표시합니다.');
                                triggerHaptic('light');
                            }}
                            className={`rounded-xl border px-3 py-3 text-sm font-extrabold transition-colors ${
                                localDisplayMode === 'dailyTop4'
                                    ? (isDarkMode ? 'border-yellow-500 bg-yellow-900/25 text-yellow-200' : 'border-yellow-500 bg-yellow-50 text-yellow-900')
                                    : (isDarkMode ? 'border-gray-700 bg-gray-900 text-gray-300' : 'border-gray-200 bg-gray-50 text-gray-700')
                            }`}
                        >
                            날짜별 상위 4개
                        </button>
                        <button
                            type="button"
                            aria-pressed={localDisplayMode === 'fixed'}
                            onClick={() => {
                                setLocalDisplayMode('fixed');
                                setNotice('선택한 항목만 모든 날짜에 고정해서 표시합니다.');
                                triggerHaptic('light');
                            }}
                            className={`rounded-xl border px-3 py-3 text-sm font-extrabold transition-colors ${
                                localDisplayMode === 'fixed'
                                    ? (isDarkMode ? 'border-yellow-500 bg-yellow-900/25 text-yellow-200' : 'border-yellow-500 bg-yellow-50 text-yellow-900')
                                    : (isDarkMode ? 'border-gray-700 bg-gray-900 text-gray-300' : 'border-gray-200 bg-gray-50 text-gray-700')
                            }`}
                        >
                            항목 고정 표시
                        </button>
                    </div>
                    {localDisplayMode === 'dailyTop4' ? (
                        <p className={`mt-3 text-xs leading-relaxed ${mutedClass}`}>
                            날짜마다 그날 입력한 물량을 비교해 수량이 많은 4개 항목을 표시합니다. 날짜에 따라 표시되는 항목은 자동으로 달라집니다.
                        </p>
                    ) : (
                        <p className={`mt-3 text-xs leading-relaxed ${mutedClass}`}>
                            아래에서 원하는 항목을 1~4개 선택하면, 날짜별 수량 순위와 관계없이 선택한 항목만 계속 표시합니다.
                        </p>
                    )}
                </section>

                {localDisplayMode === 'fixed' && (
                    <>
                        <section className={`rounded-2xl border p-4 shadow-sm ${surfaceClass}`}>
                            <div className="mb-1 flex items-center justify-between gap-2">
                                <h3 className="text-base font-extrabold">고정해서 표시할 항목</h3>
                                <span className={`shrink-0 text-xs font-bold ${localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS ? 'text-amber-500' : mutedClass}`}>
                                    {localGroups.length} / {MAX_VOLUME_CALENDAR_GROUPS}개 선택
                                </span>
                            </div>
                            {availableItems.length === 0 ? (
                                <p className={`rounded-xl p-4 text-center text-sm ${mutedClass}`}>
                                    선택할 수 있는 수입 물량 항목이 없습니다.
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
                            <h3 className="mb-2 text-sm font-extrabold">고정 표시 항목</h3>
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
                                <p className={`text-xs ${mutedClass}`}>최소 1개 항목을 선택해주세요.</p>
                            )}
                        </section>
                    </>
                )}

                {notice && (
                    <div className={`rounded-lg p-3 text-xs font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-amber-50 text-amber-800'}`}>
                        {notice}
                    </div>
                )}

                <p className={`px-1 text-[11px] leading-relaxed ${mutedClass}`}>
                    표시 방식은 달력 화면에만 적용됩니다. 장부 기록, 항목별 단가, 수입·지출 금액과 통계 계산은 변경하지 않습니다.
                </p>
            </div>
        </div>
    );
}

export default VolumeCalendarSettingsView;
