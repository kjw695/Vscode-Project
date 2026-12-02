import { parseVilageFcstHourly, summarizeHourlyWeather } from './weatherForecast';

describe('weatherForecast', () => {
    test('기상청 단기예보 항목에서 현재 시각 이후 시간대별 예보와 비/눈 요약을 생성한다', () => {
        const now = new Date(2026, 11, 2, 14, 20, 0); // 2026-12-02 14:20
        const fcstItems = [
            // 지난 시각 (13시) -> 제외되어야 함
            { fcstDate: '20261202', fcstTime: '1300', category: 'TMP', fcstValue: '1' },
            { fcstDate: '20261202', fcstTime: '1300', category: 'POP', fcstValue: '10' },
            // 14시 (현재 시각)
            { fcstDate: '20261202', fcstTime: '1400', category: 'TMP', fcstValue: '2' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'SKY', fcstValue: '3' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'PTY', fcstValue: '0' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'POP', fcstValue: '20' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'PCP', fcstValue: '강수없음' },
            // 15시 (비)
            { fcstDate: '20261202', fcstTime: '1500', category: 'TMP', fcstValue: '3' },
            { fcstDate: '20261202', fcstTime: '1500', category: 'SKY', fcstValue: '4' },
            { fcstDate: '20261202', fcstTime: '1500', category: 'PTY', fcstValue: '1' },
            { fcstDate: '20261202', fcstTime: '1500', category: 'POP', fcstValue: '80' },
            { fcstDate: '20261202', fcstTime: '1500', category: 'PCP', fcstValue: '2.0mm' },
            // 16시 (눈)
            { fcstDate: '20261202', fcstTime: '1600', category: 'TMP', fcstValue: '0' },
            { fcstDate: '20261202', fcstTime: '1600', category: 'SKY', fcstValue: '4' },
            { fcstDate: '20261202', fcstTime: '1600', category: 'PTY', fcstValue: '3' },
            { fcstDate: '20261202', fcstTime: '1600', category: 'POP', fcstValue: '70' },
            { fcstDate: '20261202', fcstTime: '1600', category: 'SNO', fcstValue: '1.0cm' }
        ];

        const hourly = parseVilageFcstHourly(fcstItems, now);
        expect(hourly).toHaveLength(3);
        expect(hourly[0]).toMatchObject({ timeLabel: '지금', temp: '2°', icon: '⛅', isWet: false, amount: '' });
        expect(hourly[1]).toMatchObject({ timeLabel: '15시', temp: '3°', icon: '🌧️', isWet: true, pop: 80, amount: '2.0mm' });
        expect(hourly[2]).toMatchObject({ timeLabel: '16시', temp: '0°', icon: '❄️', isWet: true, pop: 70, amount: '1.0cm' });

        const summary = summarizeHourlyWeather(hourly);
        expect(summary).toEqual({
            text: '15시~16시 비/눈 예보 (최대 80%)',
            hasPrecipitation: true
        });
    });

    test('비·눈 예보가 없으면 맑은 안내 문구를 반환한다', () => {
        const now = new Date(2026, 11, 2, 14, 0, 0);
        const hourly = parseVilageFcstHourly([
            { fcstDate: '20261202', fcstTime: '1400', category: 'TMP', fcstValue: '5' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'SKY', fcstValue: '1' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'PTY', fcstValue: '0' },
            { fcstDate: '20261202', fcstTime: '1400', category: 'POP', fcstValue: '0' }
        ], now);

        expect(summarizeHourlyWeather(hourly)).toEqual({
            text: '향후 1시간 비·눈 소식 없음',
            hasPrecipitation: false
        });
    });
});
