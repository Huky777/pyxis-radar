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

// Filtro rumore calibrato (Latino + Russo + Giapponese + Cinese + Coreano):
// blocca politica, file governativi, film/giochi, droni bellici di routine e spam crypto senza scartare avvistamenti reali
const NOISE_REGEX = /\b(congress|congresso|congreso|congrès|kongress|senate|senato|senado|hearing|subcommittee|bill|legislation|whistleblower|pentagon|pentagono|pentágono|pentagone|aaro|dod|department of defense|declassif\w*|declassificat\w*|desclasific\w*|ufo files|uap files|new files|batch of|19\d{2}|archive|archivio|archivo|arquivo|audio recording\w*|seti|james webb|extraterrestrial life|alien life|vita aliena|vida extraterrestre|podcast|netflix|documentary|documentario|documental|documentaire|dokumentation|movie|película|filme|trailer|box office|novel|comic|video game|merch|alienware|ufo catcher|meme|joke|airdrop|memecoin|crypto|giveaway)\b|\$ufo\b|(?:фильм|сериал|кино|видеоигр|бпла|всу|пво|映画|アニメ|ゲーム|ドラマ|电影|電影|游戏|遊戲|动漫|動漫|영화|애니|게임)/i;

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
  // Giappone, Corea, Taiwan & Asia-Pacifico
  { keys: ['japan', 'tokyo', 'osaka', 'okinawa', 'fukushima', 'hokkaido', 'yokohama', 'nagoya', 'kyoto', 'fukuoka', 'sapporo', 'kobe', 'sendai', 'nagasaki', '日本', '東京', '大阪', '沖縄', '北海道', '横浜', '名古屋', '京都', '福岡', '札幌', '神戸', '仙台', '長崎', '神奈川', '千葉', '静岡'], name: 'Japan', lat: 35.676, lng: 139.650, region: 'APAC' },
  { keys: ['south korea', 'seoul', 'busan', 'incheon', 'jeju', 'daegu', 'taiwan', 'taipei', 'kaohsiung', 'philippines', 'manila', '한국', '서울', '부산', '인천', '제주', '대구', '台灣', '台湾', '台北', '高雄', '台中'], name: 'East Asia', lat: 37.566, lng: 126.978, region: 'APAC' },
  { keys: ['india', 'mumbai', 'delhi', 'bangalore', 'himalayas', 'chennai'], name: 'India', lat: 20.594, lng: 78.963, region: 'APAC' },
  { keys: ['australia', 'sydney', 'melbourne', 'perth', 'brisbane', 'new zealand', 'auckland', 'wellington'], name: 'Australia / NZ', lat: -33.869, lng: 151.209, region: 'APAC' },
  { keys: ['hawaii', 'honolulu', 'maui', 'guam', 'pacific ocean'], name: 'Pacific Ocean', lat: 21.307, lng: -157.858, region: 'APAC' },
  { keys: ['turkey', 'istanbul', 'ankara', 'dubai', 'persian gulf', 'red sea'], name: 'Middle East / Med', lat: 38.963, lng: 35.243, region: 'APAC' },
  // Russia, Cina & Mari Orientali (Aereo & Marittimo / USO)
  { keys: ['moscow', 'москва', 'st petersburg', 'санкт-петербург', 'murmansk', 'мурманск', 'sochi', 'сочи', 'kazan', 'казань', 'kaliningrad', 'калининград', 'barents sea', 'black sea', 'чёрное море', 'черное море', 'баренцево море'], name: 'European Russia / Seas', lat: 55.756, lng: 37.617, region: 'EU' },
  { keys: ['siberia', 'сибирь', 'novosibirsk', 'новосибирск', 'ekaterinburg', 'екатеринбург', 'irkutsk', 'иркутск', 'baikal', 'байкал', 'ural', 'урал', 'vladivostok', 'владивосток', 'kamchatka', 'камчатка', 'sakhalin', 'сахалин', 'sea of okhotsk', 'охотское море'], name: 'Siberia / Far East Russia', lat: 43.115, lng: 131.885, region: 'APAC' },
  { keys: ['china', 'beijing', 'shanghai', 'shenzhen', 'guangzhou', 'hong kong', 'chengdu', 'chongqing', 'wuhan', 'hangzhou', 'nanjing', 'tianjin', 'xian', 'qingdao', 'dalian', 'xiamen', 'hainan', 'sanya', '中国', '中國', '北京', '上海', '深圳', '广州', '廣州', '香港', '成都', '重庆', '重慶', '武汉', '武漢', '杭州', '南京', '天津', '西安', '青岛', '青島', '大连', '大連', '厦门', '廈門', '海南', '三亚', '三亞'], name: 'China / Hong Kong', lat: 31.230, lng: 121.474, region: 'APAC' },
  { keys: ['south china sea', 'east china sea', 'sea of japan', 'yellow sea', 'bohai', 'kuril', '南海', '东海', '東海', '黄海', '黃海', '渤海', '日本海', '台湾海峡', '台灣海峽'], name: 'East Asian Seas (USO)', lat: 26.000, lng: 125.000, region: 'APAC' },
  // Corridoi Marittimi Occidentali (USO)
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
  const m = low.match(/(starlink|spacex|falcon 9|rocket launch|drone show|weather balloon|meteor|bolide|fireball|debunk|hoax|cgi|fake|flare|aircraft|helicopter|satellite pass|старлинк|метеор|болид|спутник|ракета|スターリンク|流星|火球|隕石|ドローンショー|人工衛星|星链|星鏈|火流星|无人机表演|無人機表演|火箭发射|火箭發射|스타링크|유성|화구|드론쇼)/i);
  const isSea = /(ocean|sea|maritime|underwater|submerged|uso|navy ship|vessel|coast guard|offshore|submarine|mare|oceano|mer |océan|sous-marin|море|океан|подводн|不明潜水物体|不明潛水物|不明潜水物|海中|海面|海の上|海域|沖合|水下|潜航|潛航|바다|해상|미확인잠수물체)/i.test(low);
  const isTrans = /(transmedium|emerged from water|into the ocean|entered the sea|uscito dal mare|salió del mar|из воды|в воду|海中から|海へ消え|海中飛出|海中飞出|潛入海中|潜入海中|바다에서 솟아|바다로 들어가)/i.test(low);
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

