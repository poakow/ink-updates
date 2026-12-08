// Ink Updates checker. Runs on GitHub Actions every few minutes: matches your titles on MangaDex,
// scans the newest English chapters, records them in data/state.json and sends ntfy alerts for titles with the bell on.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const API = 'https://api.mangadex.org';
const RATINGS = ['safe', 'suggestive', 'erotica', 'pornographic'].map(r => 'contentRating[]=' + r).join('&');
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const normalize = s => String(s ?? '').normalize('NFKC').toLocaleLowerCase('en').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const chapterNumber = c => { const n = Number.parseFloat(c); return Number.isFinite(n) && /^\d/.test(String(c ?? '')) ? n : null; };
export const mdIdFromUrl = u => String(u ?? '').match(/mangadex\.org\/title\/([0-9a-f-]{36})/i)?.[1] ?? null;
const fmt = n => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);

export function createChecker({ fetchJson, send, now = () => new Date().toISOString(), pace = 260 }) {
  let last = 0;
  const get = async path => { const wait = last + pace - Date.now(); if (wait > 0) await sleep(wait); last = Date.now(); return fetchJson(API + path); };

  function titlesOf(manga) { const a = manga.attributes ?? {}; return [...Object.values(a.title ?? {}), ...(a.altTitles ?? []).flatMap(o => Object.values(o))].map(normalize).filter(Boolean); }
  function pickCover(manga) { return manga.relationships?.find(r => r.type === 'cover_art')?.attributes?.fileName ?? null; }
  function chapterInfo(chapter) { const a = chapter.attributes ?? {}; return { number: chapterNumber(a.chapter), label: a.chapter ?? null, at: a.readableAt ?? a.publishAt ?? null, url: a.externalUrl || 'https://mangadex.org/chapter/' + chapter.id, id: chapter.id }; }

  async function match(entry) {
    const direct = mdIdFromUrl(entry.mdUrl);
    if (direct) { const body = await get(`/manga/${direct}?includes[]=cover_art`); return { mdId: direct, cover: pickCover(body.data) }; }
    const body = await get(`/manga?title=${encodeURIComponent(entry.title)}&limit=10&includes[]=cover_art&${RATINGS}&order[relevance]=desc`);
    const wanted = normalize(entry.title), hit = (body.data ?? []).find(m => titlesOf(m).includes(wanted));
    return hit ? { mdId: hit.id, cover: pickCover(hit) } : null;
  }
  async function newestFor(mdId) {
    const body = await get(`/manga/${mdId}/feed?limit=20&translatedLanguage[]=en&order[readableAt]=desc&includeExternalUrl=1&${RATINGS}`);
    const list = (body.data ?? []).map(chapterInfo);
    if (!list.length) return null;
    const max = Math.max(...list.map(c => c.number ?? -1));
    return { latest: list[0], max: max >= 0 ? max : null };
  }
  const touch = (touched, id, item) => { if (!touched.has(id)) touched.set(id, item.max ?? null); };
  const record = (item, info) => { if (info.number !== null) item.max = Math.max(item.max ?? -1, info.number); if (!item.latest || Date.parse(info.at) >= Date.parse(item.latest.at)) item.latest = { chapter: info.label, at: info.at, url: info.url }; };

  async function run(library, state, { matchBudget = 120, scanPages = 8, refreshBudget = 25 } = {}) {
    state.items ??= {}; const by = new Map(library.entries.map(e => [e.id, e])), touched = new Map(), report = { matched: 0, scanned: 0, alerts: 0, errors: [] };
    for (const id of Object.keys(state.items)) if (!by.has(id)) delete state.items[id];
    // 1. Find the MangaDex series for titles that don't have one yet (a small batch per run).
    const pending = library.entries.filter(e => { const s = state.items[e.id]; return !s || (s.match !== 'matched' && (e.mdUrl && e.mdUrl !== s.triedUrl || !s.tried)); }).sort((a, b) => (b.notify ? 1 : 0) - (a.notify ? 1 : 0)).slice(0, matchBudget);
    for (const entry of pending) {
      const item = state.items[entry.id] ??= {};
      try {
        const found = await match(entry); item.tried = now(); item.triedUrl = entry.mdUrl ?? '';
        if (!found) { item.match = 'unmatched'; continue; }
        Object.assign(item, found, { match: 'matched' }); report.matched++;
        const newest = await newestFor(found.mdId); if (newest) { item.latest = { chapter: newest.latest.label, at: newest.latest.at, url: newest.latest.url }; item.max = newest.max; }
      } catch (error) { report.errors.push(entry.title + ': ' + error.message); if (/429/.test(error.message)) break; }
    }
    // 2. Scan the newest chapters site-wide and pick out the ones for your titles.
    const byMd = new Map(); for (const [id, item] of Object.entries(state.items)) if (item.mdId) byMd.set(item.mdId, id);
    const stop = state.scanAt ? Date.parse(state.scanAt) - 120000 : 0; let newestSeen = null, done = false;
    for (let page = 0; page < scanPages && !done; page++) {
      let body; try { body = await get(`/chapter?limit=100&offset=${page * 100}&translatedLanguage[]=en&order[readableAt]=desc&includeFutureUpdates=0&includeExternalUrl=1&${RATINGS}`); } catch (error) { report.errors.push('scan: ' + error.message); break; }
      const rows = body.data ?? []; if (!rows.length) break;
      for (const chapter of rows) {
        const info = chapterInfo(chapter); if (!info.at) continue; newestSeen ??= info.at; report.scanned++;
        if (Date.parse(info.at) <= stop) { done = true; break; }
        const id = byMd.get(chapter.relationships?.find(r => r.type === 'manga')?.id); if (!id) continue;
        const item = state.items[id]; touch(touched, id, item); record(item, info);
      }
    }
    if (newestSeen && (!state.scanAt || Date.parse(newestSeen) > Date.parse(state.scanAt))) state.scanAt = newestSeen;
    // 3. Safety net: re-check a few bell titles directly in case the site-wide scan missed something.
    const stale = library.entries.filter(e => e.notify && state.items[e.id]?.mdId).sort((a, b) => String(state.items[a.id].checked ?? '').localeCompare(String(state.items[b.id].checked ?? ''))).slice(0, refreshBudget);
    for (const entry of stale) {
      const item = state.items[entry.id]; item.checked = now();
      try { const newest = await newestFor(item.mdId); if (newest && newest.max !== null && (item.max ?? -1) < newest.max) { touch(touched, entry.id, item); item.max = newest.max; item.latest = { chapter: newest.latest.label, at: newest.latest.at, url: newest.latest.url }; } }
      catch (error) { report.errors.push(entry.title + ': ' + error.message); if (/429/.test(error.message)) break; }
    }
    // 4. One alert per title with the bell on, only for chapters newer than anything we had already seen.
    for (const [id, from] of touched) {
      const entry = by.get(id), item = state.items[id]; if (!entry?.notify || from === null || item.max === null || item.max <= from) continue;
      const count = Math.max(1, Math.round(item.max - from));
      try { await send({ title: entry.title.slice(0, 120), message: count > 1 ? `Chapters ${fmt(from + 1)}–${fmt(item.max)} are out.` : `Chapter ${fmt(item.max)} is out.`, click: item.latest?.url, tags: ['fire'], priority: 3 }); report.alerts++; }
      catch (error) { report.errors.push('notify ' + entry.title + ': ' + error.message); item.max = from; /* try again next run */ }
    }
    state.checkedAt = now(); return report;
  }
  return { run, match, newestFor };
}

async function main() {
  const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };
  const library = await readJson('library.json', { entries: [] }), state = await readJson('data/state.json', { items: {} });
  const server = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/+$/, ''), topic = (process.env.NTFY_TOPIC || '').trim();
  const fetchJson = async url => { const r = await fetch(url, { headers: { 'User-Agent': 'InkUpdates/1.0 (personal tracker)', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('MangaDex answered ' + r.status); return r.json(); };
  const send = async message => { if (!topic) return; const r = await fetch(server + '/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, ...message }), signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('ntfy answered ' + r.status); };
  const before = JSON.stringify({ ...state, checkedAt: 0 });
  const report = await createChecker({ fetchJson, send }).run(library, state);
  console.log(JSON.stringify(report, null, 1).slice(0, 4000));
  const changed = JSON.stringify({ ...state, checkedAt: 0 }) !== before;
  if (!changed) state.checkedAt = (await readJson('data/state.json', {})).checkedAt ?? state.checkedAt;
  await mkdir('data', { recursive: true }); await writeFile('data/state.json', JSON.stringify(state));
  if (process.env.NTFY_TOPIC === undefined) console.log('No NTFY_TOPIC secret set: chapters are tracked but no phone alerts are sent.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error); process.exit(1); });
