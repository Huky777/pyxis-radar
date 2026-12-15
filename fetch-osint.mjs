/**
 * PYXIS — Motore OSINT Globale (Cielo & Mare / UAP & USO)
 * Runtime: Node.js 24 LTS (zero dipendenze esterne)
 * Fonti live: GDELT 2.0, Google News RSS (13 edizioni globali), Reddit (Arctic Shift / PullPush / RSS),
 *             Bluesky (ATProto pubblico), Mastodon (Fediverso + mstdn.jp)
 * Verifica & Traduzione: Google Gemini API (8 lingue, geolocalizzazione anti-redazione, filtro rumore)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_FILE = path.resolve(process.cwd(), 'data.json');
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = {
  2: 365, // Eventi Aperti (multi-fonte): 12 mesi
  1: 60,  // Segnali Isolati: 60 giorni
  0: 30   // Eventi Spiegati: 30 giorni
};
const MAX_STORED_EVENTS = 260;
const MAX_CANDIDATES_PER_RUN = 10; // 1 solo batch mirato per ora (<= 24 chiamate Gemini/giorno)
const GEMINI_BATCH_SIZE = 10;
const REJECTED_TTL_DAYS = 10;      // Memoria scorrevole link già scartati (non tocca i pin)
const MAX_REJECTED_HASHES = 500;
const CLUSTER_RADIUS_KM = 85;
const CLUSTER_WINDOW_DAYS = 7;

const USER_AGENT = 'PYXIS-OSINT-Radar/3.0 (+https://pyxis-uap.netlify.app; non-commercial research)';

// ============================================================================
// FILTRO RUMORE MULTILINGUA (LATINO + RU + JP + ZH + KR + AR)
// ============================================================================
const NOISE_REGEX = /\b(congress|congresso|congreso|congrès|kongress|senate|senato|senado|hearing|subcommittee|bill|legislation|whistleblower|pentagon|pentagono|pentágono|pentagone|aaro|dod|department of defense|declassif\w*|declassificat\w*|desclasific\w*|ufo files|uap files|new files|batch of|19\d{2}|archive|archivio|archivo|arquivo|audio recording\w*|seti|james webb|extraterrestrial life|alien life|vita aliena|vida extraterrestre|podcast|netflix|documentary|documentario|documental|documentaire|dokumentation|movie|película|filme|trailer|box office|novel|comic|video game|merch|alienware|ufo catcher|meme|joke|airdrop|memecoin|crypto|giveaway)\b|\$ufo\b|(?:пентагон|рассекреч|архив|конгресс|сенат|фильм|сериал|кино|видеоигр|бпла|всу|пво|ペンタゴン|機密解除|公文書|映画|アニメ|ゲーム|ドラマ|五角大楼|五角大厦|解密|档案|檔案|国防部|國防部|电影|電影|游戏|遊戲|动漫|動漫|펜타곤|기밀해제|영화|애니|게임|بنتاغون|پنتاغون|رفع السرية|وثائق|أرشيف|فيلم|مسلسل|سينما|لعبة فيديو|وثائقي)/i;

// ============================================================================
// DATABASE GEOGRAFICO GLOBALE (GAZETTEER: CIELO & MARE / USO)
// ============================================================================
const GAZETTEER = [
  // Europa
  { keys: ['rome', 'roma', 'lazio'], name: 'Rome, Italy', lat: 41.902, lng: 12.496, region: 'EU' },
  { keys: ['milan', 'milano', 'lombardia', 'lombardy', 'garda', 'brescia', 'bergamo', 'verona'], name: 'Northern Italy', lat: 45.464, lng: 9.190, region: 'EU' },
  { keys: ['turin', 'torino', 'piedmont', 'piemonte', 'genoa', 'genova', 'liguria'], name: 'NW Italy', lat: 45.070, lng: 7.687, region: 'EU' },
  { keys: ['venice', 'venezia', 'trieste', 'adriatic', 'adriatico', 'bologna', 'florence', 'firenze'], name: 'NE / Central Italy', lat: 44.494, lng: 11.343, region: 'EU' },
  { keys: ['naples', 'napoli', 'sicily', 'sicilia', 'palermo', 'catania', 'sardinia', 'sardegna', 'calabria', 'puglia', 'bari', 'tyrrhenian', 'tirreno', 'aeolian', 'eolie'], name: 'Southern Italy / Tyrrhenian', lat: 40.852, lng: 14.268, region: 'EU' },
  { keys: ['london', 'essex', 'kent', 'surrey', 'sussex', 'hampshire', 'cornwall', 'devon', 'bristol', 'english channel'], name: 'Southern England, UK', lat: 51.507, lng: -0.128, region: 'EU' },
  { keys: ['manchester', 'liverpool', 'leeds', 'yorkshire', 'birmingham', 'wales', 'cardiff', 'irish sea'], name: 'Northern England / Wales, UK', lat: 53.480, lng: -2.242, region: 'EU' },
  { keys: ['scotland', 'edinburgh', 'glasgow', 'aberdeen', 'largs', 'firth of clyde', 'faslane', 'ayrshire', 'hebrides', 'orkney', 'shetland'], name: 'Scotland, UK', lat: 55.864, lng: -4.252, region: 'EU' },
  { keys: ['ireland', 'dublin', 'cork', 'galway', 'belfast', 'shannon'], name: 'Ireland', lat: 53.350, lng: -6.260, region: 'EU' },
  { keys: ['paris', 'lyon', 'marseille', 'toulouse', 'bordeaux', 'nice', 'brittany', 'bretagne', 'normandy', 'normandie', 'corsica', 'corse'], name: 'France', lat: 46.228, lng: 2.214, region: 'EU' },
  { keys: ['madrid', 'barcelona', 'valencia', 'seville', 'sevilla', 'malaga', 'bilbao', 'galicia', 'canarias', 'canary islands', 'tenerife', 'mallorca', 'ibiza'], name: 'Spain', lat: 40.417, lng: -3.704, region: 'EU' },
  { keys: ['lisbon', 'lisboa', 'porto', 'algarve', 'azores', 'açores', 'madeira'], name: 'Portugal / Azores', lat: 38.722, lng: -9.139, region: 'EU' },
  { keys: ['berlin', 'munich', 'münchen', 'hamburg', 'frankfurt', 'cologne', 'köln', 'stuttgart', 'bavaria', 'bayern', 'north sea'], name: 'Germany', lat: 51.166, lng: 10.452, region: 'EU' },
  { keys: ['switzerland', 'zurich', 'geneva', 'bern', 'austria', 'vienna', 'wien', 'tyrol', 'alps'], name: 'Alpine Region, Europe', lat: 47.377, lng: 8.542, region: 'EU' },
  { keys: ['netherlands', 'amsterdam', 'rotterdam', 'belgium', 'brussels', 'antwerp', 'luxembourg'], name: 'Benelux, Europe', lat: 52.368, lng: 4.904, region: 'EU' },
  { keys: ['poland', 'warsaw', 'krakow', 'gdansk', 'czech', 'prague', 'hungary', 'budapest', 'romania', 'bucharest', 'bulgaria', 'sofia', 'black sea'], name: 'Central / Eastern Europe', lat: 50.075, lng: 19.945, region: 'EU' },
  { keys: ['greece', 'athens', 'thessaloniki', 'crete', 'aegean', 'cyprus', 'malta', 'croatia', 'split', 'zagreb', 'mediterranean'], name: 'Eastern Mediterranean', lat: 37.984, lng: 23.728, region: 'EU' },
  { keys: ['sweden', 'stockholm', 'gothenburg', 'norway', 'oslo', 'bergen', 'hessdalen', 'denmark', 'copenhagen', 'finland', 'helsinki', 'baltic sea'], name: 'Scandinavia / Baltic', lat: 60.128, lng: 14.643, region: 'EU' },

  // Nord America
  { keys: ['new jersey', 'new york', 'long island', 'hudson valley', 'connecticut', 'massachusetts', 'boston', 'pennsylvania', 'philadelphia', 'maryland', 'virginia', 'delaware'], name: 'US East Coast', lat: 40.713, lng: -74.006, region: 'NA' },
  { keys: ['florida', 'miami', 'tampa', 'orlando', 'jacksonville', 'cape canaveral', 'pensacola', 'gulf of mexico', 'bahamas', 'bermuda', 'puerto rico', 'aguadilla'], name: 'Florida / Caribbean', lat: 27.951, lng: -82.457, region: 'NA' },
  { keys: ['california', 'los angeles', 'san diego', 'san francisco', 'catalina', 'sacramento', 'fresno', 'mojave', 'bakersfield', 'santa barbara', 'malibu'], name: 'California, USA', lat: 34.052, lng: -118.244, region: 'NA' },
  { keys: ['nevada', 'las vegas', 'reno', 'arizona', 'phoenix', 'tucson', 'sedona', 'new mexico', 'albuquerque', 'roswell', 'utah', 'salt lake', 'skinwalker'], name: 'US Southwest', lat: 35.198, lng: -111.651, region: 'NA' },
  { keys: ['texas', 'houston', 'dallas', 'austin', 'san antonio', 'el paso', 'stephenville', 'oklahoma', 'louisiana', 'new orleans'], name: 'Texas / Gulf States, USA', lat: 31.969, lng: -99.902, region: 'NA' },
  { keys: ['washington state', 'seattle', 'tacoma', 'spokane', 'oregon', 'portland', 'idaho', 'montana', 'wyoming', 'colorado', 'denver'], name: 'US Northwest / Rockies', lat: 45.515, lng: -122.679, region: 'NA' },
  { keys: ['illinois', 'chicago', 'ohio', 'columbus', 'cleveland', 'michigan', 'detroit', 'lake michigan', 'lake huron', 'wisconsin', 'minnesota', 'indiana', 'missouri', 'kansas', 'iowa'], name: 'US Midwest / Great Lakes', lat: 41.878, lng: -87.630, region: 'NA' },
  { keys: ['georgia', 'atlanta', 'north carolina', 'south carolina', 'tennessee', 'nashville', 'kentucky', 'alabama'], name: 'US Southeast', lat: 33.749, lng: -84.388, region: 'NA' },
  { keys: ['canada', 'toronto', 'ontario', 'vancouver', 'british columbia', 'montreal', 'quebec', 'calgary', 'alberta', 'edmonton', 'winnipeg', 'nova scotia', 'halifax', 'shag harbour'], name: 'Canada', lat: 45.421, lng: -75.697, region: 'NA' },
  { keys: ['mexico', 'méxico', 'cdmx', 'monterrey', 'guadalajara', 'tijuana', 'tampico', 'puebla', 'popocatepetl', 'yucatan', 'cancun', 'baja california'], name: 'Mexico', lat: 23.635, lng: -102.553, region: 'NA' },

  // Sud America
  { keys: ['brazil', 'brasil', 'sao paulo', 'são paulo', 'rio de janeiro', 'porto alegre', 'curitiba', 'minas gerais', 'bahia', 'recife', 'fortaleza', 'amazonas', 'manaus', 'colares'], name: 'Brazil', lat: -15.794, lng: -47.883, region: 'SA' },
  { keys: ['argentina', 'buenos aires', 'cordoba', 'córdoba', 'mendoza', 'rosario', 'bariloche', 'patagonia', 'tierra del fuego', 'ushuaia', 'uruguay', 'montevideo'], name: 'Argentina / Uruguay', lat: -34.604, lng: -58.382, region: 'SA' },
  { keys: ['chile', 'santiago', 'valparaiso', 'antofagasta', 'atacama', 'concepcion', 'punta arenas'], name: 'Chile', lat: -33.449, lng: -70.669, region: 'SA' },
  { keys: ['peru', 'perú', 'lima', 'cusco', 'arequipa', 'colombia', 'bogota', 'bogotá', 'medellin', 'cali', 'ecuador', 'quito', 'guayaquil', 'venezuela', 'caracas', 'bolivia'], name: 'Andean South America', lat: -12.046, lng: -77.043, region: 'SA' },

  // Oceania & Pacifico
  { keys: ['australia', 'sydney', 'melbourne', 'perth', 'brisbane', 'adelaide', 'tasmania', 'new zealand', 'auckland', 'wellington', 'christchurch'], name: 'Australia / NZ', lat: -33.869, lng: 151.209, region: 'APAC' },
  { keys: ['hawaii', 'honolulu', 'maui', 'guam', 'pacific ocean'], name: 'Pacific Ocean', lat: 21.307, lng: -157.858, region: 'APAC' },

  // Africa & Medio Oriente (Aereo & Marittimo / USO)
  { keys: ['turkey', 'istanbul', 'ankara', 'izmir', 'antalya'], name: 'Turkey / Eastern Med', lat: 38.963, lng: 35.243, region: 'EU' },
  { keys: ['morocco', 'casablanca', 'rabat', 'marrakech', 'tangier', 'agadir', 'المغرب', 'الدار البيضاء', 'الرباط', 'مراكش', 'طنجة'], name: 'Morocco, North Africa', lat: 33.573, lng: -7.589, region: 'EU' },
  { keys: ['algeria', 'algiers', 'oran', 'tunisia', 'tunis', 'libya', 'tripoli', 'الجزائر', 'وهران', 'تونس', 'ليبيا', 'طرابلس'], name: 'Maghreb, North Africa', lat: 36.753, lng: 3.059, region: 'EU' },
  { keys: ['egypt', 'cairo', 'alexandria', 'sinai', 'sharm el sheikh', 'hurghada', 'luxor', 'مصر', 'القاهرة', 'الإسكندرية', 'سيناء', 'شرم الشيخ', 'الغردقة'], name: 'Egypt, North Africa', lat: 30.044, lng: 31.236, region: 'APAC' },
  { keys: ['south africa', 'johannesburg', 'cape town', 'durban', 'pretoria', 'gqeberha', 'port elizabeth', 'bloemfontein', 'kruger', 'table mountain'], name: 'South Africa', lat: -26.204, lng: 28.047, region: 'APAC' },
  { keys: ['namibia', 'windhoek', 'walvis bay', 'botswana', 'gaborone', 'zimbabwe', 'harare', 'bulawayo', 'zambia', 'lusaka'], name: 'Southern Africa', lat: -22.559, lng: 17.083, region: 'APAC' },
  { keys: ['kenya', 'nairobi', 'mombasa', 'tanzania', 'dar es salaam', 'zanzibar', 'ethiopia', 'addis ababa', 'uganda', 'kampala', 'madagascar', 'mauritius', 'reunion'], name: 'East Africa / Indian Ocean', lat: -1.292, lng: 36.822, region: 'APAC' },
  { keys: ['nigeria', 'lagos', 'abuja', 'ghana', 'accra', 'senegal', 'dakar', 'abidjan', 'ivory coast', 'cameroon', 'douala'], name: 'West Africa', lat: 6.524, lng: 3.379, region: 'APAC' },
  { keys: ['saudi arabia', 'riyadh', 'jeddah', 'dammam', 'jordan', 'amman', 'lebanon', 'beirut', 'السعودية', 'الرياض', 'جدة', 'الدمام', 'الأردن', 'لبنان', 'بيروت'], name: 'Middle East / Arabian Peninsula', lat: 24.714, lng: 46.675, region: 'APAC' },
  { keys: ['uae', 'dubai', 'abu dhabi', 'oman', 'muscat', 'qatar', 'doha', 'kuwait', 'persian gulf', 'الإمارات', 'دبي', 'أبوظبي', 'مسقط', 'قطر', 'الدوحة', 'الكويت', 'الخليج العربي'], name: 'Gulf / UAE / Oman', lat: 25.205, lng: 55.271, region: 'APAC' },
  { keys: ['red sea', 'gulf of aden', 'arabian sea', 'mozambique channel', 'gulf of guinea', 'cape of good hope', 'indian ocean', 'البحر الأحمر', 'خليج عدن', 'بحر العرب'], name: 'African & Arabian Seas (USO)', lat: 18.000, lng: 42.000, region: 'APAC' },

  // Russia, Cina, Giappone, Corea & Mari Orientali (Aereo & Marittimo / USO)
  { keys: ['moscow', 'москв', 'московск', 'saint petersburg', 'петербург', 'питер', 'казан', 'сочи', 'крым', 'черное море', 'балтийское море'], name: 'Western Russia', lat: 55.756, lng: 37.617, region: 'EU' },
  { keys: ['siberia', 'сибир', 'новосибирск', 'екатеринбург', 'урал', 'байкал', 'baikal', 'красноярск', 'омск', 'иркутск', 'якути'], name: 'Siberia / Lake Baikal, Russia', lat: 55.008, lng: 82.936, region: 'APAC' },
  { keys: ['vladivostok', 'владивосток', 'камчатк', 'kamchatka', 'сахалин', 'sakhalin', 'хабаровск', 'охотское море', 'японское море', 'курил'], name: 'Russian Far East / Sea of Okhotsk', lat: 43.116, lng: 131.886, region: 'APAC' },
  { keys: ['tokyo', '東京', '横浜', '千葉', '埼玉', '神奈川', '静岡', '富士山', '茨城', '福島', '仙台', '東北'], name: 'Eastern Japan / Kanto', lat: 35.676, lng: 139.650, region: 'APAC' },
  { keys: ['osaka', '大阪', '京都', '神戸', '名古屋', '愛知', '広島', '福岡', '九州', '沖縄', 'okinawa', '四国', '瀬戸内海', '駿河湾', '相模湾'], name: 'Western Japan / Okinawa', lat: 34.694, lng: 135.502, region: 'APAC' },
  { keys: ['hokkaido', '北海道', '札幌', '日本海', '太平洋'], name: 'Hokkaido / Sea of Japan', lat: 43.062, lng: 141.354, region: 'APAC' },
  { keys: ['beijing', '北京', '天津', '河北', '沈阳', '哈尔滨', '大连', '青岛', '山东', '渤海', '黄海'], name: 'Northern China / Bohai Sea', lat: 39.904, lng: 116.407, region: 'APAC' },
  { keys: ['shanghai', '上海', '杭州', '南京', '江苏', '浙江', '苏州', '东海', '東海', '宁波', '武汉', '成都', '重庆', '西安'], name: 'Eastern / Central China', lat: 31.230, lng: 121.474, region: 'APAC' },
  { keys: ['guangzhou', '广州', '深圳', '香港', 'hong kong', '澳门', '福建', '厦门', '海南', '南海', 'south china sea', '台湾', '台灣', '台北', '臺北', '高雄', '台中', '花蓮', '台湾海峡', '台灣海峽'], name: 'Southern China / Taiwan / SCS', lat: 23.129, lng: 113.264, region: 'APAC' },
  { keys: ['korea', 'seoul', '서울', '부산', 'busan', '인천', '제주', 'jeju', '대구', '동해', '서해', '남해'], name: 'South Korea / Korean Seas', lat: 37.566, lng: 126.978, region: 'APAC' },
  { keys: ['india', 'delhi', 'mumbai', 'bangalore', 'chennai', 'kolkata', 'ladakh', 'himalayas', 'philippines', 'manila', 'indonesia', 'jakarta', 'bali', 'singapore', 'malaysia', 'vietnam', 'thailand'], name: 'South / Southeast Asia', lat: 20.594, lng: 78.963, region: 'APAC' },

  // Artico & Antartico
  { keys: ['alaska', 'anchorage', 'fairbanks', 'yukon', 'svalbard', 'iceland', 'reykjavik', 'greenland', 'murmansk', 'мурманск', 'баренцево море', 'arctic', 'lapland'], name: 'Arctic Sector', lat: 64.838, lng: -147.716, region: 'ARCTIC' },
  { keys: ['antarctica', 'antarctic', 'mcmurdo', 'south pole', 'drake passage', 'south georgia', 'falklands'], name: 'Antarctic Sector', lat: -75.251, lng: -0.071, region: 'ANTARCTIC' }
];

// ============================================================================
// UTILITY DI RETE, XML, CLASSIFICAZIONE & GEOGRAFIA
// ============================================================================
async function fetchWithTimeout(url, options = {}, timeoutMs = 11000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = {
      'User-Agent': USER_AGENT,
      'Accept': options.accept || '*/*',
      ...(options.headers || {})
    };
    const res = await fetch(url, { ...options, headers, signal: ctrl.signal });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(xmlText) {
  const items = [];
  const itemMatches = xmlText.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
  for (const block of itemMatches) {
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkTagMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const linkHrefMatch = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
    const descMatch = block.match(/<(?:description|summary|content)\b[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i);
    const pubMatch = block.match(/<(?:pubDate|published|updated)\b[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i);

    const title = decodeXmlEntities(titleMatch ? titleMatch[1] : '');
    let link = decodeXmlEntities(linkTagMatch ? linkTagMatch[1] : '');
    if (!link && linkHrefMatch) link = decodeXmlEntities(linkHrefMatch[1]);
    const description = decodeXmlEntities(descMatch ? descMatch[1] : '');
    const pubRaw = decodeXmlEntities(pubMatch ? pubMatch[1] : '');
    const parsedDate = pubRaw ? new Date(pubRaw) : new Date();
    const date = Number.isFinite(parsedDate.getTime()) ? parsedDate : new Date();

    if (title && link && /^https?:\/\//i.test(link)) {
      items.push({ title, link, description, date });
    }
  }
  return items;
}

function classify(text) {
  const low = String(text || '').toLowerCase();
  const m = low.match(/(starlink|spacex|falcon 9|rocket launch|drone show|weather balloon|meteor|bolide|fireball|debunk|hoax|cgi|fake|flare|aircraft|helicopter|satellite pass|старлинк|метеор|болид|спутник|ракета|スターリンク|流星|火球|隕石|ドローンショー|人工衛星|星链|星鏈|火流星|无人机表演|無人機表演|火箭发射|火箭發射|스타링크|유성|화구|드론쇼|ستارلينك|نيزك|شهاب|صاروخ|قمر صناعي|عرض طائرات)/i);
  const isSea = /(ocean|sea|maritime|underwater|submerged|uso|navy ship|vessel|coast guard|offshore|submarine|mare|oceano|mer |océan|sous-marin|море|океан|подводн|不明潜水物体|不明潛水物|不明潜水物|海中|海面|海の上|海域|沖合|水下|潜航|潛航|바다|해상|미확인잠수물체|البحر|المحيط|تحت الماء|غائص|غواصة|الساحل)/i.test(low);
  const isTrans = /(transmedium|emerged from water|into the ocean|entered the sea|uscito dal mare|salió del mar|из воды|в воду|海中から|海へ消え|海中飛出|海中飞出|潛入海中|潜入海中|바다에서 솟아|바다로 들어가|خرج من البحر|دخل البحر|من الماء)/i.test(low);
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
  const padded = ` ${raw.replace(/[.,;:!?()"«»[\]]/g, ' ')} `;
  const hasCjkOrArabicRegex = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0600-\u06ff]/;
  const hasCyrillicRegex = /[\u0400-\u04ff]/;

  for (const g of GAZETTEER) {
    for (const k of g.keys) {
      if (hasCjkOrArabicRegex.test(k)) {
        if (raw.includes(k)) return g;
      } else if (hasCyrillicRegex.test(k)) {
        // Supporta le declinazioni russe (es. москв -> москва/москве/московской)
        if (padded.includes(` ${k}`)) return g;
      } else if (
        padded.includes(` ${k} `) ||
        raw.includes(`#${k}`)
      ) {
        return g;
      }
    }
  }
  return null;
}

function inferRegionFromCoords(lat, lng) {
  if (lat >= 64) return 'ARCTIC';
  if (lat <= -60) return 'ANTARCTIC';
  if (lng >= -170 && lng <= -30) return lat >= 12 ? 'NA' : 'SA';
  if (lng > -30 && lng <= 45 && lat >= 34) return 'EU';
  return 'APAC';
}

function hasConsistentCountryCoords(locName, lat, lng) {
  const s = String(locName || '').toLowerCase();
  if (!s) return true;

  // Se non è esplicitamente un mare/oceano, verifica la coerenza con i principali Paesi/macro-aree
  const isMarine = /\b(sea|ocean|gulf|bay|channel|strait|maritime|offshore|coast|atlantic|pacific|arctic|antarctic)\b/i.test(s);
  if (isMarine) return true;

  if (/\b(united states|usa|u\.s\.a\.|america)\b/i.test(s) && !/\b(south america|latin america|central america)\b/i.test(s)) {
    const inContiguousUs = lat >= 24.0 && lat <= 49.6 && lng >= -125.0 && lng <= -66.5;
    const inAlaska = lat >= 51.0 && lat <= 71.6 && lng >= -170.0 && lng <= -129.0;
    const inHawaii = lat >= 18.5 && lat <= 22.6 && lng >= -161.0 && lng <= -154.5;
    if (!inContiguousUs && !inAlaska && !inHawaii) return false;
  }

  if (/\b(italy|italia)\b/i.test(s)) {
    if (lat < 36.2 || lat > 47.2 || lng < 6.4 || lng > 18.8) return false;
  }

  if (/\b(united kingdom|uk|britain|england|scotland|wales)\b/i.test(s)) {
    if (lat < 49.8 || lat > 61.0 || lng < -8.8 || lng > 2.2) return false;
  }

  if (/\b(france|francia)\b/i.test(s)) {
    if (lat < 41.2 || lat > 51.3 || lng < -5.5 || lng > 9.8) return false;
  }

  if (/\b(spain|españa|espana|spagna)\b/i.test(s)) {
    if (lat < 27.5 || lat > 44.0 || lng < -18.3 || lng > 4.5) return false;
  }

  if (/\b(germany|deutschland|germania)\b/i.test(s)) {
    if (lat < 47.2 || lat > 55.2 || lng < 5.7 || lng > 15.2) return false;
  }

  if (/\b(japan|giappone)\b/i.test(s)) {
    if (lat < 24.0 || lat > 46.0 || lng < 122.8 || lng > 149.0) return false;
  }

  if (/\b(brazil|brasil|brasile)\b/i.test(s)) {
    if (lat < -34.0 || lat > 5.5 || lng < -74.0 || lng > -34.5) return false;
  }

  if (/\b(australia)\b/i.test(s)) {
    if (lat < -44.0 || lat > -10.0 || lng < 112.0 || lng > 154.5) return false;
  }

  if (/\b(china|cina)\b/i.test(s)) {
    if (lat < 18.0 || lat > 53.6 || lng < 73.5 || lng > 135.2) return false;
  }

  if (/\b(russia)\b/i.test(s)) {
    if (lat < 41.0 || lat > 82.0 || lng < 19.5 || lng > 180.0) return false;
  }

  if (/\b(south korea|korea|corea)\b/i.test(s)) {
    if (lat < 33.0 || lat > 39.0 || lng < 124.5 || lng > 131.0) return false;
  }

  if (/\b(india)\b/i.test(s)) {
    if (lat < 6.5 || lat > 36.0 || lng < 68.0 || lng > 97.5) return false;
  }

  if (/\b(south africa|sudafrica)\b/i.test(s)) {
    if (lat < -35.0 || lat > -22.0 || lng < 16.3 || lng > 33.0) return false;
  }

  if (/\b(egypt|egitto)\b/i.test(s)) {
    if (lat < 21.8 || lat > 31.8 || lng < 24.5 || lng > 36.9) return false;
  }

  if (/\b(canada)\b/i.test(s)) {
    if (lat < 41.6 || lat > 83.2 || lng < -141.0 || lng > -52.5) return false;
  }

  if (/\b(mexico|méxico|messico)\b/i.test(s)) {
    if (lat < 14.5 || lat > 32.8 || lng < -118.5 || lng > -86.6) return false;
  }

  if (/\b(argentina)\b/i.test(s)) {
    if (lat < -55.2 || lat > -21.7 || lng < -73.6 || lng > -53.6) return false;
  }

  if (/\b(chile|cile)\b/i.test(s)) {
    if (lat < -56.0 || lat > -17.4 || lng < -76.0 || lng > -66.4) return false;
  }

  return true;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isRecentEnough(dateObj, maxDays = 14) {
  const ageMs = Date.now() - dateObj.getTime();
  return Number.isFinite(ageMs) && ageMs >= -MS_PER_DAY && ageMs <= maxDays * MS_PER_DAY;
}

function makeMultilingualFallback(text) {
  const clean = String(text || '').trim();
  return { en: clean, it: clean, es: clean, pt: clean, fr: clean, ru: clean, zh: clean, ar: clean };
}

function hashUrl(url) {
  return crypto.createHash('sha256').update(String(url || '').trim()).digest('hex').slice(0, 12);
}

// ============================================================================
// 1. GDELT 2.0 GEO + DOC API FALLBACK (CON GESTIONE RATE-LIMIT 5s)
// ============================================================================
async function fetchGdeltJsonWithRetry(url) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { accept: 'application/json' }, 12000);
      const rawText = await res.text();
      const isRateLimited =
        res.status === 429 ||
        /limit requests|too many requests|please limit/i.test(rawText);

      if (isRateLimited && attempt === 0) {
        // GDELT impone max 1 richiesta ogni 5 secondi per IP
        await sleep(5500);
        continue;
      }

      if (!res.ok) return null;
      const trimmed = rawText.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
      return JSON.parse(trimmed);
    } catch (err) {
      if (attempt === 0) await sleep(2000);
    }
  }
  return null;
}

