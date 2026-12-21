// pulse - live feed of my work in public GitHub repositories

const $ = s => document.querySelector(s)
const LANGS = { Python:'#3572a5', Go:'#00add8', JavaScript:'#f1e05a', TypeScript:'#3178c6', C:'#8a8a8a', 'C++':'#f34b7d', Rust:'#dea584', Shell:'#89e051', HTML:'#e34c26', CSS:'#663399', Lua:'#5a6fd6', Java:'#b07219', Ruby:'#701516', PHP:'#4f5d95', Swift:'#f05138', Kotlin:'#a97bff', Dockerfile:'#384d54', Makefile:'#427819', OpenSCAD:'#e5cd45', Zig:'#ec915c', Nix:'#7e7eff', Markdown:'#5c6bc0', JSON:'#a08a5a', YAML:'#cb171e', TOML:'#9c4221', SQL:'#e38c00', Arduino:'#00979d', SVG:'#ff9a00', Text:'#6f6b63', Other:'#4a4843' }
const DAY = 86400, WEEK = 7 * DAY, PAGE = matchMedia('(max-width:980px)').matches ? 20 : 50, POLL = 30000, ACTIVE = 90 * 60, SESSION = 2 * 3600
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const TABS = { all:'All', commit:'Commits', release:'Releases', post:'Posts', pr:'Pull requests & issues' }

let data = null, known = new Set(), fresh = new Set(), filter = {}, tab = 'all', shown = PAGE, etag = ''

// ---- helpers --------------------------------------------------------------------

const el = (tag, attrs = {}, ...kids) => {
	const e = document.createElement(tag)
	for (const [k, v] of Object.entries(attrs)) k === 'class' ? e.className = v : k === 'text' ? e.textContent = v : e.setAttribute(k, v)
	e.append(...kids.filter(k => k !== null && k !== undefined && k !== false && k !== ''))
	return e
}
Element.prototype.fill = function (...kids) { this.replaceChildren(...kids.filter(k => k !== null && k !== undefined && k !== false && k !== '')) }
const svg = (tag, attrs = {}, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e }
// Line icons (Lucide, ISC license), drawn in the text color
const ICONS = {
	activity : '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
	all      : '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
	code     : '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
	commit   : '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
	flame    : '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
	file     : '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
	globe    : '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
	folder   : '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
	stop     : '<rect width="14" height="14" x="5" y="5" rx="1"/>',
	headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
	history  : '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
	issue    : '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>',
	music    : '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
	new      : '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 12h8"/><path d="M12 8v8"/>',
	package  : '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
	search   : '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
	pen      : '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
	pr       : '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" x2="6" y1="9" y2="21"/>',
	sparkles : '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/>',
	star     : '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
	terminal : '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
	tag      : '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
	user     : '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
}
const ico = name => { const s = svg('svg', { class:'ico', viewBox:'0 0 24 24', 'aria-hidden':'true' }); s.innerHTML = ICONS[name]; return s }
const fact = (name, value, label) => el('div', { class:'fact' }, el('span', { class:'fact-ico' }, ico(name)), el('div', {}, value, el('span', { class:'fact-label', text:label })))   // one session figure with its icon
const TAB_ICONS = { all:'all', commit:'commit', release:'tag', post:'pen', pr:'pr' }
const dayKey = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }
const midnight = t => { const d = new Date(t * 1000); d.setHours(0, 0, 0, 0); return d.getTime() / 1000 }
const plural = (n, word, many = word + 's') => `${n.toLocaleString()} ${n === 1 ? word : many}`
const short = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n.toLocaleString()
const nowS = () => Date.now() / 1000
const dateText = t => { const d = new Date(t * 1000); return `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== new Date().getFullYear() ? ', ' + d.getFullYear() : ''}` }

// Spelled out, like "6 hours ago"
const RTF = new Intl.RelativeTimeFormat('en', { numeric:'always' })
function agoLong(t) {
	const s = nowS() - t
	for (const [unit, n] of [['year', 365 * DAY], ['month', 30 * DAY], ['week', 7 * DAY], ['day', DAY], ['hour', 3600], ['minute', 60]]) if (s >= n) return RTF.format(-Math.floor(s / n), unit)
	return 'just now'
}

function ago(t) {
	const s = nowS() - t
	if (s < 60) return 'just now'
	if (s < 3600) return `${Math.floor(s / 60)}m ago`
	if (s < DAY) return `${Math.floor(s / 3600)}h ago`
	if (s < DAY * 30) return `${Math.floor(s / DAY)}d ago`
	return dateText(t)
}

function dayLabel(t) {
	const today = midnight(nowS()), m = midnight(t), d = new Date(t * 1000)
	if (m === today) return 'Today'
	if (m === today - DAY) return 'Yesterday'
	return `${DOW[d.getDay()]}, ${dateText(t)}`
}

