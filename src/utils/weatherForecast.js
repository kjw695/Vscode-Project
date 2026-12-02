/**
 * 기상청 단기예보 강수량/적설량 문자열을 짧은 표시 문구로 정리합니다.
 */
const formatPrecipitationAmount = (pcp, sno) => {
    const cleanSno = typeof sno === 'string' ? sno.trim() : '';
    if (cleanSno && cleanSno !== '적설없음' && cleanSno !== '0' && cleanSno !== '0.0cm') {
        return cleanSno.replace(' 미만', '↓');
    }
    const cleanPcp = typeof pcp === 'string' ? pcp.trim() : '';
    if (cleanPcp && cleanPcp !== '강수없음' && cleanPcp !== '0' && cleanPcp !== '0.0mm') {
        return cleanPcp.replace(' 미만', '↓');
    }
    return '';
};

/**
 * 하늘상태(SKY), 강수형태(PTY), 시각에 맞는 날씨 아이콘과 상태명을 반환합니다.
 */
const resolveHourlyCondition = (sky, pty, hourNum) => {
    if (pty === '1' || pty === '4') return { icon: '🌧️', label: '비' };
    if (pty === '2') return { icon: '🌨️', label: '비/눈' };
    if (pty === '3') return { icon: '❄️', label: '눈' };

    const isNight = hourNum >= 19 || hourNum < 6;
    if (sky === '4') return { icon: '☁️', label: '흐림' };
    if (sky === '3') return { icon: isNight ? '☁️' : '⛅', label: '구름많음' };
    return { icon: isNight ? '🌙' : '☀️', label: '맑음' };
};

/**
 * 기상청 단기예보(getVilageFcst) 항목 배열을 현재 시각 이후의 시간대별 예보 목록으로 변환합니다.
 */
export function parseVilageFcstHourly(fcstItems, now = new Date(), maxHours = 18) {
    if (!Array.isArray(fcstItems) || fcstItems.length === 0) return [];

    const pad2 = (n) => String(n).padStart(2, '0');
    const todayStr = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowStr = `${tomorrow.getFullYear()}${pad2(tomorrow.getMonth() + 1)}${pad2(tomorrow.getDate())}`;
    const currentDateTimeKey = `${todayStr}${pad2(now.getHours())}00`;

    const slotMap = new Map();
    fcstItems.forEach((item) => {
        if (!item || !item.fcstDate || !item.fcstTime) return;
        const key = `${item.fcstDate}${item.fcstTime}`;
        if (key < currentDateTimeKey) return;

        if (!slotMap.has(key)) {
            slotMap.set(key, {
                key,
                fcstDate: item.fcstDate,
                fcstTime: item.fcstTime,
                tmp: null,
                sky: '1',
                pty: '0',
                pop: 0,
                pcp: '',
                sno: ''
            });
        }
        const entry = slotMap.get(key);
        if (item.category === 'TMP') entry.tmp = item.fcstValue;
        else if (item.category === 'SKY') entry.sky = String(item.fcstValue);
        else if (item.category === 'PTY') entry.pty = String(item.fcstValue);
        else if (item.category === 'POP') entry.pop = Number(item.fcstValue) || 0;
        else if (item.category === 'PCP') entry.pcp = item.fcstValue;
        else if (item.category === 'SNO') entry.sno = item.fcstValue;
    });

    const sorted = Array.from(slotMap.values()).sort((a, b) => a.key.localeCompare(b.key));

    return sorted.slice(0, maxHours).map((slot, idx) => {
        const hourNum = Number(slot.fcstTime.slice(0, 2));
        const { icon, label } = resolveHourlyCondition(slot.sky, slot.pty, hourNum);
        const amount = formatPrecipitationAmount(slot.pcp, slot.sno);
        const isWet = slot.pty !== '0' || slot.pop >= 50;

        let timeLabel = `${hourNum}시`;
        if (idx === 0 && slot.fcstDate === todayStr && hourNum === now.getHours()) {
            timeLabel = '지금';
        } else if (slot.fcstDate === tomorrowStr && hourNum === 0) {
            timeLabel = '내일 0시';
        } else if (slot.fcstDate !== todayStr && idx > 0 && sorted[idx - 1].fcstDate !== slot.fcstDate) {
            timeLabel = `내일 ${hourNum}시`;
        }

        return {
            key: slot.key,
            fcstDate: slot.fcstDate,
            hour: hourNum,
            timeLabel,
            temp: slot.tmp !== null ? `${slot.tmp}°` : '-',
            icon,
            condition: label,
            pty: slot.pty,
            pop: slot.pop,
            amount,
            isWet
        };
    });
}

/**
 * 시간별 예보 목록에서 비/눈 시작·종료 구간을 한 줄 요약 문구로 만듭니다.
 */
export function summarizeHourlyWeather(hourlyForecast) {
    if (!Array.isArray(hourlyForecast) || hourlyForecast.length === 0) {
        return { text: '시간별 예보 준비 중', hasPrecipitation: false };
    }

    const wetSlots = hourlyForecast.filter((slot) => slot.isWet);
    if (wetSlots.length === 0) {
        return {
            text: `향후 ${hourlyForecast.length}시간 비·눈 소식 없음`,
            hasPrecipitation: false
        };
    }

    const firstWet = wetSlots[0];
    const lastWet = wetSlots[wetSlots.length - 1];
    const maxPop = wetSlots.reduce((max, s) => Math.max(max, s.pop || 0), 0);
    const hasSnow = wetSlots.some((s) => s.pty === '3');
    const hasMixed = wetSlots.some((s) => s.pty === '2');
    const precipType = hasSnow && !wetSlots.some((s) => s.pty === '1' || s.pty === '4')
        ? '눈'
        : (hasMixed || (hasSnow && wetSlots.some((s) => s.pty === '1' || s.pty === '4')))
            ? '비/눈'
            : '비';

    const rangeLabel = firstWet.key === lastWet.key
        ? firstWet.timeLabel
        : `${firstWet.timeLabel}~${lastWet.timeLabel}`;

    return {
        text: `${rangeLabel} ${precipType} 예보 (최대 ${maxPop}%)`,
        hasPrecipitation: true
    };
}