function parseGdeltCompactDate(seendate) {
  const m = String(seendate || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return new Date();
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  return Number.isFinite(d.getTime()) ? d : new Date();
}

async function getGDELT() {
  const items = [];
  const seenUrls = new Set();
  let ok = false;

  // 1A. Tentativo primario: GDELT 2.0 GEO API (timespan in minuti: 10080 = 7 giorni)
  try {
    const geoQuery = '("UFO sighting" OR "UAP sighting" OR "strange lights" OR "unidentified submerged object" OR "avvistamento UFO" OR "avistamiento OVNI")';
    const geoUrl = `https://api.gdeltproject.org/api/v2/geo/geo?query=${encodeURIComponent(geoQuery)}&format=GeoJSON&timespan=10080&maxpoints=35`;
    const json = await fetchGdeltJsonWithRetry(geoUrl);

    if (json && Array.isArray(json.features)) {
      ok = true;
      for (let i = 0; i < json.features.length; i++) {
        const f = json.features[i];
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;

        const htmlProp = String(f?.properties?.html || '');
        const linkMatch = htmlProp.match(/href=["']([^"']+)["'][^>]*>([^<]+)</i);
        const linkUrl = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
        const rawTitle = cleanHeadline(linkMatch ? decodeXmlEntities(linkMatch[2]) : String(f?.properties?.name || ''));
        if (!linkUrl || seenUrls.has(linkUrl) || !rawTitle || NOISE_REGEX.test(rawTitle)) continue;

        seenUrls.add(linkUrl);
        const locLabel = decodeXmlEntities(f?.properties?.name || '');
        const sig = classify(`${rawTitle} ${locLabel}`);
        const nowIso = new Date().toISOString();
        items.push({
          id: `GDELT-${Date.now().toString(36).slice(-4)}-${i + 1}`,
          date: nowIso, firstSeen: nowIso, lastSeen: nowIso,
          lat, lng,
          region: inferRegionFromCoords(lat, lng),
          domain: sig.domain,
          state: sig.explained ? 0 : 1,
          sources: 1,
          channels: 'GDELT 2.0',
          rawTitle,
          rawSnippet: locLabel,
          location: locLabel || 'Global Press Sector',
          isWitness: false,
          langGroup: 'latin',
          explained: sig.explained,
          cause: sig.cause,
          links: [{ source: 'GDELT 2.0', title: rawTitle, url: linkUrl }]
        });
      }
    }
  } catch (err) {
    console.warn('[GDELT GEO] Warning:', err.message);
  }

  // 1B. Paracadute automatico: GDELT 2.0 DOC API (ArtList) se GEO è sovraccarico o vuoto
  if (items.length === 0) {
    try {
      const docQuery = '("UFO sighting" OR "UAP sighting" OR "strange lights in the sky" OR "unidentified submerged object")';
      const docUrl = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(docQuery)}&mode=ArtList&format=json&maxrecords=25&timespan=7d&sort=DateDesc`;
      const docJson = await fetchGdeltJsonWithRetry(docUrl);

      if (docJson && Array.isArray(docJson.articles)) {
        ok = true;
        docJson.articles.forEach((art, idx) => {
          const linkUrl = String(art?.url || '').trim();
          const rawTitle = cleanHeadline(decodeXmlEntities(art?.title || ''));
          if (!linkUrl || seenUrls.has(linkUrl) || !rawTitle || NOISE_REGEX.test(rawTitle)) return;

          const dtObj = parseGdeltCompactDate(art?.seendate);
          if (!isRecentEnough(dtObj, 10)) return;

          seenUrls.add(linkUrl);
          const geo = geoNLP(rawTitle);
          const sig = classify(rawTitle);
          const dt = dtObj.toISOString();

          items.push({
            id: `GDELT-DOC-${Date.now().toString(36).slice(-4)}-${idx + 1}`,
            date: dt, firstSeen: dt, lastSeen: dt,
            lat: geo ? geo.lat : 0,
            lng: geo ? geo.lng : 0,
            region: geo ? geo.region : 'NA',
            domain: sig.domain,
            state: sig.explained ? 0 : 1,
            sources: 1,
            channels: 'GDELT 2.0',
            rawTitle,
            rawSnippet: String(art?.sourcecountry || '').trim(),
            location: geo ? geo.name : '',
            isWitness: false,
            langGroup: 'latin',
            explained: sig.explained,
            cause: sig.cause,
            links: [{ source: 'GDELT 2.0', title: rawTitle, url: linkUrl }]
          });
        });
      }
    } catch (err) {
      console.warn('[GDELT DOC] Warning:', err.message);
    }
  }

  return { ok, items };
}

// ============================================================================
// 2. GOOGLE NEWS RSS (13 EDIZIONI: LATINO + RU + JP + ZH + KR + AFRICA/MENA)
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
    { url: buildGoogleNewsUrl('(UFO OR 미확인비행물체 OR 미확인잠수물체) (목격 OR 촬영 OR 바다) -영화 -게임 when:7d', 'ko', 'KR', 'KR:ko'), label: 'Google News KR', langGroup: 'east' },
    { url: buildGoogleNewsUrl('(UFO OR UAP OR USO OR "strange lights" OR "mystery lights") (sighting OR spotted OR filmed OR sky OR sea OR coast) -Pentagon -Congress -files -movie when:7d', 'en-ZA', 'ZA', 'ZA:en'), label: 'Google News ZA/Africa', langGroup: 'afmena' },
    { url: buildGoogleNewsUrl('("جسم غريب" OR "أضواء غريبة" OR "جسم طائر مجهول" OR "أطباق طائرة" OR "جسم مضيء") (رصد OR شوهد OR سماء OR بحر OR فيديو) -فيلم -مسلسل when:7d', 'ar', 'EG', 'EG:ar'), label: 'Google News AR/MENA', langGroup: 'afmena' }
  ];

  const items = [];
  let okCount = 0;

  await Promise.all(feeds.map(async (feed, fIdx) => {
    try {
      const res = await fetchWithTimeout(feed.url, { accept: 'application/rss+xml, application/xml, text/xml' }, 10000);
      if (!res.ok) return;
      const xml = await res.text();
      const parsed = parseRssItems(xml).slice(0, 10);
      okCount++;

      parsed.forEach((entry, idx) => {
        if (!isRecentEnough(entry.date, 10)) return;
        const rawTitle = cleanHeadline(entry.title);
        const rawSnippet = entry.description.slice(0, 320);
        const fullText = `${rawTitle} ${rawSnippet}`;
        if (!rawTitle || NOISE_REGEX.test(fullText)) return;

        const geo = geoNLP(fullText);
        const sig = classify(fullText);
        const dt = entry.date.toISOString();

        items.push({
          id: `GNEWS-${Date.now().toString(36).slice(-4)}-${fIdx + 1}-${idx + 1}`,
          date: dt, firstSeen: dt, lastSeen: dt,
          lat: geo ? geo.lat : 0,
          lng: geo ? geo.lng : 0,
          region: geo ? geo.region : (feed.langGroup === 'latin' ? 'NA' : 'APAC'),
          domain: sig.domain,
          state: sig.explained ? 0 : 1,
          sources: 1,
          channels: feed.label.toUpperCase(),
          rawTitle,
          rawSnippet,
          location: geo ? geo.name : '',
          isWitness: false,
          langGroup: feed.langGroup,
          explained: sig.explained,
          cause: sig.cause,
          links: [{ source: feed.label, title: rawTitle, url: entry.link }]
        });
      });
    } catch (err) {
      console.warn(`[GNEWS ${feed.label}] Warning:`, err.message);
    }
  }));

  return { ok: okCount > 0, items };
}

// ============================================================================
// 3. REDDIT ANTI-BLOCCO (ARCTIC SHIFT + PULLPUSH + RSS FALLBACK, ANONIMIZZATO)
// ============================================================================
function normalizeRedditPost(p, sub, idx) {
  const title = cleanHeadline(p.title || '');
  const selftext = String(p.selftext || p.description || '').replace(/\s+/g, ' ').trim().slice(0, 360);
  const fullText = `${title} ${selftext}`;
  if (!title || NOISE_REGEX.test(fullText)) return null;

  const createdSec = Number(p.created_utc || 0);
  const dtObj = createdSec > 0 ? new Date(createdSec * 1000) : (p.date instanceof Date ? p.date : new Date());
  if (!isRecentEnough(dtObj, 10)) return null;

  const permalink = p.permalink
    ? (p.permalink.startsWith('http') ? p.permalink : `https://www.reddit.com${p.permalink}`)
    : (p.link || '');
  if (!permalink) return null;

  const geo = geoNLP(fullText);
  const sig = classify(fullText);
  const dt = dtObj.toISOString();
  const isWitness = /\b(i saw|we saw|i filmed|i recorded|just saw|spotted|my video|sighting|overhead|outside my|tonight|last night)\b/i.test(fullText);

  return {
    id: `REDDIT-${Date.now().toString(36).slice(-4)}-${sub.slice(0, 3).toUpperCase()}-${idx + 1}`,
    date: dt, firstSeen: dt, lastSeen: dt,
    lat: geo ? geo.lat : 0,
    lng: geo ? geo.lng : 0,
    region: geo ? geo.region : 'NA',
    domain: sig.domain,
    state: sig.explained ? 0 : 1,
    sources: 1,
    channels: `REDDIT r/${sub}`,
    rawTitle: title,
    rawSnippet: selftext,
    location: geo ? geo.name : '',
    isWitness,
    langGroup: 'latin',
    explained: sig.explained,
    cause: sig.cause,
    // GDPR: zero username salvati, solo link pubblico al thread
    links: [{ source: `Reddit r/${sub}`, title, url: permalink }]
  };
}

async function getReddit() {
  const subs = ['UFOs', 'UAP', 'UFOB', 'HighStrangeness', 'Skydentify'];
  const items = [];
  const seenUrls = new Set();
  let ok = false;

  for (const sub of subs) {
    let subFetched = false;

    // 1. Arctic Shift API (non bloccata dagli IP datacenter GitHub)
    try {
      const url = `https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${encodeURIComponent(sub)}&limit=15&sort=desc`;
      const res = await fetchWithTimeout(url, { accept: 'application/json' }, 9000);
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        if (rows.length > 0) {
          ok = true;
          subFetched = true;
          rows.forEach((p, idx) => {
            const norm = normalizeRedditPost(p, sub, idx);
            if (norm && !seenUrls.has(norm.links[0].url)) {
              seenUrls.add(norm.links[0].url);
              items.push(norm);
            }
          });
        }
      }
    } catch (err) {}

    // 2. Fallback PullPush API
    if (!subFetched) {
      try {
        const url = `https://api.pullpush.io/reddit/search/submission/?subreddit=${encodeURIComponent(sub)}&size=12&sort=desc`;
        const res = await fetchWithTimeout(url, { accept: 'application/json' }, 9000);
        if (res.ok) {
          const json = await res.json();
          const rows = Array.isArray(json?.data) ? json.data : [];
          if (rows.length > 0) {
            ok = true;
            subFetched = true;
            rows.forEach((p, idx) => {
              const norm = normalizeRedditPost(p, sub, idx);
              if (norm && !seenUrls.has(norm.links[0].url)) {
                seenUrls.add(norm.links[0].url);
                items.push(norm);
              }
            });
          }
        }
      } catch (err) {}
    }

    // 3. Fallback RSS pubblico Reddit
    if (!subFetched) {
      try {
        const url = `https://www.reddit.com/r/${encodeURIComponent(sub)}/new/.rss?limit=10`;
        const res = await fetchWithTimeout(url, { accept: 'application/atom+xml, application/xml, text/xml' }, 8000);
        if (res.ok) {
          const xml = await res.text();
          const parsed = parseRssItems(xml);
          if (parsed.length > 0) {
            ok = true;
            parsed.forEach((entry, idx) => {
              const norm = normalizeRedditPost(entry, sub, idx);
              if (norm && !seenUrls.has(norm.links[0].url)) {
                seenUrls.add(norm.links[0].url);
                items.push(norm);
              }
            });
          }
        }
      } catch (err) {}
    }
  }

  return { ok, items };
}

// ============================================================================
// 4. BLUESKY PUBBLICO (AUTO-DISCOVERY FEED CURATI + RICERCA MULTILINGUA)
// ============================================================================
function extractBskyPostItem(post, idx, tagLabel) {
  const text = String(post?.record?.text || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length < 20 || NOISE_REGEX.test(text)) return null;

  const dtObj = post?.record?.createdAt ? new Date(post.record.createdAt) : new Date();
  if (!isRecentEnough(dtObj, 10)) return null;

  const did = post?.author?.did || '';
  const rkey = String(post?.uri || '').split('/').pop() || '';
  if (!did || !rkey) return null;
  // Usa il DID anonimo nell'URL per evitare di salvare handle/username privati
  const postUrl = `https://bsky.app/profile/${did}/post/${rkey}`;

  const geo = geoNLP(text);
  const sig = classify(text);
  const dt = dtObj.toISOString();
  const shortTitle = text.length > 110 ? `${text.slice(0, 107)}...` : text;
  const isWitness = /\b(i saw|we saw|just saw|spotted|filmed|over my|sighting|avvistat|目撃|拍到|заметили|شوهد)\b/i.test(text);

  return {
    id: `BSKY-${Date.now().toString(36).slice(-4)}-${idx + 1}`,
    date: dt, firstSeen: dt, lastSeen: dt,
    lat: geo ? geo.lat : 0,
    lng: geo ? geo.lng : 0,
    region: geo ? geo.region : 'NA',
    domain: sig.domain,
    state: sig.explained ? 0 : 1,
    sources: 1,
    channels: 'BLUESKY PUBLIC',
    rawTitle: shortTitle,
    rawSnippet: text.slice(0, 360),
    location: geo ? geo.name : '',
    isWitness,
    langGroup: 'latin',
    explained: sig.explained,
    cause: sig.cause,
    links: [{ source: `Bluesky (${tagLabel})`, title: shortTitle, url: postUrl }]
  };
}

async function getBluesky() {
  const items = [];
  const seenUrls = new Set();
  let ok = false;

  // 1. Auto-discovery dei feed curati pubblici UAP/UFO (non richiede login)
  try {
    const discUrl = 'https://public.api.bsky.app/xrpc/app.bsky.unspecced.getPopularFeedGenerators?query=uap&limit=4';
    const discRes = await fetchWithTimeout(discUrl, { accept: 'application/json' }, 8000);
    if (discRes.ok) {
      const discJson = await discRes.json();
      const feeds = Array.isArray(discJson?.feeds) ? discJson.feeds : [];
      for (const f of feeds.slice(0, 3)) {
        if (!f?.uri) continue;
        try {
          const feedUrl = `https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=${encodeURIComponent(f.uri)}&limit=15`;
          const fRes = await fetchWithTimeout(feedUrl, { accept: 'application/json' }, 8000);
          if (!fRes.ok) continue;
          const fJson = await fRes.json();
          const posts = Array.isArray(fJson?.feed) ? fJson.feed : [];
          if (posts.length > 0) ok = true;
          posts.forEach((row, idx) => {
            const item = extractBskyPostItem(row?.post, items.length + idx, f.displayName || 'UAP Feed');
            if (item && !seenUrls.has(item.links[0].url)) {
              seenUrls.add(item.links[0].url);
              items.push(item);
            }
          });
        } catch (err) {}
      }
    }
  } catch (err) {}

  // 2. Integrazione con ricerca diretta multilingue (EN, IT, ES, JP, ZH, RU, AR, AF, USO)
  const queries = [
    'ufo sighting',
    'uap sighting',
    'uso ufo ocean',
    'strange lights sky',
    'avvistamento ufo',
    'avistamiento ovni',
    'ufo south africa',
    'أضواء غريبة سماء',
    'UFO 目撃',
    '不明潜水物体',
    '不明飛行物 目擊',
    'НЛО заметили'
  ];

  await Promise.all(queries.map(async (q) => {
    try {
      const url = `https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&limit=8&sort=latest`;
      const res = await fetchWithTimeout(url, { accept: 'application/json' }, 8000);
      if (!res.ok) return;
      const json = await res.json();
      const posts = Array.isArray(json?.posts) ? json.posts : [];
      if (posts.length > 0) ok = true;
      posts.forEach((post, idx) => {
        const item = extractBskyPostItem(post, items.length + idx, 'Search');
        if (item && !seenUrls.has(item.links[0].url)) {
          seenUrls.add(item.links[0].url);
          items.push(item);
        }
      });
    } catch (err) {}
  }));

  return { ok, items };
}

// ============================================================================
// 5. MASTODON / FEDIVERSO (OCCIDENTALE + ISTANZA GIAPPONESE mstdn.jp)
// ============================================================================
async function getMastodon() {
  const endpoints = [
    { instance: 'mastodon.social', tag: 'uap' },
    { instance: 'mastodon.social', tag: 'ufo' },
    { instance: 'mastodon.social', tag: 'uso' },
    { instance: 'mastodon.social', tag: 'ovni' },
    { instance: 'mstdn.social', tag: 'uap' },
    { instance: 'mstdn.jp', tag: 'ufo' }
  ];

  const items = [];
  const seenUrls = new Set();
  let ok = false;

  await Promise.all(endpoints.map(async (ep) => {
    try {
      const url = `https://${ep.instance}/api/v1/timelines/tag/${encodeURIComponent(ep.tag)}?limit=12`;
      const res = await fetchWithTimeout(url, { accept: 'application/json' }, 8000);
      if (!res.ok) return;
      const statuses = await res.json();
      if (!Array.isArray(statuses)) return;
      ok = true;

      statuses.forEach((st, idx) => {
        const text = decodeXmlEntities(st?.content || '');
        const postUrl = st?.url || st?.uri || '';
        if (!text || text.length < 25 || !postUrl || seenUrls.has(postUrl) || NOISE_REGEX.test(text)) return;

        const dtObj = st?.created_at ? new Date(st.created_at) : new Date();
        if (!isRecentEnough(dtObj, 10)) return;

        seenUrls.add(postUrl);
        const geo = geoNLP(text);
        const sig = classify(text);
        const dt = dtObj.toISOString();
        const shortTitle = text.length > 110 ? `${text.slice(0, 107)}...` : text;
        const isWitness = /\b(i saw|we saw|just saw|spotted|filmed|sighting|avvistat|目撃)\b/i.test(text);

        items.push({
          id: `MSTD-${Date.now().toString(36).slice(-4)}-${items.length + idx + 1}`,
          date: dt, firstSeen: dt, lastSeen: dt,
          lat: geo ? geo.lat : 0,
          lng: geo ? geo.lng : 0,
          region: geo ? geo.region : (ep.instance === 'mstdn.jp' ? 'APAC' : 'EU'),
          domain: sig.domain,
          state: sig.explained ? 0 : 1,
          sources: 1,
          channels: `MASTODON (${ep.instance})`,
          rawTitle: shortTitle,
          rawSnippet: text.slice(0, 360),
          location: geo ? geo.name : '',
          isWitness,
          langGroup: ep.instance === 'mstdn.jp' ? 'east' : 'latin',
          explained: sig.explained,
          cause: sig.cause,
          // GDPR: nessun username salvato
          links: [{ source: `Mastodon #${ep.tag}`, title: shortTitle, url: postUrl }]
        });
      });
    } catch (err) {}
  }));

  return { ok, items };
}

// ============================================================================
// AGENTE VERIFICATORE IA (GOOGLE GEMINI API — GEOLOCALIZZAZIONE + 8 LINGUE)
// ============================================================================
async function callGeminiJson(prompt) {
  const openFenceRegex = /^\x60{3}(?:json)?\s*/i;
  const closeFenceRegex = /\x60{3}\s*$/i;

  for (const model of GEMINI_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
      const res = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: 'low' }
          }
        })
      }, 50000);

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.warn(`[GEMINI ${model}] HTTP ${res.status}: ${errBody.slice(0, 180)}`);
        continue;
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = rawText.replace(openFenceRegex, '').replace(closeFenceRegex, '').trim();
      const parsed = JSON.parse(cleaned);
      return { model, parsed };
    } catch (err) {
      console.warn(`[GEMINI ${model}] Error:`, err.message);
    }
  }
  return null;
}