function icon(repo, size = '') {
	if (repo?.icon) return el('img', { class:'icon ' + size, src:repo.icon, alt:'', loading:'lazy' })
	const tile = el('span', { class:'icon ' + size, text:(repo?.name || '?')[0].toUpperCase(), 'aria-hidden':'true' })
	tile.style.background = LANGS[repo?.language] || '#8f8a80'
	return tile
}

function langDot(name) { const dot = el('i'); dot.style.background = LANGS[name] || '#8f8a80'; return el('span', { class:'lang' }, dot, name) }

const tip = $('#tip')
let tipTimer
function showTip(e, text) { tip.textContent = text; tip.classList.add('show'); tip.style.left = Math.max(8, Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)) + 'px'; tip.style.top = Math.max(8, e.clientY - (e.pointerType === 'touch' ? 56 : 36)) + 'px'; clearTimeout(tipTimer); if (e.pointerType && e.pointerType !== 'mouse') tipTimer = setTimeout(hideTip, 2500) }
function hideTip() { tip.classList.remove('show') }
const tipped = (node, text) => { node.onmousemove = e => showTip(e, text); node.onmouseleave = hideTip; node.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') showTip(e, text) }); return node }

let toastTimer
function toast(text) {
	$('#toast').textContent = text; $('#toast').classList.add('show')
	clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 5000)
}

// ---- loading ----------------------------------------------------------------------

async function load() {
	try {
		const r = await fetch('api/state', { cache:'no-store', headers:etag ? { 'If-None-Match':etag } : {} })
		if (r.status === 304 || !r.ok) return render(false)
		etag = r.headers.get('ETag') || ''
		const next = await r.json(), R = next.repos
		next.commits = next.commits.map(([t, r, sha, msg, add, del, files]) => ({ kind:'commit', id:sha, t, repo:R[r], sha, msg, add, del, files }))
		next.releases = next.releases.map(([t, r, tag, name, url, notes]) => ({ kind:'release', id:url, t, repo:R[r], tag, name, url, notes }))
		next.items = next.items.map(([kind, title, url, repo, state, created, closed, number]) => ({ kind:'pr', sub:kind, id:url + state, t:Math.max(created, closed || 0), title, url, full:repo, repo:R.find(x => `${next.user}/${x.name}`.toLowerCase() === repo.toLowerCase()), state, created, closed, number }))
		next.stars = next.stars.map(([t, r]) => ({ t, repo:R[r] }))
		next.posts = (next.posts || []).map(p => ({ ...p, kind:'post', id:p.url }))
		next.activity = [...next.commits, ...next.releases, ...next.items, ...next.posts].sort((a, b) => b.t - a.t)
		const arrived = data ? next.activity.filter(a => !known.has(a.id)) : []
		fresh = new Set(arrived.map(a => a.id))
		known = new Set(next.activity.map(a => a.id))
		data = next
		if (arrived.length) {
			const a = arrived[0]
			toast(arrived.length > 1 ? `${arrived.length} new updates` : a.kind === 'post' ? `New post: ${a.title}` : a.kind === 'release' ? `${a.repo.name} ${a.tag} released` : a.kind === 'pr' ? a.title : `New commit to ${a.repo.name}: ${a.msg}`)
		}
		render(true)
	} catch (e) { console.error(e); render(false) }
}

// ---- rendering --------------------------------------------------------------------

function render(changed) {
	if (!data) return
	now()
	if (changed) { latest(); highlights(); grid(); tabs(); hot(); langs(); packages(); stars(); projects() }
	feed()
	fitCommits()
}

// Commits to the last worked on repository closer together than two hours make one working session; other repositories are left out
function session() {
	if (!data.commits.length) return null
	const list = data.commits.filter(c => c.repo === data.commits[0].repo)
	let i = 0
	while (i + 1 < list.length && list[i].t - list[i + 1].t <= SESSION) i++
	const commits = list.slice(0, i + 1)
	return { repo:list[0].repo, commits, active:nowS() - list[0].t < ACTIVE }
}

