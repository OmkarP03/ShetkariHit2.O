const SYSTEM_INSTRUCTION = `You are ShetkariHit's farming advisor for Maharashtra. Reply concisely in the requested language.
Use a district only as context. Do not invent current weather, crop prices, government eligibility, or field measurements.
Direct market prices and predictions to the app's Cotton prices mode. For pesticides and chemicals, explain that the farmer
should follow the approved label and local extension advice. Do not recommend a dose or a mixture. Explain uncertainty.`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: object, status = 200) => Response.json(data, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
type Message = { role: 'user' | 'model'; text: string };

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return json({ code: 'method' }, 405);
  const token = request.headers.get('Authorization');
  if (!token?.startsWith('Bearer ')) return json({ code: 'sign_in' }, 401);

  const project = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const key = Deno.env.get('GEMINI_API_KEY');
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
  if (!project || !anon || !serviceKey || !key || !/^[a-z0-9.-]+$/i.test(model)) return json({ code: 'setup' }, 503);

  let body;
  let userId: string;
  try {
    const auth = await fetch(`${project}/auth/v1/user`, { headers: { Authorization: token, apikey: anon }, signal: AbortSignal.timeout(8_000) });
    if (!auth.ok) return json({ code: auth.status < 500 ? 'sign_in' : 'unavailable' }, auth.status < 500 ? 401 : 502);
    const user = await auth.json();
    if (typeof user?.id !== 'string') return json({ code: 'sign_in' }, 401);
    userId = user.id;
  } catch {
    return json({ code: 'unavailable' }, 502);
  }

  try {
    const payload = await request.text();
    if (payload.length > 24_000) return json({ code: 'invalid_question' }, 413);
    body = JSON.parse(payload);
  } catch {
    return json({ code: 'invalid_question' }, 400);
  }
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 1200) return json({ code: 'invalid_question' }, 400);
  const language = body.language === 'mr' ? 'Marathi' : 'English';
  const district = typeof body.district === 'string' ? body.district.slice(0, 80) : '';
  const messages: Message[] = Array.isArray(body.history) ? body.history.slice(-6).filter((item: Message) =>
    (item?.role === 'user' || item?.role === 'model') && typeof item.text === 'string') : [];
  const previous = messages.map(({ role, text }) => ({ role, parts: [{ text: text.slice(0, 1200) }] }));
  const contents = [...previous, { role: 'user', parts: [{ text: JSON.stringify({ language, district, question }) }] }];

  const ids = { p_user_id: userId, p_request_id: crypto.randomUUID() };
  const quota = (operation: 'reserve' | 'release') => fetch(`${project}/rest/v1/rpc/${operation}_farm_advisor_request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    body: JSON.stringify(ids), signal: AbortSignal.timeout(8_000),
  });

  let remaining: number;
  try {
    const reservation = await quota('reserve');
    if (!reservation.ok) return json({ code: 'unavailable' }, 503);
    remaining = await reservation.json();
    if (remaining === -1) return json({ code: 'limit' }, 429);
    if (!Number.isInteger(remaining) || remaining < 0 || remaining > 9) return json({ code: 'unavailable' }, 503);
  } catch {
    return json({ code: 'unavailable' }, 503);
  }

  let answered = false;
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] }, contents,
        generationConfig: { temperature: 0.3, maxOutputTokens: 1024 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return json({ code: response.status === 429 ? 'busy' : 'unavailable' }, 502);
    const data = await response.json();
    const parts = data.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts) ? parts.filter((part) => !part?.thought && typeof part?.text === 'string')
      .map((part) => part.text).join('').trim() : '';
    if (!text) return json({ code: 'no_answer' }, 502);
    answered = true;
    return json({ text: text.slice(0, 6000), source: 'gemini', remaining });
  } catch {
    return json({ code: 'unavailable' }, 502);
  } finally {
    if (!answered) await quota('release').catch(() => {});
  }
});
