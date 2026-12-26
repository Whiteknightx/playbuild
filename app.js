// ── OUTPUT SAFETY ──
// Game names, URLs and scraped text are controlled by publishers: escape before innerHTML.
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
const $ = id => document.getElementById(id);

// ── STORE LOOKUPS ──
// Steam blocks browsers from reading store pages, so lookups go through our own server (groundwork/server.py).
// Set this to its public address once it is online. Until then the live site says lookups are off.
const STORE_API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://127.0.0.1:8140' : '';

async function api(path) {
  let r;
  try { r = await fetch(STORE_API + '/api/' + path); } catch { throw new Error('The lookup server is not answering.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'The lookup failed. Try again.');
  return d;
}

const findGames = text => api('search?q=' + encodeURIComponent(text));

async function storePage(text) {
  const [hit] = await findGames(text);
  if (!hit) throw new Error(`"${text}" was not found on Steam.`);
  const [page] = await api('store?ids=' + hit.appid);
  return page;
}

if (!STORE_API) {
  document.querySelectorAll('[data-lookup]').forEach(el => { el.disabled = true; });
  document.querySelectorAll('.lookup-off').forEach(el => {
    el.hidden = false;
    el.textContent = 'Game lookups are off for now. Steam does not let a website read its pages directly, and our lookup server is not online yet.';
  });
}

// ── STATE ──
const GENRES = ['horror', 'action', 'rpg', 'strategy', 'puzzle', 'simulation', 'adventure'];
const genreName = g => g === 'rpg' ? 'RPG' : g[0].toUpperCase() + g.slice(1);
let uploadedCapsule = null;
let capsuleScores = null;
let auditScores = null;
let shelfPosition = 4;
let shelfOrder = null;
let checklistState = {};
let activeGenre = 'horror';
let loadedGenreData = {};
let sandboxGames = [];

// ── REFERENCE GAMES ──
async function addReferenceGame() {
  const input = $('sandbox-input'), text = input.value.trim(), btn = $('sandbox-add');
  if (!text) { showToast('Enter a game name or Steam link'); return; }
  btn.disabled = true;
  try {
    const game = await storePage(text);
    if (sandboxGames.some(g => g.appid === game.appid)) { showToast('That game is already on the list'); return; }
    sandboxGames.push(game);
    input.value = '';
    renderSandboxList();
  } catch (e) {
    showToast(e.message);
  } finally {
    btn.disabled = false;
  }
}

function removeReferenceGame(appid) {
  sandboxGames = sandboxGames.filter(g => g.appid !== appid);
  renderSandboxList();
}

function renderSandboxList() {
  $('sandbox-games-list').innerHTML = sandboxGames.map(g => `
    <div class="game">
      <img src="${esc(safeUrl(g.image))}" alt=""/>
      <div><b>${esc(g.name)}</b><small>${g.about_words} words, ${g.screenshots} screenshots</small></div>
      <button class="btn" aria-label="Remove ${esc(g.name)}" onclick="removeReferenceGame(${Number(g.appid)})">Remove</button>
    </div>`).join('');
}

// ── GAME NAME SUGGESTIONS ──
function initAutocomplete(inputId, listId) {
  const input = $(inputId), list = $(listId);
  let timer, active = -1, latest = 0;
  const hide = () => { list.classList.remove('visible'); active = -1; };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const term = input.value.trim(), mine = ++latest;
    if (term.length < 2 || /https?:|\.com/.test(term)) { hide(); return; }
    timer = setTimeout(async () => {
      let html;
      try {
        const games = (await findGames(term)).slice(0, 6);
        html = games.map(g => `
          <button type="button" class="ac-item" data-id="${Number(g.appid)}"><img src="${esc(safeUrl(g.image))}" alt=""/><span>${esc(g.name)}</span></button>`).join('')
          || '<p class="note">No games found</p>';
      } catch (e) {
        html = `<p class="note">${esc(e.message)}</p>`;
      }
      if (mine !== latest) return; // a newer search has started
      list.innerHTML = html;
      list.classList.add('visible');
      active = -1;
    }, 250);
  });

  list.addEventListener('click', e => {
    const item = e.target.closest('.ac-item');
    if (!item) return;
    e.preventDefault();
    input.value = `https://store.steampowered.com/app/${item.dataset.id}/`;
    hide();
    input.focus();
  });

  input.addEventListener('keydown', e => {
    const items = list.classList.contains('visible') ? [...list.querySelectorAll('.ac-item')] : [];
    if (e.key === 'Escape') { hide(); return; }
    if (e.key === 'Enter') {
      if (active >= 0 && items[active]) items[active].click();
      else { latest++; clearTimeout(timer); hide(); (inputId === 'steam-url' ? analyzePage : addReferenceGame)(); }
      return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    active = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
    items.forEach((el, i) => el.classList.toggle('ac-active', i === active));
  });

  document.addEventListener('click', e => { if (!input.contains(e.target) && !list.contains(e.target)) hide(); });
}

// ── NAVIGATION ──
function switchTab(tab) {
  document.querySelectorAll('.section').forEach(s => s.classList.toggle('active', s.id === 'sec-' + tab));
  document.querySelectorAll('.nav-tab').forEach(t => {
    const on = t.dataset.tab === tab;
    t.classList.toggle('active', on);
    if (on) { t.setAttribute('aria-current', 'page'); t.scrollIntoView({ block: 'nearest', inline: 'center' }); } else t.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-tab],[data-go]');
  if (el) switchTab(el.dataset.tab || el.dataset.go);
});

// ── TOAST ──
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3500);
}