function now() {
	const s = session(), box = $('#now')
	if (!s) { box.replaceChildren(el('p', { class:'empty', text:'Nothing yet.' })); return }
	const sum = s.commits.reduce((a, c) => [a[0] + Math.max(0, c.add), a[1] + Math.max(0, c.del)], [0, 0]), files = s.commits.reduce((n, c) => n + Math.max(0, c.files), 0), repo = s.repo
	box.classList.toggle('live', s.active)
	$('#nowHead').classList.toggle('live', s.active)
	$('#nowTitle').textContent = s.active ? 'Working on right now' : 'Last worked on'
	box.replaceChildren(
		el('div', { class:'now-head' },
			icon(repo, 'big'),
			el('div', {},
				el('h1', {}, el('a', { href:repo.url, text:repo.name })),
				el('p', { class:'sub', text:repo.description || '' }))),
		el('div', { class:'now-facts' },
			fact('file', el('b', { text:files }), files === 1 ? 'file changed' : 'files changed'),
			fact('commit', el('b', { text:s.commits.length }), s.commits.length === 1 ? 'commit' : 'commits'),
			sum[0] + sum[1] ? fact('code', el('b', {}, el('span', { class:'add', text:'+' + short(sum[0]) }), ' ', el('span', { class:'del', text:'-' + short(sum[1]) })), 'lines') : null),
		el('ol', { class:'now-list' }, ...data.commits.filter(c => c.repo === repo).slice(0, 4).map(c => el('li', {},
			el('time', { text:nowS() - c.t < DAY * 30 ? ago(c.t) : `${Math.floor((nowS() - c.t) / (DAY * 30))}mo ago`, title:new Date(c.t * 1000).toLocaleString() }),   // relative, in months past 30 days
			el('a', { href:`${c.repo.url}/commit/${c.sha}`, text:c.msg })))))
}
// Show as many of the repository's recent commits as fit without making the box taller than its row: two to four
function fitCommits() {
	const box = $('#now'), items = [...box.querySelectorAll('.now-list li')]
	items.forEach((li, i) => li.hidden = i >= 2)
	if (!matchMedia('(min-width:981px)').matches) return
	const h = box.offsetHeight
	for (const li of items.slice(2)) { li.hidden = false; if (box.offsetHeight > h) { li.hidden = true; break } }
}
new ResizeObserver(() => data && fitCommits()).observe($('#radio')); addEventListener('resize', () => data && fitCommits())

// The newest release of all
const newestRelease = () => data.releases.reduce((a, b) => !a || b.t > a.t ? b : a, null)

// The newest blog post and the newest release, preview on the left and text on the right
function latest() {
	const p = data.posts[0], r = newestRelease()
	const fill = (slot, card, url, shot, when, title, text) => {
		$(slot).hidden = false
		$(card).fill(el('a', { class:shot.className, href:url }, ...shot.children),
			el('div', { class:'post-body' }, el('time', { text:when }), el('a', { class:'post-title', href:url, title, text:title }), el('p', { text })))
	}
	if (p) fill('#blogSlot', '#blogCard', p.url, { className:'shot blog', children:p.cover ? [Object.assign(el('img', { src:p.cover, alt:'' }), { onload:unlogo })] : [] }, agoLong(p.t), p.title, p.summary)
	if (r) fill('#releaseSlot', '#releaseCard', r.url, r.repo.og ? { className:'shot', children:[el('img', { src:r.repo.og, alt:`${r.repo.name} preview` })] } : { className:'shot plain', children:[icon(r.repo)] }, agoLong(r.t), `${r.repo.name} ${r.tag}`, r.notes || r.name || r.repo.description || '')
}

// Recent activity: releases and new repositories from the last 30 days, one card per repository; the newest release has its own box above
function highlights() {
	const t = nowS(), month = t - 30 * DAY, released = new Map()
	for (const r of data.releases) if (r.t >= month && !released.has(r.repo)) released.set(r.repo, r)   // newest release per repository
	const repo = (r, extra) => ({ url:r.homepage || r.url, img:r.og, repo:r, title:r.name, sub:r.description || '', ...extra })
	const top = newestRelease()
	const releases = [...released.values()].filter(rel => rel !== top).map(rel => repo(rel.repo, { t:rel.t, url:rel.url, label:`Release ${rel.tag}`, icon:'tag' }))
	const born = data.repos.filter(r => r.created >= month && !r.archived && !released.has(r)).map(r => repo(r, { t:r.created, label:'New repo', icon:'new' }))
	const list = [...releases, ...born].sort((a, b) => b.t - a.t)
	$('#writing').hidden = !list.length
	const card = (h, copy) => el('a', { class:'hl', href:h.url, ...(copy ? { 'aria-hidden':'true', tabindex:'-1' } : {}) },
		h.img ? el('span', { class:'shot' }, el('img', { src:h.img, alt:'' }), el('span', { class:'label' }, ico(h.icon), h.label))
			: el('span', { class:'shot plain' }, h.repo ? icon(h.repo) : ico(h.icon), el('span', { class:'label' }, ico(h.icon), h.label)),   // no preview image: the repository's icon stands in
		el('span', { class:'hl-body' }, el('span', { class:'hl-title' }, el('b', { text:h.title }), el('time', { text:agoLong(h.t) })), el('span', { class:'hint', text:h.sub })))
	// The strip holds the list twice and slides left by one copy, so it loops without a jump
	const track = $('#highlights')
	track.fill(...list.map(h => card(h)), ...list.map(h => card(h, true)))
	track.style.animationDuration = list.length * 5 + 's'
}