// ============================================================================
// 1. GDELT 2.0 (GEO + FALLBACK DOC)
// ============================================================================
async function getGDELT() {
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

// ============================================================================
// 2. GOOGLE NEWS RSS (11 EDIZIONI: LATINO + RU + JP + ZH-CN + ZH-TW + KR)
// ============================================================================
function buildGoogleNewsUrl(query, hl, gl, ceid) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
}

async function getGoogleNews() {
  const feeds = [
    { url: buildGoogleNewsUrl('(UFO OR UAP OR USO OR "strange lights" OR "mystery drone") (spotted OR filmed OR witnesses OR sky OR ocean) -Pentagon -Congress -files -declassified when:7d', 'en-US', 'US', 'US:en'), label: 'Google News US', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(UFO OR UAP OR "strange lights") sighting -Pentagon -files when:7d', 'en-GB', 'GB', 'GB:en'), label: 'Google News UK', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(UFO OR UAP OR "luci strane" OR "oggetto volante") avvistamento -Pentagono -film when:7d', 'it', 'IT', 'IT:it'), label: 'Google News IT', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(OVNI OR UAP OR "luces extrañas") avistamiento -Pentágono -película when:7d', 'es', 'ES', 'ES:es'), label: 'Google News ES', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(OVNI OR PAN OR "lumières étranges") observation -Pentagone -film when:7d', 'fr', 'FR', 'FR:fr'), label: 'Google News FR', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(OVNI OR UAP OR "luzes estranhas") avistamento -Pentágono -filme when:7d', 'pt-BR', 'BR', 'BR:pt-419'), label: 'Google News BR', langGroup: 'latin' },
    { url: buildGoogleNewsUrl('(НЛО OR UAP OR "неизвестный объект" OR "подводный объект" OR "странные огни") (заметили OR сняли OR очевидцы OR небе OR море) -ВСУ -БПЛА -ПВО -фильм when:7d', 'ru', 'RU', 'RU:ru'), label: 'Google News RU', langGroup: 'east' },
    { url: buildGoogleNewsUrl('(UFO OR 未確認飛行物体 OR 不明潜水物体 OR 謎の光 OR 発光体) (目撃 OR 撮影 OR 上空 OR 夜空 OR 海) -映画 -アニメ -ゲーム when:7d', 'ja', 'JP', 'JP:ja'), label: 'Google News JP', langGroup: 'east' },
    { url: buildGoogleNewsUrl('(UFO OR 不明飞行物 OR 不明潜水物 OR 神秘光点) (目击 OR 拍到 OR 上空 OR 海域) -电影 -游戏 when:7d', 'zh-CN', 'CN', 'CN:zh-Hans'), label: 'Google News ZH/CN', langGroup: 'east' },
    { url: buildGoogleNewsUrl('(UFO OR 不明飛行物 OR 不明潛水物 OR 神秘光點) (目擊 OR 拍到 OR 上空 OR 海域) -電影 -遊戲 when:7d', 'zh-TW', 'TW', 'TW:zh-Hant'), label: 'Google News ZH/TW', langGroup: 'east' },
    { url: buildGoogleNewsUrl('(UFO OR 미확인비행물체 OR 미확인잠수물체) (목격 OR 촬영 OR 바다) -영화 -게임 when:7d', 'ko', 'KR', 'KR:ko'), label: 'Google News KR', langGroup: 'east' }
  ];

  const feedResults = await Promise.allSettled(
    feeds.map(f => safeFetch(f.url).then(r => r.text()).then(xml => ({ xml, label: f.label, langGroup: f.langGroup })))
  );
  const seenLinks = new Set();
  const buckets = [];

  for (const res of feedResults) {
    if (res.status !== 'fulfilled') continue;
    const { xml, label, langGroup } = res.value;
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const bucket = [];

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
      bucket.push({
        id: `GNEWS-${Date.now().toString(36).slice(-4)}-${buckets.length + 1}-${idx + 1}`,
        date: dt, firstSeen: dt, lastSeen: dt,
        lat: geo ? geo.lat : 0,
        lng: geo ? geo.lng : 0,
        region: geo ? geo.region : (langGroup === 'east' ? 'APAC' : 'NA'),
        domain: sig.domain,
        state: sig.explained ? 0 : 1,
        sources: 1,
        channels: label,
        langGroup,
        location: geo ? geo.name : 'Pending AI Geo',
        rawTitle: title.slice(0, 140),
        rawSnippet: combinedText.slice(0, 420),
        isWitness: false,
        links: [{ url: link, title: title.slice(0, 80), source: label }],
        checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
      });
    });

    if (bucket.length > 0) buckets.push(bucket);
  }

  // Rotazione round-robin tra i feed per visibilità equilibrata a tutte le lingue
  const out = [];
  let added = true;
  while (added) {
    added = false;
    for (const b of buckets) {
      if (b.length > 0) {
        out.push(b.shift());
        added = true;
      }
    }
  }
  return out;
}

