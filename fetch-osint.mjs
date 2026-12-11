// fetch-osint.mjs — Motore OSINT server-side (zero dipendenze npm, Node 20+)
import fs from 'node:fs';

const GAZETTEER = [
  { keys: ['new jersey', 'toms river', 'atlantic city', 'nj'], name: 'New Jersey, USA', lat: 40.058, lng: -74.406, region: 'NA' },
  { keys: ['new york', 'nyc', 'brooklyn', 'manhattan', 'long island'], name: 'New York, USA', lat: 40.713, lng: -74.006, region: 'NA' },
  { keys: ['los angeles', 'california', 'san diego', 'san francisco', 'socal'], name: 'California, USA', lat: 34.052, lng: -118.244, region: 'NA' },
  { keys: ['phoenix', 'arizona', 'tucson', 'sedona'], name: 'Arizona, USA', lat: 33.448, lng: -112.074, region: 'NA' },
  { keys: ['las vegas', 'nevada', 'area 51'], name: 'Nevada, USA', lat: 36.169, lng: -115.139, region: 'NA' },
  { keys: ['texas', 'austin', 'houston', 'dallas', 'san antonio'], name: 'Texas, USA', lat: 30.267, lng: -97.743, region: 'NA' },
  { keys: ['florida', 'miami', 'orlando', 'tampa'], name: 'Florida, USA', lat: 27.994, lng: -81.760, region: 'NA' },
  { keys: ['seattle', 'washington state', 'oregon', 'portland'], name: 'Pacific Northwest, USA', lat: 47.606, lng: -122.332, region: 'NA' },
  { keys: ['chicago', 'illinois', 'michigan', 'ohio', 'detroit'], name: 'Midwest, USA', lat: 41.878, lng: -87.630, region: 'NA' },
  { keys: ['colorado', 'denver', 'utah', 'new mexico', 'albuquerque'], name: 'Mountain West, USA', lat: 39.739, lng: -104.990, region: 'NA' },
  { keys: ['washington dc', 'virginia', 'maryland', 'pentagon', 'langley'], name: 'Mid-Atlantic, USA', lat: 38.907, lng: -77.037, region: 'NA' },
  { keys: ['alaska', 'anchorage', 'fairbanks'], name: 'Alaska, USA', lat: 64.201, lng: -149.494, region: 'ARCTIC' },
  { keys: ['hawaii', 'honolulu', 'maui'], name: 'Hawaii, Pacific', lat: 21.307, lng: -157.858, region: 'APAC' },
  { keys: ['toronto', 'ontario', 'montreal', 'vancouver', 'canada', 'alberta'], name: 'Canada', lat: 43.653, lng: -79.383, region: 'NA' },
  { keys: ['mexico', 'mexico city', 'cdmx', 'tijuana', 'guadalajara', 'monterrey'], name: 'Mexico', lat: 19.433, lng: -99.133, region: 'NA' },
  { keys: ['london', 'uk', 'england', 'manchester', 'scotland', 'suffolk', 'lakenheath', 'britain'], name: 'United Kingdom', lat: 51.507, lng: -0.128, region: 'EU' },
  { keys: ['ireland', 'dublin', 'cork'], name: 'Ireland', lat: 53.350, lng: -6.260, region: 'EU' },
  { keys: ['milano', 'milan', 'lombardia', 'garda', 'torino', 'turin', 'venezia', 'venice'], name: 'Nord Italia', lat: 45.464, lng: 9.190, region: 'EU' },
  { keys: ['roma', 'rome', 'napoli', 'naples', 'sicilia', 'sicily', 'palermo', 'italy', 'italia'], name: 'Italia', lat: 41.903, lng: 12.496, region: 'EU' },
  { keys: ['paris', 'france', 'lyon', 'marseille', 'normandy'], name: 'France', lat: 48.857, lng: 2.352, region: 'EU' },
  { keys: ['madrid', 'barcelona', 'spain', 'españa', 'valencia', 'canary'], name: 'Spain', lat: 40.417, lng: -3.704, region: 'EU' },
  { keys: ['lisbon', 'lisboa', 'portugal', 'porto', 'azores'], name: 'Portugal', lat: 38.722, lng: -9.139, region: 'EU' },
  { keys: ['berlin', 'munich', 'germany', 'deutschland', 'ramstein', 'frankfurt', 'hamburg'], name: 'Germany', lat: 51.166, lng: 10.452, region: 'EU' },
  { keys: ['zurich', 'switzerland', 'geneva', 'alps', 'austria', 'vienna'], name: 'Alpine Region, EU', lat: 47.377, lng: 8.542, region: 'EU' },
  { keys: ['amsterdam', 'netherlands', 'holland', 'belgium', 'brussels'], name: 'Benelux, EU', lat: 52.368, lng: 4.904, region: 'EU' },
  { keys: ['norway', 'oslo', 'hessdalen', 'sweden', 'stockholm', 'finland', 'denmark'], name: 'Nordics, EU', lat: 59.914, lng: 10.752, region: 'EU' },
  { keys: ['svalbard', 'arctic', 'greenland', 'iceland', 'reykjavik'], name: 'Arctic Circle', lat: 74.500, lng: 15.000, region: 'ARCTIC' },
  { keys: ['poland', 'warsaw', 'czech', 'prague', 'romania', 'greece', 'athens'], name: 'Eastern / SE Europe', lat: 50.064, lng: 19.945, region: 'EU' },
  { keys: ['ukraine', 'kyiv', 'russia', 'moscow', 'siberia'], name: 'Eastern Europe / Russia', lat: 55.756, lng: 37.617, region: 'EU' },
  { keys: ['brazil', 'brasil', 'sao paulo', 'rio de janeiro', 'amazon'], name: 'Brazil', lat: -23.551, lng: -46.633, region: 'SA' },
  { keys: ['argentina', 'buenos aires', 'patagonia', 'cordoba'], name: 'Argentina', lat: -34.604, lng: -58.382, region: 'SA' },
  { keys: ['chile', 'santiago', 'atacama', 'peru', 'lima', 'colombia', 'bogota'], name: 'Andes / South America', lat: -23.650, lng: -70.400, region: 'SA' },
  { keys: ['japan', 'tokyo', 'osaka', 'okinawa', 'fukushima'], name: 'Japan', lat: 35.676, lng: 139.650, region: 'APAC' },
  { keys: ['china', 'beijing', 'shanghai', 'guangzhou', 'taiwan', 'taipei'], name: 'East Asia', lat: 31.230, lng: 121.474, region: 'APAC' },
  { keys: ['korea', 'seoul', 'busan'], name: 'South Korea', lat: 37.567, lng: 126.978, region: 'APAC' },
  { keys: ['australia', 'sydney', 'melbourne', 'perth', 'brisbane', 'new zealand', 'auckland'], name: 'Australia / NZ', lat: -33.869, lng: 151.209, region: 'APAC' },
  { keys: ['india', 'delhi', 'mumbai', 'bangalore', 'pakistan', 'dubai', 'israel', 'turkey', 'istanbul'], name: 'Middle East / South Asia', lat: 28.614, lng: 77.209, region: 'APAC' },
  { keys: ['antarctica', 'antarctic', 'south pole', 'mcmurdo'], name: 'Antarctica', lat: -65.000, lng: -62.000, region: 'ANTARCTIC' },
  { keys: ['atlantic ocean', 'pacific ocean', 'mediterranean', 'north sea', 'baltic sea', 'caribbean'], name: 'Open Sea Sector', lat: 36.000, lng: -25.000, region: 'EU' }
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
  const isSea = /(ocean|sea|maritime|underwater|submerged|uso|navy ship|vessel|coast guard|offshore|submarine|mare|oceano)/i.test(low);
  const isTrans = /(transmedium|emerged from water|into the ocean|entered the sea)/i.test(low);
  return {
    explained: Boolean(m),
    cause: m ? m[0] : null,
    domain: isTrans ? 'transmedium' : (isSea ? 'sea' : 'air')
  };
}