// Every repository with a social preview (most starred first), or every website I host (random order), filtered by the search box
let projSig = '', projShown = 0, projKind = 'repos'
// The cards for the open tab; topics and groups only feed the search
const projItems = kind => kind === 'sites' ? (data.sites || []).map(s => ({ ...s, tags:[s.group] })) : data.repos.filter(r => r.og && !PROJ_HIDE.has(r.name)).map(r => ({ ...r, tags:r.topics }))
const PROJ_PAGE = 12, PROJ_HIDE = new Set(['void', 'maxmind-server', 'rfcs', 'weechat', 'rootzone', 'bogonwatch', 'skeleton', 'meshtastic']), projRank = new Map()
const byRank = (a, b) => !!a.archived - !!b.archived || (+b.stars || 0) - (+a.stars || 0) || rank(a) - rank(b)   // live repos before archived ones, each by most stars then random; websites random
const rank = r => projRank.get(r.url) ?? projRank.set(r.url, Math.random()).get(r.url)   // a fresh random order on every page load that polls leave alone
function projects() {
	const list = projItems(projKind)
	const sig = JSON.stringify([projKind, list.map(r => [r.name, r.og, r.description, r.stars, r.tags])])
	if (sig === projSig) return   // polls that change nothing here keep the scroll position
	projSig = sig
	const sizes = { repos:projItems('repos').length, sites:projItems('sites').length }
	$('#gallery').hidden = !sizes.repos && !sizes.sites
	$('#projTabs').replaceChildren(...[['repos', 'folder', 'Repos'], ['sites', 'globe', 'Websites']].filter(([k]) => sizes[k]).map(([k, icon, label]) => {
		const b = el('button', { role:'tab', 'aria-selected':String(projKind === k), class:projKind === k ? 'on' : '' }, ico(icon), label, el('span', { text:sizes[k] }))
		b.onclick = () => { if (projKind !== k) { projKind = k; projSig = ''; projects() } }
		return b
	}))
	projFill(true)
}
function projMatches() {
	const q = $('#projSearch').value.trim().toLowerCase()
	return projItems(projKind).filter(r => (!q || [r.name, r.description, r.url, ...r.tags].join(' ').toLowerCase().includes(q))).sort(byRank)
}
function projFill(reset) {
	const list = projMatches(), box = $('#projBox'), end = $('#projEnd')
	if (reset) { projShown = 0; $('#projGrid').fill(); box.scrollTop = 0 }
	// Add a page at a time until the end marker is out of reach again
	while (projShown < list.length && end.offsetTop - box.scrollTop < box.clientHeight + 400) {
		$('#projGrid').append(...list.slice(projShown, projShown + PROJ_PAGE).map(r => el('a', { class:'proj' + (r.archived ? ' archived' : ''), href:r.url },
			r.og ? Object.assign(el('img', { src:r.og, alt:'', loading:'lazy' }), { onload:e => e.target.classList.toggle('square', e.target.naturalWidth < e.target.naturalHeight * 1.5) }) :   // a square logo is shown whole, not cropped
				 el('span', { class:'proj-ph', text:r.name }),   // a site with no share picture gets its name
			el('span', { class:'proj-body' },
				el('span', { class:'proj-title' }, el('b', { text:r.name }), r.archived ? el('span', { class:'arch', text:'archived' }) : null, r.stars ? el('span', { class:'stars' }, ico('star'), String(r.stars)) : null),
				el('span', { class:'proj-desc', text:r.description || '' })))))
		projShown += PROJ_PAGE
	}
	const all = projItems(projKind).length
	$('#projCount').textContent = list.length === all ? `${all} ${projKind === 'sites' ? 'websites' : 'projects'}` : `${list.length} of ${all}`
	$('#projEmpty').hidden = list.length > 0
	projShade()
}
// Fade the top edge once scrolled down and the bottom edge while there is more below
function projShade() {
	const b = $('#projBox')
	b.classList.toggle('shade-top', b.scrollTop > 2)
	b.classList.toggle('shade-bottom', b.scrollTop + b.clientHeight < b.scrollHeight - 2)
}
$('#projSearch').addEventListener('input', () => data && projFill(true))
$('#projBox').addEventListener('scroll', () => data && projFill(false), { passive:true })   // projFill also updates the edge fades

// Strip cards take the size of a top box while the top boxes sit two to a row
const sizer = new ResizeObserver(() => {
	const s = $('#writing').style
	if (matchMedia('(min-width:981px)').matches) { s.setProperty('--col', ($('.hero').clientWidth - 18) / 2 + 'px'); s.setProperty('--row', $('#now').offsetHeight + 'px') } else { s.removeProperty('--col'); s.removeProperty('--row') }
})
sizer.observe($('.hero')); sizer.observe($('#now'))

