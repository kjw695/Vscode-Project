// src/admin/utils/weeklyScheduleImport.js
// 주간 근무표 다운로드 양식(.xlsx / .csv)을 역분석하여
// 사업자등록번호, 지역, 캠프(팀), 노선, 고정/백업 직원 및 주간 근무표를 자동 추출·병합하는 유틸리티입니다.

import Papa from 'papaparse';

export const IMPORT_REQUIRED_HEADERS = ['업무일', '캠프명', '아이디', '업무상태'];

const HEADER_ALIASES = {
    date: ['업무일', '근무일', '일자', '날짜'],
    businessNumber: ['사업자등록번호', '사업자번호'],
    campName: ['캠프명', '캠프', '팀명'],
    wave: ['웨이브', 'wave', '근무조'],
    loginId: ['아이디', '로그인아이디', '업로드아이디', '기사아이디', 'id'],
    status: ['업무상태', '근무상태', '출결상태', '상태'],
    rotation: ['회전', '회전수'],
    routes: ['업무라우트', '라우트', '노선', '담당노선']
};

const WORKING_STATUS_KEYWORDS = ['출근', '근무', '정상', '배차', 'work', 'working'];
const OFF_STATUS_KEYWORDS = ['휴무', '비번', '휴가', '연차', '결근', 'off', 'holiday'];

/**
 * XML 엔티티 문자열을 일반 텍스트로 복원합니다.
 */