function geoNLP(text) {
  const low = ` ${String(text || '').toLowerCase()} `;
  for (const g of GAZETTEER) {
    for (const k of g.keys) {
      if (low.includes(` ${k} `) || low.includes(` ${k},`) || low.includes(` ${k}.`) || low.includes(`#${k}`)) return g;
    }
  }
  return null;
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function safeFetch(url, headers = {}) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 14000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'PYXIS-OSINT-Bot/1.0 (+https://github.com)', ...headers }
    });
    clearTimeout(id);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (e) {
    clearTimeout(id);
    throw e;
  }
}

async function getGDELT() {
  const q = encodeURIComponent('(UFO OR UAP OR "mystery drone" OR "strange lights")');
  const url = `https://api.gdeltproject.org/api/v2/geo/geo?query=${q}&format=GeoJSON&timespan=7d&maxpoints=60`;
  const data = await (await safeFetch(url)).json();
  const feats = Array.isArray(data?.features) ? data.features : [];
  const out = [];
  const now = Date.now();

  feats.forEach((f, idx) => {
    const coords = f?.geometry?.coordinates;
    if (!Array.isArray(coords)) return;
    const lng = Number(coords[0]), lat = Number(coords[1]);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 81.5) return;

    const props = f.properties || {};
    const place = props.name || `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
    const html = String(props.html || '');
    const links = [];
    const re = /<a[^>]+href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null && links.length < 5) {
      const href = m[1].trim();
      const title = stripTags(m[2]);
      if (href.startsWith('http') && title) links.push({ url: href, title, source: 'GDELT Press' });
    }
    const title = links[0]?.title || `Segnalazione stampa — ${place}`;
    const sig = classify(`${title} ${place}`);
    const count = Math.max(Number(props.count) || 1, links.length, 1);
    const dt = new Date(now - (idx % 7) * 86400000);

    out.push({
      id: `GDELT-${idx + 1}`,
      date: dt.toISOString(),
      lat, lng,
      region: inferRegion(lat, lng),
      domain: sig.domain,
      state: sig.explained ? 0 : (count >= 2 ? 2 : 1),
      sources: count,
      channels: 'GDELT 2.0 Press',
      location: place,
      title,
      summary: links.length > 1 ? `${links.length} articoli reali indicizzati da GDELT nell'area di ${place}.` : `Notizia geolocalizzata da GDELT Press presso ${place}.`,
      links,
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  });
  return out;
}