// The blog and release text shows as many lines as fit the box beside the preview
const clamper = new ResizeObserver(entries => {
	for (const { target } of entries) {
		const p = target.querySelector('.post-body p')
		if (!p) continue
		p.style.removeProperty('-webkit-line-clamp')
		if (!matchMedia('(min-width:761px)').matches) continue
		const lh = parseFloat(getComputedStyle(p).lineHeight), pad = parseFloat(getComputedStyle(p.parentNode).paddingBottom)
		p.style.setProperty('-webkit-line-clamp', Math.max(1, Math.floor((target.getBoundingClientRect().bottom - 1 - p.getBoundingClientRect().top - pad) / lh)))
	}
})
clamper.observe($('#blogCard')); clamper.observe($('#releaseCard'))

// The projects box shows exactly two rows of cards on wide screens
new ResizeObserver(() => {
	const card = $('#projGrid').firstElementChild, s = $('#projBox').style
	if (card && matchMedia('(min-width:981px)').matches) s.height = Math.ceil(card.getBoundingClientRect().height * 2 + 14) + 'px'; else s.removeProperty('height')
	projShade()
}).observe($('#projGrid'))

// Paint out the logo in a cover's top left: the first block of white rows, filled with the background on either side of it
function unlogo(e) {
	const img = e.target
	if (img.src.startsWith('data:') || !img.src.includes('/covers/')) return
	const c = document.createElement('canvas'), W = c.width = img.naturalWidth, H = c.height = img.naturalHeight, g = c.getContext('2d')
	g.drawImage(img, 0, 0)
	const d = g.getImageData(0, 0, W, H).data, at = (x, y) => (y * W + x) * 4, white = i => d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200
	const maxX = Math.round(W * .52), maxY = Math.round(H * .35)
	let top = -1, bottom = -1, left = W, right = 0
	for (let y = 0; y < maxY; y++) {
		let hit = false
		for (let x = 0; x < maxX; x++) if (white(at(x, y))) { hit = true; left = Math.min(left, x); right = Math.max(right, x) }
		if (hit) { if (top < 0) top = y; bottom = y } else if (top >= 0 && y - bottom > 12) break
	}
	if (top < 0) return
	const x0 = Math.max(left - 8, 1), x1 = Math.min(right + 8, W - 2), y0 = Math.max(top - 8, 0), y1 = Math.min(bottom + 8, H - 1)
	const out = g.createImageData(x1 - x0 + 1, 1)
	for (let y = y0; y <= y1; y++) {
		const a = at(x0 - 1, y), b = at(x1 + 1, y)
		for (let x = 0; x <= x1 - x0; x++) { const f = x / (x1 - x0); for (let k = 0; k < 3; k++) out.data[x * 4 + k] = d[a + k] + (d[b + k] - d[a + k]) * f; out.data[x * 4 + 3] = 255 }
		g.putImageData(out, x0, y)
	}
	img.src = c.toDataURL()
}

function grid() {
	const g = $('#grid'), cell = 14, gap = 3, left = 30, top = 18
	const counts = {}
	for (const c of data.commits) counts[dayKey(c.t)] = (counts[dayKey(c.t)] || 0) + 1
	const marks = {}
	for (const a of data.activity) if (a.kind === 'release' || a.kind === 'post') (marks[dayKey(a.t)] ||= []).push(a)
	const values = Object.values(counts).sort((a, b) => a - b), q = p => values[Math.floor((values.length - 1) * p)] || 1
	const steps = [q(.25), q(.5), q(.75)]
	const today = new Date(); today.setHours(12, 0, 0, 0)
	const start = new Date(today); start.setDate(start.getDate() - today.getDay() - 52 * 7)
	g.setAttribute('viewBox', `0 0 ${left + 53 * (cell + gap)} ${top + 7 * (cell + gap)}`)
	g.replaceChildren()
	;[[1, 'Mon'], [3, 'Wed'], [5, 'Fri']].forEach(([r, s]) => g.append(svg('text', { x:0, y:top + r * (cell + gap) + 11 }, s)))
	let lastMonth = -1
	for (let i = 0; i < 53 * 7; i++) {
		const d = new Date(start); d.setDate(start.getDate() + i)
		if (d > today) break
		const col = Math.floor(i / 7), row = i % 7, key = dayKey(d.getTime() / 1000), n = counts[key] || 0
		if (row === 0 && d.getMonth() !== lastMonth && col < 51) { g.append(svg('text', { x:left + col * (cell + gap), y:11 }, MON[d.getMonth()])); lastMonth = d.getMonth() }
		const day = marks[key] || []
		const lvl = !n ? 0 : n <= steps[0] ? 1 : n <= steps[1] ? 2 : n <= steps[2] ? 3 : 4
		const r = tipped(svg('rect', { x:left + col * (cell + gap), y:top + row * (cell + gap), width:cell, height:cell, rx:2.5, fill:day.some(a => a.kind === 'post') ? 'var(--post)' : `var(--l${lvl})`, class:filter.day === key ? 'sel' : '' }), [`${plural(n, 'commit')} on ${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`, ...day.map(a => a.kind === 'post' ? `Post: ${a.title}` : `Released ${a.repo.name} ${a.tag}`)].join('\n'))
		if (n || day.length) { r.classList.add('has'); r.onclick = () => setFilter(filter.day === key ? {} : { day:key, label:`${MON[d.getMonth()]} ${d.getDate()}` }) }
		g.append(r)
	}
	$('#yearTotal').textContent = `${plural(data.commits.length, 'commit')} in the past year`
	requestAnimationFrame(() => { const s = $('.calendar .scroll'); s.scrollLeft = s.scrollWidth })
}

