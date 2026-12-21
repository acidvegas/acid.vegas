// pulse - the public projects page

const $ = s => document.querySelector(s)
const LANGS = { Python:'#3572a5', Go:'#00add8', JavaScript:'#f1e05a', TypeScript:'#3178c6', C:'#8a8a8a', HTML:'#e34c26', Shell:'#89e051', Swift:'#f05138' }
const COLORS = ['#8dc', '#4aa3df', '#b98cf0', '#4fbf8b', '#e8679f', '#e0a020']

const el = (tag, attrs = {}, ...kids) => {
	const e = document.createElement(tag)
	for (const [k, v] of Object.entries(attrs)) k === 'class' ? e.className = v : k === 'text' ? e.textContent = v : e.setAttribute(k, v)
	e.append(...kids.filter(k => k !== null && k !== undefined && k !== false && k !== ''))
	return e
}

function ago(t) {
	const s = Date.now() / 1000 - t
	if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`
	if (s < 86400) return `${Math.floor(s / 3600)}h ago`
	return `${Math.floor(s / 86400)}d ago`
}

function icon(p, i) {
	if (p.icon) return el('img', { class:'icon', src:p.icon, alt:'', loading:'lazy' })
	const tile = el('span', { class:'icon', text:p.name[0].toUpperCase(), 'aria-hidden':'true' })
	tile.style.background = LANGS[p.language] || COLORS[i % COLORS.length]
	return tile
}

async function load() {
	const [data, state] = await Promise.all([fetch('api/projects').then(r => r.json()), fetch('api/state').then(r => r.json()).catch(() => null)])
	if (state) {
		$('#name').textContent = state.user
		$('#github').href = `https://github.com/${state.user}`
		if (state.avatar) $('#avatar').src = state.avatar
		const last = state.commits[0]
		if (last) {
			const live = Date.now() / 1000 - last[0] < 90 * 60, repo = state.repos[last[1]].name
			$('#status').classList.toggle('live', live)
			$('#status').lastChild.textContent = live ? `Working on ${repo} right now` : `Last commit ${ago(last[0])}, ${repo}`
		}
	}
	let n = 0
	$('#groups').replaceChildren(...data.groups.map(group => {
		const list = data.projects.filter(p => p.group === group)
		if (!list.length) return ''
		return el('section', { class:'group' }, el('h2', { text:group }), el('div', { class:'projects' }, ...list.map(p => {
			const host = new URL(p.url).host
			const foot = el('div', { class:'foot' },
				p.repo_url ? el('a', { href:p.repo_url, text:'Source' }) : null,
				p.updated ? el('span', { text:`updated ${ago(p.updated)}` }) : null)
			// The name link stretches over the whole card; the source link sits above it
			return el('article', { class:'card project' }, icon(p, n++), el('a', { class:'name', href:p.url, text:p.name }), el('span', { class:'host', text:host }), el('p', { text:p.description }), foot.childElementCount ? foot : null)
		})))
	}))
}

load()
