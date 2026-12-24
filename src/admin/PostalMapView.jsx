import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowLeft,
    Copy,
    ExternalLink,
    Layers,
    MapPin,
    Navigation,
    Plus,
    Search,
    Trash2,
    Truck,
    X
} from 'lucide-react';
import { useAdminData } from './contexts/DataContext';
import { showToast } from '../utils/toast';
import { getRouteAssignedEmployees } from './utils/routeAssignment';
import {
    convertGeoJsonGeometryToKakaoPaths,
    fetchPostalBoundaryPolygons,
    geocodeAddress,
    loadDaumPostcodeSdk,
    loadKakaoMapSdk,
    parseZipCodes,
    reverseGeocodePoint,
    searchPlacesByKeyword
} from './services/postalMapService';

const DEFAULT_CENTER = { lat: 36.6424, lng: 127.489 }; // 청주 중심 기본 좌표
const ZONE_COLORS = [
    { stroke: '#1b4994', fill: '#3b82f6' },
    { stroke: '#0f766e', fill: '#14b8a6' },
    { stroke: '#b45309', fill: '#f59e0b' },
    { stroke: '#7c3aed', fill: '#8b5cf6' },
    { stroke: '#be123c', fill: '#f43f5e' },
    { stroke: '#15803d', fill: '#22c55e' }
];

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export default function PostalMapView({
    embedded = false,
    initialRouteId = null,
    onBack
}) {
    const { teams, routes, setRoutes, employees } = useAdminData();

    const mapContainerRef = useRef(null);
    const mapInstanceRef = useRef(null);
    const kakaoRef = useRef(null);
    const overlaysRef = useRef([]);
    const postcodeEmbedRef = useRef(null);

    const [mapReady, setMapReady] = useState(false);
    const [mapError, setMapError] = useState('');
    const [mapType, setMapType] = useState('ROADMAP'); // 'ROADMAP' | 'HYBRID'
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [searchResults, setSearchResults] = useState([]);
    const [activePoint, setActivePoint] = useState(null); // { lat, lng, zipCode, roadAddress, jibunAddress, placeName }
    const [boundaryCount, setBoundaryCount] = useState(0);
    // 팝업 차단 없이 PC·모바일 모두에서 동작하도록 화면 내 내장 모달로 카카오 우편번호 검색창을 띄웁니다.
    const [postcodeModal, setPostcodeModal] = useState(null); // { mode: 'search' | 'register', prefillQuery?: string }
    const [postcodeError, setPostcodeError] = useState('');

    const [selectedTeamFilter, setSelectedTeamFilter] = useState('all');
    const [routeSearch, setRouteSearch] = useState('');
    const [selectedRouteId, setSelectedRouteId] = useState(initialRouteId ? String(initialRouteId) : '');
    const [quickAssignRouteId, setQuickAssignRouteId] = useState(initialRouteId ? String(initialRouteId) : '');
    // 노선별 우편번호 구역 등록·수정 모달 상태
    const [registerModal, setRegisterModal] = useState(null); // { teamId, routeId, zipCodesText, pendingPins }

    // 외부(노선 배치)에서 특정 노선의 [지도 보기]를 눌러 진입한 경우 해당 노선을 자동 선택합니다.
    useEffect(() => {
        if (!initialRouteId) return;
        const matched = routes.find((r) => String(r.id) === String(initialRouteId));
        if (matched) {
            setSelectedRouteId(String(matched.id));
            setQuickAssignRouteId(String(matched.id));
            if (matched.team_id != null) {
                setSelectedTeamFilter(String(matched.team_id));
            }
        }
    }, [initialRouteId, routes]);

    const selectedRoute = useMemo(
        () => routes.find((r) => String(r.id) === String(selectedRouteId)) || null,
        [routes, selectedRouteId]
    );

    // 노선별 우편번호 구역 목록에는 우편번호가 1개 이상 등록된 노선만 깔끔하게 표시합니다.
    const filteredRoutes = useMemo(() => {
        const keyword = routeSearch.trim().toLowerCase();
        return routes
            .filter((route) => {
                if (parseZipCodes(route.zipCodes || []).length === 0) {
                    return false;
                }
                if (selectedTeamFilter !== 'all' && String(route.team_id) !== String(selectedTeamFilter)) {
                    return false;
                }
                if (!keyword) return true;
                const zips = parseZipCodes(route.zipCodes || []).join(' ');
                const drivers = getRouteAssignedEmployees(route, employees).map((e) => e.name).join(' ');
                return [route.name, route.description, zips, drivers]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(keyword));
            })
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true }));
    }, [routes, selectedTeamFilter, routeSearch, employees]);

    // 등록 모달 안에서 선택한 팀에 속한 전체 노선 목록
    const registerModalRoutes = useMemo(() => {
        if (!registerModal) return [];
        return routes
            .filter((rt) => registerModal.teamId === 'all' || String(rt.team_id) === String(registerModal.teamId))
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true }));
    }, [registerModal, routes]);

    // 지도에 올라간 마커·라벨·폴리곤·원 오버레이를 한 번에 정리합니다.
    const clearMapOverlays = useCallback(() => {
        overlaysRef.current.forEach((overlay) => {
            try {
                if (overlay && typeof overlay.setMap === 'function') {
                    overlay.setMap(null);
                }
            } catch (e) {
                // 무시
            }
        });
        overlaysRef.current = [];
        setBoundaryCount(0);
    }, []);

    // 지도에 마커, 라벨, 그리고(데이터가 있을 경우) 5자리 우편번호 경계 폴리곤을 렌더링합니다.
    const renderPinsAndBoundaries = useCallback(async (pins = [], extraZipCodes = []) => {
        const kakao = kakaoRef.current;
        const map = mapInstanceRef.current;
        if (!kakao || !map) return;

        clearMapOverlays();

        const bounds = new kakao.maps.LatLngBounds();
        let hasBoundsPoint = false;

        const allZips = parseZipCodes([
            ...extraZipCodes,
            ...pins.map((p) => p.zipCode).filter(Boolean)
        ]);

        // 1) 준비된 국가기초구역(5자리 우편번호) 경계 GeoJSON이 있으면 정확한 경계 폴리곤을 먼저 그립니다.
        const boundaryFeatures = allZips.length > 0 ? await fetchPostalBoundaryPolygons(allZips) : [];
        const drawnBoundaryZips = new Set();

        boundaryFeatures.forEach((feature, idx) => {
            const color = ZONE_COLORS[idx % ZONE_COLORS.length];
            const polygonGroups = convertGeoJsonGeometryToKakaoPaths(kakao, feature.geometry);
            polygonGroups.forEach((rings) => {
                const polygon = new kakao.maps.Polygon({
                    map,
                    path: rings.length === 1 ? rings[0] : rings,
                    strokeWeight: 3,
                    strokeColor: color.stroke,
                    strokeOpacity: 0.9,
                    fillColor: color.fill,
                    fillOpacity: 0.22
                });
                overlaysRef.current.push(polygon);
                rings[0].forEach((latLng) => {
                    bounds.extend(latLng);
                    hasBoundsPoint = true;
                });
            });
            drawnBoundaryZips.add(feature.zipCode);
        });
        setBoundaryCount(drawnBoundaryZips.size);

        // 2) 마커 + 우편번호 라벨 + (경계 폴리곤이 없는 경우 참고 반경 원) 표시
        pins.forEach((pin, idx) => {
            if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return;
            const color = ZONE_COLORS[idx % ZONE_COLORS.length];
            const position = new kakao.maps.LatLng(pin.lat, pin.lng);

            const marker = new kakao.maps.Marker({
                map,
                position
            });
            overlaysRef.current.push(marker);

            // 경계 폴리곤이 아직 없는 우편번호는 참고용 반경(350m)을 옅게 표시합니다.
            if (pin.zipCode && !drawnBoundaryZips.has(pin.zipCode)) {
                const circle = new kakao.maps.Circle({
                    map,
                    center: position,
                    radius: 350,
                    strokeWeight: 2,
                    strokeColor: color.stroke,
                    strokeOpacity: 0.65,
                    strokeStyle: 'dashed',
                    fillColor: color.fill,
                    fillOpacity: 0.14
                });
                overlaysRef.current.push(circle);
            }

            const titleLine = pin.label
                ? `${escapeHtml(pin.label)}${pin.zipCode ? ` · ${escapeHtml(pin.zipCode)}` : ''}`
                : (pin.zipCode ? `우편번호 ${escapeHtml(pin.zipCode)}` : escapeHtml(pin.placeName || '선택 위치'));

            const customOverlay = new kakao.maps.CustomOverlay({
                map,
                position,
                yAnchor: 2.35,
                content: `<div style="background:${color.stroke};color:#fff;padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,0.28);border:1.5px solid #fff;">${titleLine}</div>`
            });
            overlaysRef.current.push(customOverlay);

            bounds.extend(position);
            hasBoundsPoint = true;
        });

        if (hasBoundsPoint) {
            if (pins.length === 1 && boundaryFeatures.length === 0) {
                map.setCenter(new kakao.maps.LatLng(pins[0].lat, pins[0].lng));
                map.setLevel(4);
            } else {
                map.setBounds(bounds, 60, 60, 60, 60);
            }
        }
    }, [clearMapOverlays]);

    // 카카오 지도 SDK 로드 및 초기 지도 생성
    useEffect(() => {
        let isMounted = true;
        loadKakaoMapSdk()
            .then((kakao) => {
                if (!isMounted || !mapContainerRef.current) return;
                kakaoRef.current = kakao;
                const map = new kakao.maps.Map(mapContainerRef.current, {
                    center: new kakao.maps.LatLng(DEFAULT_CENTER.lat, DEFAULT_CENTER.lng),
                    level: 6
                });
                mapInstanceRef.current = map;

                // 지도 클릭 시 해당 좌표의 5자리 우편번호와 주소를 즉시 역조회합니다.
                kakao.maps.event.addListener(map, 'click', async (mouseEvent) => {
                    const latLng = mouseEvent.latLng;
                    const lat = latLng.getLat();
                    const lng = latLng.getLng();
                    const info = await reverseGeocodePoint(kakao, lat, lng);
                    if (!isMounted) return;
                    const point = info || {
                        lat,
                        lng,
                        zipCode: '',
                        roadAddress: '',
                        jibunAddress: '주소 정보를 찾을 수 없는 위치입니다.'
                    };
                    setActivePoint(point);
                    await renderPinsAndBoundaries([point], point.zipCode ? [point.zipCode] : []);
                });

                setMapReady(true);
                setMapError('');
            })
            .catch((error) => {
                if (!isMounted) return;
                setMapError(error?.message || '카카오 지도를 불러오지 못했습니다.');
            });

        return () => {
            isMounted = false;
            clearMapOverlays();
            mapInstanceRef.current = null;
        };
    }, [clearMapOverlays, renderPinsAndBoundaries]);

    // 지도 타입(일반지도 / 스카이뷰) 전환
    useEffect(() => {
        const kakao = kakaoRef.current;
        const map = mapInstanceRef.current;
        if (!mapReady || !kakao || !map) return;
        map.setMapTypeId(
            mapType === 'HYBRID'
                ? kakao.maps.MapTypeId.HYBRID
                : kakao.maps.MapTypeId.ROADMAP
        );
    }, [mapReady, mapType]);

    // 노선을 선택하면 해당 노선에 등록된 우편번호·핀을 지도에 즉시 표시합니다.
    const showRouteOnMap = useCallback(async (route) => {
        if (!route || !mapReady) return;
        setSelectedRouteId(String(route.id));
        setQuickAssignRouteId(String(route.id));
        setSearchResults([]);

        const savedPins = Array.isArray(route.postalPins) ? route.postalPins : [];
        const savedZips = parseZipCodes(route.zipCodes || []);

        const pinsToRender = savedPins.map((p) => ({
            ...p,
            label: route.name
        }));

        // 우편번호만 등록되고 좌표(postalPins)가 아직 없는 경우, 경계선이나 주소 검색으로 보완합니다.
        const pinZipSet = new Set(pinsToRender.map((p) => String(p.zipCode || '')));
        const missingZips = savedZips.filter((z) => !pinZipSet.has(z));
        if (missingZips.length > 0 && kakaoRef.current) {
            for (let i = 0; i < missingZips.length; i += 1) {
                const zip = missingZips[i];
                const geoList = await geocodeAddress(kakaoRef.current, zip);
                if (geoList.length > 0) {
                    pinsToRender.push({
                        lat: geoList[0].lat,
                        lng: geoList[0].lng,
                        zipCode: zip,
                        roadAddress: geoList[0].roadAddress,
                        jibunAddress: geoList[0].jibunAddress,
                        label: route.name
                    });
                }
            }
        }

        if (pinsToRender.length > 0 || savedZips.length > 0) {
            await renderPinsAndBoundaries(pinsToRender, savedZips);
            if (pinsToRender.length > 0) {
                setActivePoint(pinsToRender[0]);
            }
        } else {
            clearMapOverlays();
            setActivePoint(null);
            showToast(`${route.name} 노선에 등록된 우편번호가 없습니다. 지도를 클릭하거나 [우편번호 찾기]로 추가해보세요.`);
        }
    }, [clearMapOverlays, mapReady, renderPinsAndBoundaries]);

    // 초기 진입 시 선택된 노선이 있고 지도가 준비되면 자동으로 표시합니다.
    useEffect(() => {
        if (!mapReady || !initialRouteId) return;
        const matched = routes.find((r) => String(r.id) === String(initialRouteId));
        if (matched) {
            showRouteOnMap(matched);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapReady, initialRouteId]);

    // 카카오 우편번호 검색 내장 모달 열기 (브라우저 팝업 차단 방지)
    const handleOpenDaumPostcode = (prefillQuery = '') => {
        setPostcodeError('');
        setPostcodeModal({ mode: 'search', prefillQuery: String(prefillQuery || '').trim() });
    };

    // 내장 모달이 열리면 카카오 우편번호 검색 위젯을 컨테이너 안에 직접 마운트합니다.
    useEffect(() => {
        if (!postcodeModal) return undefined;
        let isActive = true;

        loadDaumPostcodeSdk()
            .then((Postcode) => {
                if (!isActive || !postcodeEmbedRef.current) return;
                postcodeEmbedRef.current.innerHTML = '';
                const widget = new Postcode({
                    width: '100%',
                    height: '100%',
                    oncomplete: async (data) => {
                        const zipCode = String(data.zonecode || '').trim();
                        const roadAddress = data.roadAddress || data.autoRoadAddress || '';
                        const jibunAddress = data.jibunAddress || data.autoJibunAddress || '';
                        const addressToGeocode = roadAddress || jibunAddress;
                        const mode = postcodeModal.mode;

                        setPostcodeModal(null);
                        if (!zipCode && !addressToGeocode) return;

                        let geoPoint = null;
                        if (addressToGeocode && kakaoRef.current) {
                            const geoList = await geocodeAddress(kakaoRef.current, addressToGeocode);
                            if (geoList.length > 0) {
                                geoPoint = {
                                    lat: geoList[0].lat,
                                    lng: geoList[0].lng,
                                    zipCode: zipCode || geoList[0].zipCode,
                                    roadAddress: roadAddress || geoList[0].roadAddress,
                                    jibunAddress: jibunAddress || geoList[0].jibunAddress,
                                    placeName: data.buildingName || addressToGeocode
                                };
                            }
                        }

                        if (mode === 'register') {
                            if (!zipCode) return;
                            setRegisterModal((prev) => {
                                if (!prev) return prev;
                                const mergedZips = parseZipCodes([...parseZipCodes(prev.zipCodesText), zipCode]);
                                const prevPins = Array.isArray(prev.pendingPins) ? prev.pendingPins : [];
                                const nextPins = geoPoint
                                    ? [...prevPins.filter((p) => String(p.zipCode || '') !== zipCode), geoPoint]
                                    : prevPins;
                                return {
                                    ...prev,
                                    zipCodesText: mergedZips.join(', '),
                                    pendingPins: nextPins
                                };
                            });
                            showToast(`우편번호 ${zipCode}이(가) 입력 칸에 추가되었습니다.`);
                            return;
                        }

                        if (!geoPoint) {
                            showToast('선택한 주소의 지도 좌표를 찾지 못했습니다.');
                            return;
                        }
                        setActivePoint(geoPoint);
                        setSearchResults([]);
                        await renderPinsAndBoundaries([geoPoint], geoPoint.zipCode ? [geoPoint.zipCode] : []);
                        showToast(`우편번호 ${geoPoint.zipCode} 위치로 이동했습니다.`);
                    }
                });
                widget.embed(postcodeEmbedRef.current, postcodeModal.prefillQuery ? { q: postcodeModal.prefillQuery } : undefined);
            })
            .catch((error) => {
                if (!isActive) return;
                setPostcodeError(error?.message || '우편번호 검색 도구를 불러오지 못했습니다.');
            });

        return () => {
            isActive = false;
        };
    }, [postcodeModal, renderPinsAndBoundaries]);

    // 검색창 입력(5자리 우편번호, 여러 개 우편번호, 동/아파트/도로명) 통합 검색
    const handleSearchSubmit = async (event) => {
        event.preventDefault();
        const query = searchQuery.trim();
        if (!query || !kakaoRef.current) return;

        setIsSearching(true);
        setSearchResults([]);
        try {
            const kakao = kakaoRef.current;
            const extractedZips = parseZipCodes(query);
            const isPureZipQuery = extractedZips.length > 0 && /^[\d,\s]+$/.test(query);

            if (isPureZipQuery) {
                const boundaryFeatures = await fetchPostalBoundaryPolygons(extractedZips);
                const resolvedPins = [];
                for (let i = 0; i < extractedZips.length; i += 1) {
                    const zip = extractedZips[i];
                    const geoList = await geocodeAddress(kakao, zip);
                    if (geoList.length > 0) {
                        resolvedPins.push({
                            ...geoList[0],
                            zipCode: zip
                        });
                    }
                }

                if (boundaryFeatures.length > 0 || resolvedPins.length > 0) {
                    await renderPinsAndBoundaries(resolvedPins, extractedZips);
                    if (resolvedPins.length > 0) {
                        setActivePoint(resolvedPins[0]);
                    }
                    return;
                }

                // 5자리 숫자 단독으로 카카오 주소검색에 바로 안 잡히는 경우, 다음 공식 우편번호 검색창을 해당 번호로 바로 엽니다.
                showToast(`우편번호 ${extractedZips[0]} 상세 주소를 선택해주세요.`);
                handleOpenDaumPostcode(extractedZips[0]);
                return;
            }

            // 일반 주소·동·아파트명 검색
            const [geoList, placeList] = await Promise.all([
                geocodeAddress(kakao, query),
                searchPlacesByKeyword(kakao, query)
            ]);

            const combined = [];
            const seenCoords = new Set();
            const pushCandidate = (item) => {
                const key = `${item.lat.toFixed(5)}_${item.lng.toFixed(5)}`;
                if (seenCoords.has(key)) return;
                seenCoords.add(key);
                combined.push(item);
            };
            geoList.forEach(pushCandidate);
            placeList.forEach(pushCandidate);

            if (combined.length === 0) {
                showToast('검색 결과가 없습니다. [우편번호 찾기] 버튼을 이용해보세요.');
                return;
            }

            setSearchResults(combined);
            // 첫 번째 결과로 즉시 이동 + 5자리 우편번호 역조회
            const first = combined[0];
            const rev = await reverseGeocodePoint(kakao, first.lat, first.lng);
            const enriched = {
                ...first,
                zipCode: first.zipCode || rev?.zipCode || '',
                roadAddress: first.roadAddress || rev?.roadAddress || '',
                jibunAddress: first.jibunAddress || rev?.jibunAddress || ''
            };
            setActivePoint(enriched);
            await renderPinsAndBoundaries([enriched], enriched.zipCode ? [enriched.zipCode] : []);
        } finally {
            setIsSearching(false);
        }
    };

    const handleSelectSearchResult = async (item) => {
        if (!kakaoRef.current) return;
        const rev = await reverseGeocodePoint(kakaoRef.current, item.lat, item.lng);
        const enriched = {
            ...item,
            zipCode: item.zipCode || rev?.zipCode || '',
            roadAddress: item.roadAddress || rev?.roadAddress || '',
            jibunAddress: item.jibunAddress || rev?.jibunAddress || ''
        };
        setActivePoint(enriched);
        await renderPinsAndBoundaries([enriched], enriched.zipCode ? [enriched.zipCode] : []);
    };

    // 현재 선택된 지점의 5자리 우편번호 + 좌표를 노선에 저장합니다.
    const handleAddPointToRoute = (targetRouteId) => {
        if (!activePoint) return;
        const zip = String(activePoint.zipCode || '').trim();
        if (!zip) {
            showToast('5자리 우편번호가 확인된 위치만 노선에 추가할 수 있습니다. 건물 위를 클릭하거나 [우편번호 찾기]를 이용하세요.');
            return;
        }
        const routeIdToUse = targetRouteId || quickAssignRouteId || selectedRouteId;
        const targetRoute = routes.find((r) => String(r.id) === String(routeIdToUse));
        if (!targetRoute) {
            showToast('먼저 우편번호를 추가할 노선을 선택해주세요.');
            return;
        }

        const nextZips = parseZipCodes([...(targetRoute.zipCodes || []), zip]);
        const existingPins = Array.isArray(targetRoute.postalPins) ? targetRoute.postalPins : [];
        const filteredPins = existingPins.filter((p) => String(p.zipCode || '') !== zip);
        const nextPins = [
            ...filteredPins,
            {
                zipCode: zip,
                lat: activePoint.lat,
                lng: activePoint.lng,
                roadAddress: activePoint.roadAddress || '',
                jibunAddress: activePoint.jibunAddress || '',
                placeName: activePoint.placeName || ''
            }
        ];

        setRoutes((previous) => previous.map((item) => (
            String(item.id) === String(targetRoute.id)
                ? { ...item, zipCodes: nextZips, postalPins: nextPins }
                : item
        )));
        showToast(`${targetRoute.name} 노선에 우편번호 ${zip}을(를) 추가했습니다.`);
    };

    const handleRemoveZipFromRoute = (route, zipToRemove) => {
        if (!route) return;
        const nextZips = parseZipCodes(route.zipCodes || []).filter((z) => z !== zipToRemove);
        const nextPins = (Array.isArray(route.postalPins) ? route.postalPins : []).filter(
            (p) => String(p.zipCode || '') !== zipToRemove
        );
        setRoutes((previous) => previous.map((item) => (
            String(item.id) === String(route.id)
                ? { ...item, zipCodes: nextZips, postalPins: nextPins }
                : item
        )));
        showToast(`${route.name} 노선에서 우편번호 ${zipToRemove}을(를) 제거했습니다.`);
    };

    const handleCopyZip = async (zip) => {
        if (!zip) return;
        try {
            await navigator.clipboard.writeText(zip);
            showToast(`우편번호 ${zip} 복사 완료`);
        } catch (err) {
            showToast(`우편번호: ${zip}`);
        }
    };

    const handleOpenRegisterModal = (prefillRoute = null) => {
        if (routes.length === 0) {
            showToast('먼저 노선 배치 메뉴에서 노선을 등록해주세요.');
            return;
        }
        const initialTeamId = prefillRoute
            ? String(prefillRoute.team_id || 'all')
            : (selectedTeamFilter !== 'all' ? selectedTeamFilter : 'all');
        const candidates = routes
            .filter((rt) => initialTeamId === 'all' || String(rt.team_id) === String(initialTeamId))
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true }));
        const target = prefillRoute || candidates[0] || routes[0];
        setRegisterModal({
            teamId: initialTeamId,
            routeId: target ? String(target.id) : '',
            zipCodesText: target ? parseZipCodes(target.zipCodes || []).join(', ') : '',
            pendingPins: target && Array.isArray(target.postalPins) ? target.postalPins : []
        });
    };

    const handleRegisterModalRouteChange = (nextRouteId) => {
        const matched = routes.find((rt) => String(rt.id) === String(nextRouteId));
        setRegisterModal((prev) => (prev ? {
            ...prev,
            routeId: String(nextRouteId),
            zipCodesText: matched ? parseZipCodes(matched.zipCodes || []).join(', ') : '',
            pendingPins: matched && Array.isArray(matched.postalPins) ? matched.postalPins : []
        } : prev));
    };

    const handlePickZipInRegisterModal = () => {
        setPostcodeError('');
        setPostcodeModal({ mode: 'register', prefillQuery: '' });
    };

    const handleSaveRegisterModal = (event) => {
        event.preventDefault();
        if (!registerModal) return;
        const targetRoute = routes.find((rt) => String(rt.id) === String(registerModal.routeId));
        if (!targetRoute) {
            showToast('우편번호를 등록할 노선을 선택해주세요.');
            return;
        }
        const parsedZips = parseZipCodes(registerModal.zipCodesText);
        if (parsedZips.length === 0) {
            showToast('5자리 우편번호를 1개 이상 입력하거나 [우편번호 찾기]로 추가해주세요.');
            return;
        }
        const keptPins = (Array.isArray(registerModal.pendingPins) ? registerModal.pendingPins : [])
            .filter((p) => parsedZips.includes(String(p.zipCode || '')));

        const updatedRoute = {
            ...targetRoute,
            zipCodes: parsedZips,
            postalPins: keptPins
        };
        setRoutes((previous) => previous.map((item) => (
            String(item.id) === String(targetRoute.id) ? updatedRoute : item
        )));
        setRegisterModal(null);
        showToast(`${targetRoute.name} 노선에 우편번호 ${parsedZips.length}개를 등록했습니다.`);
        showRouteOnMap(updatedRoute);
    };

    const handleOpenExternalKakaoMap = () => {
        if (activePoint && Number.isFinite(activePoint.lat) && Number.isFinite(activePoint.lng)) {
            const label = encodeURIComponent(activePoint.zipCode ? `우편번호 ${activePoint.zipCode}` : (activePoint.placeName || '선택 위치'));
            window.open(`https://map.kakao.com/link/map/${label},${activePoint.lat},${activePoint.lng}`, '_blank', 'noopener,noreferrer');
            return;
        }
        const map = mapInstanceRef.current;
        if (map) {
            const center = map.getCenter();
            window.open(`https://map.kakao.com/link/map/선택위치,${center.getLat()},${center.getLng()}`, '_blank', 'noopener,noreferrer');
        }
    };

    return (
        <div className={`${embedded ? 'w-full px-4 py-4 sm:px-6 sm:py-5 ' : 'admin-safe-top min-h-screen '}flex w-full flex-col bg-[#f4f6f9] font-sans text-slate-800`}>
            <header className={`${embedded ? 'w-full rounded-xl border' : 'admin-sticky-safe-header sticky top-0 z-20 border-b'} flex flex-wrap items-center justify-between gap-3 border-slate-200 bg-white px-4 py-3.5 shadow-sm sm:px-5`}>
                <div className="flex min-w-0 items-center gap-2">
                    {!embedded && (
                        <button onClick={onBack} className="rounded-full p-2 text-gray-600 hover:bg-gray-100" aria-label="관리자 화면으로 돌아가기">
                            <ArrowLeft size={22} />
                        </button>
                    )}
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="truncate text-lg font-black text-slate-900 sm:text-xl">우편번호 지도</h1>
                            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-black text-[#1b4994]">카카오맵</span>
                            {boundaryCount > 0 && (
                                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-black text-emerald-700">
                                    경계 구역 {boundaryCount}개 표시 중
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500">
                            5자리 우편번호·주소를 검색하거나 지도를 클릭해 우편번호를 확인하고, 노선별 담당 구역으로 바로 연결하세요
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => handleOpenDaumPostcode()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1b4994] px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-[#0d2a5c]"
                    >
                        <Search size={14} /> 우편번호 찾기
                    </button>
                </div>
            </header>

            <main className="mt-4 grid w-full grid-cols-1 gap-4 lg:grid-cols-12">
                {/* 좌측 검색 및 노선별 우편번호 목록 패널 */}
                <section className="flex flex-col gap-3 lg:col-span-4 xl:col-span-3">
                    {/* 통합 검색 카드 */}
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
                        <form onSubmit={handleSearchSubmit} className="space-y-2">
                            <label className="block text-xs font-black text-slate-700">우편번호 · 주소 · 아파트 검색</label>
                            <div className="flex gap-1.5">
                                <div className="relative flex-1">
                                    <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="예: 28380 또는 복대동 두산위브"
                                        className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-2.5 text-xs font-semibold outline-none focus:border-[#1b4994]"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    disabled={isSearching || !mapReady}
                                    className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 text-xs font-black text-white hover:bg-slate-800 disabled:bg-slate-300"
                                >
                                    {isSearching ? '검색중' : '검색'}
                                </button>
                            </div>
                        </form>

                        {/* 검색 결과 목록 */}
                        {searchResults.length > 0 && (
                            <div className="mt-2.5 max-h-48 space-y-1 overflow-y-auto border-t border-slate-100 pt-2">
                                <div className="flex items-center justify-between px-1">
                                    <span className="text-[11px] font-black text-slate-500">검색 결과 ({searchResults.length})</span>
                                    <button
                                        type="button"
                                        onClick={() => setSearchResults([])}
                                        className="text-[11px] font-bold text-slate-400 hover:text-slate-600"
                                    >
                                        닫기
                                    </button>
                                </div>
                                {searchResults.map((item, idx) => (
                                    <button
                                        key={`${item.lat}_${item.lng}_${idx}`}
                                        type="button"
                                        onClick={() => handleSelectSearchResult(item)}
                                        className="flex w-full flex-col rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-left transition hover:border-[#1b4994] hover:bg-blue-50/50"
                                    >
                                        <span className="truncate text-xs font-black text-slate-800">
                                            {item.placeName || item.roadAddress || item.jibunAddress}
                                        </span>
                                        <span className="truncate text-[10px] text-slate-500">
                                            {item.roadAddress || item.jibunAddress}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* 노선별 담당 우편번호 목록 (등록된 노선만 표시) */}
                    <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                        <div className="border-b border-slate-100 p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs font-black text-slate-800">
                                    <Truck size={14} className="shrink-0 text-[#1b4994]" />
                                    <span className="truncate">노선별 우편번호 구역</span>
                                    <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600">
                                        {filteredRoutes.length}개
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => handleOpenRegisterModal()}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1b4994] px-2.5 py-1 text-[11px] font-black text-white shadow-sm hover:bg-[#0d2a5c]"
                                >
                                    <Plus size={12} /> 등록
                                </button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                                <button
                                    type="button"
                                    onClick={() => setSelectedTeamFilter('all')}
                                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                        selectedTeamFilter === 'all'
                                            ? 'bg-[#1b4994] text-white'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    전체
                                </button>
                                {teams.map((team) => (
                                    <button
                                        key={team.id}
                                        type="button"
                                        onClick={() => setSelectedTeamFilter(String(team.id))}
                                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                            String(selectedTeamFilter) === String(team.id)
                                                ? 'bg-[#1b4994] text-white'
                                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                        }`}
                                    >
                                        {team.name}
                                    </button>
                                ))}
                            </div>
                            <input
                                type="text"
                                value={routeSearch}
                                onChange={(e) => setRouteSearch(e.target.value)}
                                placeholder="노선명·기사명·우편번호 필터"
                                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#1b4994]"
                            />
                        </div>

                        <div className="max-h-[420px] flex-1 divide-y divide-slate-100 overflow-y-auto lg:max-h-[calc(100vh-27rem)]">
                            {filteredRoutes.length === 0 ? (
                                <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center">
                                    <p className="text-xs font-semibold text-slate-400">
                                        우편번호가 등록된 노선이 아직 없습니다.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => handleOpenRegisterModal()}
                                        className="inline-flex items-center gap-1 rounded-lg border border-[#1b4994] bg-blue-50/60 px-3 py-1.5 text-xs font-black text-[#1b4994] hover:bg-blue-100/70"
                                    >
                                        <Plus size={13} /> 노선 우편번호 등록
                                    </button>
                                </div>
                            ) : (
                                filteredRoutes.map((route) => {
                                    const zips = parseZipCodes(route.zipCodes || []);
                                    const drivers = getRouteAssignedEmployees(route, employees);
                                    const isSelected = String(selectedRouteId) === String(route.id);
                                    return (
                                        <div
                                            key={route.id}
                                            className={`p-3 transition ${isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'}`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => showRouteOnMap(route)}
                                                    className="min-w-0 flex-1 text-left"
                                                >
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="truncate text-xs font-black text-slate-900">{route.name}</span>
                                                        {drivers.length > 0 && (
                                                            <span className="truncate text-[10px] font-bold text-slate-500">
                                                                {drivers.map((d) => d.name).join(', ')}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {route.description && (
                                                        <p className="mt-0.5 truncate text-[10px] text-slate-400">{route.description}</p>
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => showRouteOnMap(route)}
                                                    className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-black transition ${
                                                        isSelected
                                                            ? 'bg-[#1b4994] text-white'
                                                            : 'border border-slate-200 bg-white text-slate-600 hover:border-[#1b4994] hover:text-[#1b4994]'
                                                    }`}
                                                >
                                                    지도 보기
                                                </button>
                                            </div>
                                            {zips.length > 0 ? (
                                                <div className="mt-2 flex flex-wrap gap-1">
                                                    {zips.map((zip) => (
                                                        <span
                                                            key={zip}
                                                            className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-black text-indigo-700"
                                                        >
                                                            {zip}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveZipFromRoute(route, zip)}
                                                                title={`${zip} 제거`}
                                                                className="rounded-full hover:text-rose-600"
                                                            >
                                                                <X size={10} />
                                                            </button>
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="mt-1.5 text-[10px] text-slate-400">등록된 우편번호 없음</p>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </section>

                {/* 우측 카카오 지도 캔버스 */}
                <section className="relative flex min-h-[500px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-8 lg:min-h-[calc(100vh-11.5rem)] xl:col-span-9">
                    {/* 지도 상단 플로팅 툴바 */}
                    <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
                        <div className="pointer-events-auto rounded-lg bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-700 shadow-md backdrop-blur">
                            <span className="inline-flex items-center gap-1.5">
                                <MapPin size={13} className="text-[#1b4994]" />
                                지도를 클릭하면 해당 위치의 5자리 우편번호를 바로 확인할 수 있습니다
                            </span>
                        </div>
                        <div className="pointer-events-auto flex items-center gap-1.5">
                            <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
                                <button
                                    type="button"
                                    onClick={() => setMapType('ROADMAP')}
                                    className={`px-2.5 py-1.5 text-[11px] font-black transition ${
                                        mapType === 'ROADMAP' ? 'bg-[#1b4994] text-white' : 'text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    일반지도
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setMapType('HYBRID')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-black transition ${
                                        mapType === 'HYBRID' ? 'bg-[#1b4994] text-white' : 'text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    <Layers size={11} /> 스카이뷰
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={handleOpenExternalKakaoMap}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-700 shadow-md hover:bg-slate-50"
                            >
                                <ExternalLink size={12} /> 카카오맵 열기
                            </button>
                            {overlaysRef.current.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        clearMapOverlays();
                                        setActivePoint(null);
                                        setSelectedRouteId('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-600 shadow-md hover:bg-rose-50 hover:text-rose-600"
                                >
                                    <Trash2 size={12} /> 지우기
                                </button>
                            )}
                        </div>
                    </div>

                    {/* 지도 영역 */}
                    {mapError ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                            <Navigation size={28} className="text-rose-500" />
                            <p className="text-sm font-black text-slate-800">카카오 지도를 불러오지 못했습니다</p>
                            <p className="max-w-md text-xs text-slate-500">{mapError}</p>
                        </div>
                    ) : (
                        <div ref={mapContainerRef} className="h-full min-h-[500px] w-full flex-1 bg-slate-100" />
                    )}

                    {/* 하단 선택 위치 우편번호 정보 & 노선 바로 추가 카드 (카카오맵 축척바·로고와 겹치지 않게 여백 확보) */}
                    {activePoint && (
                        <div className="absolute bottom-10 left-3 right-3 z-10 rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur sm:bottom-11 sm:left-4 sm:right-auto sm:w-[440px]">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        {activePoint.zipCode ? (
                                            <span className="inline-flex items-center gap-1 rounded-lg bg-[#1b4994] px-2.5 py-1 text-sm font-black tracking-wide text-white">
                                                {activePoint.zipCode}
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">
                                                우편번호 미확인 (건물 위 클릭 권장)
                                            </span>
                                        )}
                                        {selectedRoute && (
                                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">
                                                선택 노선: {selectedRoute.name}
                                            </span>
                                        )}
                                    </div>
                                    <p className="mt-1.5 truncate text-xs font-black text-slate-800">
                                        {activePoint.roadAddress || activePoint.jibunAddress || activePoint.placeName}
                                    </p>
                                    {activePoint.roadAddress && activePoint.jibunAddress && (
                                        <p className="truncate text-[11px] text-slate-500">
                                            지번: {activePoint.jibunAddress}
                                        </p>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setActivePoint(null)}
                                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                    aria-label="선택 정보 닫기"
                                >
                                    <X size={15} />
                                </button>
                            </div>

                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                                {activePoint.zipCode && (
                                    <button
                                        type="button"
                                        onClick={() => handleCopyZip(activePoint.zipCode)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-700 hover:bg-slate-50"
                                    >
                                        <Copy size={12} /> 우편번호 복사
                                    </button>
                                )}
                                {activePoint.zipCode && routes.length > 0 && (
                                    <div className="flex flex-1 items-center gap-1">
                                        <select
                                            value={quickAssignRouteId}
                                            onChange={(e) => setQuickAssignRouteId(e.target.value)}
                                            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-[#1b4994]"
                                        >
                                            <option value="">노선 선택...</option>
                                            {routes.map((rt) => (
                                                <option key={rt.id} value={String(rt.id)}>
                                                    {rt.name}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={() => handleAddPointToRoute(quickAssignRouteId)}
                                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-emerald-700"
                                        >
                                            <Plus size={12} /> 노선 추가
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </section>
            </main>

            {/* 노선별 우편번호 구역 등록·수정 모달 */}
            {registerModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                            <h2 className="flex items-center gap-1.5 text-base font-black text-slate-900">
                                <MapPin size={17} className="text-[#1b4994]" /> 노선별 우편번호 구역 등록
                            </h2>
                            <button
                                type="button"
                                onClick={() => setRegisterModal(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="등록 모달 닫기"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveRegisterModal} className="space-y-3.5 p-4">
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">팀 필터</label>
                                <select
                                    value={registerModal.teamId}
                                    onChange={(e) => {
                                        const nextTeamId = e.target.value;
                                        const nextList = routes
                                            .filter((rt) => nextTeamId === 'all' || String(rt.team_id) === String(nextTeamId))
                                            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true }));
                                        const firstRt = nextList[0] || null;
                                        setRegisterModal({
                                            teamId: nextTeamId,
                                            routeId: firstRt ? String(firstRt.id) : '',
                                            zipCodesText: firstRt ? parseZipCodes(firstRt.zipCodes || []).join(', ') : '',
                                            pendingPins: firstRt && Array.isArray(firstRt.postalPins) ? firstRt.postalPins : []
                                        });
                                    }}
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                >
                                    <option value="all">전체 팀</option>
                                    {teams.map((team) => (
                                        <option key={team.id} value={String(team.id)}>
                                            {team.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-black text-slate-600">노선 선택</label>
                                <select
                                    required
                                    value={registerModal.routeId}
                                    onChange={(e) => handleRegisterModalRouteChange(e.target.value)}
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                >
                                    <option value="">노선을 선택하세요</option>
                                    {registerModalRoutes.map((rt) => {
                                        const count = parseZipCodes(rt.zipCodes || []).length;
                                        return (
                                            <option key={rt.id} value={String(rt.id)}>
                                                {rt.name}{count > 0 ? ` (등록 ${count}개)` : ''}
                                            </option>
                                        );
                                    })}
                                </select>
                            </div>
                            <div>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                    <label className="text-xs font-black text-slate-600">5자리 우편번호</label>
                                    <button
                                        type="button"
                                        onClick={handlePickZipInRegisterModal}
                                        className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-black text-[#1b4994] hover:bg-blue-100"
                                    >
                                        <Search size={11} /> 우편번호 찾기
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    value={registerModal.zipCodesText}
                                    onChange={(e) => setRegisterModal((prev) => (prev ? { ...prev, zipCodesText: e.target.value } : prev))}
                                    placeholder="예: 31449, 31450 (쉼표로 여러 개 입력)"
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-[#1b4994] focus:bg-white"
                                />
                                {parseZipCodes(registerModal.zipCodesText).length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1">
                                        {parseZipCodes(registerModal.zipCodesText).map((zip) => (
                                            <span
                                                key={zip}
                                                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-black text-indigo-700"
                                            >
                                                {zip}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const nextZips = parseZipCodes(registerModal.zipCodesText).filter((z) => z !== zip);
                                                        setRegisterModal((prev) => (prev ? { ...prev, zipCodesText: nextZips.join(', ') } : prev));
                                                    }}
                                                    className="rounded-full hover:text-rose-600"
                                                >
                                                    <X size={11} />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div className="flex items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setRegisterModal(null)}
                                    className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-black text-slate-600 hover:bg-slate-50"
                                >
                                    취소
                                </button>
                                <button
                                    type="submit"
                                    className="flex-1 rounded-xl bg-[#1b4994] py-2.5 text-xs font-black text-white hover:bg-[#0d2a5c]"
                                >
                                    등록 저장
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* 카카오 공식 우편번호 검색 내장 모달 (팝업 차단 우회) */}
            {postcodeModal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="카카오 우편번호 찾기"
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-3"
                >
                    <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                                <Search size={15} className="text-[#1b4994]" /> 우편번호 · 주소 찾기
                            </h2>
                            <button
                                type="button"
                                onClick={() => setPostcodeModal(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                aria-label="우편번호 검색 닫기"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        {postcodeError ? (
                            <div className="p-8 text-center text-xs font-semibold text-rose-600">
                                {postcodeError}
                            </div>
                        ) : (
                            <div ref={postcodeEmbedRef} className="h-[460px] w-full bg-white" />
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
