import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n';
import Icon from '@/components/WorkspaceIcon';
import { fetchWeather, type WeatherDay } from '@/services/weather';

const cities = [
  ['Akola', 'अकोला', 20.71, 77.00], ['Amravati', 'अमरावती', 20.93, 77.75],
  ['Beed', 'बीड', 18.99, 75.76], ['Buldhana', 'बुलढाणा', 20.53, 76.18],
  ['Chandrapur', 'चंद्रपूर', 19.95, 79.30], ['Chhatrapati Sambhajinagar', 'छत्रपती संभाजीनगर', 19.88, 75.34],
  ['Dhule', 'धुळे', 20.90, 74.77], ['Hingoli', 'हिंगोली', 19.72, 77.15],
  ['Jalgaon', 'जळगाव', 21.01, 75.56], ['Jalna', 'जालना', 19.84, 75.89],
  ['Latur', 'लातूर', 18.40, 76.56], ['Nagpur', 'नागपूर', 21.15, 79.09],
  ['Nanded', 'नांदेड', 19.14, 77.32], ['Nashik', 'नाशिक', 20.00, 73.79],
  ['Parbhani', 'परभणी', 19.27, 76.77], ['Pune', 'पुणे', 18.52, 73.86],
  ['Solapur', 'सोलापूर', 17.66, 75.91], ['Wardha', 'वर्धा', 20.74, 78.60],
  ['Washim', 'वाशिम', 20.11, 77.13], ['Yavatmal', 'यवतमाळ', 20.39, 78.12],
] as const;

export default function Weather() {
  const { t, lang } = useI18n();
  const [city, setCity] = useState(3);
  const [location, setLocation] = useState<{ latitude: number; longitude: number }>();
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [, , cityLat, cityLon] = cities[city];
  const latitude = location?.latitude ?? cityLat;
  const longitude = location?.longitude ?? cityLon;
  const key = `${latitude}/${longitude}/${retry}`;
  const [result, setResult] = useState<{ key: string; days?: WeatherDay[] }>();

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let active = true;
    fetchWeather(latitude, longitude, controller.signal).then((days) => {
      if (active) setResult({ key, days });
    }).catch(() => {
      if (active) setResult({ key });
    }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [key, latitude, longitude]);

  function useLocation() {
    if (!navigator.geolocation) { setLocationError(true); return; }
    setLocating(true);
    setLocationError(false);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocation({ latitude: coords.latitude, longitude: coords.longitude });
      setLocating(false);
    }, () => { setLocationError(true); setLocating(false); }, { timeout: 10000, maximumAge: 300000 });
  }

  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const date = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const formatDay = (value: string) => date.format(new Date(value + 'T00:00:00Z'));
  const measure = (value: number | null, unit: string) => value === null ? '—'
    : value.toLocaleString(locale, { maximumFractionDigits: 1 }) + unit;

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('workspace.weather')}</h1><p>{t('farmWeather.subtitle')}</p></div>
        <a className="detail-link" target="_blank" rel="noreferrer" href="https://open-meteo.com/">{t('farmWeather.source')}<Icon name="arrow" /></a>
      </header>
      <section className="white-card">
        <div className="field-grid weather-controls">
          <label><span>{t('farmWeather.city')}</span>
            <select disabled={locating} value={location ? 'location' : city} onChange={(event) => {
              setLocation(undefined); setLocationError(false); setCity(Number(event.target.value));
            }}>
              {location && <option value="location">{t('farmWeather.myLocation')}</option>}
              {cities.map(([en, mr], index) => <option key={en} value={index}>{lang === 'mr' ? mr : en}</option>)}
            </select>
          </label>
          <button type="button" className="detail-link" onClick={useLocation} disabled={locating}>
            <Icon name="pin" />{t(locating ? 'common.loading' : 'farmWeather.useLocation')}
          </button>
        </div>
        {locationError && <p role="alert" className="mt-3 text-sm text-danger">{t('farmWeather.locationError')}</p>}
      </section>

      {result?.key !== key ? <p className="mt-4" role="status">{t('common.loading')}</p> : result.days ? (
        <div className="weather-grid">
          {result.days.map((day, index) => (
            <article key={day.date} className={`white-card weather-day ${index === 0 ? 'weather-first' : ''}`}>
              <h2><Icon name="weather" /><time dateTime={day.date}>{formatDay(day.date)}</time></h2>
              <p className="weather-temperature">{measure(day.high, '°')} <span>/ {measure(day.low, '°')}</span></p>
              <dl>
                <div><dt>{t('farmWeather.rain')}</dt><dd>{measure(day.precipitation, ' mm')}</dd></div>
                <div><dt>{t('farmWeather.probability')}</dt><dd>{measure(day.probability, '%')}</dd></div>
                <div><dt>{t('farmWeather.wind')}</dt><dd>{measure(day.wind, ' km/h')}</dd></div>
              </dl>
            </article>
          ))}
        </div>
      ) : <section className="notice-card error-notice" role="alert">
        <p>{t('farmWeather.error')}</p><button className="detail-link mt-3" onClick={() => setRetry(retry + 1)}>{t('forecast.retry')}</button>
      </section>}
    </div>
  );
}