async function getGoogleNews() {
  const url = 'https://news.google.com/rss/search?q=UFO+OR+UAP+sighting+when:7d&hl=en-US&gl=US&ceid=US:en';
  const xml = await (await safeFetch(url)).text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  const out = [];

  items.slice(0, 40).forEach((raw, idx) => {
    const title = stripTags((raw.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const link = stripTags((raw.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const pubDate = stripTags((raw.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
    const geo = geoNLP(title);
    if (!geo || !link) return;

    const dt = new Date(pubDate);
    const validDt = isNaN(dt.getTime()) ? new Date() : dt;
    const sig = classify(title);
    out.push({
      id: `GNEWS-${idx + 1}`,
      date: validDt.toISOString(),
      lat: geo.lat + ((idx % 5) - 2) * 0.07,
      lng: geo.lng + (((idx * 3) % 5) - 2) * 0.07,
      region: geo.region,
      domain: sig.domain,
      state: sig.explained ? 0 : 1,
      sources: 1,
      channels: 'Google News RSS',
      location: geo.name,
      title: title.slice(0, 110),
      summary: title,
      links: [{ url: link, title: title.slice(0, 80), source: 'Google News' }],
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  });
  return out;
}

async function getReddit() {
  const url = 'https://www.reddit.com/r/UFOs/new.json?limit=35';
  const data = await (await safeFetch(url)).json();
  const children = Array.isArray(data?.data?.children) ? data.data.children : [];
  const out = [];

  children.forEach((c, idx) => {
    const d = c.data || {};
    const title = String(d.title || '');
    const body = String(d.selftext || '');
    const geo = geoNLP(`${title} ${body}`);
    if (!geo) return;

    const dt = d.created_utc ? new Date(d.created_utc * 1000) : new Date();
    const sig = classify(`${title} ${body}`);
    const link = d.permalink ? `https://www.reddit.com${d.permalink}` : 'https://www.reddit.com/r/UFOs';

    out.push({
      id: `RDT-${idx + 1}`,
      date: dt.toISOString(),
      lat: geo.lat + ((idx % 5) - 2) * 0.08,
      lng: geo.lng + (((idx * 2) % 5) - 2) * 0.08,
      region: geo.region,
      domain: sig.domain,
      state: sig.explained ? 0 : 1,
      sources: 1,
      channels: 'Reddit r/UFOs',
      location: geo.name,
      title: title.slice(0, 110),
      summary: body ? body.slice(0, 260) : title,
      links: [{ url: link, title: `r/UFOs — ${title.slice(0, 65)}`, source: 'Reddit' }],
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  });
  return out;
}

async function getMastodon() {
  const url = 'https://mastodon.social/api/v1/timelines/tag/uap?limit=30';
  const posts = await (await safeFetch(url)).json();
  if (!Array.isArray(posts)) return [];
  const out = [];

  posts.forEach((p, idx) => {
    const text = stripTags(p.content || '');
    const geo = geoNLP(text);
    if (!geo) return;
    const dt = p.created_at ? new Date(p.created_at) : new Date();
    const sig = classify(text);
    const acct = p.account?.acct || 'mastodon';

    out.push({
      id: `MAST-${idx + 1}`,
      date: dt.toISOString(),
      lat: geo.lat + ((idx % 5) - 2) * 0.08,
      lng: geo.lng + (((idx * 3) % 5) - 2) * 0.08,
      region: geo.region,
      domain: sig.domain,
      state: sig.explained ? 0 : 1,
      sources: 1,
      channels: `Mastodon (@${acct})`,
      location: geo.name,
      title: text.slice(0, 96) + (text.length > 96 ? '…' : ''),
      summary: text.slice(0, 280),
      links: p.url ? [{ url: p.url, title: `Mastodon — @${acct}`, source: 'Mastodon' }] : [],
      checks: { adsb: 'PENDING', ais: 'NONE', sat: sig.explained && /starlink|spacex|satellite/i.test(sig.cause || '') ? `MATCH: ${sig.cause}` : 'NONE', weather: sig.explained ? `TEXT: ${sig.cause}` : 'CLEAR' }
    });
  });
  return out;
}

function clusterEvents(raw) {
  const clustered = [];
  for (const item of raw) {
    const itemMs = new Date(item.date).getTime();
    const existing = clustered.find(e =>
      Math.abs(new Date(e.date).getTime() - itemMs) <= 2 * 86400000 &&
      haversineKm(e.lat, e.lng, item.lat, item.lng) <= 85
    );
    if (existing) {
      existing.sources += item.sources;
      for (const lk of (item.links || [])) {
        if (!existing.links.some(x => x.url === lk.url) && existing.links.length < 8) existing.links.push(lk);
      }
      if (!existing.channels.includes(item.channels.split(' ')[0])) {
        existing.channels = `${existing.channels} • ${item.channels}`;
      }
      if (existing.state !== 0 && item.state !== 0 && existing.sources >= 2) existing.state = 2;
    } else {
      clustered.push(item);
    }
  }
  clustered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return clustered.slice(0, 150);
}

async function run() {
  const results = await Promise.allSettled([getGDELT(), getGoogleNews(), getReddit(), getMastodon()]);
  const names = ['gdelt', 'gnews', 'reddit', 'mastodon'];
  const sources = {};
  const combined = [];

  results.forEach((r, i) => {
    const key = names[i];
    if (r.status === 'fulfilled') {
      sources[key] = { ok: true, count: r.value.length };
      combined.push(...r.value);
    } else {
      sources[key] = { ok: false, count: 0, error: String(r.reason?.message || 'err') };
    }
  });

  const payload = {
    updatedAt: new Date().toISOString(),
    sources,
    events: clusterEvents(combined)
  };

  fs.writeFileSync('data.json', JSON.stringify(payload, null, 2));
  console.log(`Saved ${payload.events.length} live OSINT events to data.json`, sources);
}

run();