function copyText(id) {
  navigator.clipboard.writeText($(id).value).then(() => showToast('Copied'), () => showToast('Copying was blocked. Select the text and copy it.'));
}

// ── GENRE, SHARED BY ALL TABS ──
async function syncGenreSelection(genre) {
  if (genre !== activeGenre) { // a different genre needs different reference games
    sandboxGames = [];
    renderSandboxList();
  }
  activeGenre = genre;
  shelfOrder = null;
  ['shelf-genre', 'research-genre', 'analytics-genre', 'sandbox-genre'].forEach(id => { $(id).value = genre; });
  await loadGenreData(genre);
  if (genre !== activeGenre) return;
  renderShelf();
  renderResearchTab();
  renderAnalyticsTab();
}

async function loadGenreData(genre) {
  if (loadedGenreData[genre]?.games?.length) return; // Already cached
  try {
    const r = await fetch(`data/genres/${genre}.json?t=${Date.now()}`);
    if (!r.ok) throw new Error('No data file');
    loadedGenreData[genre] = await r.json();
  } catch (e) {
    // Never substitute sample figures: show nothing instead
    loadedGenreData[genre] = { genre_id: genre, genre_name: genreName(genre), games: [], blueprint: [], top_tags: [] };
    showToast('Genre data is unavailable right now');
  }
}

// ── CAPSULE ANALYZER ──
const uploadZone = $('capsule-upload'), fileInput = $('capsule-file');
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('over'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('over');
  if (e.dataTransfer.files.length) handleCapsuleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleCapsuleFile(fileInput.files[0]);
  fileInput.value = ''; // so the same file can be picked again after clearing
});

function handleCapsuleFile(file) {
  if (!file.type.startsWith('image/')) { showToast('That file is not an image'); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('That file is larger than 5 MB'); return; }
  const reader = new FileReader();
  reader.onload = e => { uploadedCapsule = e.target.result; capsuleScores = null; renderCapsule(); };
  reader.readAsDataURL(file);
}

function clearCapsule() {
  uploadedCapsule = capsuleScores = null;
  renderCapsule();
}

function renderCapsule() {
  $('capsule-preview').innerHTML = uploadedCapsule ? `<img src="${uploadedCapsule}" alt="Your capsule"/>` : 'Choose or drop an image<br/>PNG, JPG or WebP, up to 5 MB';
  $('capsule-actions').hidden = !uploadedCapsule;
  $('capsule-results').innerHTML = `<p class="note">${uploadedCapsule ? 'Ready to analyze' : 'Add a capsule to see its results'}</p>`;
  renderShelf();
  updateVisibility();
}

function analyzeCapsule() {
  if (!uploadedCapsule) return;
  const img = new Image();
  img.onload = () => {
    capsuleScores = runLocalAnalysis(img);
    renderCapsuleResults(capsuleScores);
    updateVisibility();
  };
  img.onerror = () => showToast('That image could not be read');
  img.src = uploadedCapsule;
}

