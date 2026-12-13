// fetch-osint.mjs — Motore OSINT Globale (Cielo & Mare / USO) + Agente Verificatore IA (Gemini) + 8 Lingue
import fs from 'node:fs';

const RETENTION_DAYS = {
  0: 30,   // Eventi Spiegati: 30 giorni
  1: 60,   // Segnali Isolati: 60 giorni
  2: 365   // Eventi Aperti: 12 mesi (rinnovati solo su link realmente nuovi)
};
const MAX_ARCHIVE_EVENTS = 250;
const FILTER_VERSION = 2;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const FALLBACK_GEMINI_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash-lite'
];

// Filtro rumore calibrato: blocca politica, file governativi, film/giochi e spam crypto senza scartare orari o avvistamenti reali
const NOISE_REGEX = /\b(congress|congresso|congreso|congrès|kongress|senate|senato|senado|hearing|subcommittee|bill|legislation|whistleblower|pentagon|pentagono|pentágono|pentagone|aaro|dod|department of defense|declassif\w*|declassificat\w*|desclasific\w*|ufo files|uap files|new files|batch of|19\d{2}|archive|archivio|archivo|arquivo|audio recording\w*|seti|james webb|extraterrestrial life|alien life|vita aliena|vida extraterrestre|podcast|netflix|documentary|documentario|documental|documentaire|dokumentation|movie|película|filme|trailer|box office|novel|comic|video game|merch|alienware|ufo catcher|meme|joke|airdrop|memecoin|crypto|giveaway)\b|\$ufo\b/i;