function decodeXmlEntities(rawText) {
    return String(rawText ?? '')
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/**
 * 쉼표로 구분된 문자열(회전, 라우트 등)을 공백 제거 및 중복 제거된 배열로 변환합니다.
 */
export function splitCommaTokens(rawValue) {
    const seen = new Set();
    const result = [];
    String(rawValue ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((token) => {
            if (!seen.has(token)) {
                seen.add(token);
                result.push(token);
            }
        });
    return result;
}

/**
 * 엑셀 일련번호(1900 날짜 체계) 또는 다양한 날짜 문자열을 'YYYY-MM-DD' 형식으로 정규화합니다.
 */
export function normalizeImportDate(rawDate) {
    const trimmed = String(rawDate ?? '').trim();
    if (!trimmed) return '';

    // 1) YYYY-MM-DD, YYYY.M.D, YYYY/M/D 형식
    const isoMatch = trimmed.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if (isoMatch) {
        const year = Number(isoMatch[1]);
        const month = Number(isoMatch[2]);
        const day = Number(isoMatch[3]);
        if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }

    // 2) YYYYMMDD 8자리 숫자 형식
    if (/^\d{8}$/.test(trimmed)) {
        const year = Number(trimmed.slice(0, 4));
        const month = Number(trimmed.slice(4, 6));
        const day = Number(trimmed.slice(6, 8));
        if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
        }
    }

    // 3) 엑셀 날짜 시리얼 번호 (예: 45620.0 -> 2024-11-24)
    if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
        const serial = Math.floor(Number(trimmed));
        if (serial >= 30000 && serial <= 80000) {
            const utcMillis = Date.UTC(1899, 11, 30) + serial * 86400000;
            const dateObj = new Date(utcMillis);
            const y = dateObj.getUTCFullYear();
            const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
            const d = String(dateObj.getUTCDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
    }

    return '';
}

/**
 * 사업자등록번호 셀(지수 표기 8.011400958E9, 소수점 .0, 하이픈 포함 문자열 등)을 10자리 숫자로 정규화합니다.
 */
export function normalizeBusinessRegistrationNumber(rawValue) {
    const trimmed = String(rawValue ?? '').trim();
    if (!trimmed) return '';

    let candidate = trimmed;
    if (/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isFinite(num) && num > 0) {
            candidate = String(Math.round(num));
        }
    } else if (/^\d+\.0+$/.test(trimmed)) {
        candidate = trimmed.replace(/\.0+$/, '');
    }

    const digits = candidate.replace(/[^0-9]/g, '');
    return digits.length === 10 ? digits : '';
}

/**
 * 웨이브 값을 분석하여 표준 WAVE 코드와 주간/야간 근무조 정보를 반환합니다.
 */
export function normalizeWaveInfo(rawWave) {
    const normalized = String(rawWave ?? '').trim().toUpperCase();
    if (normalized === 'WAVE1' || normalized === '야간' || normalized === 'NIGHT' || normalized === '1') {
        return { wave: 'WAVE1', shift: 'night', shiftLabel: '야간' };
    }
    return { wave: 'WAVE2', shift: 'day', shiftLabel: '주간' };
}

/**
 * 캠프명에서 숫자 접미사를 제거하여 기본 지역명을 추론합니다. (예: '천안1' -> '천안', '청주1' -> '청주')
 */
export function inferRegionFromCampName(campName) {
    const cleaned = String(campName ?? '').trim();
    if (!cleaned) return '기본 지역';
    const stripped = cleaned.replace(/[\s_-]*\d+$/, '').trim();
    return stripped || cleaned;
}

/**
 * 주간 출근 일수를 바탕으로 표준 근무 패턴 문자열('주 N일')을 반환합니다.
 */
function inferWeeklyPatternLabel(workingDaysCount, totalObservedDays) {
    if (workingDaysCount <= 0) return '주 5일';
    const scaled = totalObservedDays >= 7
        ? workingDaysCount
        : Math.round((workingDaysCount / Math.max(1, totalObservedDays)) * 7);
    const clamped = Math.max(1, Math.min(6, scaled || 5));
    return `주 ${clamped}일`;
}

/**
 * 날짜 문자열('YYYY-MM-DD')이 속한 주의 일요일('YYYY-MM-DD')과 7일 배열을 계산합니다.
 */
function getWeekRangeFromDateKey(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    const target = new Date(year, month - 1, day);
    const sunday = new Date(target.getFullYear(), target.getMonth(), target.getDate() - target.getDay());
    const dates = [];
    for (let idx = 0; idx < 7; idx += 1) {
        const next = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + idx);
        const y = next.getFullYear();
        const m = String(next.getMonth() + 1).padStart(2, '0');
        const d = String(next.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${d}`);
    }
    return {
        weekStart: dates[0],
        weekEnd: dates[6],
        weekDates: dates
    };
}

/**
 * Deflate-raw 압축 바이트를 브라우저(DecompressionStream) 또는 Node/테스트(zlib) 환경에서 해제합니다.
 */
async function inflateRawBytes(compressedBytes) {
    // Node / Jest 테스트 환경에서는 동기식 zlib.inflateRawSync를 우선 지원합니다.
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
        try {
            // 웹 번들러의 정적 번들 경고를 피하기 위해 동적으로 참조합니다.
            const nodeRequire = typeof module !== 'undefined' && module.require ? module.require : null;
            if (nodeRequire) {
                const zlib = nodeRequire('zlib');
                return new Uint8Array(zlib.inflateRawSync(Buffer.from(compressedBytes)));
            }
        } catch (error) {
            // 브라우저의 DecompressionStream 폴백으로 계속 진행합니다.
        }
    }

    if (typeof DecompressionStream !== 'undefined') {
        const stream = new DecompressionStream('deflate-raw');
        const writer = stream.writable.getWriter();
        writer.write(compressedBytes);
        writer.close();

        const reader = stream.readable.getReader();
        const chunks = [];
        let totalLength = 0;
        // 스트림 청크를 끝까지 수집합니다.
        // eslint-disable-next-line no-constant-condition
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            chunks.push(value);
            totalLength += value.byteLength;
        }
        const merged = new Uint8Array(totalLength);
        let offset = 0;
        chunks.forEach((chunk) => {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
        });
        return merged;
    }

    throw new Error('이 브라우저에서는 압축된 엑셀(.xlsx) 해제를 지원하지 않습니다. CSV 형식으로 다시 시도해주세요.');
}

function readUint16LE(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes, offset) {
    return (
        bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)
    ) >>> 0;
}

/**
 * 브라우저 및 Jest/Node 환경 모두에서 안전하게 TextDecoder 인스턴스를 생성합니다.
 */
function createSafeTextDecoder(encoding = 'utf-8', options = undefined) {
    if (typeof TextDecoder !== 'undefined') {
        return new TextDecoder(encoding, options);
    }
    const nodeRequire = typeof module !== 'undefined' && module.require ? module.require : null;
    if (nodeRequire) {
        const { TextDecoder: NodeTextDecoder } = nodeRequire('util');
        return new NodeTextDecoder(encoding, options);
    }
    throw new Error('문자열 디코더(TextDecoder)를 사용할 수 없습니다.');
}

/**
 * .xlsx ZIP 아카이브의 중앙 디렉터리를 읽어 내부 XML 엔트리 문자열 맵을 추출합니다.
 */
async function extractXlsxXmlEntries(bytes) {
    if (bytes.length < 22 || readUint32LE(bytes, 0) !== 0x04034b50) {
        throw new Error('올바른 엑셀(.xlsx) 파일 형식이 아닙니다.');
    }

    let eocdOffset = -1;
    const minSearchOffset = Math.max(0, bytes.length - 65558);
    for (let idx = bytes.length - 22; idx >= minSearchOffset; idx -= 1) {
        if (readUint32LE(bytes, idx) === 0x06054b50) {
            eocdOffset = idx;
            break;
        }
    }
    if (eocdOffset < 0) {
        throw new Error('엑셀(.xlsx) 압축 디렉터리를 읽을 수 없습니다.');
    }

    const entryCount = readUint16LE(bytes, eocdOffset + 10);
    let cdOffset = readUint32LE(bytes, eocdOffset + 16);
    const utf8Decoder = createSafeTextDecoder('utf-8');
    const xmlMap = new Map();

    for (let i = 0; i < entryCount; i += 1) {
        if (readUint32LE(bytes, cdOffset) !== 0x02014b50) break;
        const compressionMethod = readUint16LE(bytes, cdOffset + 10);
        const compressedSize = readUint32LE(bytes, cdOffset + 20);
        const fileNameLength = readUint16LE(bytes, cdOffset + 28);
        const extraLength = readUint16LE(bytes, cdOffset + 30);
        const commentLength = readUint16LE(bytes, cdOffset + 32);
        const localHeaderOffset = readUint32LE(bytes, cdOffset + 42);

        const entryName = utf8Decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + fileNameLength));
        cdOffset += 46 + fileNameLength + extraLength + commentLength;

        if (!entryName.endsWith('.xml')) continue;

        const localNameLength = readUint16LE(bytes, localHeaderOffset + 26);
        const localExtraLength = readUint16LE(bytes, localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
        const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

        let rawSlice;
        if (compressionMethod === 0) {
            rawSlice = compressedSlice;
        } else if (compressionMethod === 8) {
            rawSlice = await inflateRawBytes(compressedSlice);
        } else {
            throw new Error(`지원하지 않는 엑셀 압축 방식입니다 (method: ${compressionMethod}).`);
        }
        xmlMap.set(entryName, utf8Decoder.decode(rawSlice));
    }

    return xmlMap;
}

/**
 * 엑셀 열 문자(예: 'A', 'H', 'AA')를 0부터 시작하는 열 인덱스로 변환합니다.
 */
function excelColLettersToIndex(letters) {
    let index = 0;
    for (let i = 0; i < letters.length; i += 1) {
        index = index * 26 + (letters.charCodeAt(i) - 64);
    }
    return index - 1;
}

/**
 * 워크시트 XML 문자열과 sharedStrings 배열로부터 2차원 셀 행렬을 복원합니다.
 */
function parseWorksheetXmlToMatrix(sheetXml, sharedStrings) {
    const matrix = [];
    const rowRegex = /<row\b[^/>]*(?:>([\s\S]*?)<\/row>|\/>)/g;
    let rowMatch;

    while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
        const rowInner = rowMatch[1];
        if (!rowInner) {
            matrix.push([]);
            continue;
        }

        const rowCells = [];
        const cellRegex = /<c\b([^/>]*)(?:>([\s\S]*?)<\/c>|\/>)/g;
        let cellMatch;
        let nextFallbackCol = 0;

        while ((cellMatch = cellRegex.exec(rowInner)) !== null) {
            const attrs = cellMatch[1] || '';
            const cellInner = cellMatch[2] || '';

            const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
            const colIndex = refMatch ? excelColLettersToIndex(refMatch[1]) : nextFallbackCol;
            nextFallbackCol = colIndex + 1;

            const typeMatch = attrs.match(/\bt="([^"]+)"/);
            const cellType = typeMatch ? typeMatch[1] : '';
            let cellText = '';

            if (cellType === 's') {
                const valueMatch = cellInner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
                const sstIndex = valueMatch ? Number(valueMatch[1].trim()) : NaN;
                cellText = Number.isInteger(sstIndex) && sharedStrings[sstIndex] !== undefined
                    ? sharedStrings[sstIndex]
                    : '';
            } else if (cellType === 'inlineStr') {
                const textRuns = [...cellInner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)];
                cellText = textRuns.map((match) => decodeXmlEntities(match[1])).join('');
            } else {
                const valueMatch = cellInner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
                cellText = valueMatch ? decodeXmlEntities(valueMatch[1]) : '';
            }

            rowCells[colIndex] = String(cellText ?? '').trim();
        }

        matrix.push(rowCells);
    }

    return matrix;
}

/**
 * .xlsx 바이트 배열을 파싱하여 모든 시트의 행 데이터를 2차원 배열로 반환합니다.
 */
export async function parseXlsxScheduleBytes(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const xmlMap = await extractXlsxXmlEntries(bytes);

    const sharedStrings = [];
    const sstXml = xmlMap.get('xl/sharedStrings.xml');
    if (sstXml) {
        const siRegex = /<si\b[^/>]*(?:>([\s\S]*?)<\/si>|\/>)/g;
        let siMatch;
        while ((siMatch = siRegex.exec(sstXml)) !== null) {
            const siInner = siMatch[1] || '';
            const textRuns = [...siInner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)];
            sharedStrings.push(textRuns.map((match) => decodeXmlEntities(match[1])).join(''));
        }
    }

    const sheetNames = Array.from(xmlMap.keys())
        .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
        .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

    if (sheetNames.length === 0) {
        throw new Error('엑셀 파일에서 근무표 시트를 찾을 수 없습니다.');
    }

    const combinedMatrix = [];
    sheetNames.forEach((sheetPath) => {
        const sheetRows = parseWorksheetXmlToMatrix(xmlMap.get(sheetPath), sharedStrings);
        combinedMatrix.push(...sheetRows);
    });

    return combinedMatrix;
}

/**
 * CSV 바이트 배열(UTF-8 또는 한글 엑셀 EUC-KR/CP949)을 문자열로 디코딩합니다.
 */
export function decodeCsvBytes(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    try {
        const utf8Text = createSafeTextDecoder('utf-8', { fatal: true }).decode(bytes);
        return utf8Text.replace(/^\uFEFF/, '');
    } catch (utf8Error) {
        try {
            return createSafeTextDecoder('euc-kr').decode(bytes).replace(/^\uFEFF/, '');
        } catch (eucKrError) {
            return createSafeTextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
        }
    }
}

/**
 * CSV 텍스트를 2차원 셀 배열로 파싱합니다.
 */
export function parseCsvScheduleText(csvText) {
    const cleaned = String(csvText ?? '').replace(/^\uFEFF/, '');
    const parsed = Papa.parse(cleaned, {
        skipEmptyLines: false
    });
    return Array.isArray(parsed.data) ? parsed.data : [];
}

/**
 * 업로드된 File 객체 또는 바이트 배열을 확장자/시그니처에 맞게 2차원 행렬로 읽어들입니다.
 */
export async function parseScheduleFileBytes(inputBytes, fileName = '') {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const isZipSignature = bytes.length >= 4 && readUint32LE(bytes, 0) === 0x04034b50;
    const lowerName = String(fileName || '').toLowerCase();

    if (isZipSignature || lowerName.endsWith('.xlsx')) {
        return parseXlsxScheduleBytes(bytes);
    }

    const csvText = decodeCsvBytes(bytes);
    return parseCsvScheduleText(csvText);
}

/**
 * 브라우저 File 객체로부터 근무표 데이터를 읽어 분석 결과를 반환합니다.
 */
export async function readAndAnalyzeScheduleFile(file, contextOptions = {}) {
    if (!file) {
        throw new Error('업로드할 파일을 선택해주세요.');
    }
    const buffer = typeof file.arrayBuffer === 'function'
        ? await file.arrayBuffer()
        : await new Response(file).arrayBuffer();
    const matrix = await parseScheduleFileBytes(new Uint8Array(buffer), file.name || '');
    const normalizedRows = extractNormalizedScheduleRows(matrix);
    return analyzeImportedScheduleRows(normalizedRows, {
        ...contextOptions,
        sourceFileName: file.name || ''
    });
}

/**
 * 헤더 셀 텍스트를 공백 없이 정규화하여 매칭합니다.
 */
function normalizeHeaderCell(cell) {
    return String(cell ?? '')
        .replace(/\s+/g, '')
        .trim()
        .toLowerCase();
}

function matchHeaderColumnMap(row) {
    if (!Array.isArray(row) || row.length === 0) return null;
    const normalizedCells = row.map(normalizeHeaderCell);
    const colMap = {};

    Object.entries(HEADER_ALIASES).forEach(([fieldKey, aliases]) => {
        const normalizedAliases = aliases.map((alias) => alias.replace(/\s+/g, '').toLowerCase());
        const foundIdx = normalizedCells.findIndex((cell) => normalizedAliases.includes(cell));
        if (foundIdx >= 0) {
            colMap[fieldKey] = foundIdx;
        }
    });

    if (
        colMap.date !== undefined &&
        colMap.campName !== undefined &&
        colMap.loginId !== undefined &&
        colMap.status !== undefined
    ) {
        return colMap;
    }

    return null;
}

/**
 * 2차원 셀 행렬에서 상단·중간 빈 줄(,,,,,,,)과 반복 헤더를 건너뛰고 표준 근무 행 목록을 추출합니다.
 */
export function extractNormalizedScheduleRows(matrix) {
    if (!Array.isArray(matrix) || matrix.length === 0) {
        throw new Error('파일에 읽을 수 있는 데이터가 없습니다.');
    }

    let activeHeaderMap = null;
    const extracted = [];
    const skippedRows = [];

    matrix.forEach((rawRow, rowIdx) => {
        if (!Array.isArray(rawRow)) return;
        const hasAnyValue = rawRow.some((cell) => String(cell ?? '').trim() !== '');
        if (!hasAnyValue) return;

        const maybeHeader = matchHeaderColumnMap(rawRow);
        if (maybeHeader) {
            activeHeaderMap = maybeHeader;
            return;
        }

        if (!activeHeaderMap) return;

        const rawDate = rawRow[activeHeaderMap.date];
        const rawCamp = rawRow[activeHeaderMap.campName];
        const rawLoginId = rawRow[activeHeaderMap.loginId];
        const rawStatus = rawRow[activeHeaderMap.status];

        // 모든 핵심 컬럼이 비어 있는 구분선 행은 조용히 건너뜁니다.
        if (
            !String(rawDate ?? '').trim() &&
            !String(rawCamp ?? '').trim() &&
            !String(rawLoginId ?? '').trim()
        ) {
            return;
        }

        const date = normalizeImportDate(rawDate);
        const campName = String(rawCamp ?? '').trim();
        const loginId = String(rawLoginId ?? '').trim();
        const statusText = String(rawStatus ?? '').trim();

        if (!date || !campName || !loginId) {
            skippedRows.push({
                rowNumber: rowIdx + 1,
                reason: '업무일·캠프명·아이디 중 누락되거나 형식이 잘못된 값이 있습니다.'
            });
            return;
        }

        const businessNumber = activeHeaderMap.businessNumber !== undefined
            ? normalizeBusinessRegistrationNumber(rawRow[activeHeaderMap.businessNumber])
            : '';
        const waveInfo = activeHeaderMap.wave !== undefined
            ? normalizeWaveInfo(rawRow[activeHeaderMap.wave])
            : normalizeWaveInfo('WAVE2');
        const rotations = activeHeaderMap.rotation !== undefined
            ? splitCommaTokens(rawRow[activeHeaderMap.rotation])
            : [];
        const routes = activeHeaderMap.routes !== undefined
            ? splitCommaTokens(rawRow[activeHeaderMap.routes])
            : [];

        const lowerStatus = statusText.toLowerCase();
        let isWorking = false;
        if (OFF_STATUS_KEYWORDS.some((kw) => lowerStatus.includes(kw))) {
            isWorking = false;
        } else if (WORKING_STATUS_KEYWORDS.some((kw) => lowerStatus.includes(kw))) {
            isWorking = true;
        } else {
            isWorking = routes.length > 0 || rotations.length > 0;
        }

        extracted.push({
            rowNumber: rowIdx + 1,
            date,
            businessNumber,
            campName,
            wave: waveInfo.wave,
            shift: waveInfo.shift,
            shiftLabel: waveInfo.shiftLabel,
            loginId,
            status: isWorking ? '출근' : '휴무',
            isWorking,
            rotations,
            routes
        });
    });

    if (!activeHeaderMap) {
        throw new Error(
            '근무표 헤더(업무일, 캠프명, 아이디, 업무상태)를 찾을 수 없습니다. 다운로드 양식과 동일한 엑셀(.xlsx) 또는 CSV 파일인지 확인해주세요.'
        );
    }

    if (extracted.length === 0) {
        throw new Error('헤더 아래에 유효한 근무 일정 행이 없습니다.');
    }

    return extracted;
}

/**
 * 기존 팀 목록에서 캠프명 + 근무조(주간/야간)가 일치하는 팀을 찾습니다.
 */
function findMatchingExistingTeam(existingTeams, campName, shift) {
    const targetCamp = String(campName || '').trim().toLowerCase();
    return (existingTeams || []).find((team) => {
        const teamShiftRaw = String(team?.shift || team?.workShift || team?.work_shift || 'day').toLowerCase();
        const teamShift = teamShiftRaw === 'night' || teamShiftRaw === '야간' ? 'night' : 'day';
        if (teamShift !== shift) return false;

        const candidates = [
            team?.excelCampName,
            team?.campName,
            team?.name
        ]
            .map((val) => String(val || '').trim().toLowerCase())
            .filter(Boolean);

        return candidates.includes(targetCamp);
    }) || null;
}

/**
 * 정규화된 근무표 행 배열을 분석하여
 * 사업자등록번호, 캠프별 팀 설정, 노선 소유권, 고정/백업 직원 분류, 주간 근무표 초안을 생성합니다.
 */
export function analyzeImportedScheduleRows(rows, options = {}) {
    const normalizedRows = Array.isArray(rows) ? rows : [];
    if (normalizedRows.length === 0) {
        throw new Error('분석할 근무표 행이 없습니다.');
    }

    const existingTeams = Array.isArray(options.existingTeams) ? options.existingTeams : [];
    const existingEmployees = Array.isArray(options.existingEmployees) ? options.existingEmployees : [];
    const existingRoutes = Array.isArray(options.existingRoutes) ? options.existingRoutes : [];
    const organizationMembers = Array.isArray(options.organizationMembers) ? options.organizationMembers : [];

    // 1. 가장 많이 등장한 유효 사업자등록번호(10자리) 추출
    const bizCounts = new Map();
    const allDatesSet = new Set();
    normalizedRows.forEach((row) => {
        allDatesSet.add(row.date);
        if (row.businessNumber) {
            bizCounts.set(row.businessNumber, (bizCounts.get(row.businessNumber) || 0) + 1);
        }
    });
    const detectedBusinessNumber = Array.from(bizCounts.entries())
        .sort((a, b) => b[1] - a[1])[0]?.[0] || '';

    const sortedAllDates = Array.from(allDatesSet).sort();

    // 2. 기사(loginId)별 캠프 참여 빈도를 집계하여 다중 캠프 기사의 주 소속 캠프를 결정합니다.
    const driverCampStats = new Map();
    const campMap = new Map();

    normalizedRows.forEach((row) => {
        const campKey = `${row.campName}__${row.wave}`;
        if (!campMap.has(campKey)) {
            campMap.set(campKey, {
                campKey,
                campName: row.campName,
                wave: row.wave,
                shift: row.shift,
                shiftLabel: row.shiftLabel,
                inferredRegion: inferRegionFromCampName(row.campName),
                dates: new Set(),
                rows: [],
                drivers: new Map(),
                allRouteNames: new Set()
            });
        }
        const campEntry = campMap.get(campKey);
        campEntry.dates.add(row.date);
        campEntry.rows.push(row);

        if (!campEntry.drivers.has(row.loginId)) {
            campEntry.drivers.set(row.loginId, {
                loginId: row.loginId,
                totalDays: 0,
                workingDays: 0,
                offDays: 0,
                datesSeen: new Set(),
                workingDates: new Set(),
                offDates: new Set(),
                routeCounts: new Map(),
                routeSignatures: new Set(),
                rotations: new Set(),
                dailyRecords: new Map()
            });
        }

        const driverInCamp = campEntry.drivers.get(row.loginId);
        // 같은 날짜에 중복 행이 있을 경우 출근 행을 우선 병합합니다.
        const prevDaily = driverInCamp.dailyRecords.get(row.date);
        const mergedWorking = prevDaily ? (prevDaily.isWorking || row.isWorking) : row.isWorking;
        const mergedRoutes = prevDaily
            ? Array.from(new Set([...prevDaily.routes, ...row.routes]))
            : row.routes.slice();
        const mergedRotations = prevDaily
            ? Array.from(new Set([...prevDaily.rotations, ...row.rotations]))
            : row.rotations.slice();

        driverInCamp.dailyRecords.set(row.date, {
            date: row.date,
            isWorking: mergedWorking,
            routes: mergedRoutes,
            rotations: mergedRotations
        });

        row.rotations.forEach((rot) => driverInCamp.rotations.add(rot));
        if (row.isWorking) {
            row.routes.forEach((rt) => campEntry.allRouteNames.add(rt));
        }

        if (!driverCampStats.has(row.loginId)) {
            driverCampStats.set(row.loginId, new Map());
        }
        const perCamp = driverCampStats.get(row.loginId);
        if (!perCamp.has(campKey)) {
            perCamp.set(campKey, { campKey, campName: row.campName, totalDates: new Set(), workDates: new Set() });
        }
        perCamp.get(campKey).totalDates.add(row.date);
        if (row.isWorking) {
            perCamp.get(campKey).workDates.add(row.date);
        }
    });

    // 일별 병합 레코드 기준으로 기사별 근무/휴무 및 노선 통계를 확정합니다.
    campMap.forEach((campEntry) => {
        campEntry.drivers.forEach((driverStat) => {
            driverStat.dailyRecords.forEach((daily) => {
                driverStat.datesSeen.add(daily.date);
                driverStat.totalDays += 1;
                if (daily.isWorking) {
                    driverStat.workingDays += 1;
                    driverStat.workingDates.add(daily.date);
                    if (daily.routes.length > 0) {
                        driverStat.routeSignatures.add(daily.routes.slice().sort().join(','));
                    }
                    daily.routes.forEach((routeCode) => {
                        driverStat.routeCounts.set(
                            routeCode,
                            (driverStat.routeCounts.get(routeCode) || 0) + 1
                        );
                    });
                } else {
                    driverStat.offDays += 1;
                    driverStat.offDates.add(daily.date);
                }
            });
        });
    });

    // 각 loginId의 주 소속 캠프 및 겸직(지원) 캠프 결정 (근무일수 및 전체 행 수가 가장 많은 캠프가 주 소속)
    const primaryCampByLoginId = new Map();
    const supportCampKeysByLoginId = new Map();
    const supportCampWorkDaysByLoginId = new Map();
    const crossCampNotesByLoginId = new Map();

    driverCampStats.forEach((perCampMap, loginId) => {
        const sortedCamps = Array.from(perCampMap.values()).sort((left, right) => {
            if (right.totalDates.size !== left.totalDates.size) {
                return right.totalDates.size - left.totalDates.size;
            }
            if (right.workDates.size !== left.workDates.size) {
                return right.workDates.size - left.workDates.size;
            }
            return left.campKey.localeCompare(right.campKey);
        });
        primaryCampByLoginId.set(loginId, sortedCamps[0].campKey);
        if (sortedCamps.length > 1) {
            const extraCamps = sortedCamps.slice(1);
            supportCampKeysByLoginId.set(
                loginId,
                extraCamps.map((item) => item.campKey)
            );
            const daysMap = {};
            extraCamps.forEach((item) => {
                if (item.workDates.size > 0) {
                    daysMap[item.campKey] = item.workDates.size;
                }
            });
            supportCampWorkDaysByLoginId.set(loginId, daysMap);
            const extraSummary = extraCamps
                .map((item) => `${item.campName} ${item.workDates.size}일`)
                .join(', ');
            crossCampNotesByLoginId.set(loginId, `타 캠프 지원 감지 (${extraSummary})`);
        } else {
            supportCampKeysByLoginId.set(loginId, []);
            supportCampWorkDaysByLoginId.set(loginId, {});
        }
    });

    // 기존 직원 및 회사 가입 멤버 매칭 인덱스 구성
    const existingEmpByUsername = new Map();
    const existingEmpByName = new Map();
    existingEmployees.forEach((emp) => {
        const username = String(emp.accountUsername || emp.username || emp.exportLoginId || '').trim().toLowerCase();
        if (username) existingEmpByUsername.set(username, emp);
        const empName = String(emp.name || '').trim().toLowerCase();
        if (empName && !existingEmpByName.has(empName)) existingEmpByName.set(empName, emp);
    });

    const memberByUsername = new Map();
    organizationMembers.forEach((member) => {
        const username = String(member.member_username || member.username || '').trim().toLowerCase();
        if (username) memberByUsername.set(username, member);
    });

    const proposedTeams = [];
    const proposedEmployees = [];
    const proposedRoutes = [];

    campMap.forEach((campEntry, campKey) => {
        const matchedTeam = findMatchingExistingTeam(existingTeams, campEntry.campName, campEntry.shift);
        const teamTempKey = matchedTeam ? String(matchedTeam.id) : `import_team_${campKey}`;
        const defaultTeamName = matchedTeam
            ? matchedTeam.name
            : `${campEntry.campName} ${campEntry.shiftLabel}팀`;
        const defaultRegion = matchedTeam?.region || campEntry.inferredRegion;

        const totalObservedCampDays = campEntry.dates.size;

        // 해당 캠프를 주 소속으로 하는 기사들의 핵심(Core) 노선 후보를 판별합니다.
        const coreRoutesByDriver = new Map();
        campEntry.drivers.forEach((driverStat, loginId) => {
            const isPrimaryHere = primaryCampByLoginId.get(loginId) === campKey;
            if (!isPrimaryHere || driverStat.workingDays === 0) {
                coreRoutesByDriver.set(loginId, []);
                return;
            }

            const coreRoutes = [];
            driverStat.routeCounts.forEach((count, routeName) => {
                const ratio = count / driverStat.workingDays;
                // 출근일의 70% 이상 고정적으로 운행하고, 매일 노선이 바뀌는 백업 패턴이 아닌 경우 핵심 노선 후보로 인정합니다.
                const isConsistentCore =
                    ratio >= 0.7 &&
                    (driverStat.routeSignatures.size <= 2 || count >= 3 || totalObservedCampDays <= 2);
                if (isConsistentCore) {
                    coreRoutes.push(routeName);
                }
            });
            coreRoutesByDriver.set(loginId, coreRoutes);
        });

        // 노선별 최종 담당 기사(Primary Owner) 결정
        const routeOwnerByCode = new Map();
        Array.from(campEntry.allRouteNames).sort().forEach((routeName) => {
            const candidates = [];
            campEntry.drivers.forEach((driverStat, loginId) => {
                if (primaryCampByLoginId.get(loginId) !== campKey) return;
                const count = driverStat.routeCounts.get(routeName) || 0;
                if (count <= 0) return;
                const coreList = coreRoutesByDriver.get(loginId) || [];
                const isCore = coreList.includes(routeName);
                candidates.push({
                    loginId,
                    count,
                    isCore,
                    ratio: count / Math.max(1, driverStat.workingDays),
                    coreCount: coreList.length || 99
                });
            });

            const coreCandidates = candidates.filter((cand) => cand.isCore);
            const pool = coreCandidates.length > 0
                ? coreCandidates
                : candidates.filter((cand) => cand.count >= Math.max(2, Math.ceil(totalObservedCampDays * 0.4)));

            if (pool.length > 0) {
                pool.sort((left, right) => {
                    if (right.count !== left.count) return right.count - left.count;
                    if (Math.abs(right.ratio - left.ratio) > 0.001) return right.ratio - left.ratio;
                    // 동일 일수 공동 운행 시 핵심 노선 수가 적은 전담 기사에게 우선 배정하여 누락을 방지합니다.
                    if (left.coreCount !== right.coreCount) return left.coreCount - right.coreCount;
                    return left.loginId.localeCompare(right.loginId);
                });
                routeOwnerByCode.set(routeName, pool[0].loginId);
            }
        });

        const ownedRoutesByDriver = new Map();
        routeOwnerByCode.forEach((ownerLoginId, routeName) => {
            if (!ownedRoutesByDriver.has(ownerLoginId)) {
                ownedRoutesByDriver.set(ownerLoginId, []);
            }
            ownedRoutesByDriver.get(ownerLoginId).push(routeName);
        });

        let campBaseCount = 0;
        let campSubCount = 0;
        let campStandbyCount = 0;

        campEntry.drivers.forEach((driverStat, loginId) => {
            // 다른 캠프가 주 소속인 지원 기사는 중복 직원 생성을 막기 위해 주 소속 캠프에서만 직원으로 등록합니다.
            if (primaryCampByLoginId.get(loginId) !== campKey) {
                return;
            }

            const ownedRoutes = ownedRoutesByDriver.get(loginId) || [];
            const coreRoutes = coreRoutesByDriver.get(loginId) || [];
            let inferredType = 'sub';
            let noteBadge = crossCampNotesByLoginId.get(loginId) || '';

            if (ownedRoutes.length > 0) {
                inferredType = 'base';
            } else if (driverStat.workingDays === 0) {
                // 기간 내 전일 휴무자는 고정/백업이 아닌 '예비 인원(standby)'으로 자동 분류합니다.
                inferredType = 'standby';
                noteBadge = noteBadge ? `${noteBadge} · 기간 내 전일 휴무 (예비 인원)` : '기간 내 전일 휴무 (예비 인원)';
            } else if (coreRoutes.length > 0 && driverStat.routeSignatures.size === 1 && driverStat.workingDays >= Math.min(3, totalObservedCampDays)) {
                inferredType = 'base';
                const sharedNote = `공동 운행 (${coreRoutes.join(', ')})`;
                noteBadge = noteBadge ? `${noteBadge} · ${sharedNote}` : sharedNote;
            } else {
                inferredType = 'sub';
            }

            if (inferredType === 'base') campBaseCount += 1;
            else if (inferredType === 'standby') campStandbyCount += 1;
            else campSubCount += 1;

            const lowerLoginId = loginId.toLowerCase();
            const matchedMember = memberByUsername.get(lowerLoginId) || null;
            const matchedExistingEmp = existingEmpByUsername.get(lowerLoginId) ||
                (matchedMember
                    ? existingEmployees.find((emp) => String(emp.linkedUserId || emp.id) === String(matchedMember.member_id))
                    : existingEmpByName.get(lowerLoginId)) ||
                null;

            // 신규 직원은 관리자가 바로 실명을 타이핑할 수 있도록 빈칸으로 두고, 기존/가입 직원만 실명을 채웁니다.
            const defaultDisplayName = matchedExistingEmp?.name ||
                matchedMember?.member_name ||
                matchedMember?.name ||
                '';

            const allowedRotations = campEntry.shift === 'night'
                ? ['D1', 'D2', 'F3']
                : ['1회전', '2회전'];
            const detectedRotations = allowedRotations.filter((rot) => driverStat.rotations.has(rot));
            const fallbackRotations = detectedRotations.length > 0
                ? detectedRotations
                : (Array.isArray(matchedExistingEmp?.excelRotations) && matchedExistingEmp.excelRotations.length > 0
                    ? matchedExistingEmp.excelRotations
                    : allowedRotations);

            const detectedSupportCampKeys = supportCampKeysByLoginId.get(loginId) || [];
            const detectedSupportWorkDays = supportCampWorkDaysByLoginId.get(loginId) || {};

            proposedEmployees.push({
                key: `emp_${loginId}`,
                selected: true,
                campKey,
                teamTempKey,
                campName: campEntry.campName,
                loginId,
                displayName: defaultDisplayName,
                type: inferredType,
                assignedRoutes: ownedRoutes,
                observedRoutes: Array.from(driverStat.routeCounts.keys()),
                workingDays: driverStat.workingDays,
                offDays: driverStat.offDays,
                pattern: matchedExistingEmp?.pattern || inferWeeklyPatternLabel(driverStat.workingDays, totalObservedCampDays),
                excelRotations: fallbackRotations,
                detectedSupportCampKeys,
                supportCampKeys: detectedSupportCampKeys,
                supportCampWorkDays: detectedSupportWorkDays,
                includeSupportInAutoSchedule: Boolean(matchedExistingEmp?.includeSupportInAutoSchedule),
                existingEmployeeId: matchedExistingEmp ? matchedExistingEmp.id : null,
                matchedMemberId: matchedMember ? String(matchedMember.member_id) : null,
                matchedMemberName: matchedMember?.member_name || matchedMember?.name || null,
                isExistingUpdate: Boolean(matchedExistingEmp),
                noteBadge
            });
        });

        // 캠프 내 발견된 모든 노선 제안 목록 생성
        Array.from(campEntry.allRouteNames).sort().forEach((routeName) => {
            const ownerLoginId = routeOwnerByCode.get(routeName) || null;
            const existingRoute = matchedTeam
                ? existingRoutes.find(
                    (rt) => String(rt.team_id) === String(matchedTeam.id) &&
                        String(rt.name || '').trim().toLowerCase() === routeName.toLowerCase()
                )
                : null;

            proposedRoutes.push({
                key: `route_${campKey}_${routeName}`,
                campKey,
                teamTempKey,
                name: routeName,
                ownerLoginId,
                existingRouteId: existingRoute ? existingRoute.id : null,
                isExistingUpdate: Boolean(existingRoute)
            });
        });

        proposedTeams.push({
            campKey,
            teamTempKey,
            selected: true,
            campName: campEntry.campName,
            wave: campEntry.wave,
            shift: campEntry.shift,
            shiftLabel: campEntry.shiftLabel,
            region: defaultRegion,
            teamName: defaultTeamName,
            existingTeamId: matchedTeam ? matchedTeam.id : null,
            isExistingUpdate: Boolean(matchedTeam),
            employeeCount: campBaseCount + campSubCount + campStandbyCount,
            baseCount: campBaseCount,
            subCount: campSubCount,
            standbyCount: campStandbyCount,
            routeCount: campEntry.allRouteNames.size,
            dateStart: Array.from(campEntry.dates).sort()[0] || '',
            dateEnd: Array.from(campEntry.dates).sort().slice(-1)[0] || ''
        });
    });

    return {
        sourceFileName: options.sourceFileName || '',
        totalRowCount: normalizedRows.length,
        businessRegistrationNumber: detectedBusinessNumber,
        dateRange: {
            start: sortedAllDates[0] || '',
            end: sortedAllDates[sortedAllDates.length - 1] || '',
            totalDays: sortedAllDates.length
        },
        teams: proposedTeams,
        employees: proposedEmployees,
        routes: proposedRoutes,
        normalizedRows
    };
}

/**
 * 사용자가 마법사에서 검토·수정한 분석 계획(plan)을 현재 관리자 데이터(regions, teams, employees, routes)에
 * 중복 없이 멱등(idempotent)하게 병합하고, 주차별 근무표 저장 레코드까지 함께 생성합니다.
 */
export function applyImportedSchedulePlan(plan, currentState = {}, applyOptions = {}) {
    const prevRegions = Array.isArray(currentState.regions) ? currentState.regions.slice() : [];
    const prevTeams = Array.isArray(currentState.teams) ? currentState.teams.slice() : [];
    const prevEmployees = Array.isArray(currentState.employees) ? currentState.employees.slice() : [];
    const prevRoutes = Array.isArray(currentState.routes) ? currentState.routes.slice() : [];
    const includeWeeklySchedule = applyOptions.includeWeeklySchedule !== false;

    let idSeed = Date.now();
    const nextUniqueId = () => {
        idSeed += 1;
        return idSeed;
    };

    const selectedTeamPlans = (plan?.teams || []).filter((teamPlan) => teamPlan.selected !== false);
    const selectedCampKeys = new Set(selectedTeamPlans.map((item) => item.campKey));

    const nextRegionsSet = new Set(prevRegions.filter(Boolean));
    const nextTeams = prevTeams.map((team) => ({ ...team }));
    const resolvedTeamIdByCampKey = new Map();
    const resolvedTeamObjByCampKey = new Map();

    let createdTeamCount = 0;
    let updatedTeamCount = 0;

    selectedTeamPlans.forEach((teamPlan) => {
        const cleanRegion = String(teamPlan.region || '').trim() || '기본 지역';
        const cleanName = String(teamPlan.teamName || '').trim() || `${teamPlan.campName} ${teamPlan.shiftLabel}팀`;
        nextRegionsSet.add(cleanRegion);

        const existingIndex = teamPlan.existingTeamId != null
            ? nextTeams.findIndex((team) => String(team.id) === String(teamPlan.existingTeamId))
            : nextTeams.findIndex((team) => Boolean(findMatchingExistingTeam([team], teamPlan.campName, teamPlan.shift)));

        if (existingIndex >= 0) {
            const updatedTeam = {
                ...nextTeams[existingIndex],
                name: cleanName,
                region: cleanRegion,
                shift: teamPlan.shift,
                excelCampName: teamPlan.campName
            };
            nextTeams[existingIndex] = updatedTeam;
            resolvedTeamIdByCampKey.set(teamPlan.campKey, updatedTeam.id);
            resolvedTeamObjByCampKey.set(teamPlan.campKey, updatedTeam);
            updatedTeamCount += 1;
        } else {
            const newTeamId = nextUniqueId();
            const createdTeam = {
                id: newTeamId,
                name: cleanName,
                region: cleanRegion,
                shift: teamPlan.shift,
                excelCampName: teamPlan.campName,
                min_staff: Math.max(1, Number(teamPlan.baseCount) || 1)
            };
            nextTeams.push(createdTeam);
            resolvedTeamIdByCampKey.set(teamPlan.campKey, newTeamId);
            resolvedTeamObjByCampKey.set(teamPlan.campKey, createdTeam);
            createdTeamCount += 1;
        }
    });

    // 직원 병합 (아이디 / 기존 ID 기준으로 업데이트하거나 신규 생성)
    const nextEmployees = prevEmployees.map((emp) => ({ ...emp }));
    const resolvedEmpByLoginId = new Map();
    let createdEmployeeCount = 0;
    let updatedEmployeeCount = 0;

    const selectedEmployeePlans = (plan?.employees || []).filter(
        (empPlan) => empPlan.selected !== false && selectedCampKeys.has(empPlan.campKey)
    );

    selectedEmployeePlans.forEach((empPlan) => {
        const targetTeamId = resolvedTeamIdByCampKey.get(empPlan.campKey);
        if (targetTeamId === undefined) return;

        const cleanName = String(empPlan.displayName || '').trim() || empPlan.loginId;
        const lowerLoginId = String(empPlan.loginId || '').trim().toLowerCase();
        const normalizedType = empPlan.type === 'sub'
            ? 'sub'
            : empPlan.type === 'standby'
                ? 'standby'
                : 'base';

        // 겸직/지원 캠프 키 목록을 실제 팀 ID 배열과 캠프별 주간 지원 일수 맵으로 변환합니다.
        const resolvedSupportTeamIds = [];
        const resolvedSupportTeamWorkDays = {};
        (Array.isArray(empPlan.supportCampKeys) ? empPlan.supportCampKeys : []).forEach((supCampKey) => {
            const supTeamId = resolvedTeamIdByCampKey.get(supCampKey);
            if (supTeamId === undefined || String(supTeamId) === String(targetTeamId)) return;
            if (!resolvedSupportTeamIds.some((id) => String(id) === String(supTeamId))) {
                resolvedSupportTeamIds.push(supTeamId);
            }
            const daysVal = Number(empPlan.supportCampWorkDays?.[supCampKey] || 0);
            if (daysVal > 0) {
                resolvedSupportTeamWorkDays[String(supTeamId)] = daysVal;
            }
        });

        const existingIndex = empPlan.existingEmployeeId != null
            ? nextEmployees.findIndex((emp) => String(emp.id) === String(empPlan.existingEmployeeId))
            : nextEmployees.findIndex(
                (emp) => String(emp.accountUsername || emp.username || '').trim().toLowerCase() === lowerLoginId
            );

        if (existingIndex >= 0) {
            const prevEmp = nextEmployees[existingIndex];
            const nameChangedByAdmin = cleanName !== (empPlan.matchedMemberName || prevEmp.name);
            const mergedSupportTeamIds = Array.from(new Set([
                ...(Array.isArray(prevEmp.supportTeamIds) ? prevEmp.supportTeamIds : []),
                ...resolvedSupportTeamIds
            ])).filter((id) => String(id) !== String(targetTeamId));

            const updatedEmp = {
                ...prevEmp,
                name: cleanName,
                nameManuallyEdited: prevEmp.nameManuallyEdited || nameChangedByAdmin,
                accountUsername: empPlan.loginId,
                type: normalizedType,
                team_id: targetTeamId,
                supportTeamIds: mergedSupportTeamIds,
                supportTeamWorkDays: {
                    ...(prevEmp.supportTeamWorkDays || {}),
                    ...resolvedSupportTeamWorkDays
                },
                includeSupportInAutoSchedule: Boolean(empPlan.includeSupportInAutoSchedule),
                pattern: empPlan.pattern || prevEmp.pattern || '주 5일',
                target: normalizedType === 'sub' ? (prevEmp.target || '전지역 백업') : '',
                excelRotations: Array.isArray(empPlan.excelRotations) ? empPlan.excelRotations : prevEmp.excelRotations,
                active: true
            };
            nextEmployees[existingIndex] = updatedEmp;
            resolvedEmpByLoginId.set(empPlan.loginId, updatedEmp);
            updatedEmployeeCount += 1;
        } else {
            const newEmpId = empPlan.matchedMemberId || nextUniqueId();
            const createdEmp = {
                id: newEmpId,
                linkedUserId: empPlan.matchedMemberId || null,
                accountMember: Boolean(empPlan.matchedMemberId),
                organizationMember: Boolean(empPlan.matchedMemberId),
                accountDisplayName: empPlan.matchedMemberName || null,
                accountUsername: empPlan.loginId,
                name: cleanName,
                nameManuallyEdited: Boolean(empPlan.matchedMemberName && cleanName !== empPlan.matchedMemberName),
                type: normalizedType,
                team_id: targetTeamId,
                supportTeamIds: resolvedSupportTeamIds,
                supportTeamWorkDays: resolvedSupportTeamWorkDays,
                includeSupportInAutoSchedule: Boolean(empPlan.includeSupportInAutoSchedule),
                pattern: empPlan.pattern || '주 5일',
                target: normalizedType === 'sub' ? '전지역 백업' : '',
                vehicle_number: '',
                excelRotations: Array.isArray(empPlan.excelRotations) ? empPlan.excelRotations : [],
                active: true,
                hasFixedOffDays: false,
                fixedOffWeekdays: [],
                fixedOffWeekdaysByWeek: null,
                biweeklyPairId: null,
                biweeklyWeekOffset: 0
            };
            nextEmployees.push(createdEmp);
            resolvedEmpByLoginId.set(empPlan.loginId, createdEmp);
            createdEmployeeCount += 1;
        }
    });

    // 마법사에서 고정->백업으로 전환한 직원이 있다면 그 직원의 소유 노선은 미배정으로 전환합니다.
    const activeBaseOwnerByCampAndRoute = new Map();
    selectedEmployeePlans.forEach((empPlan) => {
        if (empPlan.type !== 'base') return;
        const resolvedEmp = resolvedEmpByLoginId.get(empPlan.loginId);
        if (!resolvedEmp) return;
        (empPlan.assignedRoutes || []).forEach((routeName) => {
            activeBaseOwnerByCampAndRoute.set(`${empPlan.campKey}__${routeName.toLowerCase()}`, resolvedEmp.id);
        });
    });

    // 노선 병합 (팀 내 노선명 중복 방지 및 담당 기사 연결)
    const nextRoutes = prevRoutes.map((route) => {
        // 이번에 백업 또는 예비 인원으로 설정된 직원이 기존에 배정되어 있던 노선이 있다면 해제합니다.
        const assignedEmp = nextEmployees.find((emp) => String(emp.id) === String(route.assigned_emp_id));
        if (assignedEmp && (assignedEmp.type === 'sub' || assignedEmp.type === 'standby')) {
            return { ...route, assigned_emp_id: null };
        }
        return { ...route };
    });

    let createdRouteCount = 0;
    let updatedRouteCount = 0;

    (plan?.routes || []).forEach((routePlan) => {
        if (!selectedCampKeys.has(routePlan.campKey)) return;
        const targetTeamId = resolvedTeamIdByCampKey.get(routePlan.campKey);
        if (targetTeamId === undefined) return;

        const desiredOwnerId = activeBaseOwnerByCampAndRoute.get(
            `${routePlan.campKey}__${routePlan.name.toLowerCase()}`
        ) ?? null;

        const existingIndex = nextRoutes.findIndex(
            (rt) => String(rt.team_id) === String(targetTeamId) &&
                String(rt.name || '').trim().toLowerCase() === routePlan.name.toLowerCase()
        );

        if (existingIndex >= 0) {
            const prevRoute = nextRoutes[existingIndex];
            nextRoutes[existingIndex] = {
                ...prevRoute,
                assigned_emp_id: desiredOwnerId !== null ? desiredOwnerId : prevRoute.assigned_emp_id
            };
            updatedRouteCount += 1;
        } else {
            nextRoutes.push({
                id: nextUniqueId(),
                name: routePlan.name,
                team_id: targetTeamId,
                assigned_emp_id: desiredOwnerId
            });
            createdRouteCount += 1;
        }
    });

    // 주차별 근무표 초안 레코드 생성 (선택 시)
    const weeklySchedulesToSave = [];
    if (includeWeeklySchedule && Array.isArray(plan?.normalizedRows) && plan.normalizedRows.length > 0) {
        const rowsByCampAndWeek = new Map();

        plan.normalizedRows.forEach((row) => {
            const campKey = `${row.campName}__${row.wave}`;
            if (!selectedCampKeys.has(campKey)) return;
            const weekRange = getWeekRangeFromDateKey(row.date);
            const groupKey = `${campKey}__${weekRange.weekStart}`;
            if (!rowsByCampAndWeek.has(groupKey)) {
                rowsByCampAndWeek.set(groupKey, {
                    campKey,
                    weekStart: weekRange.weekStart,
                    weekEnd: weekRange.weekEnd,
                    weekDates: weekRange.weekDates,
                    rows: []
                });
            }
            rowsByCampAndWeek.get(groupKey).rows.push(row);
        });

        rowsByCampAndWeek.forEach((weekGroup) => {
            const teamId = resolvedTeamIdByCampKey.get(weekGroup.campKey);
            const teamObj = resolvedTeamObjByCampKey.get(weekGroup.campKey);
            if (teamId === undefined || !teamObj) return;

            const teamEmployees = nextEmployees.filter((emp) => {
                if (emp.active === false) return false;
                if (String(emp.team_id) === String(teamId)) return true;
                return Array.isArray(emp.supportTeamIds) &&
                    emp.supportTeamIds.some((supId) => String(supId) === String(teamId));
            });
            const teamRoutes = nextRoutes.filter((rt) => String(rt.team_id) === String(teamId));

            const routeOwnerMap = new Map();
            teamRoutes.forEach((rt) => {
                if (rt.assigned_emp_id != null && rt.assigned_emp_id !== '') {
                    const ownerEmp = teamEmployees.find((emp) => String(emp.id) === String(rt.assigned_emp_id));
                    if (ownerEmp) {
                        routeOwnerMap.set(String(rt.name).toLowerCase(), ownerEmp);
                    }
                }
            });

            // 날짜 + loginId별 상태 인덱스 구성
            const rowByDateAndLogin = new Map();
            weekGroup.rows.forEach((row) => {
                const key = `${row.date}__${row.loginId.toLowerCase()}`;
                const prev = rowByDateAndLogin.get(key);
                if (!prev || (!prev.isWorking && row.isWorking)) {
                    rowByDateAndLogin.set(key, row);
                }
            });

            const schedule = {};
            weekGroup.weekDates.forEach((dateKey) => {
                const hasAnyRowOnDate = weekGroup.rows.some((row) => row.date === dateKey);
                if (!hasAnyRowOnDate) return;

                const offEmployeeIds = [];
                const offs = [];
                const subOffs = [];
                const subs = [];

                teamEmployees.forEach((emp) => {
                    const loginKey = String(emp.accountUsername || emp.username || '').trim().toLowerCase();
                    const empRow = loginKey ? rowByDateAndLogin.get(`${dateKey}__${loginKey}`) : null;
                    const isSupportingVisitor = String(emp.team_id) !== String(teamId);
                    if (!empRow) {
                        // 타 캠프 겸직 지원자가 해당 날짜에 이 캠프로 출근하지 않았으면 이 캠프 기준 휴무(미투입)로 표시합니다.
                        if (isSupportingVisitor || emp.type === 'standby') {
                            offEmployeeIds.push(emp.id);
                            subOffs.push(emp.name);
                        }
                        return;
                    }

                    const isSubOrVisitor = isSupportingVisitor || emp.type === 'sub' || emp.employee_type === 'substitute';
                    if (!empRow.isWorking) {
                        offEmployeeIds.push(emp.id);
                        if (isSubOrVisitor || emp.type === 'standby') subOffs.push(emp.name);
                        else offs.push(emp.name);
                    } else if (isSubOrVisitor && empRow.routes.length > 0) {
                        const matchedOwner = empRow.routes
                            .map((rtName) => routeOwnerMap.get(rtName.toLowerCase()))
                            .find(Boolean) || null;
                        subs.push({
                            subId: emp.id,
                            subName: emp.name,
                            targetBaseId: matchedOwner ? matchedOwner.id : null,
                            targetBaseName: matchedOwner ? matchedOwner.name : empRow.routes.join(', '),
                            routeName: empRow.routes.join(',')
                        });
                    }
                });

                schedule[dateKey] = {
                    date: dateKey,
                    status: 'normal',
                    offEmployeeIds,
                    offs,
                    subOffs,
                    subs
                };
            });

            if (Object.keys(schedule).length > 0) {
                const employeeDetails = {};
                teamEmployees.forEach((emp) => {
                    const assignedRouteNames = teamRoutes
                        .filter((rt) => String(rt.assigned_emp_id) === String(emp.id))
                        .map((rt) => rt.name)
                        .join(', ');
                    employeeDetails[String(emp.id)] = {
                        id: emp.id,
                        name: emp.name,
                        type: emp.type === 'sub' ? 'sub' : 'base',
                        route: assignedRouteNames || (emp.type === 'sub' ? '백업' : '미배정'),
                        pattern: emp.pattern || '주 5일'
                    };
                });

                const shiftLabel = teamObj.shift === 'night' ? '야간' : '주간';
                const teamLabel = `${teamObj.region || '기본 지역'} · ${shiftLabel} · ${teamObj.name}`;

                weeklySchedulesToSave.push({
                    storageKey: `my_schedule_${teamId}_${weekGroup.weekStart}`,
                    teamId,
                    teamLabel,
                    year: Number(weekGroup.weekStart.slice(0, 4)),
                    month: Number(weekGroup.weekStart.slice(5, 7)),
                    weekStart: weekGroup.weekStart,
                    weekEnd: weekGroup.weekEnd,
                    status: 'draft',
                    version: 1,
                    updatedAt: new Date().toISOString(),
                    confirmedAt: null,
                    schedule,
                    employeeDetails,
                    warnings: []
                });
            }
        });
    }

    const firstImportedTeamId = selectedTeamPlans.length > 0
        ? resolvedTeamIdByCampKey.get(selectedTeamPlans[0].campKey)
        : null;
    const firstImportedWeekStart = weeklySchedulesToSave[0]?.weekStart || null;

    return {
        nextRegions: Array.from(nextRegionsSet),
        nextTeams,
        nextEmployees,
        nextRoutes,
        weeklySchedulesToSave,
        firstImportedTeamId,
        firstImportedWeekStart,
        summary: {
            createdTeamCount,
            updatedTeamCount,
            createdEmployeeCount,
            updatedEmployeeCount,
            createdRouteCount,
            updatedRouteCount,
            savedScheduleWeeksCount: weeklySchedulesToSave.length
        }
    };
}
