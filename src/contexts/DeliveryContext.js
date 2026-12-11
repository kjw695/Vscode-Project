import React, { createContext, useState, useEffect, useContext, useCallback, useMemo, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { isDuplicateEntry } from '../utils/calculator';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from './AuthContext';
import {
    getDeliveryEntriesStorageKey,
    hydrateDeliveryStorageForOwner,
    readJsonStorage,
    removeDeliveryEntriesForOwner,
    writeJsonStorage,
} from '../utils/accountDataStorage';
import { flushPendingIndexedDbWrites, sortEntriesByDateDesc } from '../utils/indexedDbStorage';
import { hydrateDailyInspectionStorage } from '../services/dailyInspectionService';
import { cleanupAccountLegacyData, clearDeviceLegacyData } from '../utils/migration';
import { fetchAllUserEntries } from '../utils/entriesPagination';
import {
    hasUniqueDayOffMarker,
    insertOrResolveDayOffEntry,
    isSameUniqueDayOffDate,
    reconcileLocalDayOffEntry,
} from '../utils/dayOffEntry';
import {
    isStandaloneDayOffEntry,
    normalizeDayOffDate,
} from '../utils/dayOffDetection';
import { buildGuestImportBatch, GUEST_ENTRIES_STORAGE_KEY, GUEST_ENTRIES_IMPORT_BACKUP_KEY } from '../utils/guestLedgerImport';

const DeliveryContext = createContext();

const FIELD_MAPPING = {
    date: { ko: '날짜', en: 'Date' },
    type: { ko: '구분', en: 'Type' },
    timestamp: { ko: '기록시간', en: 'Timestamp' }
};

const isLocalEntryId = (id) => {
    const raw = String(id ?? '');
    if (!raw) return true;
    if (raw.startsWith('s') || raw.startsWith('z') || raw.startsWith('csv-') || raw.startsWith('local-')) {
        return true;
    }
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw);
    return !/^\d+$/.test(raw) && !isUuid;
};

const PENDING_SERVER_DELETE_PREFIX = 'deliveryPendingServerDeletes:v1:user:';

const getPendingServerDeleteStorageKey = (userId) =>
    `${PENDING_SERVER_DELETE_PREFIX}${encodeURIComponent(String(userId || ''))}`;

const persistPendingServerDelete = (userId, entryId) => {
    if (!userId || entryId === null || entryId === undefined) return;
    const key = getPendingServerDeleteStorageKey(userId);
    const current = readJsonStorage(key, []);
    const ids = Array.isArray(current) ? current.map(String) : [];
    const normalizedId = String(entryId);
    if (!ids.includes(normalizedId)) {
        localStorage.setItem(key, JSON.stringify([...ids, normalizedId]));
    }
};

const removePendingServerDelete = (userId, entryId) => {
    if (!userId || entryId === null || entryId === undefined) return;
    const key = getPendingServerDeleteStorageKey(userId);
    const current = readJsonStorage(key, []);
    const ids = (Array.isArray(current) ? current : [])
        .filter((id) => String(id) !== String(entryId));
    if (ids.length > 0) localStorage.setItem(key, JSON.stringify(ids));
    else localStorage.removeItem(key);
};

// ✨ DB 데이터를 변환할 때, 서버에 있는 건 무조건 '전송 완료(isSynced: true)' 취급합니다.
const toClientFormat = (row, userId) => ({
    ownerId: userId,
    id: row.id, 
    date: row.date,
    type: row.type,
    unitPrice: row.unit_price,
    round: row.round,
    memo: row.memo,
    customItems: row.custom_items || [],
    groupId: row.group_id || undefined,
    isEdited: row.is_edited,
    timestamp: row.created_at,
    isSynced: true // DB에서 가져온 건 무조건 전송 성공한 데이터!
});