async function verifyBatchWithGemini(batch) {
  const inputPayload = batch.map((item, idx) => ({
    idx,
    source: item.channels,
    date: item.date,
    title: item.rawTitle,
    snippet: item.rawSnippet
  }));

  const prompt = `You are the OSINT Geolocation & Fact-Checking Agent for PYXIS (a Sky & Sea UAP/USO radar).
Analyze each item in the JSON array below and return a JSON object: {"results": [ ... ]}.

STRICT RULES:
1. KEEP ONLY REAL, RECENT EYEWITNESS SIGHTINGS OR ANOMALOUS AERIAL/MARITIME REPORTS (sky UAP, sea/underwater USO, transmedium, strange lights, mystery drones over specific cities/coasts/seas).
   Set "keep": false for: politics, Congress/Senate hearings, Pentagon/AARO/DoD announcements or declassified files, historical/old archives, movies/TV/games, science/astrobiology news, podcasts, memes, routine war/military drone combat news, or posts with no identifiable real-world sighting location.
2. GEOLOCATION OF THE ACTUAL SIGHTING (NEVER THE PUBLISHER OR CAPITAL):
   Extract the EXACT city, town, mountain, lake, coast, or sea where witnesses saw/filmed the object and provide accurate decimal coordinates ("lat", "lng") for THAT sighting spot.
   CRITICAL: A Chinese, Russian, Japanese, Korean, Arabic, Spanish, or US news outlet often reports a sighting that happened in another city or another country (e.g., a Chinese newspaper reporting a sighting in Chile or California). ALWAYS geolocate where the SIGHTING occurred, NEVER the newsroom city or country capital. If no specific sighting location is stated, set "keep": false.
3. CLASSIFY DOMAIN & CAUSE:
   - "domain": "air", "sea" (maritime/underwater/USO), or "transmedium" (air-to-water or water-to-air).
   - "explained": true ONLY if the report identifies a conventional cause (Starlink, SpaceX/rocket launch, meteor/bolide, weather balloon, drone show, flare, aircraft, hoax/CGI/debunk); otherwise false.
   - "cause": short conventional cause string if explained is true, else null.
4. REGION CODE: Must be one of: "EU", "NA", "SA", "APAC", "ARCTIC", "ANTARCTIC".
5. MANDATORY TRANSLATION INTO ALL 8 LANGUAGES (NO UNTRANSLATED SOURCE TEXT):
   Regardless of whether the input is in Chinese, Japanese, Korean, Russian, Arabic, Spanish, Portuguese, French, Italian, or English, you MUST write an original, neutral headline (max 90 chars) in "title" and a neutral 1-2 sentence factual summary (max 240 chars) in "summary" genuinely translated into EVERY SINGLE ONE of these 8 languages:
   - "en": English
   - "it": Italian
   - "es": Spanish
   - "pt": Portuguese
   - "fr": French
   - "ru": Russian
   - "zh": Simplified Chinese
   - "ar": Arabic
   Never leave non-English text inside "en", "it", "es", "pt", or "fr". Never copy publisher text verbatim. Never include private usernames.

For each item return:
{
  "idx": number,
  "keep": boolean,
  "location": "Specific Sighting City/Sea, Country (in English)",
  "lat": number,
  "lng": number,
  "region": "EU|NA|SA|APAC|ARCTIC|ANTARCTIC",
  "domain": "air|sea|transmedium",
  "explained": boolean,
  "cause": string|null,
  "title": {"en":"...","it":"...","es":"...","pt":"...","fr":"...","ru":"...","zh":"...","ar":"..."},
  "summary": {"en":"...","it":"...","es":"...","pt":"...","fr":"...","ru":"...","zh":"...","ar":"..."}
}

ITEMS:
${JSON.stringify(inputPayload)}`;

  const res = await callGeminiJson(prompt);
  if (!res || !Array.isArray(res.parsed?.results)) return { model: null, verified: [] };

  const nonLatinScriptRegex = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/;
  const verified = [];
  for (const dec of res.parsed.results) {
    if (!dec || !dec.keep) continue;
    const orig = batch[dec.idx];
    if (!orig) continue;

    const lat = Number(dec.lat);
    const lng = Number(dec.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180) continue;
    if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) continue;

    const locName = String(dec.location || orig.location || '').trim();
    const titleEn = String(dec.title?.en || '').trim();
    const titleIt = String(dec.title?.it || '').trim();
    const summaryEn = String(dec.summary?.en || '').trim();

    // Scarta se mancano traduzioni reali o se in EN/IT sono rimasti caratteri non latini (CN/JP/KR/RU/AR)
    if (!titleEn || !titleIt || !summaryEn) continue;
    if (nonLatinScriptRegex.test(titleEn) || nonLatinScriptRegex.test(titleIt) || nonLatinScriptRegex.test(summaryEn)) continue;

    if (!locName || NOISE_REGEX.test(titleEn) || NOISE_REGEX.test(locName)) continue;
    if (/^(usa|united states|russia|china|japan|korea|africa|south africa|egypt|saudi arabia|worldwide|global|unknown|earth)$/i.test(locName)) continue;
    if (!hasConsistentCountryCoords(locName, lat, lng)) continue;

    const validRegions = new Set(['EU', 'NA', 'SA', 'APAC', 'ARCTIC', 'ANTARCTIC']);
    const region = validRegions.has(dec.region) ? dec.region : inferRegionFromCoords(lat, lng);
    const domain = ['air', 'sea', 'transmedium'].includes(dec.domain) ? dec.domain : orig.domain;
    const isExplained = Boolean(dec.explained || orig.explained);
    const causeText = dec.cause || orig.cause || null;

    const normalizeLangMap = (obj, fallbackStr) => {
      const fb = String(fallbackStr || '').trim();
      const base = (obj && typeof obj === 'object') ? obj : {};
      const en = String(base.en || fb).trim();
      return {
        en,
        it: String(base.it || en).trim(),
        es: String(base.es || en).trim(),
        pt: String(base.pt || en).trim(),
        fr: String(base.fr || en).trim(),
        ru: String(base.ru || en).trim(),
        zh: String(base.zh || en).trim(),
        ar: String(base.ar || en).trim()
      };
    };

    verified.push({
      id: `PYX-${Date.now().toString(36).slice(-4).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      date: orig.date,
      firstSeen: orig.firstSeen,
      lastSeen: orig.lastSeen,
      lat: Number(lat.toFixed(4)),
      lng: Number(lng.toFixed(4)),
      region,
      domain,
      state: isExplained ? 0 : 1,
      sources: 1,
      channels: orig.channels,
      location: locName,
      title: normalizeLangMap(dec.title, titleEn),
      summary: normalizeLangMap(dec.summary, summaryEn),
      links: orig.links,
      checks: {
        adsb: 'PENDING',
        ais: 'NONE',
        sat: causeText && /starlink|spacex|rocket|satellite|meteor|bolide/i.test(causeText) ? `MATCH: ${causeText}` : 'NONE',
        weather: isExplained && causeText ? `AI: ${causeText}` : 'CLEAR'
      },
      notes: isExplained && causeText
        ? [{ author: 'PYXIS-AI', badge: 'VERIFIER', text: `Conventional explanation identified: ${causeText}.` }]
        : [],
      aiVerified: true
    });
  }

  return { model: res.model, verified };
}

function rulesFallbackVerify(candidates) {
  const verified = [];
  for (const orig of candidates) {
    if (!orig.location || (orig.lat === 0 && orig.lng === 0)) continue;
    verified.push({
      id: `PYX-${Date.now().toString(36).slice(-4).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      date: orig.date,
      firstSeen: orig.firstSeen,
      lastSeen: orig.lastSeen,
      lat: Number(orig.lat.toFixed(4)),
      lng: Number(orig.lng.toFixed(4)),
      region: orig.region || inferRegionFromCoords(orig.lat, orig.lng),
      domain: orig.domain || 'air',
      state: orig.explained ? 0 : 1,
      sources: 1,
      channels: orig.channels,
      location: orig.location,
      title: makeMultilingualFallback(orig.rawTitle),
      summary: makeMultilingualFallback(orig.rawSnippet || orig.rawTitle),
      links: orig.links,
      checks: {
        adsb: 'PENDING',
        ais: 'NONE',
        sat: orig.cause && /starlink|spacex|rocket|satellite/i.test(orig.cause) ? `MATCH: ${orig.cause}` : 'NONE',
        weather: orig.explained && orig.cause ? `RULE: ${orig.cause}` : 'CLEAR'
      },
      notes: [],
      aiVerified: false
    });
  }
  return verified;
}

