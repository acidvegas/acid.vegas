// pulse ticker: a one-line "what I'm working on" status for any page.
//
//   <script src="https://YOUR-PULSE-HOST/ticker.js" async></script>
//
// The line appears where the script tag is. Restyle it with the .pulse-ticker class.

(() => {
	const script = document.currentScript, origin = new URL(script.src).origin
	const line = document.createElement('a')
	line.className = 'pulse-ticker'
	line.href = origin
	line.style.cssText = 'display:inline-flex;align-items:center;gap:.5em;font:inherit;color:inherit;text-decoration:none;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
	const dot = document.createElement('i')
	dot.style.cssText = 'flex:none;width:.55em;height:.55em;border-radius:50%;background:#8f8a80'
	const text = document.createElement('span')
	text.style.cssText = 'overflow:hidden;text-overflow:ellipsis'
	line.append(dot, text)
	script.replaceWith(line)

	const ago = s => s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`
	async function update() {
		try {
			const now = await (await fetch(origin + '/api/now', { cache:'no-store' })).json()
			if (!now.t) return
			dot.style.background = now.active ? '#6cc08b' : '#8f8a80'
			text.textContent = now.active ? `Working on ${now.repo} right now: ${now.message}` : `Last pushed to ${now.repo} ${ago(Date.now() / 1000 - now.t)}: ${now.message}`
			line.title = now.message
		} catch {}
	}
	update()
	setInterval(update, 60000)
})()