const GAZETTEER = [
  // Nord America
  { keys: ['new jersey', 'toms river', 'atlantic city'], name: 'New Jersey, USA', lat: 40.058, lng: -74.406, region: 'NA' },
  { keys: ['new york', 'nyc', 'brooklyn', 'manhattan', 'long island'], name: 'New York, USA', lat: 40.713, lng: -74.006, region: 'NA' },
  { keys: ['los angeles', 'california', 'san diego', 'san francisco', 'socal'], name: 'California, USA', lat: 34.052, lng: -118.244, region: 'NA' },
  { keys: ['phoenix', 'arizona', 'tucson', 'sedona'], name: 'Arizona, USA', lat: 33.448, lng: -112.074, region: 'NA' },
  { keys: ['las vegas', 'nevada'], name: 'Nevada, USA', lat: 36.169, lng: -115.139, region: 'NA' },
  { keys: ['texas', 'austin', 'houston', 'dallas', 'san antonio'], name: 'Texas, USA', lat: 30.267, lng: -97.743, region: 'NA' },
  { keys: ['florida', 'miami', 'orlando', 'tampa'], name: 'Florida, USA', lat: 27.994, lng: -81.760, region: 'NA' },
  { keys: ['seattle', 'oregon', 'portland', 'washington state'], name: 'Pacific Northwest, USA', lat: 47.606, lng: -122.332, region: 'NA' },
  { keys: ['chicago', 'illinois', 'michigan', 'ohio', 'detroit'], name: 'Midwest, USA', lat: 41.878, lng: -87.630, region: 'NA' },
  { keys: ['colorado', 'denver', 'utah', 'new mexico', 'albuquerque'], name: 'Mountain West, USA', lat: 39.739, lng: -104.990, region: 'NA' },
  { keys: ['toronto', 'ontario', 'montreal', 'vancouver', 'canada', 'alberta', 'quebec', 'calgary'], name: 'Canada', lat: 43.653, lng: -79.383, region: 'NA' },
  { keys: ['mexico', 'mexico city', 'tijuana', 'guadalajara', 'monterrey', 'puebla', 'popocatepetl'], name: 'Mexico', lat: 19.433, lng: -99.133, region: 'NA' },
  // Artico & Antartide
  { keys: ['alaska', 'anchorage', 'fairbanks'], name: 'Alaska, USA', lat: 64.201, lng: -149.494, region: 'ARCTIC' },
  { keys: ['svalbard', 'arctic', 'greenland', 'iceland', 'reykjavik'], name: 'Arctic Circle', lat: 74.500, lng: 15.000, region: 'ARCTIC' },
  { keys: ['antarctica', 'antarctic', 'south pole', 'mcmurdo'], name: 'Antarctica', lat: -65.000, lng: -62.000, region: 'ANTARCTIC' },
  // Europa
  { keys: ['england', 'manchester', 'scotland', 'suffolk', 'lakenheath', 'wales', 'cornwall', 'birmingham', 'yorkshire', 'largs'], name: 'United Kingdom', lat: 52.486, lng: -1.890, region: 'EU' },
  { keys: ['ireland', 'dublin', 'cork', 'galway'], name: 'Ireland', lat: 53.350, lng: -6.260, region: 'EU' },
  { keys: ['milano', 'milan', 'lombardia', 'garda', 'torino', 'turin', 'venezia', 'venice', 'bologna', 'genova'], name: 'Nord Italia', lat: 45.464, lng: 9.190, region: 'EU' },
  { keys: ['roma', 'rome', 'napoli', 'naples', 'sicilia', 'sicily', 'palermo', 'sardegna', 'firenze'], name: 'Italia', lat: 41.903, lng: 12.496, region: 'EU' },
  { keys: ['paris', 'france', 'lyon', 'marseille', 'normandy', 'toulouse', 'bordeaux', 'bretagne'], name: 'France', lat: 48.857, lng: 2.352, region: 'EU' },
  { keys: ['madrid', 'barcelona', 'spain', 'españa', 'valencia', 'canary', 'tenerife', 'sevilla', 'galicia'], name: 'Spain', lat: 40.417, lng: -3.704, region: 'EU' },
  { keys: ['lisbon', 'lisboa', 'portugal', 'porto', 'azores', 'madeira'], name: 'Portugal', lat: 38.722, lng: -9.139, region: 'EU' },
  { keys: ['berlin', 'munich', 'münchen', 'germany', 'deutschland', 'ramstein', 'frankfurt', 'hamburg', 'köln'], name: 'Germany', lat: 51.166, lng: 10.452, region: 'EU' },
  { keys: ['zurich', 'switzerland', 'geneva', 'alps', 'austria', 'vienna', 'wien', 'tirol'], name: 'Alpine Region, EU', lat: 47.377, lng: 8.542, region: 'EU' },
  { keys: ['amsterdam', 'netherlands', 'holland', 'belgium', 'brussels', 'rotterdam', 'antwerp'], name: 'Benelux, EU', lat: 52.368, lng: 4.904, region: 'EU' },
  { keys: ['norway', 'oslo', 'hessdalen', 'sweden', 'stockholm', 'finland', 'denmark', 'copenhagen'], name: 'Nordics, EU', lat: 59.914, lng: 10.752, region: 'EU' },
  { keys: ['poland', 'warsaw', 'krakow', 'greece', 'athens', 'aegean', 'romania', 'ukraine'], name: 'Central/Eastern Europe', lat: 50.064, lng: 19.945, region: 'EU' },
  // Sud America
  { keys: ['brazil', 'brasil', 'sao paulo', 'são paulo', 'rio de janeiro', 'amazon', 'curitiba', 'porto alegre', 'minas gerais'], name: 'Brazil', lat: -23.551, lng: -46.633, region: 'SA' },
  { keys: ['argentina', 'buenos aires', 'patagonia', 'cordoba', 'mendoza', 'rosario'], name: 'Argentina', lat: -34.604, lng: -58.382, region: 'SA' },
  { keys: ['chile', 'santiago', 'atacama', 'peru', 'lima', 'colombia', 'bogota', 'medellin', 'ecuador', 'quito'], name: 'Andes / South America', lat: -23.650, lng: -70.400, region: 'SA' },
  // Asia-Pacifico & Medio Oriente
  { keys: ['japan', 'tokyo', 'osaka', 'okinawa', 'fukushima', 'hokkaido', '日本', '東京', '大阪', '沖縄', '北海道'], name: 'Japan', lat: 35.676, lng: 139.650, region: 'APAC' },
  { keys: ['south korea', 'seoul', 'busan', 'taiwan', 'taipei', 'philippines', 'manila', '한국', '서울', '부산', '台灣', '台北', '高雄'], name: 'East Asia', lat: 37.566, lng: 126.978, region: 'APAC' },
  { keys: ['india', 'mumbai', 'delhi', 'bangalore', 'himalayas', 'chennai'], name: 'India', lat: 20.594, lng: 78.963, region: 'APAC' },
  { keys: ['australia', 'sydney', 'melbourne', 'perth', 'brisbane', 'new zealand', 'auckland', 'wellington'], name: 'Australia / NZ', lat: -33.869, lng: 151.209, region: 'APAC' },
  { keys: ['hawaii', 'honolulu', 'maui', 'guam', 'pacific ocean'], name: 'Pacific Ocean', lat: 21.307, lng: -157.858, region: 'APAC' },
  { keys: ['turkey', 'istanbul', 'ankara', 'dubai', 'persian gulf', 'red sea'], name: 'Middle East / Med', lat: 38.963, lng: 35.243, region: 'APAC' },
  // Russia, Cina & Asia Orientale (Aereo & Marittimo)
  { keys: ['moscow', 'москва', 'st petersburg', 'санкт-петербург', 'murmansk', 'мурманск', 'barents sea', 'black sea', 'чёрное море'], name: 'European Russia / Seas', lat: 55.756, lng: 37.617, region: 'EU' },
  { keys: ['siberia', 'сибирь', 'novosibirsk', 'новосибирск', 'vladivostok', 'владивосток', 'kamchatka', 'камчатка', 'sea of okhotsk', 'охотское море'], name: 'Siberia / Far East Russia', lat: 43.115, lng: 131.885, region: 'APAC' },
  { keys: ['china', 'beijing', 'shanghai', 'shenzhen', 'guangzhou', 'hong kong', '中国', '北京', '上海', '深圳', '廣州', '香港'], name: 'China / Hong Kong', lat: 31.230, lng: 121.474, region: 'APAC' },
  { keys: ['south china sea', 'east china sea', 'sea of japan', 'yellow sea', 'kuril', '南海', '東海', '日本海', '台灣海峽'], name: 'East Asian Seas (USO)', lat: 26.000, lng: 125.000, region: 'APAC' },
  // Corridoi Marittimi (USO)
  { keys: ['mediterranean sea', 'mar mediterraneo', 'adriatic', 'tyrrhenian'], name: 'Mediterranean Sea', lat: 37.500, lng: 15.500, region: 'EU' },
  { keys: ['north sea', 'english channel', 'baltic sea', 'firth of clyde'], name: 'North Sea / Clyde, EU', lat: 55.500, lng: 3.000, region: 'EU' },
  { keys: ['atlantic ocean', 'bermuda', 'caribbean sea'], name: 'Atlantic Ocean', lat: 28.000, lng: -65.000, region: 'NA' }
];

function inferRegion(lat, lng) {
  if (lat >= 62) return 'ARCTIC';
  if (lat <= -58) return 'ANTARCTIC';
  if (lng >= -170 && lng <= -50 && lat >= 12) return 'NA';
  if (lng >= -90 && lng <= -32 && lat < 12) return 'SA';
  if (lng >= -25 && lng <= 45 && lat >= 32) return 'EU';
  return 'APAC';
}