// ============================================================================
// 3. REDDIT (MULTI-ENDPOINT ANTI-BLOCCO: ARCTIC SHIFT + PULLPUSH + RSS)
// ============================================================================
async function getReddit() {
  const out = [];
  const seenIds = new Set();
  const subs = ['UFOs', 'UAP', 'aliens', 'HighStrangeness'];

  function pushRedditPost({ idSlug, sub, title, body, link, dtIso }) {
    if (!title || !link || NOISE_REGEX.test(title)) return;
    const dedupKey = idSlug || link;
    if (seenIds.has(dedupKey)) return;
    seenIds.add(dedupKey);

    const combined = body ? `${title}. ${body.slice(0, 320)}` : title;
    const geo = geoNLP(combined);
    if (!geo && !GEMINI_API_KEY) return;

    const sig = classify(combined);
    out.push({
      id: `RDT-${idSlug || Date.now().toString(36).slice(-5)}`,
      date: dtIso, firstSeen: dtIso, lastSeen: dtIso,
      lat: geo ? geo.lat : 0,
      lng: geo ? geo.lng : 0,
      region: geo ? geo.region : 'NA',
      domain: sig.domain,
      state: sig.explained ? 0 : 1,
      sources: 1,
      channels: `Reddit r/${sub}`,
      location: geo ? geo.name : 'Pending AI Geo',
      rawTitle: title.slice(0, 140),
      rawSnippet: combined.slice(0, 420),
      isWitness: true,
      links: [{ url: link, title: `Reddit r/${sub} Report`, source: 'Reddit' }],
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  }

  // 1. Arctic Shift API (mirror aperto Reddit affidabile anche da IP GitHub Actions)
  const arcticResults = await Promise.allSettled(
    subs.map(sub =>
      safeFetch(`https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${sub}&limit=18&sort=desc`)
        .then(r => r.json())
        .then(data => ({ sub, list: Array.isArray(data?.data) ? data.data : [] }))
    )
  );
  for (const res of arcticResults) {
    if (res.status !== 'fulfilled') continue;
    const { sub, list } = res.value;
    list.forEach(d => {
      const title = String(d?.title || '').trim();
      const body = String(d?.selftext || '').replace(/\[removed\]|\[deleted\]/gi, '').trim();
      const idSlug = String(d?.id || '').trim();
      const link = d?.permalink
        ? (String(d.permalink).startsWith('http') ? d.permalink : `https://www.reddit.com${d.permalink}`)
        : (idSlug ? `https://www.reddit.com/r/${sub}/comments/${idSlug}/` : '');
      const ts = Number(d?.created_utc);
      const dtIso = (isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date()).toISOString();
      pushRedditPost({ idSlug, sub, title, body, link, dtIso });
    });
  }

  // 2. Fallback PullPush se Arctic Shift restituisce pochi risultati
  if (out.length < 15) {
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
      list.forEach(d => {
        const title = String(d?.title || '').trim();
        const body = String(d?.selftext || '').replace(/\[removed\]|\[deleted\]/gi, '').trim();
        const idSlug = String(d?.id || '').trim();
        const link = d?.permalink ? `https://www.reddit.com${d.permalink}` : (idSlug ? `https://www.reddit.com/r/${sub}/comments/${idSlug}/` : '');
        const ts = Number(d?.created_utc);
        const dtIso = (isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date()).toISOString();
        pushRedditPost({ idSlug, sub, title, body, link, dtIso });
      });
    }
  }

  // 3. Fallback RSS diretto Reddit se gli archivi aperti non rispondono
  if (out.length === 0) {
    const rssUrls = [
      { sub: 'UFOs', url: 'https://www.reddit.com/r/UFOs/new/.rss?limit=20' },
      { sub: 'UAP', url: 'https://www.reddit.com/r/UAP/new/.rss?limit=20' }
    ];
    const rssResults = await Promise.allSettled(
      rssUrls.map(f => safeFetch(f.url).then(r => r.text()).then(xml => ({ sub: f.sub, xml })))
    );
    for (const res of rssResults) {
      if (res.status !== 'fulfilled') continue;
      const { sub, xml } = res.value;
      const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
      entries.forEach((entry, idx) => {
        const title = stripTags((entry.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
        const linkMatch = entry.match(/<link[^>]+href=["']([^"']+)["']/i);
        const link = linkMatch ? linkMatch[1].trim() : '';
        const updated = stripTags((entry.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1] || '');
        const contentRaw = stripTags((entry.match(/<content[^>]*>([\s\S]*?)<\/content>/i) || [])[1] || '');
        const body = contentRaw.replace(/submitted by\s+\/u\/\S+\s+\[link\]\s+\[comments\]/gi, '').trim();
        const dtObj = new Date(updated);
        const dtIso = (isNaN(dtObj.getTime()) ? new Date() : dtObj).toISOString();
        const idSlug = (link.match(/\/comments\/([a-z0-9]+)/i) || [])[1] || `${sub}-${idx + 1}`;
        pushRedditPost({ idSlug, sub, title, body, link, dtIso });
      });
    }
  }

  return out;
}

// ============================================================================
// 4. BLUESKY (FEED GENERATORI PUBBLICI SENZA LOGIN + FALLBACK SEARCH MULTILINGUA)
// ============================================================================
async function getBluesky() {
  const seenUris = new Set();
  const out = [];

  function pushBlueskyPost(post) {
    if (!post?.uri || seenUris.has(post.uri)) return;
    seenUris.add(post.uri);

    const mainText = String(post.record?.text || '').trim();
    const altText = Array.isArray(post.embed?.images)
      ? post.embed.images.map(img => img?.alt || '').filter(Boolean).join(' ')
      : String(post.embed?.alt || '');
    const fullText = `${mainText} ${altText}`.trim();

    if (!fullText || fullText.length < 24 || NOISE_REGEX.test(fullText)) return;

    const geo = geoNLP(fullText);
    if (!geo && !GEMINI_API_KEY) return;

    const dtObj = post.record?.createdAt ? new Date(post.record.createdAt) : new Date();
    const dt = (isNaN(dtObj.getTime()) ? new Date() : dtObj).toISOString();
    const sig = classify(fullText);
    const rkey = String(post.uri).split('/').pop() || Date.now().toString(36);
    const handle = post.author?.handle || '';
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

  // 1. Auto-discovery dei feed pubblici curati UAP/UFO su Bluesky (funziona senza autenticazione da GitHub Actions)
  const feedUris = new Set();
  const discoveryRes = await Promise.allSettled([
    safeFetch('https://public.api.bsky.app/xrpc/app.bsky.unspecced.getPopularFeedGenerators?query=ufo&limit=5').then(r => r.json()),
    safeFetch('https://public.api.bsky.app/xrpc/app.bsky.unspecced.getPopularFeedGenerators?query=uap&limit=5').then(r => r.json())
  ]);
  for (const res of discoveryRes) {
    if (res.status !== 'fulfilled') continue;
    const feeds = Array.isArray(res.value?.feeds) ? res.value.feeds : [];
    feeds.forEach(f => {
      const desc = `${f?.displayName || ''} ${f?.description || ''}`;
      if (f?.uri && /\b(ufo|uap|ovni|uso|sighting|skywatch)\b/i.test(desc)) {
        feedUris.add(f.uri);
      }
    });
  }

  const targetFeeds = [...feedUris].slice(0, 5);
  if (targetFeeds.length > 0) {
    const feedCalls = await Promise.allSettled(
      targetFeeds.map(uri =>
        safeFetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=${encodeURIComponent(uri)}&limit=25`)
          .then(r => r.json())
      )
    );
    for (const res of feedCalls) {
      if (res.status !== 'fulfilled') continue;
      const items = Array.isArray(res.value?.feed) ? res.value.feed : [];
      items.forEach(it => pushBlueskyPost(it?.post));
    }
  }

  // 2. Integrazione con ricerca diretta multilingue (EN, IT, ES, JP, ZH, RU, USO) se disponibile
  const queries = [
    'ufo sighting',
    'uap sighting',
    'uso ufo ocean',
    'strange lights sky',
    'avvistamento ufo',
    'avistamiento ovni',
    'UFO 目撃',
    '不明潜水物体',
    '不明飛行物 目擊',
    'НЛО заметили'
  ];
  const searchCalls = await Promise.allSettled(
    queries.map(q =>
      safeFetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&limit=10&sort=latest`)
        .then(r => r.json())
    )
  );
  for (const res of searchCalls) {
    if (res.status !== 'fulfilled') continue;
    const posts = Array.isArray(res.value?.posts) ? res.value.posts : [];
    posts.forEach(p => pushBlueskyPost(p));
  }

  return out.slice(0, 65);
}

// ============================================================================
// 5. MASTODON FEDIVERSE (GLOBALE + USO + ISTANZA GIAPPONESE)
// ============================================================================
async function getMastodon() {
  const tagUrls = [
    'https://mastodon.social/api/v1/timelines/tag/uap?limit=25',
    'https://mastodon.social/api/v1/timelines/tag/ufo?limit=25',
    'https://mastodon.social/api/v1/timelines/tag/uso?limit=20',
    'https://mastodon.social/api/v1/timelines/tag/ufosighting?limit=20',
    'https://mastodon.social/api/v1/timelines/tag/ovni?limit=20',
    'https://mas.to/api/v1/timelines/tag/uap?limit=20',
    'https://mstdn.jp/api/v1/timelines/tag/ufo?limit=15'
  ];
  const responses = await Promise.allSettled(tagUrls.map(u => safeFetch(u).then(r => r.json())));
  const seenUrls = new Set();
  const out = [];

  for (const res of responses) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
    for (const p of res.value) {
      const dedupKey = p?.url || p?.id;
      if (!dedupKey || seenUrls.has(dedupKey)) continue;
      seenUrls.add(dedupKey);

      const text = stripTags(p.content || '');
      if (!text || text.length < 25 || NOISE_REGEX.test(text)) continue;
      const geo = geoNLP(text);
      if (!geo && !GEMINI_API_KEY) continue;

      const dtObj = p.created_at ? new Date(p.created_at) : new Date();
      const dt = (isNaN(dtObj.getTime()) ? new Date() : dtObj).toISOString();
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
// 6. AGENTE VERIFICATORE IA CON AUTO-DISCOVERY MODELLO ATTIVO SULLA CHIAVE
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
      const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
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
3. NEVER USE PUBLISHER HEADQUARTERS OR GENERIC CAPITALS: Newspapers in Washington DC, New York, London, Moscow, Beijing, Seoul, or Tokyo frequently report news from elsewhere. NEVER assign a capital city or generic country center unless the text explicitly states the eyewitness sighting occurred in that specific city/sea. If ambiguous or country-wide only, set "keep": false.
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
      if (!dec || dec.keep !== true || typeof dec.idx !== 'number') continue;
      const orig = candidates[dec.idx];
      if (!orig) continue;
      const lat = Number(dec.lat);
      const lng = Number(dec.lng);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 81.5 || Math.abs(lng) > 180) continue;
      if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) continue;

      const locName = String(dec.locationName || orig.location).trim();
      const titleEn = String(dec.title?.en || orig.rawTitle);
      if (NOISE_REGEX.test(titleEn) || NOISE_REGEX.test(locName)) continue;
      if (/^(usa|united states|russia|china|japan|korea|worldwide|global|unknown|earth)$/i.test(locName)) continue;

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

// ============================================================================
// 7. ARCHIVIO, DEDUPLICAZIONE, PRIORITÀ MULTILINGUA & ESECUZIONE
// ============================================================================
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

  // Segnali di testimonianza / ripresa (Latino + Russo + Giapponese + Cinese + Coreano)
  const hasSightingCue =
    /\b(i saw|we saw|i filmed|just saw|spotted|filmed|witnessed|sighting|avvistat\w*|avistad\w*|observé|gesichtet|video|footage)\b/i.test(txt) ||
    /(?:заметили|сняли|очевидц|наблюдали|видео|в небе|над морем|подводн|目撃|撮影|動画|上空|夜空|海上|海中|不明潜水物体|未確認飛行物体|謎の光|目擊|目击|拍到|拍攝|拍摄|影片|視頻|视频|海域|不明飛行物|不明飞行物|不明潛水物|不明潜水物|목격|촬영|영상|상공|바다)/i.test(txt);
  if (hasSightingCue) score += 3;

  // Segnali di località specifica (Latino + Russo + Giapponese + Cinese + Coreano)
  const hasGeoCue =
    /\b(in|near|over|above|off|at|sopra|vicino|a|en|cerca de|sobre|em|perto de|près de|au-dessus)\s+[A-ZÀ-Ü][a-zà-ü]{2,}/u.test(txt) ||
    /(?:в|над|под|около|рядом с|в небе над|в районе)\s+[А-ЯЁ][а-яё]{2,}/u.test(txt) ||
    /[\u4e00-\u9fff]{1,4}(?:県|都|府|道|省|市|區|区|縣|县|町|村|鎮|镇|島|岛|灣|湾|海|沖|海峽|海峡|港)/.test(txt) ||
    /[\uac00-\ud7af]{2,4}(?:시|도|군|구|섬|해상|앞바다)/.test(txt);
  if (hasGeoCue) score += 3;

  return score;
}

function interleaveFreshCandidates(listsBySource, knownUrls) {
  // listsBySource: [0: reddit, 1: bluesky, 2: mastodon, 3: gdelt, 4: gnews]
  const isFresh = item => Array.isArray(item.links) && item.links.some(lk => lk.url && !knownUrls.has(lk.url));
  const sortQueue = list => list.filter(isFresh).sort((a, b) => geoPriorityScore(b) - geoPriorityScore(a));

  const gnewsAll = listsBySource[4] || [];
  const gnewsLatin = sortQueue(gnewsAll.filter(item => item.langGroup !== 'east'));
  const gnewsEast = sortQueue(gnewsAll.filter(item => item.langGroup === 'east'));

  // 0: reddit, 1: bluesky, 2: mastodon, 3: gdelt, 4: gnewsLatin, 5: gnewsEast (RU/JP/ZH/KR)
  const queues = [
    sortQueue(listsBySource[0] || []),
    sortQueue(listsBySource[1] || []),
    sortQueue(listsBySource[2] || []),
    sortQueue(listsBySource[3] || []),
    gnewsLatin,
    gnewsEast
  ];

  // Priorità invariata su testimoni diretti e lingue latine + corsia dedicata RU/JP/ZH/KR
  const schedule = [0, 1, 2, 4, 0, 1, 3, 5, 4];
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

  // Priorità massima alle testimonianze dirette: Reddit, Bluesky e Mastodon + corsie equilibrate Latino & RU/JP/ZH/KR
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