// ============================================================================
// PRIORITIZZAZIONE & INTERLEAVING EQUILIBRATO (LATINO + RU/ASIA + AFRICA/MENA)
// ============================================================================
function geoPriorityScore(item) {
  let score = 0;
  if (item.isWitness) score += 6;
  if (item.lat !== 0 || item.lng !== 0) score += 5;
  const txt = `${item.rawTitle} ${item.rawSnippet}`;

  // Segnali di testimonianza / ripresa (Latino + Russo + Giapponese + Cinese + Coreano + Arabo)
  const hasSightingCue =
    /\b(i saw|we saw|i filmed|just saw|spotted|filmed|witnessed|sighting|avvistat\w*|avistad\w*|observé|gesichtet|video|footage)\b/i.test(txt) ||
    /(?:заметили|сняли|очевидц|наблюдали|видео|в небе|над морем|подводн|目撃|撮影|動画|上空|夜空|海上|海中|不明潜水物体|未確認飛行物体|謎の光|目擊|目击|拍到|拍攝|拍摄|影片|視頻|视频|海域|不明飛行物|不明飞行物|不明潛水物|不明潜水物|목격|촬영|영상|상공|바다|رصد|شوهد|شاهد|تصوير|فيديو|في السماء|فوق البحر|أضواء غريبة|جسم غريب|جسم مضيء)/i.test(txt);
  if (hasSightingCue) score += 3;

  // Segnali di località specifica (Latino + Russo + Giapponese + Cinese + Coreano + Arabo)
  const hasGeoCue =
    /\b(in|near|over|above|off|at|sopra|vicino|a|en|cerca de|sobre|em|perto de|près de|au-dessus)\s+[A-ZÀ-Ü][a-zà-ü]{2,}/u.test(txt) ||
    /(?:в|над|под|около|рядом с|в небе над|в районе)\s+[А-ЯЁ][а-яё]{2,}/u.test(txt) ||
    /[\u4e00-\u9fff]{1,4}(?:県|都|府|道|省|市|區|区|縣|县|町|村|鎮|镇|島|岛|灣|湾|海|沖|海峽|海峡|港)/.test(txt) ||
    /[\uac00-\ud7af]{2,4}(?:시|도|군|구|섬|해상|앞바다)/.test(txt) ||
    /(?:في|فوق|قرب|بسماء|سماء|ساحل|شاطئ|مدينة|محافظة|منطقة)\s+[\u0600-\u06FF]{3,}/.test(txt);
  if (hasGeoCue) score += 3;

  return score;
}