export function DeliveryProvider({ children }) {
    const [entries, setEntries] = useState([]);
    const [entriesOwnerId, setEntriesOwnerId] = useState(undefined);
    const [isLoading, setIsLoading] = useState(false);
    const [isDataLoaded, setIsDataLoaded] = useState(false);

    const { user, isLoggedIn, isAuthLoading } = useAuth();
    const currentOwnerRef = useRef(null);

    const lastSRef = useRef(0);
    const lastZRef = useRef(0);
    const lastSaveTimeRef = useRef(0);
    const inFlightEntryIdsRef = useRef(new Set());
    const queuedRetryEntriesRef = useRef(new Map());
    // Save, background retry, and deletion share this marker to prevent an
    // in-flight insert from recreating a record after the user deletes it.
    const pendingDeletionIdsRef = useRef(new Set());
    const syncInFlightRef = useRef(false);
    const autoSyncedOwnerRef = useRef(null);

    const isKoreanSystem = navigator.language?.startsWith('ko');

    const updateLastIdRefs = (data) => {
        const sNums = data.filter(e => typeof e.id === 'string' && e.id.startsWith('s')).map(e => parseInt(e.id.split('_')[0].slice(1)) || 0);
        const zNums = data.filter(e => typeof e.id === 'string' && e.id.startsWith('z')).map(e => parseInt(e.id.split('_')[0].slice(1)) || 0);
        lastSRef.current = sNums.length > 0 ? Math.max(...sNums) : 0;
        lastZRef.current = zNums.length > 0 ? Math.max(...zNums) : 0;
    };

    const syncToStorage = useCallback((data, ownerId = currentOwnerRef.current) => {
        // IndexedDB 카드형 저장소에 변경된 항목(Delta)만 반영하며 미지원 환경에서는 localStorage로 폴백합니다.
        writeJsonStorage(getDeliveryEntriesStorageKey(ownerId), sortEntriesByDateDesc(data));
    }, []);

    // A local record can be deleted while its INSERT is still in flight.
    // If the server responds after that deletion, remove the newly-created row.
    // Failed cleanup is kept in a small account-scoped retry queue.
    const deleteServerEntrySafely = useCallback(async (entryId, ownerId) => {
        if (!entryId || !ownerId) return false;
        const { error } = await supabase
            .from('entries')
            .delete()
            .eq('id', entryId)
            .eq('user_id', ownerId);

        if (error) {
            try {
                persistPendingServerDelete(ownerId, entryId);
            } catch (storageError) {
                console.error('[Delivery] 서버 삭제 재시도 정보 저장 실패:', storageError);
            }
            console.error('[Delivery] 전송 중 삭제한 장부의 서버 정리 실패:', error);
            return false;
        }

        try {
            removePendingServerDelete(ownerId, entryId);
        } catch (storageError) {
            console.warn('[Delivery] 완료된 서버 삭제 대기 정보 정리 실패:', storageError);
        }
        return true;
    }, []);

    // ✨ 데이터 로드 (로컬 + DB 혼합)
    useEffect(() => {
        let isMounted = true;
        const loadData = async () => {
            if (isAuthLoading) {
                setEntries([]);
                setEntriesOwnerId(undefined);
                setIsDataLoaded(false);
                setIsLoading(false);
                return;
            }
            // 계정 식별자는 사용자 객체 참조가 아닌 안정적인 ID를 기준으로 유지합니다.
            const ownerId = isLoggedIn && user?.id ? user.id : null;
            currentOwnerRef.current = ownerId;
            setEntriesOwnerId(ownerId);
            setEntries([]);
            setIsDataLoaded(false);
            setIsLoading(true);
            try {
                // 1. 기기에 저장된 데이터(IndexedDB 카드 저장소 + 구형 localStorage 자동 이관분) 먼저 불러오기
                const hydratedEntries = await hydrateDeliveryStorageForOwner(ownerId);
                // 일상점검 저장소도 백그라운드에서 미리 적재해 화면 진입 시 즉시 조회되도록 합니다.
                hydrateDailyInspectionStorage(ownerId).catch(() => {});
                if (!isMounted || currentOwnerRef.current !== ownerId) return;

                if (ownerId && typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('deliverytracker:guest-ledger-updated', {
                        detail: { userId: ownerId }
                    }));
                }

                let localData = Array.isArray(hydratedEntries)
                    ? hydratedEntries.filter(entry => entry.ownerId === ownerId)
                    : [];
                updateLastIdRefs(localData);

                if (ownerId) {
                    // 2. 서버에서 데이터 전체 조회 (1,000건 기본 제한 우회를 위해 페이지네이션 사용)
                    const { data: dbData, error } = await fetchAllUserEntries(supabase, ownerId);

                    if (error && isMounted) {
                        // 네트워크가 끊겨도 현재 계정의 로컬 데이터는 표시합니다.
                        setEntries(localData);
                        syncToStorage(localData, ownerId);
                    }

                    if (!error && isMounted) {
                        let effectiveDbData = dbData || [];
                        let effectiveLocalData = localData;

                        // 회사 근무표 연동일 이후의 기존 개인 휴무는 실제 취소합니다.
                        // DB에 이미 저장된 휴무는 SQL 마이그레이션에서 정리하고,
                        // 기기에만 남은 미전송 휴무는 로그인 후 여기서 제거합니다.
                        try {
                            const { data: syncFrom, error: syncDateError } = await supabase.rpc(
                                'get_my_organization_schedule_sync_from'
                            );

                            if (!syncDateError && normalizeDayOffDate(syncFrom)) {
                                const normalizedSyncFromDate = normalizeDayOffDate(syncFrom);
                                // 개인 휴무는 회사 일정 연동이 시작되는 날짜부터 오늘까지의 과거 기록은 보존합니다.
                                // 연동 시작일과 오늘 중 더 늦은 날짜부터 오늘 및 미래의 개인 휴무만 정리합니다.
                                const now = new Date();
                                const todayDate = [
                                    now.getFullYear(),
                                    String(now.getMonth() + 1).padStart(2, '0'),
                                    String(now.getDate()).padStart(2, '0')
                                ].join('-');
                                const dayOffCleanupFrom = normalizedSyncFromDate > todayDate
                                    ? normalizedSyncFromDate
                                    : todayDate;

                                effectiveLocalData = effectiveLocalData.filter((entry) =>
                                    !(normalizeDayOffDate(entry?.date) >= dayOffCleanupFrom && isStandaloneDayOffEntry(entry))
                                );

                                const staleServerDayOffIds = effectiveDbData
                                    .filter((entry) =>
                                        normalizeDayOffDate(entry?.date) >= dayOffCleanupFrom && isStandaloneDayOffEntry(entry)
                                    )
                                    .map(entry => entry.id);

                                if (staleServerDayOffIds.length > 0) {
                                    const { error: deleteError } = await supabase
                                        .from('entries')
                                        .delete()
                                        .eq('user_id', ownerId)
                                        .in('id', staleServerDayOffIds);

                                    if (deleteError) {
                                        console.error('연동 시작일 이후 기존 휴무 취소 실패:', deleteError);
                                    } else {
                                        const staleIds = new Set(staleServerDayOffIds);
                                        effectiveDbData = effectiveDbData.filter(
                                            entry => !staleIds.has(entry.id)
                                        );
                                    }
                                }
                            }
                        } catch (cleanupError) {
                            // 구버전 DB 등에서 기준일 RPC를 사용할 수 없으면 기존 로딩을 계속합니다.
                            console.warn('기존 휴무 자동 취소 확인 실패:', cleanupError);
                        }

                        const cachedGroupIds = new Map(
                            effectiveLocalData
                                .filter(entry => entry.groupId)
                                .map(entry => [String(entry.id), entry.groupId])
                        );
                        const recoveredGroupIds = [];
                        const parsedDbData = effectiveDbData.map(row => {
                            const parsed = toClientFormat(row, ownerId);
                            const cachedGroupId = cachedGroupIds.get(String(row.id));
                            if (!parsed.groupId && cachedGroupId) {
                                parsed.groupId = cachedGroupId;
                                recoveredGroupIds.push({ id: row.id, groupId: cachedGroupId });
                            }
                            return parsed;
                        });

                        // 기존 기기 캐시에만 남아 있던 묶음 ID도 서버에 보존합니다.
                        if (recoveredGroupIds.length > 0) {
                            await Promise.all(recoveredGroupIds.map(async item => {
                                const { error: groupSaveError } = await supabase
                                    .from('entries')
                                    .update({ group_id: item.groupId })
                                    .eq('id', item.id)
                                    .eq('user_id', ownerId);
                                if (groupSaveError) {
                                    console.warn('기존 할부 묶음 정보 서버 복구 실패:', groupSaveError);
                                }
                            }));
                        }

                        // 3. 서버 데이터와 기기의 '미전송(isSynced: false)' 데이터를 하나로 합치기
                        const unsyncedLocal = effectiveLocalData.filter(e => e.ownerId === ownerId && e.isSynced === false);
                        const merged = [...unsyncedLocal];

                        parsedDbData.forEach(dbItem => {
                            if (!merged.some(m => m.id === dbItem.id)) merged.push(dbItem);
                        });

                        merged.sort((a, b) => new Date(b.date) - new Date(a.date));
                        setEntries(merged);
                        syncToStorage(merged, ownerId);
                    }
                } else {
                    if (isMounted) {
                        setEntries(localData);
                        syncToStorage(localData, null);
                    }
                }
            } catch (e) {
                console.error("데이터 로드 실패:", e);
            } finally {
                if (isMounted) {
                    setIsDataLoaded(true);
                    setIsLoading(false);
                }
            }
        };

        loadData();
        return () => { isMounted = false; };
    }, [isAuthLoading, isLoggedIn, user?.id, syncToStorage]);

    // ✨ 실시간 동기화
    useEffect(() => {
        if (!isLoggedIn || !user) return;

        const channel = supabase
            .channel(`entries-${user.id}`)
            .on('postgres_changes',
                { event: '*', schema: 'public', table: 'entries', filter: `user_id=eq.${user.id}` },
                (payload) => {
                    if (currentOwnerRef.current !== user.id) return;
                    if (payload.eventType === 'INSERT') {
                        setEntries(prev => {
                            if (prev.some(e => e.id === payload.new.id)) return prev;
                            const newEntries = [toClientFormat(payload.new, user.id), ...prev].sort((a, b) => new Date(b.date) - new Date(a.date));
                            syncToStorage(newEntries, user.id);
                            return newEntries;
                        });
                    } else if (payload.eventType === 'UPDATE') {
                        setEntries(prev => {
                            // 아직 서버로 전송되지 않은 로컬 수정본은 실시간 덮어쓰기에서 보호합니다.
                            const newEntries = prev.map(e => (e.id === payload.new.id && e.isSynced !== false)
                                ? toClientFormat(payload.new, user.id)
                                : e);
                            syncToStorage(newEntries, user.id);
                            return newEntries;
                        });
                    } else if (payload.eventType === 'DELETE') {
                        // RLS가 켜진 DELETE payload에서는 기본키만 사용합니다.
                        const deletedId = payload.old?.id;
                        if (deletedId === null || deletedId === undefined) return;
                        setEntries(prev => {
                            const newEntries = prev.filter(e => String(e.id) !== String(deletedId));
                            if (newEntries.length === prev.length) return prev;
                            syncToStorage(newEntries, user.id);
                            return newEntries;
                        });
                    }
                }
            )
            .subscribe();

        return () => { supabase.removeChannel(channel); };
    }, [isLoggedIn, user, syncToStorage]);

   // ✨ 서버로 조용히 데이터를 쏴주는 백그라운드 함수 (ID 충돌 및 동시 수정 해결 버전)
    const sendToSupabase = useCallback(async (entry) => {
        if (!isLoggedIn || !user || entry.ownerId !== user.id || currentOwnerRef.current !== user.id) return;
        const entryKey = String(entry.id);

        // 동일 항목이 이미 전송 중이면 중복 insert를 막기 위해 최신 수정본만 대기열에 기록합니다.
        if (inFlightEntryIdsRef.current.has(entryKey)) {
            queuedRetryEntriesRef.current.set(entryKey, entry);
            return;
        }

        inFlightEntryIdsRef.current.add(entryKey);
        let resolvedServerId = null;

        try {
            const payload = {
                user_id: user.id, date: entry.date, type: entry.type,
                unit_price: Number(entry.unitPrice) || 0, round: Number(entry.round) || 0,
                memo: entry.memo || null, custom_items: entry.customItems || [],
                ...(entry.groupId ? { group_id: entry.groupId } : {}),
                is_edited: entry.isEdited, created_at: entry.timestamp
            };

            // ✨ 핵심: 임시로 만든 문자 ID(s1, z1, csv- 등)인지, 기존 서버 ID인지 구분
            const isLocalId = isLocalEntryId(entry.id);

            let res;
            if (isLocalId && hasUniqueDayOffMarker(entry)) {
                // 휴무는 DB 고유키(계정+날짜)에 맞춰 기존 서버 기록을 먼저 찾고,
                // 이미 있으면 그 ID를 사용해 로컬 중복만 정리합니다.
                res = await insertOrResolveDayOffEntry(supabase, user.id, entry, payload);
            } else if (isLocalId && entry.groupId) {
                // 할부 회차는 (사용자+묶음+날짜) 고유키로 재전송 중복을 방지합니다.
                res = await supabase.from('entries')
                    .upsert(payload, { onConflict: 'user_id,group_id,date' })
                    .select()
                    .single();
            } else if (isLocalId) {
                // 일반 임시 ID는 기존처럼 새 행으로 등록합니다.
                res = await supabase.from('entries').insert(payload).select().single();
            } else {
                // 2. 원래 있던 데이터면 기존 번호 그대로 update(수정) 하기
                res = await supabase.from('entries')
                    .update(payload)
                    .eq('id', entry.id)
                    .eq('user_id', user.id)
                    .select()
                    .single();
            }

            if (res?.error) {
                console.warn('서버 전송 실패. 로컬 미전송 대기열에 유지합니다:', res.error.message || res.error);
            } else if (res?.data) {
                resolvedServerId = res.data.id;

                if (pendingDeletionIdsRef.current.has(entryKey)) {
                    // The user deleted this record while its insert/update was pending.
                    // Never re-add it locally; clean the server row instead.
                    queuedRetryEntriesRef.current.delete(entryKey);
                    await deleteServerEntrySafely(res.data.id, user.id);
                    pendingDeletionIdsRef.current.delete(entryKey);

                    setEntries(prev => {
                        if (currentOwnerRef.current !== user.id) {
                            const accountKey = getDeliveryEntriesStorageKey(user.id);
                            const accountEntries = readJsonStorage(accountKey, []);
                            const next = (Array.isArray(accountEntries) ? accountEntries : [])
                                .filter(item => String(item.id) !== entryKey);
                            syncToStorage(next, user.id);
                            return prev;
                        }
                        const next = prev.filter(item => String(item.id) !== entryKey);
                        syncToStorage(next, user.id);
                        return next;
                    });
                } else {
                    const hasQueuedFollowup = queuedRetryEntriesRef.current.has(entryKey);

                    // 성공하면 진짜 번호로 교체하고, 대기 중인 후속 수정이 없을 때만 미전송 꼬리표를 뗍니다.
                    setEntries(prev => {
                        if (currentOwnerRef.current !== user.id) {
                            const accountKey = getDeliveryEntriesStorageKey(user.id);
                            let accountEntries = [];
                            try {
                                accountEntries = readJsonStorage(accountKey, []);
                            } catch (storageError) {
                                console.warn('[Delivery] 계정별 저장 데이터 확인 실패:', storageError);
                            }
                            const updatedAccountEntries = isLocalId && hasUniqueDayOffMarker(entry)
                                ? reconcileLocalDayOffEntry(accountEntries, entry.id, res.data, user.id)
                                : accountEntries.map(item =>
                                    item.id === entry.id
                                        ? { ...item, id: res.data.id, isSynced: !hasQueuedFollowup }
                                        : item
                                );
                            syncToStorage(updatedAccountEntries, user.id);
                            return prev;
                        }
                        const updated = isLocalId && hasUniqueDayOffMarker(entry)
                            ? reconcileLocalDayOffEntry(prev, entry.id, res.data, user.id)
                            : prev.map(item => item.id === entry.id
                                ? { ...item, id: res.data.id, isSynced: !hasQueuedFollowup }
                                : item
                            );
                        syncToStorage(updated, user.id);
                        return updated;
                    });
                }
            }
        } catch (e) {
            console.warn("오프라인 상태: 서버 전송 대기열에 남겨둡니다.", e);
        } finally {
            inFlightEntryIdsRef.current.delete(entryKey);
            const queuedEntry = queuedRetryEntriesRef.current.get(entryKey);
            if (queuedEntry) {
                queuedRetryEntriesRef.current.delete(entryKey);
                if (pendingDeletionIdsRef.current.has(entryKey)) {
                    // Deletion wins over a queued edit/save.
                    pendingDeletionIdsRef.current.delete(entryKey);
                } else {
                    const nextEntry = resolvedServerId != null
                        ? { ...queuedEntry, id: resolvedServerId }
                        : queuedEntry;
                    sendToSupabase(nextEntry);
                }
            }
        }
    }, [isLoggedIn, user, syncToStorage, deleteServerEntrySafely]);

    // ✨ [오프라인 우선 저장소] saveEntry