function classify(text) {
  const low = String(text || '').toLowerCase();
  const m = low.match(/(starlink|spacex|falcon 9|rocket launch|drone show|weather balloon|meteor|bolide|fireball|debunk|hoax|cgi|fake|flare|aircraft|helicopter|satellite pass)/i);
  const isSea = /(ocean|sea|maritime|underwater|submerged|uso|navy ship|vessel|coast guard|offshore|submarine|mare|oceano|море|океан|подводн|不明潜水物体|不明潛水物|不明潜水物|海中|海面|海の上|海域|바다|해상|미확인잠수물체)/i.test(low);
  const isTrans = /(transmedium|emerged from water|into the ocean|entered the sea|из воды|в воду|海中から|海へ消え|海中飛出|潛入海中)/i.test(low);
  return {
    explained: Boolean(m),
    cause: m ? m[0] : null,
    domain: isTrans ? 'transmedium' : (isSea ? 'sea' : 'air')
  };
}

function cleanHeadline(rawTitle) {
  return String(rawTitle || '').replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, '').trim();
}

function geoNLP(text) {
  const raw = String(text || '').toLowerCase();
  const padded = ` ${raw} `;
  const hasCjkRegex = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

  for (const g of GAZETTEER) {
    for (const k of g.keys) {
      if (hasCjkRegex.test(k)) {
        if (raw.includes(k)) return g;
      } else if (
        padded.includes(` ${k} `) ||
        padded.includes(` ${k},`) ||
        padded.includes(` ${k}.`) ||
        padded.includes(`#${k}`)
      ) {
        return g;
      }
    }
  }
  return null;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html) {
  return decodeXmlEntities(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function safeFetch(url, options = {}) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 16000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,it;q=0.8',
        ...(options.headers || {})
      }
    });
    clearTimeout(id);
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${errBody.slice(0, 120)}`);
    }
    return res;
  } catch (e) {
    clearTimeout(id);
    throw e;
  }
}

async function getGDELT() {
  // Query compatta per evitare timeout sui server GDELT
  const qGeo = encodeURIComponent('(UFO OR UAP OR OVNI OR USO) (sighting OR spotted OR filmed)');
  const out = [];
  const now = Date.now();

  try {
    const geoUrl = `https://api.gdeltproject.org/api/v2/geo/geo?query=${qGeo}&format=GeoJSON&timespan=7d&maxpoints=35`;
    const data = await (await safeFetch(geoUrl)).json();
    const feats = Array.isArray(data?.features) ? data.features : [];

    feats.forEach((f, idx) => {
      const coords = f?.geometry?.coordinates;
      if (!Array.isArray(coords)) return;
      const lng = Number(coords[0]), lat = Number(coords[1]);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 81.5) return;

      const props = f.properties || {};
      const place = props.name || '';
      const html = String(props.html || '');
      const links = [];
      const re = /<a[^>]+href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html)) !== null && links.length < 4) {
        const href = m[1].trim();
        const title = cleanHeadline(stripTags(m[2]));
        if (href.startsWith('http') && title) links.push({ url: href, title, source: 'GDELT Press' });
      }
      const rawTitle = links[0]?.title || '';
      if (!rawTitle || NOISE_REGEX.test(rawTitle)) return;

      const sig = classify(`${rawTitle} ${place}`);
      const count = Math.max(Number(props.count) || 1, links.length, 1);
      const dt = new Date(now - (idx % 7) * MS_PER_DAY).toISOString();

      out.push({
        id: `GDELT-${Math.abs(Math.round(lat * 100))}-${Math.abs(Math.round(lng * 100))}-${idx}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat, lng,
        region: inferRegion(lat, lng),
        domain: sig.domain,
        state: sig.explained ? 0 : (count >= 2 ? 2 : 1),
        sources: count,
        channels: 'GDELT 2.0 Press',
        location: place || `${lat.toFixed(2)}, ${lng.toFixed(2)}`,
        rawTitle,
        rawSnippet: rawTitle,
        isWitness: false,
        links,
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });
    if (out.length > 0) return out;
  } catch {
    // Fallback immediato su GDELT DOC
  }

  const docUrl = `https://api.gdeltproject.org/api/v2/doc/doc?query=${qGeo}&mode=ArtList&maxrecords=25&timespan=7d&format=json`;
  const docData = await (await safeFetch(docUrl)).json();
  const articles = Array.isArray(docData?.articles) ? docData.articles : [];

  articles.forEach((art, idx) => {
    const title = cleanHeadline(art.title || '');
    const link = String(art.url || '').trim();
    if (!title || !link || NOISE_REGEX.test(title)) return;

    const geo = geoNLP(title);
    if (!geo && !GEMINI_API_KEY) return;

    const dt = new Date(now - (idx % 7) * MS_PER_DAY).toISOString();
    const sig = classify(title);
    out.push({
      id: `GDELT-DOC-${Date.now().toString(36).slice(-4)}-${idx + 1}`,
      date: dt, firstSeen: dt, lastSeen: dt,
      lat: geo ? geo.lat : 0,
      lng: geo ? geo.lng : 0,
      region: geo ? geo.region : 'NA',
      domain: sig.domain,
      state: sig.explained ? 0 : 1,
      sources: 1,
      channels: 'GDELT 2.0 Press',
      location: geo ? geo.name : 'Pending AI Geo',
      rawTitle: title.slice(0, 140),
      rawSnippet: title,
      isWitness: false,
      links: [{ url: link, title: title.slice(0, 80), source: art.domain || 'GDELT Press' }],
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  });
  return out;
}

function buildGoogleNewsUrl(query, hl, gl, ceid) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
}

async function getGoogleNews() {
  const feeds = [
    { url: buildGoogleNewsUrl('(UFO OR UAP OR USO OR "strange lights" OR "mystery drone") (spotted OR filmed OR witnesses OR sky OR ocean) -Pentagon -Congress -files -declassified when:7d', 'en-US', 'US', 'US:en'), label: 'Google News US' },
    { url: buildGoogleNewsUrl('(UFO OR UAP OR "strange lights") sighting -Pentagon -files when:7d', 'en-GB', 'GB', 'GB:en'), label: 'Google News UK' },
    { url: buildGoogleNewsUrl('(UFO OR UAP OR "luci strane" OR "oggetto volante") avvistamento -Pentagono -film when:7d', 'it', 'IT', 'IT:it'), label: 'Google News IT' },
    { url: buildGoogleNewsUrl('(OVNI OR UAP OR "luces extrañas") avistamiento -Pentágono -película when:7d', 'es', 'ES', 'ES:es'), label: 'Google News ES' },
    { url: buildGoogleNewsUrl('(OVNI OR PAN OR "lumières étranges") observation -Pentagone -film when:7d', 'fr', 'FR', 'FR:fr'), label: 'Google News FR' },
    { url: buildGoogleNewsUrl('(OVNI OR UAP OR "luzes estranhas") avistamento -Pentágono -filme when:7d', 'pt-BR', 'BR', 'BR:pt-419'), label: 'Google News BR' },
    { url: buildGoogleNewsUrl('(НЛО OR UAP OR "неизвестный объект" OR "подводный объект") (заметили OR сняли OR очевидцы OR море) -ВСУ -БПЛА -фильм when:7d', 'ru', 'RU', 'RU:ru'), label: 'Google News RU' },
    { url: buildGoogleNewsUrl('(UFO OR 未確認飛行物体 OR 不明潜水物体 OR 謎の光) (目撃 OR 撮影 OR 海) -映画 -アニメ when:7d', 'ja', 'JP', 'JP:ja'), label: 'Google News JP' },
    { url: buildGoogleNewsUrl('(UFO OR 미확인비행물체 OR 미확인잠수물체) (목격 OR 촬영 OR 바다) -영화 when:7d', 'ko', 'KR', 'KR:ko'), label: 'Google News KR' },
    { url: buildGoogleNewsUrl('(UFO OR 不明飛行物 OR 不明潛水物 OR 神秘光點) (目擊 OR 拍到 OR 海域) -電影 when:7d', 'zh-TW', 'TW', 'TW:zh-Hant'), label: 'Google News ZH/TW' }
  ];

  const feedResults = await Promise.allSettled(feeds.map(f => safeFetch(f.url).then(r => r.text()).then(xml => ({ xml, label: f.label }))));
  const seenLinks = new Set();
  const out = [];

  for (const res of feedResults) {
    if (res.status !== 'fulfilled') continue;
    const { xml, label } = res.value;
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];

    items.slice(0, 6).forEach((raw, idx) => {
      const fullTitle = stripTags((raw.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
      const title = cleanHeadline(fullTitle);
      const link = stripTags((raw.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
      if (!title || !link || seenLinks.has(link) || NOISE_REGEX.test(title)) return;
      seenLinks.add(link);

      const pubDate = stripTags((raw.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
      const descRaw = stripTags((raw.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
      const descClean = cleanHeadline(descRaw);
      const combinedText = descClean && descClean.toLowerCase() !== title.toLowerCase()
        ? `${title}. ${descClean}`
        : title;

      const geo = geoNLP(combinedText);
      if (!geo && !GEMINI_API_KEY) return;

      const dtObj = new Date(pubDate);
      const dt = (isNaN(dtObj.getTime()) ? new Date() : dtObj).toISOString();
      const sig = classify(combinedText);
      out.push({
        id: `GNEWS-${Date.now().toString(36).slice(-4)}-${out.length + idx + 1}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'NA',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: label,
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: title.slice(0, 140),
        rawSnippet: combinedText.slice(0, 420),
        isWitness: false,
        links: [{ url: link, title: title.slice(0, 80), source: label }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });
  }
  return out;
}

async function getReddit() {
  const out = [];
  const seenLinks = new Set();

  // 1. Endpoint pubblico Arctic Shift (mirror aperto dati Reddit in tempo reale non bloccato da AWS/GitHub IP)
  const arcticUrls = [
    { sub: 'UFOs', url: 'https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=UFOs&limit=25&sort=desc' },
    { sub: 'UAP', url: 'https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=UAP&limit=20&sort=desc' },
    { sub: 'aliens', url: 'https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=aliens&limit=15&sort=desc' }
  ];

  const asResults = await Promise.allSettled(
    arcticUrls.map(f =>
      safeFetch(f.url)
        .then(r => r.json())
        .then(data => ({ sub: f.sub, list: Array.isArray(data?.data) ? data.data : [] }))
    )
  );

  for (const res of asResults) {
    if (res.status !== 'fulfilled') continue;
    const { sub, list } = res.value;
    list.forEach((d, idx) => {
      const title = String(d.title || '').trim();
      const body = String(d.selftext || '').trim();
      if (!title || NOISE_REGEX.test(title)) return;

      const link = d.permalink ? `https://www.reddit.com${d.permalink}` : `https://www.reddit.com/r/${sub}/comments/${d.id || ''}`;
      if (seenLinks.has(link)) return;
      seenLinks.add(link);

      const combined = `${title}. ${body.slice(0, 320)}`;
      const geo = geoNLP(combined);
      if (!geo && !GEMINI_API_KEY) return;

      const dt = (d.created_utc ? new Date(Number(d.created_utc) * 1000) : new Date()).toISOString();
      const sig = classify(combined);

      out.push({
        id: `RDT-${d.id || `${sub}-${idx + 1}`}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'NA',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: `Reddit r/${sub}`,
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: title.slice(0, 140),
        rawSnippet: combined,
        isWitness: true,
        links: [{ url: link, title: `Reddit r/${sub} Report`, source: 'Reddit' }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });
  }
  if (out.length > 0) return out;

  // 2. Fallback PullPush
  const ppResults = await Promise.allSettled(
    ['UFOs', 'UAP'].map(sub =>
      safeFetch(`https://api.pullpush.io/reddit/search/submission/?subreddit=${sub}&size=20&sort=desc&sort_type=created_utc`)
        .then(r => r.json())
        .then(data => ({ sub, list: Array.isArray(data?.data) ? data.data : [] }))
    )
  );

  for (const res of ppResults) {
    if (res.status !== 'fulfilled') continue;
    const { sub, list } = res.value;
    list.forEach((d, idx) => {
      const title = String(d.title || '').trim();
      const body = String(d.selftext || '').trim();
      if (!title || NOISE_REGEX.test(title)) return;

      const combined = `${title}. ${body.slice(0, 320)}`;
      const geo = geoNLP(combined);
      if (!geo && !GEMINI_API_KEY) return;

      const dt = (d.created_utc ? new Date(d.created_utc * 1000) : new Date()).toISOString();
      const sig = classify(combined);
      const link = d.permalink ? `https://www.reddit.com${d.permalink}` : `https://www.reddit.com/r/${sub}`;

      out.push({
        id: `RDT-${d.id || `${sub}-${idx + 1}`}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'NA',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: `Reddit r/${sub}`,
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: title.slice(0, 140),
        rawSnippet: combined,
        isWitness: true,
        links: [{ url: link, title: `Reddit r/${sub} Report`, source: 'Reddit' }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });
  }
  return out;
}

async function getBluesky() {
  // Feed curati UAP/UFO e RSS pubblici ufficiali Bluesky (funzionano senza autenticazione dagli IP cloud)
  const feedUris = [
    'at://did:plc:5f723577363452546c386e66/app.bsky.feed.generator/uap',
    'at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot'
  ];

  // Feed RSS pubblici nativi di Bluesky per account OSINT/UAP attivi + ricerca feed generator
  const rssUrls = [
    'https://bsky.app/profile/uap.bsky.social/rss',
    'https://bsky.app/profile/ufos.bsky.social/rss',
    'https://bsky.app/profile/nuforc.bsky.social/rss',
    'https://bsky.app/profile/ufo-sightings.bsky.social/rss'
  ];

  const seenUris = new Set();
  const out = [];

  // 1. Interroga i Feed Generator pubblici su public.api.bsky.app
  const genSearch = await safeFetch('https://public.api.bsky.app/xrpc/app.bsky.unspecced.getPopularFeedGenerators?query=uap&limit=5')
    .then(r => r.json())
    .catch(() => ({ feeds: [] }));

  const discoveredUris = Array.isArray(genSearch?.feeds)
    ? genSearch.feeds.map(f => f.uri).filter(Boolean)
    : [];

  const allFeedUris = [...new Set([...discoveredUris, ...feedUris])].slice(0, 4);

  const feedResponses = await Promise.allSettled(
    allFeedUris.map(uri =>
      safeFetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=${encodeURIComponent(uri)}&limit=30`)
        .then(r => r.json())
    )
  );

  for (const res of feedResponses) {
    if (res.status !== 'fulfilled') continue;
    const feedItems = Array.isArray(res.value?.feed) ? res.value.feed : [];

    for (const item of feedItems) {
      const p = item?.post;
      if (!p?.uri || seenUris.has(p.uri)) continue;
      seenUris.add(p.uri);

      const mainText = String(p.record?.text || '').trim();
      const altText = Array.isArray(p.embed?.images)
        ? p.embed.images.map(img => img?.alt || '').filter(Boolean).join(' ')
        : String(p.embed?.alt || '');
      const fullText = `${mainText} ${altText}`.trim();

      if (!fullText || fullText.length < 24 || NOISE_REGEX.test(fullText)) continue;
      // Verifica pertinenza UAP/UFO/USO quando si legge un feed misto
      if (!/(ufo|uap|ovni|uso|sighting|strange light|glowing orb|flying object|未確認飛行物体|不明潜水物体|нло)/i.test(fullText)) continue;

      const geo = geoNLP(fullText);
      if (!geo && !GEMINI_API_KEY) continue;

      const dt = (p.record?.createdAt ? new Date(p.record.createdAt) : new Date()).toISOString();
      const sig = classify(fullText);
      const rkey = String(p.uri).split('/').pop() || Date.now().toString(36);
      const handle = p.author?.handle || '';
      const webUrl = handle ? `https://bsky.app/profile/${handle}/post/${rkey}` : 'https://bsky.app';

      out.push({
        id: `BSKY-${rkey}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'NA',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: 'Bluesky Witness Feed',
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: (mainText || fullText).slice(0, 120),
        rawSnippet: fullText.slice(0, 400),
        isWitness: true,
        links: [{ url: webUrl, title: 'Bluesky Public Report', source: 'Bluesky' }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    }
  }

  // 2. Integra anche i feed RSS pubblici Bluesky
  const rssResponses = await Promise.allSettled(rssUrls.map(u => safeFetch(u).then(r => r.text())));
  for (const res of rssResponses) {
    if (res.status !== 'fulfilled') continue;
    const items = res.value.match(/<item>[\s\S]*?<\/item>/gi) || [];
    items.slice(0, 10).forEach((raw, idx) => {
      const desc = stripTags((raw.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '');
      const link = stripTags((raw.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
      const pubDate = stripTags((raw.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
      if (!desc || desc.length < 24 || !link || seenUris.has(link) || NOISE_REGEX.test(desc)) return;
      seenUris.add(link);

      const geo = geoNLP(desc);
      if (!geo && !GEMINI_API_KEY) return;

      const dtObj = new Date(pubDate);
      const dt = (isNaN(dtObj.getTime()) ? new Date() : dtObj).toISOString();
      const sig = classify(desc);
      const rkey = link.split('/').pop() || `${idx}`;

      out.push({
        id: `BSKY-RSS-${rkey}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'NA',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: 'Bluesky Public RSS',
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: desc.slice(0, 120),
        rawSnippet: desc.slice(0, 400),
        isWitness: true,
        links: [{ url: link, title: 'Bluesky Public Report', source: 'Bluesky' }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });
  }

  return out;
}

async function getMastodon() {
  const tagUrls = [
    'https://mastodon.social/api/v1/timelines/tag/uap?limit=25',
    'https://mastodon.social/api/v1/timelines/tag/ufo?limit=25',
    'https://mastodon.social/api/v1/timelines/tag/uso?limit=20',
    'https://mastodon.social/api/v1/timelines/tag/ufosighting?limit=20',
    'https://mastodon.social/api/v1/timelines/tag/ovni?limit=20',
    'https://mas.to/api/v1/timelines/tag/uap?limit=20'
  ];
  const responses = await Promise.allSettled(tagUrls.map(u => safeFetch(u).then(r => r.json())));
  const seenIds = new Set();
  const out = [];

  for (const res of responses) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
    for (const p of res.value) {
      if (!p?.id || seenIds.has(p.id)) continue;
      seenIds.add(p.id);

      const text = stripTags(p.content || '');
      if (!text || text.length < 25 || NOISE_REGEX.test(text)) continue;
      const geo = geoNLP(text);
      if (!geo && !GEMINI_API_KEY) continue;

      const dt = (p.created_at ? new Date(p.created_at) : new Date()).toISOString();
      const sig = classify(text);

      out.push({
        id: `MAST-${p.id}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : 'EU',
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: 'Mastodon #UAP/#UFO/#USO',
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: text.slice(0, 120),
        rawSnippet: text.slice(0, 360),
        isWitness: true,
        links: p.url ? [{ url: p.url, title: 'Mastodon Fediverse', source: 'Mastodon' }] : [],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    }
  }
  return out;
}

// ============================================================================
// AGENTE VERIFICATORE IA CON AUTO-DISCOVERY MODELLO ATTIVO SULLA CHIAVE
// ============================================================================
async function discoverAvailableFlashModels() {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const res = await safeFetch(url);
    const data = await res.json();
    const list = Array.isArray(data?.models) ? data.models : [];
    const flashModels = list
      .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(name => /gemini/i.test(name) && /flash/i.test(name) && !/image|audio|tts|exp|omni/i.test(name))
      .sort((a, b) => b.localeCompare(a));
    return [...new Set([...flashModels, ...FALLBACK_GEMINI_MODELS])];
  } catch {
    return FALLBACK_GEMINI_MODELS;
  }
}

async function callGeminiWithFallback(prompt) {
  const candidateModels = await discoverAvailableFlashModels();
  let lastErr = null;
  for (const model of candidateModels) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
      const res = await safeFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      return { model, decisions: JSON.parse(rawText) };
    } catch (err) {
      lastErr = err;
      console.warn(`Model ${model} failed: ${err.message}`);
    }
  }
  throw lastErr || new Error('All Gemini models failed');
}

function normalizeMultilangField(obj, fallbackText) {
  const langs = ['it', 'en', 'es', 'pt', 'fr', 'ru', 'zh', 'ar'];
  const base = (obj && typeof obj === 'object' && (obj.en || obj.it)) ? (obj.en || obj.it) : fallbackText;
  const out = {};
  for (const code of langs) {
    out[code] = (obj && typeof obj[code] === 'string' && obj[code].trim()) ? obj[code].trim() : base;
  }
  return out;
}

async function verifyBatchWithGemini(candidates) {
  if (!GEMINI_API_KEY || candidates.length === 0) {
    return { usedAI: false, model: null, verified: candidates.filter(c => c.lat !== 0 || c.lng !== 0).map(finalizeWithoutAI) };
  }

  const batch = candidates.slice(0, 52).map((c, idx) => ({
    idx,
    source: c.channels,
    type: c.isWitness ? 'DIRECT_WITNESS_SOCIAL' : 'LOCAL_NEWS',
    text: c.rawSnippet.slice(0, 400)
  }));

  const prompt = `You are PYXIS, a strict OSINT geolocation and verification agent for RECENT aerial (UAP) and maritime/underwater (USO) sighting reports worldwide.
Analyze each candidate in the JSON array below and decide whether it describes a REAL, RECENT physical sky or sea/underwater sighting at a specific geographic location.

CRITICAL GEOLOCATION & REJECTION RULES:
1. PRIORITIZE DIRECT EYEWITNESS REPORTS ("DIRECT_WITNESS_SOCIAL" from Reddit, Bluesky, Mastodon) where someone describes seeing/filming anomalous lights or objects in the sky or in the sea/ocean. Also keep LOCAL_NEWS ONLY when it describes an actual recent eyewitness sighting in a specific town, coast, or sea sector.
2. REJECT (keep: false) if it is:
   - Pentagon/government file releases, declassifications, Congress hearings, scientific/NASA studies, podcasts, movies, memes, or opinions.
   - Routine military drone warfare news (e.g. Ukraine/Russia FPV/Shahed war drones) unless clearly described as an unidentified anomalous aerial/submerged phenomenon.
   - Historical cases (anything before 2025, e.g. 1952 Washington, Roswell, Rendlesham, 1997 Phoenix Lights).
   - Missing a specific local sighting location (city, town, village, beach, sea, strait, island, mountain, or local area).
3. NEVER USE PUBLISHER HEADQUARTERS OR GENERIC CAPITALS: Newspapers in Washington DC, New York, London, Moscow, Beijing, or Tokyo frequently report news from elsewhere. NEVER assign a capital city or generic country center unless the text explicitly states the eyewitness sighting occurred in that specific city/sea. If ambiguous or country-wide only, set "keep": false.
4. PRIVACY & COPYRIGHT RULE: Never include social media usernames/handles. Write an original, neutral, factual title (max 75 chars) and summary (1-2 concise neutral sentences, max 190 chars) WITHOUT copying phrasing from the source.
5. Translate BOTH title and summary accurately into all 8 languages: it, en, es, pt, fr, ru, zh, ar.
6. Classify state: 0 = conventional cause mentioned (Starlink, SpaceX, drone show, balloon, aircraft, meteor, hoax/debunk), 1 = single unconfirmed report, 2 = multiple witnesses/sources reported in the same area with no conventional cause.
7. Classify domain: "air", "sea" (maritime/underwater/USO), or "transmedium" (entering/exiting water).

Return ONLY a valid JSON array of objects with this exact schema:
[
  {
    "idx": 0,
    "keep": true,
    "locationName": "Exact Sighting City/Sea/Area, Country",
    "lat": 45.822,
    "lng": 10.785,
    "state": 1,
    "domain": "air",
    "cause": null,
    "title": { "it": "", "en": "", "es": "", "pt": "", "fr": "", "ru": "", "zh": "", "ar": "" },
    "summary": { "it": "", "en": "", "es": "", "pt": "", "fr": "", "ru": "", "zh": "", "ar": "" }
  }
]

CANDIDATES:
${JSON.stringify(batch)}`;

  try {
    const { model, decisions } = await callGeminiWithFallback(prompt);
    if (!Array.isArray(decisions)) throw new Error('Invalid AI JSON');

    const verified = [];
    for (const dec of decisions) {
      if (!dec || dec.keep !== true) continue;
      const orig = candidates[dec.idx];
      if (!orig) continue;
      const lat = Number(dec.lat);
      const lng = Number(dec.lng);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 81.5 || Math.abs(lng) > 180) continue;
      if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) continue;

      const locName = String(dec.locationName || orig.location).trim();
      const titleEn = String(dec.title?.en || orig.rawTitle);
      if (NOISE_REGEX.test(titleEn) || NOISE_REGEX.test(locName)) continue;
      if (/^(usa|united states|russia|china|japan|worldwide|global|unknown|earth)$/i.test(locName)) continue;

      const st = [0, 1, 2].includes(Number(dec.state)) ? Number(dec.state) : orig.state;
      const dom = ['air', 'sea', 'transmedium'].includes(dec.domain) ? dec.domain : orig.domain;

      verified.push({
        id: orig.id,
        date: orig.date,
        firstSeen: orig.firstSeen,
        lastSeen: orig.lastSeen,
        lat,
        lng,
        region: inferRegion(lat, lng),
        domain: dom,
        state: st,
        sources: orig.sources,
        channels: orig.channels,
        location: locName.slice(0, 80),
        title: normalizeMultilangField(dec.title, orig.rawTitle),
        summary: normalizeMultilangField(dec.summary, orig.rawTitle),
        links: orig.links,
        checks: {
          adsb: 'PENDING',
          ais: 'NONE',
          sat: dec.cause && /starlink|spacex|satellite|rocket/i.test(String(dec.cause)) ? `MATCH: ${dec.cause}` : 'NONE',
          weather: dec.cause ? `AI: ${String(dec.cause).slice(0, 32)}` : 'CLEAR'
        },
        isWitness: Boolean(orig.isWitness),
        aiVerified: true
      });
    }
    return { usedAI: true, model, verified, analyzed: batch.length };
  } catch (err) {
    console.warn('Gemini verifier failed, falling back to rules:', err.message);
    return { usedAI: false, model: null, error: err.message, verified: candidates.filter(c => c.lat !== 0 || c.lng !== 0).map(finalizeWithoutAI) };
  }
}

function finalizeWithoutAI(c) {
  return {
    id: c.id,
    date: c.date,
    firstSeen: c.firstSeen,
    lastSeen: c.lastSeen,
    lat: c.lat,
    lng: c.lng,
    region: c.region,
    domain: c.domain,
    state: c.state,
    sources: c.sources,
    channels: c.channels,
    location: c.location,
    title: c.rawTitle,
    summary: `OSINT report indexed via ${c.channels} near ${c.location}.`,
    links: c.links,
    checks: c.checks,
    isWitness: Boolean(c.isWitness),
    aiVerified: false
  };
}

function loadPreviousArchive() {
  try {
    if (!fs.existsSync('data.json')) return { filterVersion: 0, events: [] };
    const parsed = JSON.parse(fs.readFileSync('data.json', 'utf8'));
    if (!Array.isArray(parsed?.events)) return { filterVersion: 0, events: [] };
    return {
      filterVersion: Number(parsed?.filterVersion || 1),
      events: parsed.events.map(ev => ({
        ...ev,
        firstSeen: ev.firstSeen || ev.date || new Date().toISOString(),
        lastSeen: ev.lastSeen || ev.date || new Date().toISOString(),
        links: Array.isArray(ev.links) ? ev.links : []
      }))
    };
  } catch {
    return { filterVersion: 0, events: [] };
  }
}

function mergeAndExpireEvents(previousArchive, verifiedIncoming, aiIsActive, previousFilterVersion) {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const archive = (previousFilterVersion === FILTER_VERSION ? previousArchive : [])
    .filter(e => (!aiIsActive || e.aiVerified === true))
    .filter(e => {
      const t = typeof e.title === 'string' ? e.title : (e.title?.en || '');
      return !NOISE_REGEX.test(t) && !NOISE_REGEX.test(String(e.location || ''));
    })
    .map(e => ({ ...e, links: [...(e.links || [])] }));

  for (const item of verifiedIncoming) {
    const itemLinks = Array.isArray(item.links) ? item.links : [];
    const itemMs = new Date(item.date).getTime();

    const existing = archive.find(e => {
      const sameUrl = itemLinks.some(lk => e.links.some(ex => ex.url === lk.url));
      if (sameUrl) return true;
      const eMs = new Date(e.lastSeen || e.date).getTime();
      return Math.abs(eMs - itemMs) <= 14 * MS_PER_DAY && haversineKm(e.lat, e.lng, item.lat, item.lng) <= 85;
    });

    if (existing) {
      const genuinelyNewLinks = itemLinks.filter(lk => !existing.links.some(ex => ex.url === lk.url));
      if (genuinelyNewLinks.length > 0) {
        for (const lk of genuinelyNewLinks) {
          if (existing.links.length < 12) existing.links.push(lk);
        }
        existing.sources = Math.max(existing.sources + genuinelyNewLinks.length, existing.links.length);
        existing.lastSeen = nowIso;
        existing.date = nowIso;
        if (item.channels && !existing.channels.includes(item.channels.split(' ')[0])) {
          existing.channels = `${existing.channels} • ${item.channels}`;
        }
        if (item.state === 0) {
          existing.state = 0;
          existing.checks = item.checks || existing.checks;
        } else if (existing.state !== 0 && existing.sources >= 2) {
          existing.state = 2;
        }
      }
    } else {
      archive.push({
        ...item,
        firstSeen: item.firstSeen || item.date || nowIso,
        lastSeen: item.lastSeen || item.date || nowIso
      });
    }
  }

  const active = archive.filter(ev => {
    const maxDays = RETENTION_DAYS[ev.state] ?? 60;
    const refMs = new Date(ev.lastSeen || ev.date).getTime();
    if (!isFinite(refMs)) return false;
    return (nowMs - refMs) <= maxDays * MS_PER_DAY;
  });

  active.sort((a, b) => new Date(b.lastSeen || b.date).getTime() - new Date(a.lastSeen || a.date).getTime());
  return active.slice(0, MAX_ARCHIVE_EVENTS);
}

function geoPriorityScore(item) {
  let score = 0;
  if (item.isWitness) score += 6;
  if (item.lat !== 0 || item.lng !== 0) score += 5;
  const txt = `${item.rawTitle} ${item.rawSnippet}`;
  if (/\b(i saw|we saw|i filmed|just saw|spotted|filmed|witnessed|sighting|avvistat\w*|avistad\w*|observé|gesichtet|video|footage)\b/i.test(txt)) score += 3;
  if (/\b(in|near|over|above|off|at|sopra|vicino|a|en|cerca de|sobre|em|perto de|près de|au-dessus)\s+[A-ZÀ-Ü][a-zà-ü]{2,}/u.test(txt)) score += 3;
  return score;
}

function interleaveFreshCandidates(listsBySource, knownUrls) {
  // listsBySource: [0: reddit, 1: bluesky, 2: mastodon, 3: gdelt, 4: gnews]
  const queues = listsBySource.map(list =>
    list
      .filter(item => Array.isArray(item.links) && item.links.some(lk => lk.url && !knownUrls.has(lk.url)))
      .sort((a, b) => geoPriorityScore(b) - geoPriorityScore(a))
  );
  // 2 slot per turno ai testimoni diretti (Reddit/Bluesky/Mastodon) e 1 slot alle news
  const schedule = [0, 1, 2, 0, 1, 3, 4];
  const interleaved = [];
  let added = true;
  while (added) {
    added = false;
    for (const idx of schedule) {
      const q = queues[idx];
      if (q && q.length > 0) {
        interleaved.push(q.shift());
        added = true;
      }
    }
  }
  return interleaved;
}

async function run() {
  const prev = loadPreviousArchive();
  const previousArchive = prev.filterVersion === FILTER_VERSION ? prev.events : [];
  const knownUrls = new Set();
  previousArchive
    .filter(ev => ev.aiVerified === true)
    .forEach(ev => (ev.links || []).forEach(lk => { if (lk?.url) knownUrls.add(lk.url); }));

  const results = await Promise.allSettled([getReddit(), getBluesky(), getMastodon(), getGDELT(), getGoogleNews()]);
  const names = ['reddit', 'bluesky', 'mastodon', 'gdelt', 'gnews'];
  const sources = {};
  const listsBySource = [];

  results.forEach((r, i) => {
    const key = names[i];
    if (r.status === 'fulfilled') {
      sources[key] = { ok: true, count: r.value.length };
      listsBySource.push(r.value);
    } else {
      sources[key] = { ok: false, count: 0, error: String(r.reason?.message || 'err') };
      listsBySource.push([]);
    }
  });

  // Priorità massima alle testimonianze dirette: Reddit, Bluesky e Mastodon prima delle news
  const freshCandidates = interleaveFreshCandidates(listsBySource, knownUrls);

  const aiResult = await verifyBatchWithGemini(freshCandidates);
  const mergedEvents = mergeAndExpireEvents(previousArchive, aiResult.verified, aiResult.usedAI, prev.filterVersion);

  const payload = {
    filterVersion: FILTER_VERSION,
    updatedAt: new Date().toISOString(),
    aiVerifier: {
      enabled: Boolean(GEMINI_API_KEY),
      usedInRun: aiResult.usedAI,
      model: aiResult.model || null,
      analyzedNew: aiResult.analyzed || 0,
      keptNew: aiResult.verified.length,
      error: aiResult.error || null
    },
    retentionDays: RETENTION_DAYS,
    sources,
    events: mergedEvents
  };

  fs.writeFileSync('data.json', JSON.stringify(payload, null, 2));
  console.log(`Saved ${payload.events.length} events (AI used: ${aiResult.usedAI}, model: ${aiResult.model}, fresh: ${freshCandidates.length} -> kept: ${aiResult.verified.length})`);
}

run();