function interleaveFreshCandidates(listsBySource, knownUrls, rejectedHashes = new Set()) {
  // listsBySource: [0: reddit, 1: bluesky, 2: mastodon, 3: gdelt, 4: gnews]
  const isFresh = item =>
    Array.isArray(item.links) &&
    item.links.some(lk => lk.url && !knownUrls.has(lk.url) && !rejectedHashes.has(hashUrl(lk.url)));
  const sortQueue = list => list.filter(isFresh).sort((a, b) => geoPriorityScore(b) - geoPriorityScore(a));

  const gnewsAll = listsBySource[4] || [];
  const gnewsLatin = sortQueue(gnewsAll.filter(item => item.langGroup === 'latin' || !item.langGroup));
  const gnewsEast = sortQueue(gnewsAll.filter(item => item.langGroup === 'east'));
  const gnewsAfMena = sortQueue(gnewsAll.filter(item => item.langGroup === 'afmena'));

  // 0: reddit, 1: bluesky, 2: mastodon, 3: gdelt, 4: gnewsLatin, 5: gnewsEast (RU/JP/ZH/KR), 6: gnewsAfMena (ZA/AR)
  const queues = [
    sortQueue(listsBySource[0] || []),
    sortQueue(listsBySource[1] || []),
    sortQueue(listsBySource[2] || []),
    sortQueue(listsBySource[3] || []),
    gnewsLatin,
    gnewsEast,
    gnewsAfMena
  ];

  // Priorità invariata su testimoni diretti e lingue latine + corsie dedicate RU/Asia e Africa/MENA
  const schedule = [0, 1, 2, 4, 0, 1, 3, 5, 4, 6];
  const interleaved = [];
  const seenLocal = new Set();
  let added = true;

  while (added && interleaved.length < MAX_CANDIDATES_PER_RUN * 2) {
    added = false;
    for (const idx of schedule) {
      const q = queues[idx];
      while (q && q.length > 0) {
        const candidate = q.shift();
        const url = candidate.links?.[0]?.url;
        if (url && !seenLocal.has(url)) {
          seenLocal.add(url);
          interleaved.push(candidate);
          added = true;
          break;
        }
      }
    }
  }
  return interleaved;
}

