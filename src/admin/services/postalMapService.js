// src/admin/services/postalMapService.js
// 카카오 지도 SDK 동적 로딩, 다음 우편번호 검색, 좌표→우편번호 역조회,
// 그리고 국가기초구역(5자리 우편번호) 경계 GeoJSON 로딩을 담당하는 서비스 모듈입니다.

const DEFAULT_KAKAO_MAP_APP_KEY = '83c47bf72d7793a347a753d5e212496a';
const KAKAO_SDK_SCRIPT_ID = 'kakao-maps-sdk-script';
const DAUM_POSTCODE_SCRIPT_ID = 'daum-postcode-sdk-script';

let kakaoSdkPromise = null;
let daumPostcodePromise = null;
const boundaryPrefixCache = new Map();

/**
 * 현재 앱에서 사용할 카카오 지도 JavaScript 키를 반환합니다.
 */
export function getKakaoMapAppKey() {
    const envKey = typeof process !== 'undefined' && process.env
        ? String(process.env.REACT_APP_KAKAO_MAP_APP_KEY || '').trim()
        : '';
    return envKey || DEFAULT_KAKAO_MAP_APP_KEY;
}

/**
 * 쉼표·공백·줄바꿈 등으로 입력된 문자열에서 5자리 우편번호 목록을 중복 없이 추출합니다.
 */
export function parseZipCodes(input) {
    if (Array.isArray(input)) {
        return parseZipCodes(input.join(','));
    }
    const raw = String(input || '');
    const matches = raw.match(/\b\d{5}\b/g) || [];
    const seen = new Set();
    const result = [];
    matches.forEach((code) => {
        if (!seen.has(code)) {
            seen.add(code);
            result.push(code);
        }
    });
    return result;
}

/**
 * 카카오 지도 JavaScript SDK(services 라이브러리 포함)를 동적으로 로드합니다.
 */