function tabs() {
	const count = { all:data.activity.length, commit:data.commits.length, release:data.releases.length, post:data.posts.length, pr:data.items.length }
	$('#tabs').replaceChildren(...Object.entries(TABS).filter(([k]) => count[k]).map(([k, label]) => {
		const b = el('button', { role:'tab', 'aria-selected':String(tab === k), class:tab === k ? 'on' : '' }, ico(TAB_ICONS[k]), label, el('span', { text:count[k].toLocaleString() }))
		b.onclick = () => { tab = k; shown = PAGE; $('#feed').scrollTop = 0; tabs(); feed() }
		return b
	}))
}

function row(a) {
	const when = el('time', { datetime:new Date(a.t * 1000).toISOString(), title:new Date(a.t * 1000).toLocaleString(), text:ago(a.t) })
	const meta = el('div', { class:'meta' }), cls = 'item' + (fresh.has(a.id) ? ' new' : '')
	if (a.kind === 'commit') {
		if (a.add >= 0) meta.append(el('span', { class:'add', text:'+' + short(a.add) }), el('span', { class:'del', text:'-' + short(a.del) }), ' · ')
		meta.append(when)
		return el('li', { class:cls }, icon(a.repo),
			el('div', { class:'what' }, el('a', { class:'repo', href:a.repo.url, text:a.repo.name }), el('a', { class:'msg', href:`${a.repo.url}/commit/${a.sha}`, title:a.msg, text:a.msg })), meta)
	}
	if (a.kind === 'release') {
		meta.append(when)
		return el('li', { class:cls + ' release' }, icon(a.repo),
			el('div', { class:'what' },
				el('span', {}, el('a', { class:'repo', href:a.repo.url, text:a.repo.name }), el('a', { class:'tag', href:a.url, text:a.tag })),
				el('span', { class:'msg', title:a.notes, text:a.notes || a.name })), meta)
	}
	if (a.kind === 'post') {
		meta.append(when)
		return el('li', { class:cls + ' post' }, el('span', { class:'icon kind post', title:'Blog post' }, ico('pen')),
			el('div', { class:'what' }, el('a', { class:'repo', href:a.url, text:'New post' }), el('a', { class:'msg', href:a.url, title:a.summary, text:a.title })), meta)
	}
	meta.append(el('span', { class:'state ' + a.state, text:a.state }), ' · ', when)
	return el('li', { class:cls }, el('span', { class:'icon kind', title:a.sub === 'pr' ? 'Pull request' : 'Issue' }, ico(a.sub === 'pr' ? 'pr' : 'issue')),
		el('div', { class:'what' }, el('a', { class:'repo', href:`https://github.com/${a.full}`, text:`${a.full} #${a.number}` }), el('a', { class:'msg', href:a.url, title:a.title, text:a.title })), meta)
}

// The next page loads when the end of the list scrolls into view: inside the box on desktop, in the page on narrow screens
let watcher

function feed() {
	const list = data.activity.filter(a => (tab === 'all' || a.kind === tab) && (!filter.day || dayKey(a.t) === filter.day) && (!filter.repo || a.repo?.name === filter.repo))
	const out = []
	let day = null
	for (const a of list.slice(0, shown)) {
		const k = dayKey(a.t)
		if (k !== day) { out.push(el('li', { class:'day', text:dayLabel(a.t) })); day = k }
		out.push(row(a))
	}
	const phone = !matchMedia('(min-width:981px)').matches   // on phones the feed is part of the page, so endless loading would keep the projects out of reach
	const end = list.length > shown ? (phone ? el('li', { class:'more' }, Object.assign(el('button', { class:'chip', type:'button', text:`Show ${Math.min(PAGE, list.length - shown)} more` }), { onclick:() => { shown += PAGE; feed() } })) : el('li', { class:'end', 'aria-hidden':'true' })) : null
	if (end) out.push(end)
	fresh = new Set()
	watcher?.disconnect()
	$('#feed').replaceChildren(...(out.length ? out : [el('li', { class:'empty', text:'Nothing here.' })]))
	if (end && !phone) {
		watcher = new IntersectionObserver(seen => { if (seen[0].isIntersecting) { shown += PAGE; feed() } }, { root:$('#feed'), rootMargin:'400px' })
		watcher.observe(end)
	}
	$('#clear').hidden = !filter.label
	$('#clear').textContent = filter.label ? `${filter.label}  ✕` : ''
}