// ============================================================================
// PERSISTENZA, CLUSTERING SPAZIO-TEMPORALE (85 KM / 7 GIORNI) & RETENTION
// ============================================================================
function loadExistingData() {
  try {
    if (!fs.existsSync(DATA_FILE)) return { events: [], rejectedCache: {} };
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const events = Array.isArray(parsed?.events) ? parsed.events : [];
    const nowMs = Date.now();
    const ttlMs = REJECTED_TTL_DAYS * MS_PER_DAY;
    const rawCache = (parsed?.rejectedCache && typeof parsed.rejectedCache === 'object') ? parsed.rejectedCache : {};
    const rejectedCache = {};
    for (const [h, ts] of Object.entries(rawCache)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && (nowMs - ts) <= ttlMs) {
        rejectedCache[h] = ts;
      }
    }
    return { events, rejectedCache };
  } catch (err) {
    console.warn('[DATA] Could not parse existing data.json, starting fresh:', err.message);
    return { events: [], rejectedCache: {} };
  }
}

function pruneRejectedCache(cacheObj) {
  const nowMs = Date.now();
  const ttlMs = REJECTED_TTL_DAYS * MS_PER_DAY;
  const entries = Object.entries(cacheObj || {})
    .filter(([, ts]) => typeof ts === 'number' && Number.isFinite(ts) && (nowMs - ts) <= ttlMs)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_REJECTED_HASHES);
  return Object.fromEntries(entries);
}
function mergeAndClusterEvents(existingEvents, newEvents, requireAiVerified = false) {
  const nowMs = Date.now();

  // 1. Filtra i vecchi eventi secondo la finestra di conservazione (30g / 60g / 12m), coerenza geo e verifica IA
  const retained = existingEvents.filter(ev => {
    if (requireAiVerified && !ev.aiVerified) return false;
    const dt = new Date(ev.lastSeen || ev.date || 0);
    const ageDays = (nowMs - dt.getTime()) / MS_PER_DAY;
    const maxDays = RETENTION_DAYS[ev.state] ?? 60;
    return Number.isFinite(ageDays) && ageDays <= maxDays && Number.isFinite(ev.lat) && Number.isFinite(ev.lng) && hasConsistentCountryCoords(ev.location, ev.lat, ev.lng);
  });

  const existingUrls = new Set();
  retained.forEach(ev => (ev.links || []).forEach(lk => lk?.url && existingUrls.add(lk.url)));

  // 2. Unisce i nuovi eventi per prossimità geografica (<= 85 km) e temporale (<= 7 giorni)
  for (const incoming of newEvents) {
    const incomingUrl = incoming.links?.[0]?.url;
    if (incomingUrl && existingUrls.has(incomingUrl)) continue;
    if (incomingUrl) existingUrls.add(incomingUrl);

    const incTime = new Date(incoming.lastSeen || incoming.date).getTime();
    let matchedCluster = null;

    for (const cluster of retained) {
      const clTime = new Date(cluster.lastSeen || cluster.date).getTime();
      const diffDays = Math.abs(incTime - clTime) / MS_PER_DAY;
      if (diffDays > CLUSTER_WINDOW_DAYS) continue;
      const distKm = haversineKm(cluster.lat, cluster.lng, incoming.lat, incoming.lng);
      if (distKm <= CLUSTER_RADIUS_KM) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      const mergedLinks = Array.isArray(matchedCluster.links) ? [...matchedCluster.links] : [];
      for (const lk of (incoming.links || [])) {
        if (lk?.url && !mergedLinks.some(m => m.url === lk.url)) mergedLinks.push(lk);
      }
      matchedCluster.links = mergedLinks.slice(0, 12);
      matchedCluster.sources = Math.max(matchedCluster.sources || 1, matchedCluster.links.length);

      // Aggiorna canali senza duplicati
      const chSet = new Set(
        `${matchedCluster.channels || ''}, ${incoming.channels || ''}`
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      );
      matchedCluster.channels = Array.from(chSet).slice(0, 4).join(', ');

      // Aggiorna timestamp più recente
      if (incTime > new Date(matchedCluster.lastSeen || matchedCluster.date).getTime()) {
        matchedCluster.lastSeen = incoming.lastSeen || incoming.date;
        matchedCluster.date = matchedCluster.lastSeen;
      }

      // Evoluzione dominio (transmedium > sea > air)
      if (incoming.domain === 'transmedium') matchedCluster.domain = 'transmedium';
      else if (incoming.domain === 'sea' && matchedCluster.domain === 'air') matchedCluster.domain = 'sea';

      // Evoluzione stato: Spiegato (0) prevale; altrimenti >= 2 fonti promuove a Evento Aperto (2)
      if (incoming.state === 0 || matchedCluster.state === 0) {
        matchedCluster.state = 0;
        if (incoming.checks?.sat && incoming.checks.sat !== 'NONE') matchedCluster.checks.sat = incoming.checks.sat;
        if (incoming.checks?.weather && incoming.checks.weather !== 'CLEAR') matchedCluster.checks.weather = incoming.checks.weather;
      } else if (matchedCluster.sources >= 2) {
        matchedCluster.state = 2;
      }

      if (incoming.aiVerified) matchedCluster.aiVerified = true;
    } else {
      retained.push(incoming);
    }
  }

  // 3. Ordina per data più recente e limita la dimensione del file JSON
  retained.sort((a, b) => new Date(b.lastSeen || b.date).getTime() - new Date(a.lastSeen || a.date).getTime());
  return retained.slice(0, MAX_STORED_EVENTS);
}