function runLocalAnalysis(img) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  ctx.drawImage(img, 0, 0);

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pixelCount = canvas.width * canvas.height;
  const light = i => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;

  let total = 0;
  for (let i = 0; i < data.length; i += 4) total += light(i);
  const avgBrightness = total / pixelCount;

  // Contrast: how far pixels spread from the average
  let sumSqDiff = 0;
  for (let i = 0; i < data.length; i += 4) sumSqDiff += (light(i) - avgBrightness) ** 2;
  const contrastScore = Math.min(100, Math.round((Math.sqrt(sumSqDiff / pixelCount) / 80) * 100));

  const ratioDiff = Math.abs(canvas.width / canvas.height - 460 / 215);
  const ratioScore = ratioDiff < 0.1 ? 100 : ratioDiff < 0.3 ? 80 : 40;

  // Balance: does the middle differ from the rest?
  const centerW = Math.floor(canvas.width * 0.4), centerH = Math.floor(canvas.height * 0.4);
  const cx = Math.floor((canvas.width - centerW) / 2), cy = Math.floor((canvas.height - centerH) / 2);
  let center = 0;
  for (let y = cy; y < cy + centerH; y++) for (let x = cx; x < cx + centerW; x++) center += light((y * canvas.width + x) * 4);
  const focalContrast = Math.abs(center / Math.max(1, centerW * centerH) - avgBrightness);
  const compositionScore = Math.min(100, Math.round(55 + focalContrast * 0.7));

  const brightnessScore = avgBrightness > 30 && avgBrightness < 200 ? 85 : avgBrightness > 20 ? 65 : 45;
  const overall = Math.round(brightnessScore * 0.2 + contrastScore * 0.3 + compositionScore * 0.25 + ratioScore * 0.25);

  const suggestions = [];
  if (avgBrightness < 45) suggestions.push(['Very dark', 'It may sink into Steam\'s dark background.']);
  // 44 is where the lowest tenth of 68 popular capsules sat when measured on 25 Dec 2026
  if (contrastScore < 44) suggestions.push(['Less contrast than most popular capsules', 'That can be a style choice. Check that the logo still reads when small.']);
  if (ratioScore < 80) suggestions.push(['Different shape', 'A header capsule is 920 × 430. Steam will not accept other shapes in that slot.']);
  if (compositionScore < 60) suggestions.push(['Even light', 'The middle is as bright as the edges, so nothing pulls the eye to the center.']);
  if (!suggestions.length) suggestions.push(['Nothing stands out as a problem', 'Look at it on the shelf next.']);

  return { overall, contrast: contrastScore, composition: compositionScore, ratio: ratioScore, suggestions, dimensions: `${canvas.width} × ${canvas.height}` };
}

const grade = n => n >= 80 ? 'good' : n >= 55 ? 'ok' : 'bad';

function renderCapsuleResults(s) {
  const row = (name, n) => `<div class="row"><span>${name}</span><b class="${grade(n)}">${n}</b></div>`;
  $('capsule-results').innerHTML = `
    <div class="figure">${s.overall}<small>of 100, rough estimate</small></div>
    <div class="rows">
      <div class="row"><span>Size</span><b>${s.dimensions}</b></div>
      ${row('Contrast', s.contrast)}${row('Center focus', s.composition)}${row('Shape', s.ratio)}
    </div>
    <ul class="tips">${s.suggestions.map(([t, d]) => `<li><strong>${t}</strong><br/>${d}</li>`).join('')}</ul>`;
}

// ── SHELF SIMULATOR ──
function renderShelf() {
  const games = loadedGenreData[activeGenre]?.games || [];
  const img = g => `<div><img src="${esc(safeUrl(g.capsule_url))}" alt="${esc(g.name)}" loading="lazy" onerror="this.replaceWith(this.alt)"/></div>`;
  const mine = uploadedCapsule
    ? `<div class="crop"><img src="${uploadedCapsule}" alt="Your capsule"/></div>`
    : '<button class="crop" data-go="capsule">Your capsule</button>';

  const hero = games.slice(0, 11).map(img);
  hero.splice(4, 0, mine);
  $('hero-shelf').innerHTML = hero.join('');

  const shelf = (shelfOrder ? shelfOrder.map(i => games[i]) : games).slice(0, 23).map(img);
  shelf.splice(Math.min(shelfPosition, shelf.length), 0, mine);
  $('shelf-grid').innerHTML = games.length ? shelf.join('') : '<div>No games to show</div>';
}

