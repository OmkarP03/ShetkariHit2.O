export interface WeatherDay {
  date: string;
  high: number | null;
  low: number | null;
  precipitation: number | null;
  probability: number | null;
  wind: number | null;
}

export async function fetchWeather(latitude: number, longitude: number, signal: AbortSignal): Promise<WeatherDay[]> {
  const params = new URLSearchParams({
    latitude: latitude.toFixed(3), longitude: longitude.toFixed(3), timezone: 'Asia/Kolkata',
    forecast_days: '7',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
  if (!response.ok) throw new Error('Weather request failed.');
  const { daily } = await response.json();
  if (!Array.isArray(daily?.time) || !daily.time.length) throw new Error('Weather forecast is unavailable.');
  const metric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
  return daily.time.map((date: string, index: number) => ({
    date,
    high: metric(daily.temperature_2m_max?.[index]),
    low: metric(daily.temperature_2m_min?.[index]),
    precipitation: metric(daily.precipitation_sum?.[index]),
    probability: metric(daily.precipitation_probability_max?.[index]),
    wind: metric(daily.wind_speed_10m_max?.[index]),
  }));
}
