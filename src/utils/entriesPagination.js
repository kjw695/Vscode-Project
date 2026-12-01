// Supabase PostgREST 기본 1,000행 제한으로 오래된 장부가 누락되지 않도록 전체 페이지를 조회합니다.
export const SUPABASE_ENTRIES_PAGE_SIZE = 1000;

export async function fetchAllUserEntries(
    client,
    userId,
    { pageSize = SUPABASE_ENTRIES_PAGE_SIZE } = {}
) {
    if (!client || !userId) {
        return { data: [], error: null };
    }

    const createBaseQuery = () => client
        .from('entries')
        .select('*')
        .eq('user_id', userId);

    let firstQuery = createBaseQuery();

    // 테스트 환경 등에서 .eq()가 바로 Promise를 반환하는 경우 그대로 처리합니다.
    if (typeof firstQuery?.order !== 'function' && typeof firstQuery?.range !== 'function') {
        return await firstQuery;
    }

    if (typeof firstQuery.order === 'function') {
        firstQuery = firstQuery.order('date', { ascending: false });
    }

    // 테스트 환경 등에서 .order()가 바로 Promise를 반환하는 경우 그대로 처리합니다.
    if (typeof firstQuery?.range !== 'function') {
        return await firstQuery;
    }

    // 페이지 경계에서 같은 날짜의 행이 밀리거나 중복되지 않도록 id 보조 정렬을 함께 적용합니다.
    if (typeof firstQuery.order === 'function') {
        firstQuery = firstQuery.order('id', { ascending: false });
    }

    const allRows = [];
    const seenIds = new Set();

    const appendRows = (rows) => {
        (Array.isArray(rows) ? rows : []).forEach((row) => {
            const key = row?.id != null ? String(row.id) : null;
            if (key !== null) {
                if (seenIds.has(key)) return;
                seenIds.add(key);
            }
            allRows.push(row);
        });
    };

    const firstResult = await firstQuery.range(0, pageSize - 1);
    if (firstResult?.error) {
        return { data: null, error: firstResult.error };
    }

    const firstBatch = Array.isArray(firstResult?.data) ? firstResult.data : [];
    appendRows(firstBatch);
    if (firstBatch.length < pageSize) {
        return { data: allRows, error: null };
    }

    let offset = pageSize;
    while (true) {
        let nextQuery = createBaseQuery();
        if (typeof nextQuery?.order === 'function') {
            nextQuery = nextQuery.order('date', { ascending: false });
            if (typeof nextQuery?.order === 'function') {
                nextQuery = nextQuery.order('id', { ascending: false });
            }
        }
        const nextResult = await nextQuery.range(offset, offset + pageSize - 1);
        if (nextResult?.error) {
            return { data: null, error: nextResult.error };
        }
        const batch = Array.isArray(nextResult?.data) ? nextResult.data : [];
        appendRows(batch);
        if (batch.length < pageSize) break;
        offset += pageSize;
    }

    return { data: allRows, error: null };
}