// ✨ [오프라인 우선 저장소] saveEntry
    const saveEntry = useCallback(async (entryData) => {
        try {
            const now = Date.now();
            
            // ✨ 휴무 데이터인 경우(연속 선택 저장)는 2초 간격 중복 검사 팝업을 띄우지 않고 통과시킵니다!
            const isDayOff = entryData.memo === '[휴무]' || (entryData.customItems && entryData.customItems.some(i => i.key === 'dayOff'));

            if (!isDayOff && !entryData.id && (now - lastSaveTimeRef.current < 2000)) {
                if (!window.confirm("방금 저장이 완료되었습니다.\n정말로 한 번 더 똑같이 저장하시겠습니까?")) throw new Error("SAVE_CANCELLED"); 
            }

            const currentTimestamp = new Date().toISOString();
            let isEditing = !!entryData.id;
            
            // 1. 서버/로컬 공통 고유 ID (오프라인 충돌 방지를 위해 시간 꼬리표 추가)
            let localId = entryData.id;
            if (!localId) {
                const prefix = entryData.type === 'income' ? 's' : 'z';
                const nextNum = entryData.type === 'income' ? ++lastSRef.current : ++lastZRef.current;
                localId = `${prefix}${nextNum}_${Date.now()}`; 
            }

            // 2. 무조건 기기에 저장할 새 데이터 덩어리 만들기
            const newEntry = { 
                ...entryData, 
                id: localId,
                ownerId: isLoggedIn && user ? user.id : null, 
                timestamp: currentTimestamp, 
                isEdited: isEditing,
                isSynced: false // ✨ 핵심: 서버 확인 전까지 무조건 미전송 상태!
            };

            // 3. 서버 응답 안 기다리고 기기에 즉시 저장! (화면 바로 넘어감)
            const ownerId = isLoggedIn && user ? user.id : null;
            setEntries(prev => {
                const storageKey = getDeliveryEntriesStorageKey(ownerId);
                if (currentOwnerRef.current !== ownerId) {
                    let accountEntries = [];
                    try {
                        const savedAccount = readJsonStorage(storageKey, []);
                        accountEntries = Array.isArray(savedAccount) ? savedAccount : [];
                    } catch (storageError) {
                        console.warn('[Delivery] 계정별 장부 읽기 실패:', storageError);
                    }
                    const savedEntries = isEditing
                        ? accountEntries.map(entry => entry.id === localId ? newEntry : entry)
                        : [newEntry, ...accountEntries];
                    syncToStorage(savedEntries, ownerId);
                    return prev;
                }
                const nextEntries = isEditing
                    ? prev.map(e => e.id === localId ? newEntry : e)
                    : [newEntry, ...prev].sort((a, b) => new Date(b.date) - new Date(a.date));
                syncToStorage(nextEntries, ownerId);
                return nextEntries;
            });
            lastSaveTimeRef.current = Date.now();

            // 4. 비동기로 서버에 조용히 쏴보기
            sendToSupabase(newEntry);

        } catch (error) {
            if (error.message !== "SAVE_CANCELLED") alert(error.message);
            throw error; 
        }
    }, [isLoggedIn, user, sendToSupabase, syncToStorage]);


    // 할부/정기결제처럼 여러 회차를 한 번에 등록하는 전용 저장 함수
    // 로컬에는 한 번에 저장하고, 서버에는 단일 INSERT 요청으로 전송합니다.
    const saveInstallmentEntriesBatch = useCallback(async (entriesData) => {
        if (!Array.isArray(entriesData) || entriesData.length === 0) {
            return { success: false, message: '저장할 일정이 없습니다.' };
        }

        const ownerId = isLoggedIn && user?.id ? user.id : null;
        const baseTime = Date.now();
        const newEntries = entriesData.map((entryData, index) => {
            const prefix = entryData.type === 'income' ? 's' : 'z';
            const nextNum = entryData.type === 'income' ? ++lastSRef.current : ++lastZRef.current;
            return {
                ...entryData,
                id: entryData.id || `${prefix}${nextNum}_${baseTime + index}`,
                ownerId,
                timestamp: new Date(baseTime + index).toISOString(),
                isEdited: !!entryData.id,
                isSynced: false
            };
        });

        // 회차 전체를 기기에 먼저 기록해 네트워크 오류에도 일정이 사라지지 않게 합니다.
        setEntries(prev => {
            let currentEntries = prev;
            if (currentOwnerRef.current !== ownerId) {
                try {
                    const saved = readJsonStorage(getDeliveryEntriesStorageKey(ownerId), []);
                    currentEntries = Array.isArray(saved) ? saved : [];
                } catch (storageError) {
                    console.warn('[Delivery] 일괄 저장 전 로컬 데이터 읽기 실패:', storageError);
                    currentEntries = [];
                }
            }
            const nextEntries = [...newEntries, ...currentEntries]
                .sort((a, b) => new Date(b.date) - new Date(a.date));
            syncToStorage(nextEntries, ownerId);
            return currentOwnerRef.current === ownerId ? nextEntries : prev;
        });
        lastSaveTimeRef.current = Date.now();

        if (!isLoggedIn || !user?.id) {
            return { success: true, synced: false, savedLocally: true, count: newEntries.length };
        }

        try {
            const payload = newEntries.map(entry => ({
                user_id: user.id,
                date: entry.date,
                type: entry.type,
                unit_price: Number(entry.unitPrice) || 0,
                round: Number(entry.round) || 0,
                memo: entry.memo || null,
                custom_items: entry.customItems || [],
                group_id: entry.groupId || null,
                is_edited: entry.isEdited,
                created_at: entry.timestamp
            }));

            const { data, error } = await supabase
                .from('entries')
                .upsert(payload, { onConflict: 'user_id,group_id,date' })
                .select('id, date, group_id');

            if (error) {
                console.warn('할부 일정 서버 일괄 저장 실패. 로컬 대기열을 유지합니다:', error);
                return {
                    success: true,
                    synced: false,
                    savedLocally: true,
                    count: newEntries.length,
                    message: '기기에는 저장했지만 서버 전송은 대기 중입니다.'
                };
            }

            const serverRows = new Map(
                (data || []).map(row => [`${row.group_id}|${row.date}`, row])
            );
            const matchedRows = newEntries.map(entry =>
                serverRows.get(`${entry.groupId || ''}|${entry.date}`)
            );

            if (matchedRows.some(row => !row) || matchedRows.length !== newEntries.length) {
                console.error('할부 일괄 저장 응답의 회차 매칭이 일치하지 않습니다.', data);
                return {
                    success: true,
                    synced: false,
                    savedLocally: true,
                    count: newEntries.length,
                    message: '기기 저장은 완료했지만 서버 응답 확인이 필요합니다.'
                };
            }

            const idMap = new Map(newEntries.map((entry, index) => [entry.id, matchedRows[index].id]));
            setEntries(prev => {
                if (currentOwnerRef.current !== user.id) {
                    const accountKey = getDeliveryEntriesStorageKey(user.id);
                    let accountEntries = [];
                    try {
                        const savedAccount = readJsonStorage(accountKey, []);
                        accountEntries = Array.isArray(savedAccount) ? savedAccount : [];
                    } catch (storageError) {
                        console.warn('[Delivery] 일괄 저장 후 계정 데이터 확인 실패:', storageError);
                    }
                    const updatedAccountEntries = accountEntries.map(entry => idMap.has(entry.id)
                        ? { ...entry, id: idMap.get(entry.id), isSynced: true }
                        : entry
                    );
                    syncToStorage(updatedAccountEntries, user.id);
                    return prev;
                }
                const nextEntries = prev.map(entry => idMap.has(entry.id)
                    ? { ...entry, id: idMap.get(entry.id), isSynced: true }
                    : entry
                );
                syncToStorage(nextEntries, user.id);
                return nextEntries;
            });

            return { success: true, synced: true, savedLocally: true, count: newEntries.length };
        } catch (error) {
            console.warn('할부 일정 서버 일괄 저장 중 통신 오류. 로컬 대기열을 유지합니다:', error);
            return {
                success: true,
                synced: false,
                savedLocally: true,
                count: newEntries.length,
                message: '기기에는 저장했지만 서버 전송은 대기 중입니다.'
            };
        }
    }, [isLoggedIn, user, syncToStorage]);

    // 로그인 계정으로 게스트 장부를 선택 가져오기 합니다.
    // 계정 로컬 저장소에 먼저 기록하고, 서버 전송 실패 시에도 미전송 대기열을 유지합니다.
    const importGuestEntries = useCallback(async (selectedEntryIds) => {
        if (!isLoggedIn || !user?.id) {
            return { success: false, message: '로그인한 계정이 필요합니다.' };
        }
        if (!isDataLoaded || entriesOwnerId !== user.id || currentOwnerRef.current !== user.id) {
            return { success: false, message: '현재 계정의 장부 로딩이 끝난 뒤 다시 시도해주세요.' };
        }

        try {
            const guestEntries = readJsonStorage(GUEST_ENTRIES_STORAGE_KEY, []);
            const accountKey = getDeliveryEntriesStorageKey(user.id);
            const accountEntries = readJsonStorage(accountKey, []);
            const backupEntries = readJsonStorage(GUEST_ENTRIES_IMPORT_BACKUP_KEY, []);
            const safeGuestEntries = Array.isArray(guestEntries) ? guestEntries : [];
            const safeAccountEntries = Array.isArray(accountEntries) ? accountEntries : [];
            const safeBackupEntries = Array.isArray(backupEntries) ? backupEntries : [];
            const alreadyArchivedIds = new Set(
                safeBackupEntries
                    .filter((entry) => entry?.importedAccountId)
                    .map((entry) => String(entry.sourceId))
            );
            const availableGuestEntries = safeGuestEntries.filter((entry) =>
                !alreadyArchivedIds.has(String(entry?.id))
            );

            const batch = buildGuestImportBatch({
                guestEntries: availableGuestEntries,
                accountEntries: safeAccountEntries,
                userId: user.id,
                selectedEntryIds
            });

            if (batch.selectedSourceEntries.length === 0) {
                return { success: false, message: '선택한 게스트 장부를 찾을 수 없습니다. 목록을 새로고침해주세요.' };
            }

            const importedAt = new Date().toISOString();
            const nextAccountEntries = [
                ...safeAccountEntries,
                ...batch.importedEntries
            ].sort((a, b) => new Date(b.date) - new Date(a.date));

            // 가장 중요한 계정별 원본을 먼저 기록합니다. 이 저장이 실패하면 게스트 원본은 건드리지 않습니다.
            writeJsonStorage(accountKey, nextAccountEntries);

            const importedBySourceId = new Map(
                batch.importedEntries.map((entry) => [String(entry.guestSourceId), entry])
            );
            const existingBySourceId = new Map(
                safeAccountEntries
                    .filter((entry) => entry?.guestSourceAccountId === user.id && entry?.guestSourceId != null)
                    .map((entry) => [String(entry.guestSourceId), entry])
            );
            const sourceIds = new Set(batch.selectedSourceEntries.map((entry) => String(entry.id)));
            const archiveRows = batch.selectedSourceEntries.map((source) => ({
                ...source,
                sourceId: String(source.id),
                importedAccountId: user.id,
                importedAt,
                importedEntryId: importedBySourceId.get(String(source.id))?.id ||
                    existingBySourceId.get(String(source.id))?.id || null
            }));

            // 백업 기록이 성공한 뒤에만 게스트 활성 목록에서 선택한 원본을 제외합니다.
            const nextBackupEntries = [
                ...safeBackupEntries.filter((entry) => !sourceIds.has(String(entry?.sourceId))),
                ...archiveRows
            ];
            writeJsonStorage(GUEST_ENTRIES_IMPORT_BACKUP_KEY, nextBackupEntries);

            const remainingGuestEntries = safeGuestEntries.filter((entry) =>
                !sourceIds.has(String(entry?.id))
            );
            writeJsonStorage(GUEST_ENTRIES_STORAGE_KEY, remainingGuestEntries);

            // 홈·데이터 관리 화면의 미합산 장부 배너 숫자를 즉시 다시 계산하도록 알립니다.
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('deliverytracker:guest-ledger-updated', {
                    detail: { userId: user.id }
                }));
            }

            syncToStorage(nextAccountEntries, user.id);
            setEntries(nextAccountEntries);

            // 기존 saveEntry처럼 서버 전송을 시도합니다. 실패한 건은 isSynced:false로 남습니다.
            await Promise.all(batch.importedEntries.map((entry) => sendToSupabase(entry)));

            return {
                success: true,
                importedCount: batch.importedEntries.length,
                skippedCount: batch.skippedCount,
                pendingCount: batch.importedEntries.length
            };
        } catch (error) {
            console.error('[GuestImport] 게스트 장부 가져오기 실패:', error);
            return {
                success: false,
                message: error?.message || '저장 중 오류가 발생했습니다. 게스트 원본은 유지됩니다.'
            };
        }
    }, [isLoggedIn, user, isDataLoaded, entriesOwnerId, syncToStorage, sendToSupabase]);

   // ✨ [동기화 함수] 미전송 데이터를 서버로 올리며, 자동 실행(silent)과 수동 실행을 모두 지원합니다.
    const syncPendingData = useCallback(async ({ silent = false } = {}) => {
        if (!isLoggedIn || !user?.id) return { success: false, message: '로그인이 필요합니다.' };
        if (!isDataLoaded || entriesOwnerId !== user.id || currentOwnerRef.current !== user.id) {
            return { success: false, message: '현재 계정의 장부를 불러온 뒤 다시 시도해주세요.' };
        }
        if (syncInFlightRef.current) {
            return { success: true, skipped: true, successCount: 0, failedCount: 0, message: '' };
        }

        const accountKey = getDeliveryEntriesStorageKey(user.id);
        const pendingDeleteKey = getPendingServerDeleteStorageKey(user.id);
        syncInFlightRef.current = true;
        if (!silent) setIsLoading(true);

        try {
            // Retry server deletions that previously failed after an in-flight save.
            const queuedDeleteValue = readJsonStorage(pendingDeleteKey, []);
            const queuedDeleteIds = Array.isArray(queuedDeleteValue) ? queuedDeleteValue : [];
            const remainingDeleteIds = [];
            for (let index = 0; index < queuedDeleteIds.length; index += 1) {
                const serverId = queuedDeleteIds[index];
                if (currentOwnerRef.current !== user.id) {
                    // Preserve unprocessed IDs if the user switches accounts mid-request.
                    remainingDeleteIds.push(...queuedDeleteIds.slice(index).map(String));
                    break;
                }
                try {
                    const { error } = await supabase
                        .from('entries')
                        .delete()
                        .eq('id', serverId)
                        .eq('user_id', user.id);
                    if (error) remainingDeleteIds.push(String(serverId));
                } catch (deleteError) {
                    remainingDeleteIds.push(String(serverId));
                    console.warn('[Delivery] 서버 삭제 재시도 중 오류:', deleteError);
                }
            }
            if (remainingDeleteIds.length > 0) {
                localStorage.setItem(pendingDeleteKey, JSON.stringify([...new Set(remainingDeleteIds)]));
            } else {
                localStorage.removeItem(pendingDeleteKey);
            }

            // Read the account queue after deletion retries so the snapshot is current.
            let currentEntriesValue = readJsonStorage(accountKey, []);
            let currentEntries = Array.isArray(currentEntriesValue) ? currentEntriesValue : [];
            const pendingEntries = currentEntries.filter(
                entry => entry.isSynced === false &&
                    entry.ownerId === user.id &&
                    !inFlightEntryIdsRef.current.has(String(entry.id))
            );

            let successCount = 0;
            let failedCount = 0;

            for (const snapshotEntry of pendingEntries) {
                if (currentOwnerRef.current !== user.id) break;
                const entryKey = String(snapshotEntry.id);

                // Another save may have started after the initial queue was read.
                if (inFlightEntryIdsRef.current.has(entryKey)) continue;

                const latestBeforeSend = readJsonStorage(accountKey, []);
                const latestEntry = (Array.isArray(latestBeforeSend) ? latestBeforeSend : [])
                    .find(item => String(item.id) === entryKey);

                // The record was deleted before this retry acquired its lock.
                if (!latestEntry) {
                    pendingDeletionIdsRef.current.delete(entryKey);
                    queuedRetryEntriesRef.current.delete(entryKey);
                    continue;
                }

                // Use the same lock as the direct save path. Edits made during
                // this request are queued by sendToSupabase instead of INSERTing twice.
                inFlightEntryIdsRef.current.add(entryKey);
                let resolvedServerId = null;

                try {
                    const payload = {
                        user_id: user.id, date: latestEntry.date, type: latestEntry.type,
                        unit_price: Number(latestEntry.unitPrice) || 0, round: Number(latestEntry.round) || 0,
                        memo: latestEntry.memo || null, custom_items: latestEntry.customItems || [],
                        ...(latestEntry.groupId ? { group_id: latestEntry.groupId } : {}),
                        is_edited: latestEntry.isEdited, created_at: latestEntry.timestamp
                    };

                    const isLocalId = isLocalEntryId(latestEntry.id);
                    let res;
                    if (isLocalId && hasUniqueDayOffMarker(latestEntry)) {
                        res = await insertOrResolveDayOffEntry(supabase, user.id, latestEntry, payload);
                    } else if (isLocalId && latestEntry.groupId) {
                        res = await supabase.from('entries')
                            .upsert(payload, { onConflict: 'user_id,group_id,date' })
                            .select()
                            .single();
                    } else if (isLocalId) {
                        res = await supabase.from('entries').insert(payload).select().single();
                    } else {
                        res = await supabase.from('entries')
                            .update(payload)
                            .eq('id', latestEntry.id)
                            .eq('user_id', user.id)
                            .select()
                            .single();
                    }

                    if (!res?.error && res?.data) {
                        successCount++;
                        resolvedServerId = res.data.id;

                        // Re-read localStorage after the request. Never persist the old
                        // snapshot over an edit or deletion that happened while awaiting.
                        const latestAfterSendValue = readJsonStorage(accountKey, []);
                        const latestAfterSend = Array.isArray(latestAfterSendValue) ? latestAfterSendValue : [];
                        const recordStillExists = latestAfterSend.some(item => String(item.id) === entryKey);
                        const wasDeleted = pendingDeletionIdsRef.current.has(entryKey) || !recordStillExists;

                        if (wasDeleted) {
                            queuedRetryEntriesRef.current.delete(entryKey);
                            await deleteServerEntrySafely(res.data.id, user.id);
                            pendingDeletionIdsRef.current.delete(entryKey);
                            currentEntries = latestAfterSend.filter(item => String(item.id) !== entryKey);
                        } else {
                            const hasQueuedFollowup = queuedRetryEntriesRef.current.has(entryKey);
                            if (isLocalId && hasUniqueDayOffMarker(latestEntry)) {
                                currentEntries = reconcileLocalDayOffEntry(
                                    latestAfterSend,
                                    entryKey,
                                    res.data,
                                    user.id
                                );
                                if (hasQueuedFollowup) {
                                    currentEntries = currentEntries.map(item =>
                                        String(item.id) === String(res.data.id)
                                            ? { ...item, isSynced: false }
                                            : item
                                    );
                                }
                            } else {
                                currentEntries = latestAfterSend.map(item => String(item.id) === entryKey
                                    ? { ...item, id: res.data.id, isSynced: !hasQueuedFollowup }
                                    : item
                                );
                            }
                        }

                        syncToStorage(currentEntries, user.id);
                        if (currentOwnerRef.current === user.id) setEntries([...currentEntries]);
                    } else {
                        failedCount++;
                        console.error('[Delivery] 개별 동기화 실패:', res?.error);
                    }
                } catch (entryError) {
                    failedCount++;
                    console.error('[Delivery] 개별 장부 전송 중 오류:', entryError);
                } finally {
                    inFlightEntryIdsRef.current.delete(entryKey);
                    const queuedEntry = queuedRetryEntriesRef.current.get(entryKey);
                    if (queuedEntry) {
                        queuedRetryEntriesRef.current.delete(entryKey);
                        if (pendingDeletionIdsRef.current.has(entryKey)) {
                            pendingDeletionIdsRef.current.delete(entryKey);
                        } else {
                            const nextEntry = resolvedServerId != null
                                ? { ...queuedEntry, id: resolvedServerId }
                                : queuedEntry;
                            sendToSupabase(nextEntry);
                        }
                    }
                }
            }

            // The queue may have changed while individual requests were pending.
            const latestFinalValue = readJsonStorage(accountKey, []);
            currentEntries = Array.isArray(latestFinalValue) ? latestFinalValue : [];
            if (currentOwnerRef.current === user.id) setEntries(currentEntries);
            await flushPendingIndexedDbWrites();

            return {
                success: failedCount === 0,
                successCount,
                failedCount,
                message: failedCount === 0
                    ? `✅ ${successCount}건 서버 전송 완료!`
                    : `⚠️ ${successCount}건 성공, ${failedCount}건은 미전송 상태로 보관했습니다.`
            };
        } catch (error) {
            console.error('[Delivery] 미전송 데이터 동기화 실패:', error);
            const latestValue = readJsonStorage(accountKey, []);
            const latestEntries = Array.isArray(latestValue) ? latestValue : [];
            if (currentOwnerRef.current === user.id) setEntries(latestEntries);
            return {
                success: false,
                successCount: 0,
                failedCount: 0,
                message: '❌ 동기화에 실패했습니다. 네트워크를 확인한 뒤 다시 시도해주세요.'
            };
        } finally {
            syncInFlightRef.current = false;
            if (!silent) setIsLoading(false);
        }
    }, [isLoggedIn, user, isDataLoaded, entriesOwnerId, syncToStorage, deleteServerEntrySafely, sendToSupabase]);
    const importStrictly = useCallback(async (incomingData) => {
        setIsLoading(true);
        try {
            if (isLoggedIn && user) {
                let skippedCount = 0;

                const validRows = [];
                const knownRows = [...entries];

                incomingData.forEach((row) => {
                    const isDup = knownRows.some((entry) =>
                        isDuplicateEntry(entry, row) || isSameUniqueDayOffDate(entry, row)
                    );
                    if (isDup) {
                        skippedCount++;
                        return;
                    }

                    validRows.push(row);
                    // 같은 CSV 안에서 중복된 기록도 두 번 저장되지 않게 현재 비교 목록에 추가합니다.
                    knownRows.push(row);
                });

                if (validRows.length === 0) return { added: 0, skipped: skippedCount };

                const batch = validRows.map(row => ({
                    user_id: user.id, date: row.date, type: row.type,
                    unit_price: Number(row.unitPrice) || 0, round: Number(row.round) || 0,
                    memo: row.memo || null, custom_items: row.customItems || [],
                    is_edited: row.isEdited || false, created_at: row.timestamp || new Date().toISOString()
                }));

                const { error } = await supabase.from('entries').insert(batch);
                if (error) throw new Error(error.message);

                const { data: refreshed } = await fetchAllUserEntries(supabase, user.id);
                if (refreshed) {
                    const ownedEntries = refreshed.map(row => toClientFormat(row, user.id));
                    syncToStorage(ownedEntries, user.id);
                    if (currentOwnerRef.current === user.id) setEntries(ownedEntries);
                }

                return { added: validRows.length, skipped: skippedCount };
            } else {
                return new Promise((resolve) => {
                    setEntries(prev => {
                        let currentEntries = currentOwnerRef.current === null
                            ? [...prev]
                            : readJsonStorage(getDeliveryEntriesStorageKey(null), []);
                        let addedCount = 0; let skippedCount = 0;
                        const incomeGroup = incomingData.filter(d => d.type === 'income');
                        const expenseGroup = incomingData.filter(d => d.type === 'expense');

                        const processGroup = (group, prefix, ref) => {
                            group.forEach(row => {
                                if (currentEntries.some(e => isDuplicateEntry(e, row))) { skippedCount++; return; }
                                currentEntries.push({ ...row, id: `${prefix}${++ref.current}_${Date.now()}`, ownerId: null, timestamp: row.timestamp || new Date().toISOString(), isSynced: false });
                                addedCount++;
                            });
                        };
                        processGroup(incomeGroup, 's', lastSRef); processGroup(expenseGroup, 'z', lastZRef);
                        syncToStorage(currentEntries, null);
                        resolve({ added: addedCount, skipped: skippedCount });
                        return currentOwnerRef.current === null ? currentEntries : prev;
                    });
                });
            }
        } finally { setIsLoading(false); }
    }, [isLoggedIn, user, entries, syncToStorage]);


    const deleteInstallmentEntries = useCallback(async (ids) => {
        const uniqueIds = [...new Set((ids || []).filter(Boolean))];
        if (uniqueIds.length === 0) return { success: true, deletedCount: 0 };

        const serverIds = uniqueIds.filter(id => !isLocalEntryId(id));

        try {
            if (isLoggedIn && user && serverIds.length > 0) {
                const { data, error } = await supabase
                    .from('entries')
                    .delete()
                    .eq('user_id', user.id)
                    .in('id', serverIds)
                    .select('id');

                if (error) throw error;
                const deletedIds = new Set((data || []).map(row => String(row.id)));
                const missingIds = serverIds.filter(id => !deletedIds.has(String(id)));
                if (missingIds.length > 0) {
                    throw new Error(`${missingIds.length}건의 서버 삭제 여부를 확인하지 못했습니다. 목록은 유지했습니다.`);
                }
            }

            setEntries(prev => {
                const filtered = prev.filter(entry => !uniqueIds.some(id => String(id) === String(entry.id)));
                const ownerId = isLoggedIn && user ? user.id : null;
                if (currentOwnerRef.current === ownerId) {
                    syncToStorage(filtered, ownerId);
                    return filtered;
                }
                const accountKey = getDeliveryEntriesStorageKey(ownerId);
                try {
                    const saved = readJsonStorage(accountKey, []);
                    const safeSaved = Array.isArray(saved) ? saved : [];
                    syncToStorage(safeSaved.filter(entry => !uniqueIds.some(id => String(id) === String(entry.id))), ownerId);
                } catch (storageError) {
                    console.warn('[Delivery] 일괄 삭제 후 로컬 저장 실패:', storageError);
                }
                return prev;
            });

            return { success: true, deletedCount: uniqueIds.length };
        } catch (error) {
            console.error('할부 일정 일괄 삭제 실패:', error);
            return { success: false, deletedCount: 0, message: error?.message || '삭제에 실패했습니다.' };
        }
    }, [isLoggedIn, user, syncToStorage]);

    const deleteEntry = useCallback(async (id, { silent = false } = {}) => {
        if (!silent) setIsLoading(true);
        const entryKey = String(id);
        const wasInFlight = inFlightEntryIdsRef.current.has(entryKey);
        if (wasInFlight) {
            pendingDeletionIdsRef.current.add(entryKey);
            // A user deletion must supersede any queued edit for the same record.
            queuedRetryEntriesRef.current.delete(entryKey);
        }
        try {
            if (isLoggedIn && user) {
                if (!isLocalEntryId(id)) {
                    const { error } = await supabase
                        .from('entries')
                        .delete()
                        .eq('id', id)
                        .eq('user_id', user.id);
                    if (error) throw error;
                    removePendingServerDelete(user.id, id);
                    if (wasInFlight) pendingDeletionIdsRef.current.delete(entryKey);
                }
                setEntries(prev => {
                    if (currentOwnerRef.current !== user.id) {
                        const accountKey = getDeliveryEntriesStorageKey(user.id);
                        const accountEntries = readJsonStorage(accountKey, []);
                        const filtered = (Array.isArray(accountEntries) ? accountEntries : [])
                            .filter(e => String(e.id) !== entryKey);
                        syncToStorage(filtered, user.id);
                        return prev;
                    }
                    const filtered = prev.filter(e => String(e.id) !== entryKey);
                    syncToStorage(filtered, user.id);
                    return filtered;
                });
                return { success: true };
            } else {
                setEntries(prev => {
                    if (currentOwnerRef.current !== null) return prev;
                    const filtered = prev.filter(e => e.id !== id);
                    syncToStorage(filtered, null);
                    return filtered;
                });
                return { success: true };
            }
        } catch (err) {
            console.error('[Delivery] 삭제 실패:', err);
            if (!silent) {
                alert('삭제에 실패했습니다. 네트워크 연결을 확인한 뒤 다시 시도해주세요.');
            }
            return { success: false, error: err };
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, [isLoggedIn, user, syncToStorage]);

    const clearAllEntries = useCallback(async () => {
        if (window.confirm("새로 만드시겠습니까?")) {
            setIsLoading(true);
            try {
                if (isLoggedIn && user) {
                    await supabase.from('entries').delete().eq('user_id', user.id);
                    removeDeliveryEntriesForOwner(user.id);
                    if (currentOwnerRef.current === user.id) setEntries([]);
                } else {
                    lastSRef.current = 0; lastZRef.current = 0; removeDeliveryEntriesForOwner(null);
                    if (currentOwnerRef.current === null) setEntries([]);
                }
                await flushPendingIndexedDbWrites();
            } catch (err) { alert(err.message); } finally { setIsLoading(false); }
        }
    }, [isLoggedIn, user]);

    // 장부뿐 아니라 로그인 계정의 개인 기록 전체를 서버와 기기에서 삭제합니다.
    // 게스트는 해당 기기에 저장된 게스트 기록만 삭제합니다.
    const deletePersonalData = useCallback(async () => {
        setIsLoading(true);
        try {
            if (isLoggedIn && user?.id) {
                const { error } = await supabase.rpc('delete_my_personal_data');
                if (error) throw error;
            }

            const ownerId = isLoggedIn && user?.id ? user.id : null;
            removeDeliveryEntriesForOwner(ownerId);

            if (ownerId) {
                try {
                    cleanupAccountLegacyData(ownerId);
                } catch (cleanupError) {
                    // The server-side deletion has already succeeded; keep any
                    // remaining local backup rows rather than reporting a false delete failure.
                    console.error('[DeliveryContext] 계정별 미분류 백업 정리 실패:', cleanupError);
                }
            } else {
                // Guest deletion must not remove backup markers owned by a
                // previously signed-in account on this device.
                removeDeliveryEntriesForOwner(null);
                clearDeviceLegacyData();
            }

            await flushPendingIndexedDbWrites();
            lastSRef.current = 0;
            lastZRef.current = 0;
            setEntries([]);
            return { success: true };
        } catch (error) {
            console.error('[DeliveryContext] 본인 기록 삭제 실패:', error);
            throw error;
        } finally {
            setIsLoading(false);
        }
    }, [isLoggedIn, user]);

    // ✨ 화면(App.js)에 미전송 건수와 동기화 함수를 전달!
    const activeOwnerId = isLoggedIn && user?.id ? user.id : null;
    const isCurrentOwnerLoaded = !isAuthLoading && entriesOwnerId === activeOwnerId;
    const visibleEntries = useMemo(() => isCurrentOwnerLoaded ? entries : [], [isCurrentOwnerLoaded, entries]);
    const visibleIsDataLoaded = isCurrentOwnerLoaded && isDataLoaded;
    const pendingSyncCount = visibleEntries.filter(e => e.isSynced === false && e.ownerId === activeOwnerId).length;

    // 로그인 직후·네트워크 복구·앱 포그라운드 복귀 시 미전송 데이터를 자동으로 백그라운드 동기화합니다.
    useEffect(() => {
        if (!isLoggedIn || !user?.id || !visibleIsDataLoaded) {
            if (!isLoggedIn || !user?.id) autoSyncedOwnerRef.current = null;
            return undefined;
        }

        if (autoSyncedOwnerRef.current !== user.id) {
            autoSyncedOwnerRef.current = user.id;
            // Also retries server-side deletes left behind by an earlier in-flight save.
            syncPendingData({ silent: true });
        }

        const runBackgroundSync = () => {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
            syncPendingData({ silent: true });
        };

        const handleVisibilityChange = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
                runBackgroundSync();
            }
        };

        window.addEventListener('online', runBackgroundSync);
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        let appStateHandle = null;
        let disposed = false;
        if (typeof CapacitorApp?.addListener === 'function') {
            Promise.resolve(
                CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) runBackgroundSync();
                })
            )
                .then((handle) => {
                    if (disposed) handle?.remove?.();
                    else appStateHandle = handle;
                })
                .catch(() => {});
        }

        return () => {
            disposed = true;
            window.removeEventListener('online', runBackgroundSync);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
            appStateHandle?.remove?.();
        };
    }, [isLoggedIn, user?.id, visibleIsDataLoaded, pendingSyncCount, syncPendingData]);

    const getExportData = useCallback(() => {
        const lang = isKoreanSystem ? 'ko' : 'en';
        return visibleEntries.map(({ id, isSynced, ...rest }) => {
            const exportedRow = {};
            exportedRow[FIELD_MAPPING.date?.[lang] || 'Date'] = rest.date;
            exportedRow[FIELD_MAPPING.type?.[lang] || 'Type'] = rest.type === 'income' ? (lang === 'ko' ? '수익' : 'income') : (lang === 'ko' ? '지출' : 'expense');
            return exportedRow;
        });
    }, [isKoreanSystem, visibleEntries]);

    const memoizedValue = useMemo(() => ({
        entries: visibleEntries, saveEntry, saveInstallmentEntriesBatch, deleteEntry, deleteInstallmentEntries, clearAllEntries, deletePersonalData, importStrictly, importGuestEntries, getExportData,
        isLoading: isLoading || !isCurrentOwnerLoaded, isDataLoaded: visibleIsDataLoaded,
        syncPendingData, pendingSyncCount // ✨ 미전송 처리용 신규 무기 장착
    }), [visibleEntries, saveEntry, saveInstallmentEntriesBatch, deleteEntry, deleteInstallmentEntries, clearAllEntries, deletePersonalData, importStrictly, importGuestEntries, getExportData, isLoading, isCurrentOwnerLoaded, visibleIsDataLoaded, syncPendingData, pendingSyncCount]); 

    return (
        <DeliveryContext.Provider value={memoizedValue}>
            {children}
        </DeliveryContext.Provider>
    );
}

export function useDelivery() { return useContext(DeliveryContext); }