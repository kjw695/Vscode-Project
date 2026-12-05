import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Combine, Plus, RotateCcw, Split, Trash2 } from 'lucide-react';
import {
    createDefaultVolumeCalendarGroups,
    MAX_VOLUME_CALENDAR_GROUPS,
    normalizeVolumeCalendarGroups
} from '../../utils/volumeCalendarGroups';

function VolumeCalendarSettingsView({
    isDarkMode,
    onBack,
    volumeGroups,
    incomeConfig = [],
    onSave
}) {
    const [localGroups, setLocalGroups] = useState(() => normalizeVolumeCalendarGroups(volumeGroups));
    const [editingGroupId, setEditingGroupId] = useState(null);
    const [isAddingItem, setIsAddingItem] = useState(false);
    const [newMemberKey, setNewMemberKey] = useState('');
    const [mergeTargetId, setMergeTargetId] = useState('');
    const [notice, setNotice] = useState('');

    const configByKey = useMemo(() => {
        const result = new Map();
        (Array.isArray(incomeConfig) ? incomeConfig : []).forEach((item) => {
            if (item?.key) result.set(String(item.key), item);
        });
        return result;
    }, [incomeConfig]);

    const usedItemKeys = useMemo(
        () => new Set(localGroups.flatMap((group) => group.itemKeys)),
        [localGroups]
    );

    const availableItems = useMemo(
        () => (Array.isArray(incomeConfig) ? incomeConfig : []).filter((item) => (
            item?.key &&
            item.isVisible !== false &&
            item.isLegacyCompatibilityOnly !== true &&
            !usedItemKeys.has(String(item.key))
        )),
        [incomeConfig, usedItemKeys]
    );

    const editingGroup = localGroups.find((group) => group.id === editingGroupId) || null;

    const getItemLabel = (key) => {
        const item = configByKey.get(key);
        const configuredLabel = String(item?.label || '').trim();
        const isPriceSpecificFreshBagKey = key === 'freshBagCount100' || key === 'freshBagCount200';

        // 가격별 프레시백 키가 설정 목록에서 빠졌거나 내부 키가 이름으로 저장된 경우에도
        // 내부 코드 대신 사용자가 알아볼 수 있는 항목명으로 표시합니다.
        if (isPriceSpecificFreshBagKey && (!configuredLabel || configuredLabel === key)) {
            return '프레시백';
        }

        if (configuredLabel) return configuredLabel;
        if (key === 'freshBagCountLegacy') return '프레시백 (단가 미확인)';
        return key;
    };

    const getItemName = (key) => {
        const item = configByKey.get(key);
        const configuredPrices = Array.isArray(item?.customPrice)
            ? item.customPrice.filter((price) => Number.isFinite(Number(price)) && Number(price) > 0)
            : [];
        const fallbackPrice = key === 'freshBagCount100'
            ? 100
            : key === 'freshBagCount200'
                ? 200
                : null;
        const prices = configuredPrices.length > 0
            ? configuredPrices
            : (fallbackPrice ? [fallbackPrice] : []);
        const priceLabel = prices.length > 0
            ? ' · ' + prices.map((price) => Number(price).toLocaleString('ko-KR') + '원').join('/')
            : '';

        return getItemLabel(key) + priceLabel;
    };

    const updateGroup = (groupId, updater) => {
        setLocalGroups((previous) => previous.map((group) => (
            group.id === groupId ? updater(group) : group
        )));
    };

    const addItemToGroup = (groupId, itemKey) => {
        if (!itemKey || usedItemKeys.has(itemKey)) return;
        updateGroup(groupId, (group) => ({
            ...group,
            itemKeys: [...group.itemKeys, itemKey]
        }));
        setNewMemberKey('');
        setNotice('');
    };

    const handleAddAvailableItem = (item) => {
        const itemKey = String(item.key);
        const itemLabel = String(item.label || itemKey).trim();
        const matchingGroup = localGroups.find((group) => (
            String(group.name || '').trim() === itemLabel ||
            group.itemKeys.some((key) => String(configByKey.get(key)?.label || key).trim() === itemLabel)
        ));

        if (matchingGroup) {
            addItemToGroup(matchingGroup.id, itemKey);
            setNotice(`'${itemLabel}' 항목을 같은 이름의 그룹에 자동으로 추가했습니다.`);
            return;
        }

        if (localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('그룹은 최대 4개입니다. 기존 그룹을 열어 이 항목을 추가하거나 그룹을 합쳐주세요.');
            return;
        }

        setLocalGroups((previous) => [
            ...previous,
            {
                id: 'volume-group-' + itemKey,
                name: itemLabel || itemKey,
                shortLabel: (itemLabel || itemKey).slice(0, 1),
                itemKeys: [itemKey]
            }
        ]);
        setNotice('새 그룹을 만들었습니다.');
    };

    const handleSplitItem = (groupId, itemKey) => {
        const group = localGroups.find((item) => item.id === groupId);
        if (!group || !group.itemKeys.includes(itemKey)) return;

        if (localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('그룹은 최대 4개입니다. 먼저 다른 그룹을 합치거나 해제한 뒤 분리해주세요.');
            return;
        }

        const nextKeys = group.itemKeys.filter((key) => key !== itemKey);
        const separateName = getItemLabel(itemKey);

        setLocalGroups((previous) => {
            const withoutItem = previous.map((item) => (
                item.id === groupId ? { ...item, itemKeys: nextKeys } : item
            )).filter((item) => item.itemKeys.length > 0);

            return [
                ...withoutItem,
                {
                    id: 'volume-group-' + itemKey,
                    name: separateName,
                    shortLabel: separateName.slice(0, 1),
                    itemKeys: [itemKey]
                }
            ];
        });
        setNotice('선택한 항목을 별도 그룹으로 분리했습니다.');
    };

    const handleUngroupAll = (group) => {
        const resultingCount = localGroups.length - 1 + group.itemKeys.length;
        if (resultingCount > MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('모든 항목을 개별 그룹으로 나누면 4개를 초과합니다. 먼저 다른 그룹을 합치거나 해제해주세요.');
            return;
        }

        setLocalGroups((previous) => [
            ...previous.filter((item) => item.id !== group.id),
            ...group.itemKeys.map((key) => {
                const name = getItemLabel(key);
                return {
                    id: 'volume-group-' + key,
                    name,
                    shortLabel: name.slice(0, 1),
                    itemKeys: [key]
                };
            })
        ]);
        setEditingGroupId(null);
        setNotice('그룹을 개별 항목으로 분리했습니다.');
    };

    const handleMergeGroups = () => {
        if (!editingGroup || !mergeTargetId || mergeTargetId === editingGroup.id) return;
        const target = localGroups.find((group) => group.id === mergeTargetId);
        if (!target) return;

        setLocalGroups((previous) => previous
            .filter((group) => group.id !== editingGroup.id)
            .map((group) => group.id === mergeTargetId
                ? { ...group, itemKeys: [...new Set([...group.itemKeys, ...editingGroup.itemKeys])] }
                : group
            ));
        setEditingGroupId(null);
        setMergeTargetId('');
        setNotice(`'${editingGroup.name}' 그룹을 '${target.name}' 그룹에 합쳤습니다.`);
    };

    const moveGroup = (index, offset) => {
        const targetIndex = index + offset;
        if (targetIndex < 0 || targetIndex >= localGroups.length) return;
        setLocalGroups((previous) => {
            const next = [...previous];
            [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
            return next;
        });
    };

    const handleReset = () => {
        setLocalGroups(createDefaultVolumeCalendarGroups(incomeConfig));
        setEditingGroupId(null);
        setNotice('기본 그룹 구성을 불러왔습니다. 저장을 눌러 적용해주세요.');
    };

    const handleSave = () => onSave(normalizeVolumeCalendarGroups(localGroups));

    const surfaceClass = isDarkMode
        ? 'border-gray-700 bg-gray-800 text-gray-100'
        : 'border-gray-200 bg-white text-gray-900';
    const mutedClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';
    const softClass = isDarkMode ? 'bg-gray-900 border-gray-700' : 'bg-gray-50 border-gray-200';
    const actionClass = isDarkMode
        ? 'bg-gray-700 text-gray-200 hover:bg-gray-600'
        : 'bg-gray-100 text-gray-700 hover:bg-gray-200';

    return (
        <div className="flex h-full w-full flex-col">
            <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center">
                    <button
                        type="button"
                        onClick={editingGroup ? () => setEditingGroupId(null) : onBack}
                        className={`-ml-2 rounded-full p-2 ${isDarkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-600 hover:bg-gray-200'}`}
                        aria-label="뒤로 가기"
                    >
                        <ArrowLeft size={24} />
                    </button>
                    <h2 className="ml-2 truncate text-xl font-bold">
                        {editingGroup ? '그룹 편집' : '물량 달력 설정'}
                    </h2>
                </div>
                <button
                    type="button"
                    onClick={handleSave}
                    className={`flex shrink-0 items-center rounded-full px-4 py-2 font-bold shadow-md active:scale-95 ${isDarkMode ? 'bg-yellow-500 text-gray-900' : 'bg-yellow-400 text-yellow-900'}`}
                >
                    <Check size={18} className="mr-1" /> 저장
                </button>
            </div>

            <div className="overflow-y-auto space-y-4 pb-10">
                {!editingGroup ? (
                    <>
                        <div className={`rounded-xl border p-3 ${surfaceClass}`}>
                            <div className="mb-1 flex items-center justify-between gap-2">
                                <h3 className="text-sm font-extrabold">달력 표시 그룹</h3>
                                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
                                    {localGroups.length} / {MAX_VOLUME_CALENDAR_GROUPS}개
                                </span>
                            </div>
                            <p className={`mb-3 text-xs ${mutedClass}`}>
                                같은 이름의 항목은 자동으로 묶입니다. 그룹을 편집해 항목을 분리하거나 다른 그룹과 합칠 수 있습니다.
                            </p>

                            {localGroups.length === 0 ? (
                                <p className={`rounded-lg p-4 text-center text-sm ${softClass}`}>아직 달력에 표시할 그룹이 없습니다.</p>
                            ) : (
                                <div className="space-y-2">
                                    {localGroups.map((group, index) => (
                                        <div key={group.id} className={`rounded-xl border p-3 ${softClass}`}>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => { setEditingGroupId(group.id); setNotice(''); }}
                                                    className="min-w-0 flex-1 text-left"
                                                >
                                                    <span className="block truncate text-sm font-extrabold">{index + 1}. {group.name}</span>
                                                    <span className={`mt-1 block truncate text-[11px] ${mutedClass}`}>
                                                        {group.itemKeys.map(getItemName).join(' · ')}
                                                    </span>
                                                </button>
                                                <div className="flex shrink-0 items-center gap-1">
                                                    <button type="button" onClick={() => moveGroup(index, -1)} disabled={index === 0} className={`rounded-lg p-1.5 disabled:opacity-30 ${actionClass}`} aria-label="그룹 위로 이동">
                                                        <ChevronUp size={17} />
                                                    </button>
                                                    <button type="button" onClick={() => moveGroup(index, 1)} disabled={index === localGroups.length - 1} className={`rounded-lg p-1.5 disabled:opacity-30 ${actionClass}`} aria-label="그룹 아래로 이동">
                                                        <ChevronDown size={17} />
                                                    </button>
                                                    <button type="button" onClick={() => { setEditingGroupId(group.id); setNotice(''); }} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${actionClass}`}>
                                                        편집
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className={`rounded-xl border p-3 ${surfaceClass}`}>
                            <button
                                type="button"
                                onClick={() => setIsAddingItem((value) => !value)}
                                className="flex w-full items-center justify-between gap-2 text-left"
                            >
                                <span className="flex items-center gap-2 text-sm font-extrabold">
                                    <Plus size={18} /> 새 물량 항목 추가
                                </span>
                                <ChevronDown size={18} className={`transition-transform ${isAddingItem ? 'rotate-180' : ''}`} />
                            </button>
                            <p className={`mb-3 mt-1 text-xs ${mutedClass}`}>
                                항목 관리에 등록된 물량 항목을 선택합니다. 같은 이름이면 기존 그룹에 자동으로 추가됩니다.
                            </p>
                            {isAddingItem && (
                                availableItems.length === 0 ? (
                                    <p className={`rounded-lg p-3 text-center text-xs ${softClass}`}>추가할 수 있는 항목이 없습니다.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {availableItems.map((item) => (
                                            <div key={item.key} className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${softClass}`}>
                                                <span className="min-w-0 truncate text-sm font-semibold">{getItemName(String(item.key))}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddAvailableItem(item)}
                                                    className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                                                >
                                                    추가
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )
                            )}
                        </div>

                        <button type="button" onClick={handleReset} className={`flex w-full items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold ${surfaceClass}`}>
                            <RotateCcw size={16} /> 기본 그룹으로 초기화
                        </button>
                    </>
                ) : (
                    <>
                        <div className={`rounded-xl border p-3 ${surfaceClass}`}>
                            <label className="mb-1 block text-xs font-bold">그룹 이름</label>
                            <input
                                value={editingGroup.name}
                                onChange={(event) => updateGroup(editingGroup.id, (group) => ({
                                    ...group,
                                    name: event.target.value,
                                    shortLabel: event.target.value.slice(0, 1)
                                }))}
                                maxLength={20}
                                className={`w-full rounded-lg border px-3 py-2.5 text-sm font-bold outline-none focus:border-yellow-500 ${softClass}`}
                                placeholder="그룹 이름"
                            />
                        </div>

                        <div className={`rounded-xl border p-3 ${surfaceClass}`}>
                            <h3 className="mb-3 text-sm font-extrabold">그룹에 포함된 항목</h3>
                            <div className="space-y-2">
                                {editingGroup.itemKeys.map((key) => (
                                    <div key={key} className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${softClass}`}>
                                        <span className="min-w-0 truncate text-sm font-semibold">{getItemName(key)}</span>
                                        <button
                                            type="button"
                                            onClick={() => handleSplitItem(editingGroup.id, key)}
                                            className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300"
                                        >
                                            분리
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {availableItems.length > 0 && (
                                <div className="mt-4 border-t border-dashed border-gray-300 pt-3 dark:border-gray-700">
                                    <label className="mb-1 block text-xs font-bold">다른 항목을 이 그룹에 추가</label>
                                    <div className="flex gap-2">
                                        <select
                                            value={newMemberKey}
                                            onChange={(event) => setNewMemberKey(event.target.value)}
                                            className={`min-w-0 flex-1 rounded-lg border px-2 py-2 text-xs ${softClass}`}
                                        >
                                            <option value="">항목 선택</option>
                                            {availableItems.map((item) => (
                                                <option key={item.key} value={item.key}>{getItemName(String(item.key))}</option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => addItemToGroup(editingGroup.id, newMemberKey)}
                                            disabled={!newMemberKey}
                                            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                                        >
                                            추가
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className={`rounded-xl border p-3 ${surfaceClass}`}>
                            <h3 className="mb-2 text-sm font-extrabold">그룹 합치기</h3>
                            <p className={`mb-3 text-xs ${mutedClass}`}>다른 그룹을 선택하면 현재 그룹의 항목이 선택한 그룹에 합쳐집니다.</p>
                            <div className="flex gap-2">
                                <select
                                    value={mergeTargetId}
                                    onChange={(event) => setMergeTargetId(event.target.value)}
                                    className={`min-w-0 flex-1 rounded-lg border px-2 py-2 text-xs ${softClass}`}
                                >
                                    <option value="">합칠 그룹 선택</option>
                                    {localGroups.filter((group) => group.id !== editingGroup.id).map((group) => (
                                        <option key={group.id} value={group.id}>{group.name}</option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    onClick={handleMergeGroups}
                                    disabled={!mergeTargetId}
                                    className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                                >
                                    <Combine size={14} /> 합치기
                                </button>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => handleUngroupAll(editingGroup)}
                            className={`flex w-full items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold ${surfaceClass}`}
                        >
                            <Split size={16} /> 그룹 전체 해제
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setLocalGroups((previous) => previous.filter((group) => group.id !== editingGroup.id));
                                setEditingGroupId(null);
                                setNotice('그룹을 달력에서 제외했습니다. 항목은 삭제되지 않고 다시 추가할 수 있습니다.');
                            }}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 p-3 text-sm font-bold text-red-600 dark:border-red-900/60 dark:text-red-400"
                        >
                            <Trash2 size={16} /> 그룹을 달력에서 제외
                        </button>
                    </>
                )}

                {notice && (
                    <div className={`rounded-lg p-3 text-xs font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-amber-50 text-amber-800'}`}>
                        {notice}
                    </div>
                )}

                <p className={`px-1 text-[11px] leading-relaxed ${mutedClass}`}>
                    그룹 설정은 달력 표시만 변경합니다. 기존 장부 내역, 항목별 단가, 수익 계산은 변경하지 않습니다.
                </p>
            </div>
        </div>
    );
}

export default VolumeCalendarSettingsView;