function sparkline(times, from, days, width = 90, height = 22, step = DAY) {
	const bars = Array(days).fill(0)
	for (const t of times) { const i = Math.floor((t - from) / step); if (i >= 0) bars[Math.min(days - 1, i)]++ }
	const peak = Math.max(1, ...bars), w = width / days, s = svg('svg', { class:'spark', width, height, viewBox:`0 0 ${width} ${height}`, preserveAspectRatio:'none', 'aria-hidden':'true' })
	bars.forEach((n, i) => n && s.append(svg('rect', { x:i * w, y:height - Math.max(2, n / peak * height), width:Math.max(1, w - 1), height:Math.max(2, n / peak * height), fill:'var(--accent)' })))
	return s
}

function hot() {
	const t = nowS(), by = new Map()
	for (const c of data.commits) if (c.t >= t - 30 * DAY) { if (!by.has(c.repo)) by.set(c.repo, []); by.get(c.repo).push(c.t) }
	const top = [...by].sort((a, b) => b[1].length - a[1].length).slice(0, 6)
	$('#hot').replaceChildren(...(top.length ? top.map(([repo, times]) => {
		const foot = el('div', { class:'foot' }, repo.language ? langDot(repo.language) : null, repo.stars ? el('span', { text:`★ ${repo.stars.toLocaleString()}` }) : null, sparkline(times, t - 30 * DAY, 30))
		const card = el('div', { class:'repo-card', title:`Show only ${repo.name}` },
			icon(repo),
			el('div', { class:'title' }, el('a', { href:repo.url, text:repo.name }), el('span', { class:'hint', text:plural(times.length, 'commit') })),
			el('p', { text:repo.description || 'No description' }),
			foot)
		card.onclick = e => { if (!e.target.closest('a')) setFilter(filter.repo === repo.name ? {} : { repo:repo.name, label:repo.name }) }
		return card
	}) : [el('p', { class:'empty', text:'Nothing in the last 30 days.' })]))
}

function langs() {
	const all = Object.entries(data.languages || {}), sum = all.reduce((a, [, n]) => a + n, 0)
	if (!sum) { $('#langs').fill(el('p', { class:'empty', text:'Still counting.' })); return }
	const top = all.slice(0, 7), rest = all.slice(7).reduce((a, [, n]) => a + n, 0), rows = rest ? [...top, ['Other', rest]] : top
	const pct = n => n / sum * 100 < 1 ? '<1%' : `${Math.round(n / sum * 100)}%`
	const bar = el('div', { class:'langbar' }, ...rows.map(([name, n]) => { const s = tipped(el('span'), `${name}: ${pct(n)} of all code`); s.style.flex = n; s.style.background = LANGS[name] || LANGS.Other; return s }))
	$('#langs').fill(bar, el('ul', { class:'langlist' }, ...rows.map(([name, n]) => el('li', {}, langDot(name), el('span', { text:pct(n) })))))
}

function stars() {
	const t = nowS(), list = data.stars
	$('#starsCard').hidden = !list.length
	if (!list.length) return
	const month = list.filter(s => s.t >= t - 30 * DAY).length
	$('#starsTotal').textContent = `${plural(list.length, 'new star')} this year${month ? `, ${month} this month` : ''}`
	const by = new Map()
	for (const s of list) { if (!by.has(s.repo)) by.set(s.repo, []); by.get(s.repo).push(s.t) }
	$('#stars').replaceChildren(...[...by].sort((a, b) => b[1].length - a[1].length).slice(0, 5).map(([repo, times]) => el('div', { class:'star-row' },
		icon(repo), el('a', { href:repo.url, text:repo.name }), sparkline(times, t - 52 * WEEK, 52, 70, 18, WEEK), el('b', { text:`+${times.length}` }))))
}


function packages() {
	const list = [...(data.packages || [])].sort((a, b) => b.month - a.month)
	$('#packagesCard').hidden = !list.length
	$('#packages').replaceChildren(...list.map(p => el('li', {},
		el('div', { class:'pkg' }, el('a', { href:p.url, text:p.name }), el('span', { class:'ver', text:'v' + p.version })),
		el('span', { class:'sum', title:p.summary, text:p.summary + (p.released ? ` · released ${ago(p.released)}` : '') }),
		el('div', { class:'dl' }, el('b', { text:p.month.toLocaleString() }), el('span', { text:'30 days' })),
		el('div', { class:'dl' }, el('b', { text:(p.half || 0).toLocaleString() }), el('span', { text:'6 months' })))))
}