// ============================================================================
// ESECUZIONE PRINCIPALE
// ============================================================================
async function run() {
  console.log('[PYXIS] Starting live OSINT fetch pipeline...');
  const { events: existingEvents, rejectedCache } = loadExistingData();
  const knownUrls = new Set();
  existingEvents.forEach(ev => (ev.links || []).forEach(lk => lk?.url && knownUrls.add(lk.url)));
  const rejectedHashes = new Set(Object.keys(rejectedCache));
  console.log(`[PYXIS] Loaded ${existingEvents.length} existing events (${knownUrls.size} known URLs, ${rejectedHashes.size} cached rejected hashes).`);

  // Acquisizione parallela di tutte e 5 le fonti OSINT
  const [gdeltRes, gnewsRes, redditRes, bskyRes, mstdRes] = await Promise.all([
    getGDELT(),
    getGoogleNews(),
    getReddit(),
    getBluesky(),
    getMastodon()
  ]);

  console.log(`[PYXIS] Sources raw count -> GDELT:${gdeltRes.items.length} | GNEWS:${gnewsRes.items.length} | REDDIT:${redditRes.items.length} | BSKY:${bskyRes.items.length} | MASTODON:${mstdRes.items.length}`);

  // Interleaving equilibrato (Testimoni + Latino + RU/Asia + Africa/MENA) escludendo link già accettati o scartati
  const freshCandidates = interleaveFreshCandidates(
    [redditRes.items, bskyRes.items, mstdRes.items, gdeltRes.items, gnewsRes.items],
    knownUrls,
    rejectedHashes
  ).slice(0, MAX_CANDIDATES_PER_RUN);

  console.log(`[PYXIS] Fresh candidates queued for verification: ${freshCandidates.length}`);

  let verifiedNew = [];
  let aiEnabled = false;
  let usedModel = 'rules';
  const nowMs = Date.now();

  if (GEMINI_API_KEY && freshCandidates.length > 0) {
    for (let i = 0; i < freshCandidates.length; i += GEMINI_BATCH_SIZE) {
      const batch = freshCandidates.slice(i, i + GEMINI_BATCH_SIZE);
      const { model, verified } = await verifyBatchWithGemini(batch);
      if (model) {
        aiEnabled = true;
        usedModel = model;
        verifiedNew.push(...verified);

        // Memorizza gli hash dei soli link effettivamente scartati da Gemini (evita di riprocessarli per 10 giorni)
        const keptUrls = new Set();
        verified.forEach(ev => (ev.links || []).forEach(lk => lk?.url && keptUrls.add(lk.url)));
        for (const cand of batch) {
          const url = cand.links?.[0]?.url;
          if (url && !keptUrls.has(url)) {
            rejectedCache[hashUrl(url)] = nowMs;
          }
        }
      } else {
        // Non inserisce mai pin grezzi non tradotti o geolocalizzati solo per parole chiave
        console.warn('[PYXIS] Gemini unavailable for batch — skipping unverified fallback to preserve translation & geolocation quality.');
      }
    }
    console.log(`[PYXIS] Verification (${aiEnabled ? usedModel : 'offline'}) kept: ${verifiedNew.length}/${freshCandidates.length}`);
  } else if (!GEMINI_API_KEY && freshCandidates.length > 0) {
    console.warn('[PYXIS] GEMINI_API_KEY not set — falling back to local gazetteer rules.');
    verifiedNew = rulesFallbackVerify(freshCandidates);
  } else if (GEMINI_API_KEY) {
    aiEnabled = true;
    usedModel = GEMINI_MODELS[0];
  }

  const finalEvents = mergeAndClusterEvents(existingEvents, verifiedNew, Boolean(GEMINI_API_KEY));
  const prunedRejectedCache = pruneRejectedCache(rejectedCache);

  const payload = {
    updatedAt: new Date().toISOString(),
    aiVerifier: {
      enabled: aiEnabled,
      model: usedModel
    },
    sources: {
      gdelt: { ok: gdeltRes.ok, count: gdeltRes.items.length },
      gnews: { ok: gnewsRes.ok, count: gnewsRes.items.length },
      reddit: { ok: redditRes.ok, count: redditRes.items.length },
      bluesky: { ok: bskyRes.ok, count: bskyRes.items.length },
      mastodon: { ok: mstdRes.ok, count: mstdRes.items.length }
    },
    rejectedCache: prunedRejectedCache,
    events: finalEvents
  };

  fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`[PYXIS] Saved data.json with ${finalEvents.length} total events (${Object.keys(prunedRejectedCache).length} rejected hashes cached).`);
}

run().catch(err => {
  console.error('[PYXIS] Fatal pipeline error:', err);
  process.exit(1);
});
