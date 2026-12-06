import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Combine, Layers, Move, Plus, RotateCcw, Split, Trash2, X } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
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
    const [isManagingGroups, setIsManagingGroups] = useState(false);
    const [isCreatingGroup, setIsCreatingGroup] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [newGroupItemKeys, setNewGroupItemKeys] = useState([]);
    const [newMemberKey, setNewMemberKey] = useState('');
    const [mergeTargetId, setMergeTargetId] = useState('');
    const [notice, setNotice] = useState('');
    const [selectedSlot, setSelectedSlot] = useState(null);
    const [dragState, setDragState] = useState(null);
    const dragSessionRef = useRef(null);
    const suppressNextClickRef = useRef(false);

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

    const groupableItems = useMemo(
        () => (Array.isArray(incomeConfig) ? incomeConfig : []).filter((item) => (
            item?.key &&
            item.isVisible !== false &&
            item.isLegacyCompatibilityOnly !== true
        )),
        [incomeConfig]
    );

    const availableItems = useMemo(
        () => groupableItems.filter((item) => !usedItemKeys.has(String(item.key))),
        [groupableItems, usedItemKeys]
    );

    const editingGroup = localGroups.find((group) => group.id === editingGroupId) || null;
    // 여러 항목을 실제로 묶은 그룹만 그룹 관리 목록에 표시합니다.
    const combinedGroups = localGroups.filter((group) => group.itemKeys.length > 1);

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

    const handleAddAvailableItem = (item, targetIndex = null) => {
        const itemKey = String(item.key);
        const itemLabel = String(item.label || itemKey).trim();

        setLocalGroups((previous) => {
            const matchingIndex = previous.findIndex((group) => (
                String(group.name || '').trim() === itemLabel ||
                group.itemKeys.some((key) => String(configByKey.get(key)?.label || key).trim() === itemLabel)
            ));

            if (matchingIndex >= 0) {
                const next = [...previous];
                const matchingGroup = next[matchingIndex];
                if (!matchingGroup.itemKeys.includes(itemKey)) {
                    next[matchingIndex] = { ...matchingGroup, itemKeys: [...matchingGroup.itemKeys, itemKey] };
                }
                if (targetIndex !== null && targetIndex !== matchingIndex) {
                    const [moved] = next.splice(matchingIndex, 1);
                    next.splice(Math.min(targetIndex, next.length), 0, moved);
                }
                return next;
            }

            if (previous.length >= MAX_VOLUME_CALENDAR_GROUPS) return previous;

            const newGroup = {
                id: 'volume-group-' + itemKey,
                name: itemLabel || itemKey,
                shortLabel: (itemLabel || itemKey).slice(0, 1),
                itemKeys: [itemKey]
            };
            const next = [...previous];
            const insertAt = targetIndex === null ? next.length : Math.min(targetIndex, next.length);
            next.splice(insertAt, 0, newGroup);
            return next;
        });

        const matchingGroup = localGroups.some((group) => (
            String(group.name || '').trim() === itemLabel ||
            group.itemKeys.some((key) => String(configByKey.get(key)?.label || key).trim() === itemLabel)
        ));
        if (matchingGroup) {
            setNotice(`'${itemLabel}' 항목을 같은 이름의 그룹에 추가했습니다.`);
        } else if (localGroups.length >= MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('그룹은 최대 4개입니다. 기존 그룹에 항목을 추가하거나 그룹을 합쳐주세요.');
        } else {
            setNotice('새 그룹을 만들었습니다.');
        }
    };


    const handleOpenGroupManager = () => {
        setIsManagingGroups(true);
        setSelectedSlot(null);
        setNotice('');
    };

    const handleOpenGroupCreator = () => {
        if (groupableItems.length === 0) {
            setNotice('그룹으로 만들 수 있는 항목이 없습니다.');
            return;
        }
        setNewGroupName('');
        setNewGroupItemKeys([]);
        setIsCreatingGroup(true);
        setSelectedSlot(null);
        setNotice('');
    };

    const handleToggleNewGroupItem = (itemKey) => {
        setNewGroupItemKeys((previous) => (
            previous.includes(itemKey)
                ? previous.filter((key) => key !== itemKey)
                : [...previous, itemKey]
        ));
    };

    const handleCreateGroup = () => {
        const name = newGroupName.trim();
        const groupableKeys = new Set(groupableItems.map((item) => String(item.key)));
        const itemKeys = Array.from(new Set(newGroupItemKeys.map(String)))
            .filter((key) => groupableKeys.has(key));

        if (!name) {
            window.alert('그룹 이름을 입력해주세요.');
            return;
        }
        if (itemKeys.length < 2) {
            window.alert('그룹으로 묶을 항목을 2개 이상 선택해주세요.');
            return;
        }

        // 선택한 항목은 기존 그룹에서 빼서 새 그룹으로 옮깁니다.
        const selectedKeys = new Set(itemKeys);
        const remainingGroups = localGroups
            .map((group) => ({
                ...group,
                itemKeys: group.itemKeys.filter((key) => !selectedKeys.has(key))
            }))
            .filter((group) => group.itemKeys.length > 0);

        if (remainingGroups.length + 1 > MAX_VOLUME_CALENDAR_GROUPS) {
            setNotice('새 그룹을 만들면 달력의 4칸을 초과합니다. 기존 그룹의 항목을 더 선택해 함께 옮기거나 먼저 그룹을 합쳐주세요.');
            return;
        }

        const existingIds = new Set(localGroups.map((group) => group.id));
        let newGroupId = 'volume-group-custom-' + Date.now();
        let suffix = 1;
        while (existingIds.has(newGroupId)) {
            newGroupId = 'volume-group-custom-' + Date.now() + '-' + suffix;
            suffix += 1;
        }

        const newGroup = {
            id: newGroupId,
            name,
            shortLabel: name.slice(0, 1),
            itemKeys
        };

        setLocalGroups([...remainingGroups, newGroup]);
        setIsCreatingGroup(false);
        setNewGroupName('');
        setNewGroupItemKeys([]);
        setNotice("'" + name + "' 그룹을 만들고 선택한 항목을 옮겼습니다.");
    };

    const handleSplitItem = (groupId, itemKey) => {
        const group = localGroups.find((item) => item.id === groupId);
        if (!group || !group.itemKeys.includes(itemKey)) return;

        const nextKeys = group.itemKeys.filter((key) => key !== itemKey);
        const sourceGroupWillDisappear = nextKeys.length === 0;
        const resultingGroupCount = localGroups.length - (sourceGroupWillDisappear ? 1 : 0) + 1;
        const canCreateSeparateGroup = resultingGroupCount <= MAX_VOLUME_CALENDAR_GROUPS;
        const separateName = getItemLabel(itemKey);

        const baseGroups = localGroups
            .map((item) => (
                item.id === groupId ? { ...item, itemKeys: nextKeys } : item
            ))
            .filter((item) => item.itemKeys.length > 0);

        if (canCreateSeparateGroup) {
            setLocalGroups([
                ...baseGroups,
                {
                    id: 'volume-group-split-' + itemKey + '-' + Date.now(),
                    name: separateName,
                    shortLabel: separateName.slice(0, 1),
                    itemKeys: [itemKey]
                }
            ]);
            setNotice("'" + separateName + "' 항목을 별도 그룹으로 분리했습니다.");
        } else {
            // 4개 그룹이 이미 꽉 찬 경우에는 항목을 미사용 목록으로 돌려 분리 자체는 완료합니다.
            setLocalGroups(baseGroups);
            setNotice("'" + separateName + "' 항목을 기존 그룹에서 분리해 미사용 항목으로 옮겼습니다. 4개 그룹 제한 때문에 별도 그룹은 만들지 않았습니다.");
        }

        if (sourceGroupWillDisappear) {
            setEditingGroupId(null);
        }
        setNewMemberKey('');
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

    const handleRemoveGroup = (groupId) => {
        const target = localGroups.find((group) => group.id === groupId);
        if (!target) return;
        setLocalGroups((previous) => previous.filter((group) => group.id !== groupId));
        setSelectedSlot(null);
        setNotice(`'${target.name}' 그룹을 달력에서 제외했습니다. 항목은 삭제되지 않고 아래 배치 항목에서 다시 추가할 수 있습니다.`);
    };

    const swapGroupSlots = (firstIndex, secondIndex) => {
        if (firstIndex === secondIndex) return;
        setLocalGroups((previous) => {
            if (firstIndex < 0 || secondIndex < 0 || firstIndex >= MAX_VOLUME_CALENDAR_GROUPS || secondIndex >= MAX_VOLUME_CALENDAR_GROUPS) return previous;
            const next = [...previous];
            if (firstIndex < next.length && secondIndex < next.length) {
                [next[firstIndex], next[secondIndex]] = [next[secondIndex], next[firstIndex]];
            } else if (firstIndex < next.length) {
                const [moved] = next.splice(firstIndex, 1);
                next.push(moved);
            } else if (secondIndex < next.length) {
                const [moved] = next.splice(secondIndex, 1);
                next.push(moved);
            }
            return next;
        });
    };

    const handleMoveButtonClick = (index) => {
        if (suppressNextClickRef.current) return;
        triggerHaptic('light');
        if (selectedSlot === index) {
            setSelectedSlot(null);
            setNotice('그룹 이동을 취소했습니다.');
            return;
        }
        if (selectedSlot !== null) {
            swapGroupSlots(selectedSlot, index);
            setSelectedSlot(null);
            setNotice('그룹 위치를 변경했습니다.');
            return;
        }
        setSelectedSlot(index);
        setNotice('');
    };

    const handleSlotClick = (index) => {
        if (suppressNextClickRef.current || selectedSlot === null) return;
        triggerHaptic('light');
        if (selectedSlot === index) {
            setSelectedSlot(null);
            return;
        }
        swapGroupSlots(selectedSlot, index);
        setSelectedSlot(null);
        setNotice('그룹 위치를 변경했습니다.');
    };

    const handlePaletteItemClick = (item) => {
        if (suppressNextClickRef.current) return;
        triggerHaptic('light');
        if (selectedSlot !== null) {
            const targetGroup = localGroups[selectedSlot];
            if (targetGroup) {
                addItemToGroup(targetGroup.id, String(item.key));
            } else {
                handleAddAvailableItem(item, selectedSlot);
            }
            setSelectedSlot(null);
            return;
        }
        handleAddAvailableItem(item);
    };

    const startSlotDrag = (event, index, group) => {
        if (!group || (event.pointerType === 'mouse' && event.button !== 0)) return;
        if (event.target?.closest?.('[data-clear-volume-slot="true"]')) return;
        dragSessionRef.current = {
            kind: 'group',
            index,
            groupId: group.id,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
            hoveredIndex: null
        };
    };

    const startPaletteDrag = (event, item) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        dragSessionRef.current = {
            kind: 'item',
            itemKey: String(item.key),
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
            hoveredIndex: null
        };
    };

    useEffect(() => {
        const findSlotAtPoint = (clientX, clientY) => {
            if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return null;
            for (const element of document.elementsFromPoint(clientX, clientY)) {
                const slot = element?.closest?.('[data-volume-slot-index]');
                if (slot) {
                    const index = Number(slot.getAttribute('data-volume-slot-index'));
                    if (Number.isInteger(index) && index >= 0 && index < MAX_VOLUME_CALENDAR_GROUPS) return index;
                }
            }
            return null;
        };

        const handlePointerMove = (event) => {
            const session = dragSessionRef.current;
            if (!session) return;
            const dx = event.clientX - session.startX;
            const dy = event.clientY - session.startY;
            if (!session.dragging && Math.hypot(dx, dy) < 8) return;
            if (!session.dragging) {
                session.dragging = true;
                suppressNextClickRef.current = true;
                triggerHaptic('light');
            }
            session.hoveredIndex = findSlotAtPoint(event.clientX, event.clientY);
            setDragState({
                kind: session.kind,
                x: event.clientX,
                y: event.clientY,
                hoveredIndex: session.hoveredIndex
            });
        };

        const finishDrag = () => {
            const session = dragSessionRef.current;
            if (!session) return;
            dragSessionRef.current = null;
            if (session.dragging && session.hoveredIndex !== null) {
                if (session.kind === 'group') {
                    swapGroupSlots(session.index, session.hoveredIndex);
                    setSelectedSlot(null);
                } else if (session.kind === 'item') {
                    const item = incomeConfig.find((entry) => String(entry.key) === session.itemKey);
                    const targetGroup = localGroups[session.hoveredIndex];
                    if (item && targetGroup) {
                        addItemToGroup(targetGroup.id, session.itemKey);
                    } else if (item) {
                        handleAddAvailableItem(item, session.hoveredIndex);
                    }
                    setSelectedSlot(null);
                }
            }
            setDragState(null);
            if (session.dragging) {
                window.setTimeout(() => {
                    suppressNextClickRef.current = false;
                }, 60);
            }
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', finishDrag);
        window.addEventListener('pointercancel', finishDrag);
        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', finishDrag);
            window.removeEventListener('pointercancel', finishDrag);
        };
    }, [incomeConfig, localGroups, selectedSlot]);

    const handleReset = () => {
        setLocalGroups(createDefaultVolumeCalendarGroups(incomeConfig));
        setEditingGroupId(null);
        setSelectedSlot(null);
        setNotice('기본 그룹 구성을 불러왔습니다. 저장을 눌러 적용해주세요.');
    };

    const handleSave = () => onSave(normalizeVolumeCalendarGroups(localGroups));

    const surfaceClass = isDarkMode
        ? 'border-gray-700 bg-gray-800 text-gray-100'
        : 'border-gray-200 bg-white text-gray-900';
    const mutedClass = isDarkMode ? 'text-gray-400' : 'text-gray-500';
    const softClass = isDarkMode ? 'bg-gray-900 border-gray-700' : 'bg-gray-50 border-gray-200';
    return (
        <div className="flex h-full w-full flex-col">
            <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center">
                    <button
                        type="button"
                        onClick={
                            isCreatingGroup
                                ? () => setIsCreatingGroup(false)
                                : editingGroup
                                    ? () => setEditingGroupId(null)
                                    : isManagingGroups
                                        ? () => setIsManagingGroups(false)
                                        : onBack
                        }
                        className={`-ml-2 rounded-full p-2 ${isDarkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-600 hover:bg-gray-200'}`}
                        aria-label="뒤로 가기"
                    >
                        <ArrowLeft size={24} />
                    </button>
                    <h2 className="ml-2 truncate text-xl font-bold">
                        {isCreatingGroup
                            ? '새 그룹 만들기'
                            : editingGroup
                                ? '그룹 편집'
                                : isManagingGroups
                                    ? '그룹 관리'
                                    : '물량 달력 설정'}
                    </h2>
                </div>
                <button
                    type="button"
                    onClick={isCreatingGroup ? handleCreateGroup : handleSave}
                    className={`flex shrink-0 items-center rounded-full px-4 py-2 font-bold shadow-md active:scale-95 ${isDarkMode ? 'bg-yellow-500 text-gray-900' : 'bg-yellow-400 text-yellow-900'}`}
                >
                    <Check size={18} className="mr-1" /> {isCreatingGroup ? '그룹 만들기' : '저장'}
                </button>
            </div>

            <div className="overflow-y-auto space-y-4 pb-10">
                {!editingGroup && !isCreatingGroup && !isManagingGroups ? (
                    <>
                        <section className={`rounded-2xl border p-3 shadow-sm ${surfaceClass}`}>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <h3 className="text-sm font-extrabold">실제 달력 배치 미리보기</h3>
                                <span className={`text-[10px] font-semibold ${mutedClass}`}>{localGroups.length} / {MAX_VOLUME_CALENDAR_GROUPS}개 표시</span>
                            </div>
                            <div className={`mb-3 rounded-xl border p-2 ${softClass}`}>
                                <div className="grid grid-cols-4 gap-1.5">
                                    {Array.from({ length: MAX_VOLUME_CALENDAR_GROUPS }, (_, index) => {
                                        const group = localGroups[index];
                                        return (
                                            <div key={`preview-${index}`} className={`min-w-0 rounded-lg px-1 py-2 text-center ${group ? '' : 'opacity-50'}`}>
                                                <p className={`truncate text-[10px] font-bold ${mutedClass}`}>{group?.name || '빈 칸'}</p>
                                                <p className="mt-0.5 truncate text-[10px] font-black">{group ? group.itemKeys.length + '개 항목' : '—'}</p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className={`mb-3 rounded-xl px-3 py-2 text-xs font-medium ${selectedSlot !== null ? (isDarkMode ? 'bg-amber-900/30 text-amber-200' : 'bg-amber-50 text-amber-900') : (isDarkMode ? 'bg-gray-900 text-gray-300' : 'bg-gray-100 text-gray-600')}`}>
                                {selectedSlot !== null
                                    ? `${selectedSlot + 1}번 그룹을 이동할 위치를 선택하세요.`
                                    : '그룹 관리에서 그룹 이름과 포함 항목을 수정할 수 있습니다. 이동 버튼을 누른 뒤 원하는 칸을 선택하거나 카드를 끌어서 위치를 바꿀 수 있어요.'}
                            </div>
                            <div className="grid grid-cols-4 gap-1.5">
                                {Array.from({ length: MAX_VOLUME_CALENDAR_GROUPS }, (_, index) => {
                                    const group = localGroups[index] || null;
                                    const isSelected = selectedSlot === index;
                                    const isDropTarget = dragState?.hoveredIndex === index;
                                    return (
                                        <div
                                            key={`volume-slot-${index}`}
                                            data-volume-slot-index={index}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={`${index + 1}번 칸 ${group?.name || '빈 칸'}`}
                                            onPointerDown={(event) => startSlotDrag(event, index, group)}
                                            onClick={() => handleSlotClick(index)}
                                            onKeyDown={(event) => {
                                                if (event.key === 'Enter' || event.key === ' ') {
                                                    event.preventDefault();
                                                    handleSlotClick(index);
                                                }
                                            }}
                                            style={{ touchAction: group ? 'none' : 'manipulation' }}
                                            className={`relative flex h-full min-h-[116px] select-none flex-col items-center rounded-xl border p-1.5 pt-5 pb-2 text-center transition-all ${
                                                isDropTarget
                                                    ? 'border-blue-500 bg-blue-500/15 ring-2 ring-blue-500'
                                                    : isSelected
                                                        ? 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-400'
                                                        : group
                                                            ? (isDarkMode ? 'border-gray-600 bg-gray-900' : 'border-gray-200 bg-gray-50')
                                                            : (isDarkMode ? 'border-dashed border-gray-700 bg-gray-900/40' : 'border-dashed border-gray-300 bg-gray-50/70')
                                            }`}
                                        >
                                            <span className={`absolute left-1.5 top-1 text-[9px] font-bold ${mutedClass}`}>{index + 1}</span>
                                            {group ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        data-clear-volume-slot="true"
                                                        onPointerDown={(event) => event.stopPropagation()}
                                                        onClick={(event) => { event.stopPropagation(); handleRemoveGroup(group.id); }}
                                                        aria-label={`${group.name} 달력에서 제외`}
                                                        className={`absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full ${isDarkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-200 text-gray-600'}`}
                                                    >
                                                        <X size={10} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onPointerDown={(event) => event.stopPropagation()}
                                                        onClick={(event) => { event.stopPropagation(); setSelectedSlot(null); setEditingGroupId(group.id); setNotice(''); }}
                                                        className="max-w-full"
                                                    >
                                                        <span className="block max-w-full break-keep text-[11px] font-extrabold leading-tight">{group.name}</span>
                                                        <span className={`mt-1 block max-w-full break-keep text-[9px] font-semibold leading-tight ${mutedClass}`}>
                                                            {group.itemKeys.map(getItemName).join(' · ')}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onPointerDown={(event) => event.stopPropagation()}
                                                        onClick={(event) => { event.stopPropagation(); handleMoveButtonClick(index); }}
                                                        aria-label={`${group.name} 이동`}
                                                        className={`mt-auto flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold transition-colors ${
                                                            isSelected
                                                                ? (isDarkMode ? 'bg-amber-400 text-gray-900' : 'bg-amber-500 text-white')
                                                                : (isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-200 text-gray-700')
                                                        }`}
                                                    >
                                                        <Move size={11} /> {
                                                            selectedSlot === null
                                                                ? '이동'
                                                                : isSelected
                                                                    ? '취소'
                                                                    : '여기에 놓기'
                                                        }
                                                    </button>
                                                </>
                                            ) : (
                                                <span className={`text-[10px] font-bold ${mutedClass}`}>빈 칸</span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        <section className={`rounded-2xl border p-3 shadow-sm ${surfaceClass}`}>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <h3 className="text-sm font-extrabold">배치 항목</h3>
                                <div className="flex shrink-0 items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleOpenGroupManager}
                                        className={"flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold " + (isDarkMode ? 'bg-emerald-900/60 text-emerald-200' : 'bg-emerald-100 text-emerald-800')}
                                    >
                                        <Layers size={13} /> 그룹 관리
                                    </button>
                                    <span className={`text-[10px] font-semibold ${mutedClass}`}>{availableItems.length}개 미사용</span>
                                </div>
                            </div>
                            <p className={`mb-3 text-[11px] ${mutedClass}`}>
                                항목을 누르면 선택한 그룹에 추가됩니다. 선택한 칸이 없으면 기존 같은 이름 그룹에 합치거나 새 그룹을 만듭니다.
                            </p>
                            {availableItems.length === 0 ? (
                                <p className={`rounded-lg p-3 text-center text-xs ${softClass}`}>추가할 수 있는 항목이 없습니다.</p>
                            ) : (
                                <div className="grid grid-cols-2 gap-2">
                                    {availableItems.map((item) => (
                                        <button
                                            key={item.key}
                                            type="button"
                                            onPointerDown={(event) => startPaletteDrag(event, item)}
                                            onClick={() => handlePaletteItemClick(item)}
                                            style={{ touchAction: 'manipulation' }}
                                            className={`flex min-w-0 select-none items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${isDarkMode ? 'border-emerald-700/70 bg-emerald-950/30 hover:bg-emerald-900/30' : 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50'}`}
                                        >
                                            <span className="min-w-0 truncate text-xs font-extrabold">{getItemName(String(item.key))}</span>
                                            <Plus size={16} className="shrink-0 text-emerald-600 dark:text-emerald-300" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </section>

                        <button type="button" onClick={handleReset} className={`flex w-full items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold ${surfaceClass}`}>
                            <RotateCcw size={16} /> 기본 그룹으로 초기화
                        </button>
                    </>
                ) : isCreatingGroup ? (
                    <>
                        <div className={"rounded-xl border p-3 " + surfaceClass}>
                            <label className="mb-1 block text-xs font-bold">새 그룹 이름</label>
                            <input
                                value={newGroupName}
                                onChange={(event) => setNewGroupName(event.target.value)}
                                maxLength={20}
                                className={"w-full rounded-lg border px-3 py-2.5 text-sm font-bold outline-none focus:border-yellow-500 " + softClass}
                                placeholder="예: 오전 배송, 신선식품"
                            />
                        </div>

                        <div className={"rounded-xl border p-3 " + surfaceClass}>
                            <h3 className="mb-1 text-sm font-extrabold">그룹에 묶을 항목 선택</h3>
                            <p className={"mb-3 text-[11px] " + mutedClass}>기존 그룹에 들어간 항목도 선택할 수 있습니다. 선택한 항목은 기존 그룹에서 빠지고 새 그룹으로 이동합니다.</p>
                            {groupableItems.length === 0 ? (
                                <p className={"rounded-lg p-3 text-center text-xs " + softClass}>선택할 수 있는 항목이 없습니다.</p>
                            ) : (
                                <div className="grid grid-cols-2 gap-2">
                                    {groupableItems.map((item) => {
                                        const itemKey = String(item.key);
                                        const isChecked = newGroupItemKeys.includes(itemKey);
                                        const currentGroup = localGroups.find((group) => group.itemKeys.includes(itemKey));
                                        return (
                                            <button
                                                key={item.key}
                                                type="button"
                                                aria-pressed={isChecked}
                                                onClick={() => handleToggleNewGroupItem(itemKey)}
                                                className={"flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors " + (
                                                    isChecked
                                                        ? (isDarkMode ? 'border-emerald-500 bg-emerald-900/40' : 'border-emerald-500 bg-emerald-50')
                                                        : (isDarkMode ? 'border-gray-700 bg-gray-900' : 'border-gray-200 bg-gray-50')
                                                )}
                                            >
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-xs font-bold">{getItemName(itemKey)}</span>
                                                    <span className={"mt-0.5 block truncate text-[10px] " + mutedClass}>{currentGroup ? "현재 그룹: " + currentGroup.name : "미사용 항목"}</span>
                                                </span>
                                                <span className={"flex h-5 w-5 shrink-0 items-center justify-center rounded-md border " + (
                                                    isChecked
                                                        ? 'border-emerald-600 bg-emerald-600 text-white'
                                                        : (isDarkMode ? 'border-gray-600' : 'border-gray-300')
                                                )}>
                                                    {isChecked && <Check size={13} />}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            <p className={"mt-3 text-right text-xs font-bold " + mutedClass}>{newGroupItemKeys.length}개 선택됨</p>
                        </div>
                        <p className={"px-1 text-[11px] leading-relaxed " + mutedClass}>
                            그룹을 만들면 선택한 항목만 새 그룹으로 묶입니다. 기존 그룹의 이동·드래그 방식은 그대로 유지됩니다.
                        </p>
                    </>
                ) : isManagingGroups && !editingGroup ? (
                    <>
                        <section className={`rounded-2xl border p-3 shadow-sm ${surfaceClass}`}>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <h3 className="text-sm font-extrabold">묶인 그룹</h3>
                                <span className={`text-[10px] font-semibold ${mutedClass}`}>
                                    {combinedGroups.length}개
                                </span>
                            </div>
                            <p className={`mb-3 text-[11px] ${mutedClass}`}>
                                두 개 이상의 항목을 묶은 그룹만 표시합니다. 그룹을 선택하면 이름과 구성 항목을 관리할 수 있습니다.
                            </p>
                            {combinedGroups.length === 0 ? (
                                <p className={`rounded-lg p-3 text-center text-xs ${softClass}`}>
                                    아직 여러 항목을 묶은 그룹이 없습니다. 아래에서 새 그룹을 만들어주세요.
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    {combinedGroups.map((group) => (
                                        <button
                                            key={group.id}
                                            type="button"
                                            onClick={() => {
                                                setEditingGroupId(group.id);
                                                setMergeTargetId('');
                                                setNewMemberKey('');
                                            }}
                                            className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left ${softClass}`}
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm font-extrabold">{group.name}</span>
                                                <span className={`mt-1 block truncate text-[11px] ${mutedClass}`}>
                                                    {group.itemKeys.map(getItemName).join(' · ')}
                                                </span>
                                            </span>
                                            <span className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white">
                                                관리
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </section>

                        <button
                            type="button"
                            onClick={handleOpenGroupCreator}
                            disabled={groupableItems.length === 0}
                            className={`flex w-full items-center justify-center gap-2 rounded-xl border p-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${surfaceClass}`}
                        >
                            <Plus size={16} /> 새 그룹 만들기 (항목 2개 이상)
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