export function loadKakaoMapSdk() {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('브라우저 환경에서만 지도를 불러올 수 있습니다.'));
    }
    if (window.kakao && window.kakao.maps && typeof window.kakao.maps.Map === 'function') {
        return Promise.resolve(window.kakao);
    }
    if (kakaoSdkPromise) return kakaoSdkPromise;

    const appKey = getKakaoMapAppKey();
    if (!appKey) {
        return Promise.reject(new Error('카카오 지도 JavaScript 키가 설정되지 않았습니다.'));
    }

    kakaoSdkPromise = new Promise((resolve, reject) => {
        const handleReady = () => {
            if (!window.kakao || !window.kakao.maps || typeof window.kakao.maps.load !== 'function') {
                kakaoSdkPromise = null;
                reject(new Error('카카오 지도 SDK 초기화에 실패했습니다. 도메인 등록과 카카오맵 활성화 상태를 확인해주세요.'));
                return;
            }
            window.kakao.maps.load(() => {
                resolve(window.kakao);
            });
        };

        const existingScript = document.getElementById(KAKAO_SDK_SCRIPT_ID);
        if (existingScript) {
            if (window.kakao && window.kakao.maps) {
                handleReady();
                return;
            }
            existingScript.addEventListener('load', handleReady, { once: true });
            existingScript.addEventListener('error', () => {
                kakaoSdkPromise = null;
                reject(new Error('카카오 지도 스크립트를 불러오지 못했습니다.'));
            }, { once: true });
            return;
        }

        const script = document.createElement('script');
        script.id = KAKAO_SDK_SCRIPT_ID;
        script.async = true;
        script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&libraries=services&autoload=false`;
        script.onload = handleReady;
        script.onerror = () => {
            kakaoSdkPromise = null;
            reject(new Error('카카오 지도 스크립트 로딩에 실패했습니다. 네트워크 또는 카카오맵 도메인 설정을 확인해주세요.'));
        };
        document.head.appendChild(script);
    });

    return kakaoSdkPromise;
}

/**
 * 카카오(구 다음) 공식 우편번호 검색 스크립트를 동적으로 로드합니다. (무료 · 별도 키 불필요)
 */
export function loadDaumPostcodeSdk() {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('브라우저 환경에서만 우편번호 검색을 사용할 수 있습니다.'));
    }
    const getPostcodeCtor = () => (window.kakao && window.kakao.Postcode) || (window.daum && window.daum.Postcode) || null;
    const existingCtor = getPostcodeCtor();
    if (existingCtor) {
        return Promise.resolve(existingCtor);
    }
    if (daumPostcodePromise) return daumPostcodePromise;

    daumPostcodePromise = new Promise((resolve, reject) => {
        const existing = document.getElementById(DAUM_POSTCODE_SCRIPT_ID);
        if (existing) {
            const ctor = getPostcodeCtor();
            if (ctor) {
                resolve(ctor);
                return;
            }
            existing.addEventListener('load', () => {
                const loadedCtor = getPostcodeCtor();
                if (loadedCtor) resolve(loadedCtor);
                else {
                    daumPostcodePromise = null;
                    reject(new Error('우편번호 검색 도구 초기화에 실패했습니다.'));
                }
            }, { once: true });
            existing.addEventListener('error', () => {
                daumPostcodePromise = null;
                reject(new Error('우편번호 검색 도구를 불러오지 못했습니다.'));
            }, { once: true });
            return;
        }

        const script = document.createElement('script');
        script.id = DAUM_POSTCODE_SCRIPT_ID;
        script.async = true;
        script.src = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
        script.onload = () => {
            const loadedCtor = getPostcodeCtor();
            if (loadedCtor) {
                resolve(loadedCtor);
            } else {
                daumPostcodePromise = null;
                reject(new Error('우편번호 검색 도구 초기화에 실패했습니다.'));
            }
        };
        script.onerror = () => {
            daumPostcodePromise = null;
            reject(new Error('우편번호 검색 스크립트 로딩에 실패했습니다.'));
        };
        document.head.appendChild(script);
    });

    return daumPostcodePromise;
}

/**
 * 좌표(위도, 경도)로 도로명·지번 주소와 5자리 우편번호를 역조회합니다.
 */
export function reverseGeocodePoint(kakao, lat, lng) {
    return new Promise((resolve) => {
        if (!kakao?.maps?.services) {
            resolve(null);
            return;
        }
        const geocoder = new kakao.maps.services.Geocoder();
        geocoder.coord2Address(lng, lat, (result, status) => {
            if (status !== kakao.maps.services.Status.OK || !Array.isArray(result) || result.length === 0) {
                resolve(null);
                return;
            }
            const first = result[0];
            const road = first.road_address || null;
            const jibun = first.address || null;
            resolve({
                lat,
                lng,
                zipCode: road?.zone_no ? String(road.zone_no).trim() : '',
                roadAddress: road?.address_name || '',
                buildingName: road?.building_name || '',
                jibunAddress: jibun?.address_name || '',
                region1: jibun?.region_1depth_name || road?.region_1depth_name || '',
                region2: jibun?.region_2depth_name || road?.region_2depth_name || '',
                region3: jibun?.region_3depth_name || road?.region_3depth_name || ''
            });
        });
    });
}

/**
 * 주소 문자열을 좌표로 변환합니다.
 */
export function geocodeAddress(kakao, addressQuery) {
    return new Promise((resolve) => {
        const clean = String(addressQuery || '').trim();
        if (!clean || !kakao?.maps?.services) {
            resolve([]);
            return;
        }
        const geocoder = new kakao.maps.services.Geocoder();
        geocoder.addressSearch(clean, (result, status) => {
            if (status !== kakao.maps.services.Status.OK || !Array.isArray(result)) {
                resolve([]);
                return;
            }
            resolve(
                result.map((item) => ({
                    lat: Number(item.y),
                    lng: Number(item.x),
                    zipCode: item.road_address?.zone_no ? String(item.road_address.zone_no).trim() : '',
                    roadAddress: item.road_address?.address_name || '',
                    jibunAddress: item.address?.address_name || item.address_name || '',
                    placeName: item.road_address?.building_name || item.address_name || clean
                })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
            );
        });
    });
}

/**
 * 키워드(아파트명, 동 이름, 건물명 등)로 장소를 검색합니다.
 */
export function searchPlacesByKeyword(kakao, keyword) {
    return new Promise((resolve) => {
        const clean = String(keyword || '').trim();
        if (!clean || !kakao?.maps?.services) {
            resolve([]);
            return;
        }
        const places = new kakao.maps.services.Places();
        places.keywordSearch(clean, (result, status) => {
            if (status !== kakao.maps.services.Status.OK || !Array.isArray(result)) {
                resolve([]);
                return;
            }
            resolve(
                result.slice(0, 10).map((item) => ({
                    id: item.id,
                    lat: Number(item.y),
                    lng: Number(item.x),
                    placeName: item.place_name || '',
                    roadAddress: item.road_address_name || '',
                    jibunAddress: item.address_name || '',
                    categoryName: item.category_group_name || ''
                })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
            );
        });
    });
}

/**
 * public/postal-boundaries/{앞2자리}.json 에 국가기초구역 GeoJSON이 준비되어 있을 경우
 * 해당 5자리 우편번호들의 경계 폴리곤(Feature)을 조회합니다.
 * 파일이 없는 지역은 오류 없이 빈 배열을 반환합니다.
 */
export async function fetchPostalBoundaryPolygons(zipCodes) {
    const cleanZips = parseZipCodes(zipCodes);
    if (cleanZips.length === 0) return [];

    const byPrefix = new Map();
    cleanZips.forEach((zip) => {
        const prefix = zip.slice(0, 2);
        if (!byPrefix.has(prefix)) byPrefix.set(prefix, new Set());
        byPrefix.get(prefix).add(zip);
    });

    const matchedFeatures = [];
    const prefixes = Array.from(byPrefix.keys());

    await Promise.all(prefixes.map(async (prefix) => {
        let collection = boundaryPrefixCache.get(prefix);
        if (collection === undefined) {
            try {
                const response = await fetch(`/postal-boundaries/${prefix}.json`);
                if (response.ok) {
                    const contentType = response.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        collection = await response.json();
                    } else {
                        collection = null;
                    }
                } else {
                    collection = null;
                }
            } catch (error) {
                collection = null;
            }
            boundaryPrefixCache.set(prefix, collection);
        }

        if (!collection || !Array.isArray(collection.features)) return;
        const targetSet = byPrefix.get(prefix);
        collection.features.forEach((feature) => {
            const props = feature?.properties || {};
            const code = String(
                props.BAS_ID || props.bas_id || props.zipCode || props.zonecode || ''
            ).trim();
            if (code && targetSet.has(code)) {
                matchedFeatures.push({
                    zipCode: code,
                    properties: props,
                    geometry: feature.geometry
                });
            }
        });
    }));

    return matchedFeatures;
}

/**
 * GeoJSON Polygon 또는 MultiPolygon 좌표를 카카오 지도 LatLng 경로 배열로 변환합니다.
 */
export function convertGeoJsonGeometryToKakaoPaths(kakao, geometry) {
    if (!kakao?.maps || !geometry || !Array.isArray(geometry.coordinates)) return [];
    const toLatLngRing = (ring) =>
        ring
            .filter((coord) => Array.isArray(coord) && coord.length >= 2)
            .map(([lng, lat]) => new kakao.maps.LatLng(Number(lat), Number(lng)));

    if (geometry.type === 'Polygon') {
        const rings = geometry.coordinates.map(toLatLngRing).filter((r) => r.length >= 3);
        return rings.length > 0 ? [rings] : [];
    }
    if (geometry.type === 'MultiPolygon') {
        return geometry.coordinates
            .map((poly) => poly.map(toLatLngRing).filter((r) => r.length >= 3))
            .filter((rings) => rings.length > 0);
    }
    return [];
}