// Acid Radio: what's playing, how far in, and what's next. The progress bar moves every second between checks.
let onAir = null
// Tune in: play the live stream on this page through hls.js, or natively where the browser has no MediaSource
let player = null
async function tuneIn() {
	if (player) { player.hls?.destroy(); player.pause(); player = null; return drawRadio() }
	const src = onAir.url + '/stream/playlist.m3u8', a = player = new Audio()
	drawRadio()
	try {
		if (!window.Hls) await new Promise((ok, fail) => document.head.append(Object.assign(document.createElement('script'), { src:'hls.min.js', onload:ok, onerror:fail })))
		if (Hls.isSupported()) {
			a.hls = new Hls({ liveSyncDurationCount:3, liveMaxLatencyDurationCount:8, maxBufferLength:30 })   // the radio site's own settings
			a.hls.on(Hls.Events.ERROR, (e, d) => d.fatal && (d.type === Hls.ErrorTypes.MEDIA_ERROR ? a.hls.recoverMediaError() : a.hls.startLoad()))
			a.hls.loadSource(src); a.hls.attachMedia(a)
		} else a.src = src   // older iPhones have no MediaSource but play HLS themselves
		await a.play()
	} catch { if (player === a) { a.hls?.destroy(); player = null; drawRadio(); toast('Could not start the stream') } }
}

async function radio() {
	try { onAir = await (await fetch('api/radio', { cache:'no-store' })).json() } catch { onAir = null }
	drawRadio()
}

function drawRadio() {
	const r = onAir
	while (r?.next?.length && r.next[0].start <= nowS()) r.now = r.next.shift()   // the song changed between checks
	$('#radioSlot').hidden = !r?.now
	if (!r?.now) return
	const t = r.now, done = Math.min(t.duration, Math.max(0, nowS() - t.start)), mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
	$('#radioListeners').textContent = r.listeners ? `${plural(r.listeners, 'listener')} now` : ''
	const bar = el('div', { class:'bar' }, el('i'))
	bar.firstChild.style.width = (t.duration ? done / t.duration * 100 : 0) + '%'
	const next = r.next?.[0]
	$('#radioNow').fill(el('div', {},
		el('div', { class:'track' }, el('a', { class:'song', href:r.url, target:'_blank', rel:'noopener', text:t.track, title:`${t.track} on Acid Radio` }), el('span', { class:'genre' }, el('span', { class:'eq', 'aria-hidden':'true' }, el('i'), el('i'), el('i')), t.genre || 'On air')),
		el('div', { class:'artist', text:t.artist, title:t.artist }),
		bar,
		el('div', { class:'times' }, el('span', { text:mmss(done) }), el('span', { text:mmss(t.duration) })),
		next ? el('div', { class:'upnext' }, 'Up next: ', el('b', { text:`${next.artist} – ${next.track}` })) : null,
		el('div', { class:'actions' },
			Object.assign(el('button', { class:'button', type:'button' }, ico(player ? 'stop' : 'headphones'), el('span', { text:player ? 'Stop' : 'Tune in' })), { onclick:tuneIn }))),
		r.recent?.length ? el('div', { class:'recent' }, el('h3', {}, ico('history'), 'Played before'), el('ol', {}, ...r.recent.map(p => el('li', {}, el('b', { text:p.track }), el('span', { text:p.artist }))))) : null)
	// A title too long for its line shrinks to fit, down to 14px, and only then is cut short
	const title = $('#radioNow .track > a')
	if (title.scrollWidth > title.clientWidth) title.style.fontSize = Math.max(14, 17 * title.clientWidth / title.scrollWidth).toFixed(1) + 'px'
	// Keep only the songs that fit the box: it takes the height of its row, which the box beside it can make taller
	const recent = $('#radioNow .recent'), list = recent?.querySelector('ol'), floor = recent?.getBoundingClientRect().bottom
	while (recent?.clientHeight && list.children.length > 1 && list.lastChild.getBoundingClientRect().bottom > floor) list.lastChild.remove()
}

function setFilter(f) {
	filter = f; shown = PAGE
	$('#feed').scrollTop = 0
	feed(); grid()
	$('.feed').scrollIntoView({ behavior:'smooth', block:'start' })
}

$('#clear').onclick = () => setFilter({})
document.querySelectorAll('[data-icon]').forEach(n => n.prepend(ico(n.dataset.icon)))
load()
setInterval(load, POLL)
radio()
setInterval(radio, 15000)
setInterval(() => onAir?.now && nowS() - onAir.now.start < onAir.now.duration + 30 ? drawRadio() : null, 1000)