function shuffleShelf() {
  const n = loadedGenreData[activeGenre]?.games?.length || 0;
  shelfOrder = Array.from({ length: n }, (_, i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  renderShelf();
}

function randomizePosition() {
  const spots = Math.min(23, loadedGenreData[activeGenre]?.games?.length || 0) + 1;
  shelfPosition = (shelfPosition + 1 + Math.floor(Math.random() * (spots - 1))) % spots;
  renderShelf();
}

// ── DESCRIPTION BLUEPRINT ──
function renderResearchTab() {
  const data = loadedGenreData[activeGenre];
  if (!data) return;
  const chips = list => (list || []).map(w => `<span>${esc(w)}</span>`).join('') || '<p class="note">No data</p>';
  $('blueprint-flow').innerHTML = (data.blueprint || []).map(n => `<li><strong>${esc(n.section)}</strong><span>${esc(n.avg_percent)} of the text</span><p>${esc(n.description)}</p></li>`).join('');
  $('blueprint-keywords').innerHTML = chips(data.key_phrases);
  $('blueprint-features').innerHTML = chips(data.common_features);
  $('blueprint-competitors').innerHTML = (data.games || []).slice(0, 5).map(g => `
    <a class="game" href="https://store.steampowered.com/app/${esc(g.app_id)}/" target="_blank" rel="noopener"><img src="${esc(safeUrl(g.capsule_url))}" alt=""/><b>${esc(g.name)}</b></a>`).join('');
}

function generateDescriptionTemplate() {
  const data = loadedGenreData[activeGenre];
  if (!data?.blueprint?.length) { showToast('There is no blueprint for this genre'); return; }
  let template = '';
  data.blueprint.forEach(n => { template += `[h2]${n.section}[/h2]\n[FILL IN, about ${n.avg_percent} of the text: ${n.description}]\n\n`; });
  if (data.common_features?.length) template += `[h2]Key features[/h2]\n[list]\n${data.common_features.map(f => `[*] ${f}`).join('\n')}\n[/list]\n`;
  $('template-textarea').value = template;
  $('template-modal').showModal();
}

// ── COLORS AND TAGS ──
function copyHexValue(hex) {
  navigator.clipboard.writeText(hex).then(() => showToast(`Copied ${hex}`), () => showToast(hex));
}

function renderAnalyticsTab() {
  const data = loadedGenreData[activeGenre];
  if (!data) return;
  $('analytics-colors').innerHTML = (data.games || []).slice(0, 10).map(g => `
    <div class="palette"><span>${esc(g.name)}</span><div>${!g.dominant_colors?.length ? '<span class="note">Image not available</span>' : g.dominant_colors.map(c => `<button class="swatch" style="background:${esc(c)}" data-hex="${esc(c)}" aria-label="Copy ${esc(c)}" title="${esc(c)}" onclick="copyHexValue(this.dataset.hex)"></button>`).join('')}</div></div>`).join('');
  $('analytics-note').textContent = `Share of ${data.games?.length || 0} popular ${genreName(activeGenre)} games on Steam`;
  $('analytics-tags').innerHTML = (data.top_tags || []).slice(0, 10).map(t => {
    const pct = Number(t.percentage) || 0;
    return `<div class="tag"><span>${esc(t.tag)}</span><div class="bar"><i style="width:${pct}%"></i></div><b>${pct}%</b></div>`;
  }).join('');
}

// ── STORE AUDIT ──
const RULE_WORDS = 300, RULE_SHOTS = 8; // rules of thumb, shown as such

async function analyzePage() {
  const text = $('steam-url').value.trim(), out = $('page-results'), btn = $('analyze-page-btn');
  if (!text) { showToast('Enter a game name or Steam link'); return; }
  if (text.includes('itch.io')) { showToast('itch.io pages are not supported yet'); return; }
  auditScores = null;
  out.innerHTML = '<p class="note">Reading the store page</p>';
  btn.disabled = true;
  try {
    const page = await storePage(text);
    const refs = sandboxGames.filter(g => g.appid !== page.appid);
    const avg = key => refs.length ? Math.round(refs.reduce((s, g) => s + g[key], 0) / refs.length) : null;
    const share = (n, target) => target ? Math.min(100, Math.round(n / target * 100)) : 100;
    const part = (title, n, unit, rule, ref, low, fine) => {
      const target = ref ?? rule, bar = (label, t, cls) => `<div>${label}: ${t} ${unit}<div class="bar ${cls}"><i style="width:${share(n, t)}%"></i></div></div>`;
      return { score: share(n, target), html: `<div class="panel"><h2>${title}</h2><div class="figure">${n}<small>${unit}</small></div>
        ${bar('Rule of thumb', rule, ref === null ? 'lead-bar' : '')}${ref === null ? '' : bar('Your reference games, average', ref, 'lead-bar')}
        <p>${n < target * 0.8 ? low : fine}</p></div>` };
    };
    const desc = part('Long description', page.about_words, 'words', RULE_WORDS, avg('about_words'),
      'Shorter than the comparison. Say what the player does minute to minute, then list the main features.',
      'Long enough. Break it up with subheadings and gameplay GIFs so it can be skimmed.');
    const shots = part('Screenshots', page.screenshots, 'images', RULE_SHOTS, avg('screenshots'),
      'Fewer than the comparison. Add gameplay from different parts of the game, without debug overlays.',
      'Enough images. Make the first four show different gameplay, since many visitors see only those.');
    auditScores = [['Long description', desc.score], ['Screenshots', shots.score]];
    out.innerHTML = `<h2 class="audited">${esc(page.name)}</h2><div class="audit">${desc.html}${shots.html}</div>
      ${refs.length ? '' : '<p class="note" style="margin-top:16px">Add reference games on the overview to compare with games like yours.</p>'}`;
  } catch (e) {
    out.innerHTML = `<p class="note">${esc(e.message)}</p>`;
  } finally {
    btn.disabled = false;
    updateVisibility();
  }
}

// ── READINESS SCORE ──
function updateVisibility() {
  const scores = [...(capsuleScores ? [['Capsule', capsuleScores.overall]] : []), ...(auditScores || [])];
  const total = scores.length ? Math.round(scores.reduce((s, x) => s + x[1], 0) / scores.length) : 0;
  $('vis-score').innerHTML = scores.length ? `${total}<small>of 100</small>` : 'No checks yet';
  $('vis-bar').style.width = total + '%';
  $('vis-breakdown').innerHTML = scores.map(([name, n]) => `<div class="row"><span>${name}</span><b class="${grade(n)}">${n}</b></div>`).join('')
    || '<p class="note">Analyze a capsule or audit a store page to get a score</p>';
}

// ── LAUNCH CHECKLIST ──
const CHECKLIST_DATA = [
  { group: 'Store images', items: [
    ['cap_header', 'Header capsule', '920 × 430'], ['cap_small', 'Small capsule', '462 × 174'], ['cap_main', 'Main capsule', '1232 × 706'],
    ['cap_vertical', 'Vertical capsule', '748 × 896'], ['cap_library', 'Library capsule', '600 × 900'], ['cap_hero', 'Library hero', '3840 × 1240, no text'], ['cap_logo', 'Library logo', '1280 × 720']] },
  { group: 'Store page', items: [
    ['page_short', 'Short description', 'Up to 300 characters'], ['page_long', 'Long description', 'With subheadings'], ['page_screenshots', 'Screenshots', 'At least 5, 1920 × 1080 or larger'],
    ['page_tags', 'Tags', 'Up to 20'], ['page_system_req', 'System requirements', '']] },
  { group: 'Before launch', items: [
    ['launch_demo', 'Demo build', 'Optional'], ['launch_social', 'Social accounts', 'Optional'], ['launch_community', 'Community hub', ''], ['launch_localization', 'Languages', 'English at least']] },
];

function toggleCheckItem(id, on) {
  checklistState[id] = on;
  try { localStorage.setItem('playbuild-checklist', JSON.stringify(checklistState)); } catch (e) { /* private window: ticks last until it closes */ }
  countChecklist();
}

function countChecklist() {
  const done = items => items.filter(([id]) => checklistState[id]).length;
  const all = CHECKLIST_DATA.flatMap(g => g.items);
  $('check-total').textContent = `${done(all)} of ${all.length} done`;
  CHECKLIST_DATA.forEach((g, i) => { $('check-count-' + i).textContent = `${done(g.items)} of ${g.items.length}`; });
}

function renderChecklist() {
  try { checklistState = JSON.parse(localStorage.getItem('playbuild-checklist')) || {}; } catch (e) { checklistState = {}; }
  $('checklist-wrap').innerHTML = CHECKLIST_DATA.map((g, i) => `
    <div><h2>${g.group}<span id="check-count-${i}"></span></h2>${g.items.map(([id, label, hint]) => `
      <label><input type="checkbox" ${checklistState[id] ? 'checked' : ''} onchange="toggleCheckItem('${id}', this.checked)"/><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</label>`).join('')}</div>`).join('');
  countChecklist();
}

// ── DESCRIPTION EDITOR ──
let currentEditorPlatform = 'steam';

function setPlatform(platform) {
  currentEditorPlatform = platform;
  $('platform-steam').classList.toggle('active', platform === 'steam');
  $('platform-itch').classList.toggle('active', platform === 'itch');
  if (!$('editor-results-wrap').hidden) generateStorePage();
}

function switchEditorTab(tab) {
  document.querySelectorAll('[data-pane]').forEach(b => b.classList.toggle('active', b.dataset.pane === tab));
  $('editor-tab-preview').hidden = tab !== 'preview';
  $('editor-tab-code').hidden = tab !== 'code';
}

function generateStorePage() {
  const draft = $('editor-raw-draft').value.trim();
  if (!draft) { showToast('Write a few notes about your game first'); return; }
  $('editor-placeholder').hidden = true;
  $('editor-results-wrap').hidden = false;
  buildDraft(draft, $('editor-genre').value, $('editor-tone').value, $('editor-tags').value.trim());
}

function buildDraft(draft, genre, tone, customTags) {
  const sentences = (draft.match(/[^.!?]+[.!?]*/g) || []).map(s => s.trim()).filter(s => s.length > 5);
  const hook = sentences[0] || '[FILL IN: one sentence on what the player does]';
  const more = sentences.slice(1, 4).join(' ');
  const features = customTags.split(',').map(t => t.trim()).filter(Boolean);
  if (!features.length) features.push('[FILL IN: feature 1]', '[FILL IN: feature 2]', '[FILL IN: feature 3]');
  const how = '[FILL IN: how it works in your game]';

  // Stock phrases read the same on every page, so the tone picks a question to answer instead
  const mood = {
    dark: 'what the player is afraid of, and what happens if they fail',
    cinematic: 'the one scene players will remember',
    cozy: 'what a calm evening with the game looks like',
    action: 'what a good ten seconds of play feels like',
    humorous: 'the silliest thing that can happen, told straight',
    tactical: 'a hard choice the player has to make',
  }[tone];
  const intro = `[FILL IN: ${mood}]`;
  const short = `${hook} [FILL IN: what sets it apart from other ${genreName(genre).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())} games]`.slice(0, 300);
  const reqs = ['OS', 'Processor', 'Memory', 'Graphics', 'Storage'].map(l => `${l}: [FILL IN]`);

  let about, code;
  if (currentEditorPlatform === 'steam') {
    const bb = `${intro}\n\n${hook} ${more}\n\n[h2]Key features[/h2]\n[list]\n${features.map(f => `[*] [b]${f}[/b]: ${how}`).join('\n')}\n[/list]`;
    about = esc(bb).replace(/\[(\/?)h2\]\n?/g, '<$1h2>').replace(/\[(\/?)b\]/g, '<$1strong>')
      .replace(/\[(\/?)list\]\n?/g, '<$1ul>').replace(/\[\*\] (.*)\n?/g, '<li>$1</li>').replace(/\n/g, '<br>');
    code = `SHORT DESCRIPTION\n${short}\n\nABOUT THIS GAME\n${bb}\n\nMINIMUM\n${reqs.join('\n')}\n\nRECOMMENDED\n${reqs.join('\n')}`;
  } else {
    about = `<p>${esc(intro)}</p>\n<p>${esc(hook)} ${esc(more)}</p>\n<h2>Key features</h2>\n<ul>\n${features.map(f => `<li><strong>${esc(f)}</strong>: ${how}</li>`).join('\n')}\n</ul>`;
    code = `<!-- Tagline: ${esc(short)} -->\n${about}\n<h2>System requirements</h2>\n<p><strong>Minimum</strong><br>${reqs.join('<br>')}</p>\n<p><strong>Recommended</strong><br>${reqs.join('<br>')}</p>`;
  }
  $('prev-short-desc').textContent = short;
  $('prev-long-desc').innerHTML = about;
  $('prev-sys-min').innerHTML = $('prev-sys-rec').innerHTML = reqs.join('<br>');
  $('editor-code-output').value = code;
}

// ── START ──
document.querySelectorAll('[data-genres]').forEach(s => {
  s.innerHTML = GENRES.map(g => `<option value="${g}">${genreName(g)}</option>`).join('');
  if (s.id !== 'editor-genre') s.addEventListener('change', () => syncGenreSelection(s.value));
});
initAutocomplete('sandbox-input', 'sandbox-ac-dropdown');
initAutocomplete('steam-url', 'steam-ac-dropdown');
renderCapsule();
renderChecklist();
syncGenreSelection(activeGenre);
