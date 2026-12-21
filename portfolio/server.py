#!/usr/bin/env python3
# acid.vegas portfolio - live feed of my work in public GitHub repositories, served at /portfolio/

import asyncio
import gzip
import hashlib
import io
import json
import logging
import os
import re
import time
import urllib.error
import urllib.request

from datetime        import datetime
from email.utils     import parsedate_to_datetime
from pathlib         import Path
from urllib.parse    import urljoin
from xml.etree       import ElementTree
from xml.sax.saxutils import escape

try:
	from PIL import Image
except ImportError:
	raise ImportError('missing pillow library (pip install pillow)')


ROOT       = Path(__file__).resolve().parent
CACHE      = ROOT / 'cache'
ICONS      = CACHE / 'icons'
COVERS     = CACHE / 'covers'
THUMBS     = CACHE / 'thumbs'   # preview images shrunk for the cards, named after the picture itself
STATE_FILE = CACHE / 'state.json'
UA         = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
YEAR       = 366 * 86_400
SESSION    = 2 * 3600   # commits closer together than this belong to one working session
ACTIVE     = 90 * 60    # the last commit is this recent: working right now
thumb_fail = {}   # source address: when its download last failed, so a broken link is retried hourly, not every poll
stamp      = lambda t: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
parse      = lambda s: int(datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp())
STATIC     = {
	'/'          : ('index.html', 'text/html; charset=utf-8'),
	'/fonts/writers.woff2' : ('fonts/writers.woff2', 'font/woff2'),
	'/fonts/sprayerz.woff2': ('fonts/sprayerz.woff2', 'font/woff2'),
	'/style.css' : ('style.css',  'text/css; charset=utf-8'),
	'/app.js'    : ('app.js',     'text/javascript; charset=utf-8'),
	'/ticker.js' : ('ticker.js',  'text/javascript; charset=utf-8'),
	'/projects'  : ('projects.html', 'text/html; charset=utf-8'),
	'/hls.min.js': ('hls.min.js', 'text/javascript; charset=utf-8'),   # hls.js 1.5.13 (Apache-2.0), for Tune in on browsers without native HLS
	'/projects.js': ('projects.js', 'text/javascript; charset=utf-8')
}
EVERY = {'releases': 600, 'issues': 300, 'stars': 6 * 3600, 'extras': 900, 'packages': 86_400, 'blog': 1800, 'languages': 86_400, 'sites': 6 * 3600}

config = {'user': 'acidvegas', 'gitea': 'https://git.supernets.org', 'token': os.environ.get('GITHUB_TOKEN', ''), 'interval': 60, 'site': '', 'radio': 'https://radio.acid.vegas', 'pypi': [], 'projects': ROOT / 'projects.json', 'blog': 'https://blog.acid.vegas/feed.xml'}
state  = {'repos': {}, 'commits': {}, 'etag': '', 'icons': {}, 'checked': {}, 'avatar': '', 'releases': {}, 'release_etags': {}, 'stars': {}, 'items': {}, 'public': {}, 'extras': {}, 'last': {}, 'packages': [], 'posts': [], 'covers': {}, 'languages': {}, 'sites': {}, 'thumbs': {}}
served = {'body': b'', 'gzip': b'', 'etag': '', 'feed': b''}
radio  = {}   # what Acid Radio is playing, refreshed every 15 seconds and never saved


def build() -> bytes:
	'''Assemble the public payload. Every item is tied to a repository confirmed public at the last check.'''

	cutoff   = time.time() - YEAR
	repos    = public_repos()
	commits  = sorted((c for c in state['commits'].values() if c['repo'] in repos and c['t'] >= cutoff), key=lambda c: c['t'], reverse=True)
	releases = sorted((r for r in state['releases'].values() if r['repo'] in repos and r['t'] >= cutoff), key=lambda r: r['t'], reverse=True)
	stars    = [[t, name] for name, times in state['stars'].items() if name in repos for t in times if t >= cutoff]
	used     = {c['repo'] for c in commits} | {r['repo'] for r in releases} | {name for _, name in stars} | {name for name, repo in repos.items() if repo['created'] >= cutoff}
	latest   = {}
	for c in commits:
		latest.setdefault(c['repo'], c['t'])
	order = sorted(used, key=lambda name: latest.get(name, repos[name]['created']), reverse=True)
	index = {name: i for i, name in enumerate(order)}
	items = [i for i in state['items'].values() if state['public'].get(i['repo'], [False])[0] and i['updated'] >= cutoff]
	payload = {
		'user'     : config['user'],
		'avatar'   : state['avatar'],
		'repos'    : [{**{k: repos[name].get(k, [] if k == 'topics' else '') for k in ('name', 'description', 'language', 'stars', 'url', 'homepage', 'created', 'archived', 'topics')}, 'icon': f'icons/{name}' if name in state['icons'] else '', 'og': thumb(state['extras'].get(name, ''))} for name in order],
		'commits'  : [[c['t'], index[c['repo']], c['sha'], c['msg'], c.get('add', -1), c.get('del', -1), c.get('files', -1)] for c in commits],
		'releases' : [[r['t'], index[r['repo']], r['tag'], r['name'], r['url'], r['notes']] for r in releases[:150]],
		'stars'    : sorted([t, index[name]] for t, name in stars),
		'packages' : state['packages'],
		'posts'    : state['posts'],
		'languages': state['languages'],
		'sites'    : sites(repos),
		'items'    : sorted(([i['kind'], i['title'], i['url'], i['repo'], i['state'], i['created'], i['closed'], i['number']] for i in items), key=lambda i: max(i[5], i[6] or 0), reverse=True)[:150]
	}
	served['feed'] = feed(commits, releases, items)
	return json.dumps(payload, separators=(',', ':')).encode()


def feed(commits: list, releases: list, items: list) -> bytes:
	'''Build an Atom feed of the latest commits, releases and merged pull requests.

	:param commits: public commits, newest first
	:param releases: public releases, newest first
	:param items: public issues and pull requests
	'''

	repos   = public_repos()
	entries = [(c['t'], f'{c["repo"]}: {c["msg"]}', f'{repos[c["repo"]]["url"]}/commit/{c["sha"]}', f'Commit to {c["repo"]}') for c in commits[:60]]
	entries += [(r['t'], f'{r["repo"]} {r["tag"]} released', r['url'], r['notes'] or r['name']) for r in releases[:20]]
	entries += [(p['t'], p['title'], p['url'], p['summary']) for p in state['posts'][:20]]
	entries += [(i['closed'], f'Merged into {i["repo"]}: {i["title"]}', i['url'], 'Pull request merged') for i in items if i['kind'] == 'pr' and i['state'] == 'merged']
	entries.sort(reverse=True)
	site  = config['site'] or f'https://github.com/{config["user"]}'
	parts = [f'<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"><title>{escape(config["user"])}: what I\'m working on</title><link href="{escape(site)}"/><id>{escape(site)}</id><updated>{stamp(entries[0][0] if entries else time.time())}</updated><author><name>{escape(config["user"])}</name></author>']
	for t, title, url, summary in entries[:80]:
		parts.append(f'<entry><title>{escape(title)}</title><link href="{escape(url)}"/><id>{escape(url)}</id><updated>{stamp(t)}</updated><summary>{escape(summary)}</summary></entry>')
	return (''.join(parts) + '</feed>').encode()


def fetch_bytes(url: str) -> bytes:
	'''Download a small file, such as a repository icon.

	:param url: address to download
	'''

	with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=15) as response:
		return response.read()


def github(path: str, etag: str = '', accept: str = 'application/vnd.github+json') -> tuple:
	'''Make one GitHub API request and return (status, data, etag, next page url).

	:param path: API path or full URL
	:param etag: ETag from an earlier response, so an unchanged result costs nothing against the rate limit
	:param accept: media type, for the endpoints that have variants
	'''

	url     = path if path.startswith('http') else 'https://api.github.com' + path
	headers = {'Accept': accept, 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28'}
	if config['token']:
		headers['Authorization'] = 'Bearer ' + config['token']
	if etag:
		headers['If-None-Match'] = etag
	try:
		with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=20) as response:
			link = re.search(r'<([^>]+)>;\s*rel="next"', response.headers.get('Link', ''))
			left = int(response.headers.get('X-RateLimit-Remaining', '1000'))
			if left < 25:
				logging.warning(f'GitHub rate limit nearly spent ({left} left)')
			return response.status, json.loads(response.read() or b'null'), response.headers.get('ETag', ''), link.group(1) if link else ''
	except urllib.error.HTTPError as e:
		if e.code == 304:
			return 304, None, etag, ''
		if e.code in (404, 409, 422):   # gone, an empty repository, or a search GitHub refused
			return e.code, None, '', ''
		raise


def graphql(query: str, variables: dict) -> dict:
	'''Run a GitHub GraphQL query, used for what the REST API does not expose.

	:param query: GraphQL query
	:param variables: query variables
	'''

	request = urllib.request.Request('https://api.github.com/graphql', data=json.dumps({'query': query, 'variables': variables}).encode(), headers={'Authorization': 'Bearer ' + config['token'], 'User-Agent': UA, 'Content-Type': 'application/json'})
	with urllib.request.urlopen(request, timeout=20) as response:
		return json.loads(response.read()).get('data') or {}


async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
	'''Serve the page and its assets, the state and now APIs, the Atom feed and cached repository icons.

	:param reader: client stream reader
	:param writer: client stream writer
	'''

	try:
		head = (await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 10)).decode('latin-1').split('\r\n')
		method, target = head[0].split(' ')[:2]
		headers        = {k.strip().lower(): v.strip() for k, _, v in (line.partition(':') for line in head[1:] if line)}
		path           = target.split('?')[0]
		status, kind, body, extra = 404, 'text/plain', b'not found', {}
		share = {'Access-Control-Allow-Origin': '*'}   # the ticker and feed are meant to be used from other sites

		if method not in ('GET', 'HEAD'):
			status, body = 405, b'method not allowed'
		elif path in STATIC:
			name, kind   = STATIC[path]
			status, body = 200, (ROOT / 'static' / name).read_bytes()
			extra        = {'Cache-Control': 'no-cache'} | (share if name == 'ticker.js' else {})
		elif path == '/api/state':
			if headers.get('if-none-match') == served['etag']:
				status, body = 304, b''
			else:
				status, kind = 200, 'application/json'
				body         = served['gzip'] if 'gzip' in headers.get('accept-encoding', '') else served['body']
				extra        = {'Content-Encoding': 'gzip'} if body is served['gzip'] else {}
			extra |= {'ETag': served['etag'], 'Cache-Control': 'no-cache'}
		elif path == '/api/now':
			status, kind, body = 200, 'application/json', json.dumps(now()).encode()
			extra = share | {'Cache-Control': 'max-age=30'}
		elif path == '/api/radio':
			status, kind, body = 200, 'application/json', json.dumps(radio).encode()
			extra = share | {'Cache-Control': 'max-age=10'}
		elif path == '/api/projects':
			status, kind, body = 200, 'application/json', json.dumps(projects()).encode()
			extra = {'Cache-Control': 'max-age=300'}
		elif path == '/feed.xml':
			status, kind, body = 200, 'application/atom+xml; charset=utf-8', served['feed']
			extra = share | {'Cache-Control': 'max-age=300'}
		elif re.fullmatch(r'/covers/[0-9a-f]{16}', path) and (COVERS / path[8:]).exists():
			body = (COVERS / path[8:]).read_bytes()
			status, kind = 200, image_type(body)
			extra = {'Cache-Control': 'public, max-age=86400'}
		elif re.fullmatch(r'/thumbs/[0-9a-f]{16}', path) and (THUMBS / path[8:]).exists():
			status, kind, body = 200, 'image/webp', (THUMBS / path[8:]).read_bytes()
			extra = {'Cache-Control': 'public, max-age=31536000, immutable'}   # a new source address gets a new name
		elif path.startswith('/icons/') and path[7:] in state['icons']:
			icon = state['icons'][path[7:]]
			status, kind, body = 200, icon['type'], (ICONS / icon['file']).read_bytes()
			extra = {'Cache-Control': 'public, max-age=86400'}

		reason = {200: 'OK', 304: 'Not Modified', 404: 'Not Found', 405: 'Method Not Allowed'}[status]
		lines  = [f'HTTP/1.1 {status} {reason}', f'Content-Type: {kind}', f'Content-Length: {len(body)}', 'Connection: close', 'X-Content-Type-Options: nosniff'] + [f'{k}: {v}' for k, v in extra.items()]
		writer.write(('\r\n'.join(lines) + '\r\n\r\n').encode() + (body if method == 'GET' else b''))
		await writer.drain()
	except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError, ConnectionError, ValueError, IndexError, OSError):
		pass
	finally:
		writer.close()


def image_type(data: bytes) -> str:
	'''Name an image's type from its first bytes, or return nothing if it is not an image.

	:param data: the image file
	'''

	return 'image/png' if data[:8] == b'\x89PNG\r\n\x1a\n' else 'image/jpeg' if data[:3] == b'\xff\xd8\xff' else 'image/gif' if data[:4] == b'GIF8' else 'image/webp' if data[8:12] == b'WEBP' else ''


async def load_icons():
	'''Fetch repository icons from the Gitea mirror, once a day per repository.'''

	ICONS.mkdir(parents=True, exist_ok=True)
	for name in list(state['repos']):
		if time.time() - state['checked'].get(name, 0) < 86_400:
			continue
		state['checked'][name] = time.time()
		try:
			info = json.loads(await asyncio.to_thread(fetch_bytes, f'{config["gitea"]}/api/v1/repos/{config["user"]}/{name}'))
			if not info.get('avatar_url'):
				state['icons'].pop(name, None)
				continue
			data = await asyncio.to_thread(fetch_bytes, info['avatar_url'])
			kind = image_type(data)
			if not kind:
				continue
			file = hashlib.sha1(name.encode()).hexdigest()[:16]
			(ICONS / file).write_bytes(data)
			state['icons'][name] = {'file': file, 'type': kind}
		except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
			pass


async def load_thumbs(limit: int = 120):
	'''Keep a 960px wide WebP copy of every preview image shown on the cards, so the page loads small files from here.
	A repository's preview gets a new address whenever it changes, so it is fetched once. A site often keeps the same address for a new
	picture, so its picture is fetched again every 6 hours. Copies are named after the picture itself, so a changed one gets a new name
	and browsers never hold on to the old one.

	:param limit: most images to fetch per poll
	'''

	THUMBS.mkdir(parents=True, exist_ok=True)
	repos   = public_repos()
	sources = {state['extras'].get(name, '') for name in repos} | {site['og'] for site in sites(repos, raw=True)}
	recheck = {site['og'] for site in sites(repos, raw=True)}
	gate    = asyncio.Semaphore(6)   # a few downloads at once

	def due(url: str) -> bool:
		have = state['thumbs'].get(url)
		if time.time() - thumb_fail.get(url, 0) < 3600:
			return False
		return not have or not (THUMBS / have['file']).exists() or (url in recheck and time.time() - have['checked'] > 6 * 3600)

	async def one(url: str):
		async with gate:
			try:
				data = await asyncio.to_thread(fetch_bytes, url)
				name = hashlib.sha1(data).hexdigest()[:16]
				if not (THUMBS / name).exists():
					(THUMBS / name).write_bytes(await asyncio.to_thread(shrink, data))
				state['thumbs'][url] = {'file': name, 'checked': time.time()}
			except (urllib.error.URLError, TimeoutError, OSError, ValueError, Image.DecompressionBombError):
				thumb_fail[url] = time.time()   # the card keeps its last copy, or the original address, until this works

	await asyncio.gather(*(one(url) for url in sorted(u for u in sources if u.startswith('http') and due(u))[:limit]))
	for url in [u for u in state['thumbs'] if u not in sources]:
		del state['thumbs'][url]   # no card shows it any more
	used = {t['file'] for t in state['thumbs'].values()}
	for file in THUMBS.iterdir():
		if file.name not in used:
			file.unlink()   # an old copy nothing points to


async def main(host: str, port: int):
	'''Load any saved state, start polling GitHub and serve the page.

	:param host: address to listen on
	:param port: port to listen on
	'''

	if STATE_FILE.exists():
		saved = json.loads(STATE_FILE.read_text())
		state.update({k: v for k, v in saved.items() if k in state})
		publish()
	server = await asyncio.start_server(handle, host, port)
	logging.info(f'serving on http://{host}:{port}')
	async with server:
		await asyncio.gather(server.serve_forever(), poll(), poll_radio())


def notes(text: str) -> str:
	'''Turn release notes into one short plain-text line.

	:param text: release notes in markdown
	'''

	text = re.sub(r'!\[[^\]]*\]\([^)]*\)', '', text or '')
	text = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', text)
	text = re.sub(r'[#*_`>]+', '', text)
	return re.sub(r'\s+', ' ', text).strip()[:280]


def now() -> dict:
	'''What I am working on at this moment, for the ticker and anyone else who asks.'''

	repos   = public_repos()
	commits = sorted((c for c in state['commits'].values() if c['repo'] in repos), key=lambda c: c['t'], reverse=True)
	info    = {'user': config['user'], 'active': False, 'repo': '', 'url': '', 'message': '', 'commit': '', 't': 0, 'ago': 0, 'session': {'start': 0, 'commits': 0}}
	if not commits:
		return info
	last = commits[0]
	info.update(repo=last['repo'], url=repos[last['repo']]['url'], message=last['msg'], commit=f'{repos[last["repo"]]["url"]}/commit/{last["sha"]}', t=last['t'], ago=int(time.time() - last['t']), active=time.time() - last['t'] < ACTIVE)
	start, count = last['t'], 1
	for c in commits[1:]:
		if start - c['t'] > SESSION:
			break
		start, count = c['t'], count + 1
	info['session'] = {'start': start, 'commits': count}
	return info


async def poll():
	'''Keep everything current. Commits are checked every minute, slower things on their own schedules.'''

	while True:
		try:
			changed = await refresh_repos()
			for name in changed:
				await refresh_commits(name)
			for task, run in (('releases', refresh_releases), ('issues', refresh_items), ('stars', refresh_stars), ('extras', refresh_extras), ('packages', refresh_packages), ('blog', refresh_blog), ('languages', refresh_languages), ('sites', refresh_sites)):
				if time.time() - state['last'].get(task, 0) >= EVERY[task]:
					await run()
					state['last'][task] = time.time()
			await refresh_stats()
			await load_icons()
			await load_thumbs()
			publish()
			save()
		except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, OSError) as e:
			logging.error(f'poll failed: {e!r}')
		await asyncio.sleep(config['interval'])


async def poll_radio():
	'''Follow what Acid Radio is playing. Its API is not shared with other sites, so the server reads it for the page.'''

	while True:
		try:
			now  = json.loads(await asyncio.to_thread(fetch_bytes, config['radio'] + '/api/radio/now'))
			seen = json.loads(await asyncio.to_thread(fetch_bytes, config['radio'] + '/api/radio/listeners'))
			at   = now.get('server_time') or time.time()
			past = [t for t in now.get('schedule', []) if t['pdt'] <= at]
			if past:
				track = lambda t: {'artist': t.get('artist', ''), 'track': t.get('track', ''), 'genre': t.get('genre', ''), 'start': t['pdt'], 'duration': t.get('duration', 0)}
				radio.update(url=config['radio'], now=track(past[-1]), next=[track(t) for t in now['schedule'] if t['pdt'] > at][:3], recent=[track(t) for t in reversed(past[:-1])][:12], listeners=seen.get('count', 0), checked=int(time.time()))
		except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, OSError):
			radio.clear()   # better to show nothing than a song that ended an hour ago
		await asyncio.sleep(15)


def projects() -> dict:
	'''The public projects list, with icons and last activity filled in from the matching public repository.'''

	data  = json.loads(Path(config['projects']).read_text())
	repos = public_repos()
	last  = {}
	for c in state['commits'].values():
		if c['repo'] in repos and c['t'] > last.get(c['repo'], 0):
			last[c['repo']] = c['t']
	for p in data['projects']:
		name = p.get('repo') if p.get('repo') in repos else ''   # never link a repository that is not public
		p.update(repo=name, repo_url=repos[name]['url'] if name else '', icon=f'icons/{name}' if name in state['icons'] else '', language=repos[name]['language'] if name else '', updated=last.get(name, 0))
	return data


def public_repos() -> dict:
	'''My own repositories that are public and not forks.'''

	return {name: repo for name, repo in state['repos'].items() if not repo['private'] and not repo['fork']}


def publish():
	'''Rebuild the served payload when it has changed.'''

	body = build()
	etag = '"' + hashlib.sha1(body).hexdigest()[:20] + '"'
	if etag != served['etag']:
		served.update(body=body, gzip=gzip.compress(body, 6), etag=etag)
		logging.info(f'published {len(body):,} bytes')


async def refresh_blog():
	'''Read my blog's RSS feed. Each post's cover image comes from its own page, read once, and is kept here so the page can draw on it.'''

	if not config['blog']:
		return
	root, posts = ElementTree.fromstring(await asyncio.to_thread(fetch_bytes, config['blog'])), []
	for item in root.iter('item'):
		url = (item.findtext('link') or '').strip()
		if not url.startswith('https://'):
			continue
		if url not in state['covers']:
			try:
				page = (await asyncio.to_thread(fetch_bytes, url)).decode('utf-8', 'replace')
				meta = re.search(r'<meta[^>]+property="og:image"[^>]+content="(https://[^"]+)"', page)
				state['covers'][url] = meta.group(1) if meta else ''
			except (urllib.error.URLError, TimeoutError, OSError):
				continue   # try again next time
		cover = state['covers'][url]
		file  = hashlib.sha1(cover.encode()).hexdigest()[:16]
		if cover and not (COVERS / file).exists():
			try:
				data = await asyncio.to_thread(fetch_bytes, cover)
				if image_type(data):
					COVERS.mkdir(parents=True, exist_ok=True)
					(COVERS / file).write_bytes(data)
			except (urllib.error.URLError, TimeoutError, OSError):
				pass   # use the original until it downloads
		posts.append({'title': (item.findtext('title') or '').strip(), 'url': url, 'summary': (item.findtext('description') or '').strip()[:400], 'tags': [c.text for c in item.findall('category') if c.text][:5], 't': int(parsedate_to_datetime(item.findtext('pubDate')).timestamp()) if item.findtext('pubDate') else 0, 'cover': f'covers/{file}' if (COVERS / file).exists() else cover})
	state['posts'] = sorted(posts, key=lambda p: p['t'], reverse=True)


async def refresh_commits(name: str):
	'''Read new commits on a repository's default branch, newest first, back to the last one already stored.

	:param name: repository name
	'''

	repo  = state['repos'][name]
	since = stamp(max(parse(repo['seen']) - 7 * 86_400, time.time() - YEAR)) if repo.get('seen') else stamp(time.time() - YEAR)
	url   = f'/repos/{config["user"]}/{name}/commits?per_page=100&author={config["user"]}&since={since}'
	added = 0
	while url:
		status, data, _, url = await asyncio.to_thread(github, url)
		if not data:
			break
		for item in data:
			if item['sha'] not in state['commits']:
				state['commits'][item['sha']] = {'repo': name, 'sha': item['sha'], 't': parse(item['commit']['author']['date']), 'msg': item['commit']['message'].split('\n')[0][:200]}
				added += 1
	repo['seen'] = repo['pushed']
	if added:
		logging.info(f'{name}: {added} new commits')


async def refresh_extras():
	'''Find which repositories have a custom social preview image. Only GraphQL exposes this.'''

	if not config['token']:
		return
	query  = 'query($user:String!, $after:String) { user(login:$user) { repositories(first:100, after:$after, privacy:PUBLIC, ownerAffiliations:OWNER) { pageInfo { hasNextPage endCursor } nodes { name openGraphImageUrl usesCustomOpenGraphImage repositoryTopics(first:6) { nodes { topic { name } } } } } } }'
	after, found = None, {}
	while True:
		data  = (await asyncio.to_thread(graphql, query, {'user': config['user'], 'after': after})).get('user') or {}
		repos = data.get('repositories') or {}
		for node in repos.get('nodes') or []:
			if node['usesCustomOpenGraphImage']:
				found[node['name']] = node['openGraphImageUrl']
			if node['name'] in state['repos']:
				state['repos'][node['name']]['topics'] = [t['topic']['name'] for t in node['repositoryTopics']['nodes']]
		if not (repos.get('pageInfo') or {}).get('hasNextPage'):
			break
		after = repos['pageInfo']['endCursor']
	state['extras'] = found


async def refresh_items():
	'''Read my issues and pull requests. The search is limited to public ones, and each repository is checked again before anything is shown.'''

	status, data, _, _ = await asyncio.to_thread(github, f'/search/issues?q=author:{config["user"]}+is:public&sort=updated&order=desc&per_page=100')
	if not data:
		return
	for item in data.get('items', []):
		repo = '/'.join(item['repository_url'].split('/')[-2:])
		pr   = item.get('pull_request') or {}
		state['items'][item['html_url']] = {
			'kind'   : 'pr' if pr else 'issue',
			'title'  : item['title'][:200],
			'url'    : item['html_url'],
			'repo'   : repo,
			'number' : item['number'],
			'state'  : 'merged' if pr.get('merged_at') else item['state'],
			'created': parse(item['created_at']),
			'closed' : parse(pr['merged_at']) if pr.get('merged_at') else parse(item['closed_at']) if item.get('closed_at') else 0,
			'updated': parse(item['updated_at'])
		}
	for repo in {i['repo'] for i in state['items'].values()}:
		known = state['public'].get(repo)
		if known and time.time() - known[1] < 86_400:
			continue
		status, info, _, _ = await asyncio.to_thread(github, f'/repos/{repo}')
		state['public'][repo] = [bool(info) and not info.get('private', True) and info.get('visibility', 'public') == 'public', time.time()]
	for url in [u for u, i in state['items'].items() if not state['public'].get(i['repo'], [False])[0]]:
		state['items'].pop(url)


async def refresh_languages():
	'''Add up GitHub's language totals, in bytes of code, across all my public repositories.'''

	totals = {}
	for name in public_repos():
		status, data, _, _ = await asyncio.to_thread(github, f'/repos/{config["user"]}/{name}/languages')
		for language, size in (data or {}).items():
			totals[language] = totals.get(language, 0) + size
	state['languages'] = dict(sorted(totals.items(), key=lambda kv: -kv[1]))


async def refresh_packages():
	'''Read my PyPI packages: latest version, when it was released, and downloads in the last month and the last six months (all pypistats keeps).'''

	found = []
	for name in config['pypi']:
		try:
			info  = json.loads(await asyncio.to_thread(fetch_bytes, f'https://pypi.org/pypi/{name}/json'))
			files = info['releases'].get(info['info']['version']) or [{}]
			stats = json.loads(await asyncio.to_thread(fetch_bytes, f'https://pypistats.org/api/packages/{name}/recent'))['data']
			daily = json.loads(await asyncio.to_thread(fetch_bytes, f'https://pypistats.org/api/packages/{name}/overall'))['data']
			found.append({'name': name, 'version': info['info']['version'], 'summary': info['info'].get('summary') or '', 'url': f'https://pypi.org/project/{name}/', 'released': parse(files[0]['upload_time_iso_8601']) if files[0].get('upload_time_iso_8601') else 0, 'month': stats.get('last_month', 0), 'week': stats.get('last_week', 0), 'half': sum(d['downloads'] for d in daily if d['category'] == 'without_mirrors')})
		except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError, OSError):
			found += [p for p in state['packages'] if p['name'] == name]   # keep the last good copy
	state['packages'] = found


async def refresh_releases():
	'''Read releases of my public repositories. Unchanged lists come back as 304s, which cost nothing.'''

	for name, repo in public_repos().items():
		if repo['pushed'] < stamp(time.time() - YEAR):
			continue
		status, data, etag, _ = await asyncio.to_thread(github, f'/repos/{config["user"]}/{name}/releases?per_page=20', state['release_etags'].get(name, ''))
		if status == 304:
			continue
		state['release_etags'][name] = etag
		state['releases'] = {k: r for k, r in state['releases'].items() if r['repo'] != name}
		for item in data or []:
			if item.get('draft') or not item.get('published_at'):
				continue
			state['releases'][str(item['id'])] = {'repo': name, 'tag': item['tag_name'], 'name': item.get('name') or item['tag_name'], 'url': item['html_url'], 'notes': notes(item.get('body')), 't': parse(item['published_at'])}


async def refresh_repos() -> list:
	'''Re-read the repository list. Returns the names pushed to since they were last read.'''

	url, first, changed = f'/users/{config["user"]}/repos?type=owner&sort=pushed&per_page=100', True, []
	seen = set()
	while url:
		status, data, etag, url = await asyncio.to_thread(github, url, state['etag'] if first else '')
		if status == 304:
			return []
		if first:
			state['etag'], first = etag, False
		for item in data:
			name, old = item['name'], state['repos'].get(item['name'], {})
			seen.add(name)
			state['repos'][name] = {**old,
				'name'       : name,
				'description': item.get('description') or '',
				'language'   : item.get('language') or '',
				'stars'      : item.get('stargazers_count', 0),
				'url'        : item['html_url'],
				'homepage'   : item.get('homepage') or '',
				'created'    : parse(item['created_at']),
				'pushed'     : item.get('pushed_at') or '',
				'archived'   : item.get('archived', False),
				'fork'       : item.get('fork', False),
				'private'    : item.get('private', False),
				'topics'     : item.get('topics') or old.get('topics', [])
			}
			if not item.get('private') and not item.get('fork') and state['repos'][name]['pushed'] != old.get('seen') and state['repos'][name]['pushed'] >= stamp(time.time() - YEAR):
				changed.append(name)
	for name in set(state['repos']) - seen:   # deleted, renamed or made private: drop everything about it
		state['repos'].pop(name)
		for key in ('icons', 'checked', 'stars', 'extras', 'release_etags'):
			state[key].pop(name, None)
		state['commits']  = {sha: c for sha, c in state['commits'].items() if c['repo'] != name}
		state['releases'] = {k: r for k, r in state['releases'].items() if r['repo'] != name}
	if not state['avatar']:
		status, data, _, _ = await asyncio.to_thread(github, f'/users/{config["user"]}')
		state['avatar'] = data.get('avatar_url', '') if data else ''
	return changed


async def refresh_sites():
	'''Read the share picture (og:image) from the front page of every site I host, kept here so the page can draw on it.'''

	for p in json.loads(Path(config['projects']).read_text())['projects']:
		if p.get('show', True):
			try:
				page = (await asyncio.to_thread(fetch_bytes, p['url'])).decode('utf-8', 'replace')
			except (urllib.error.URLError, TimeoutError, OSError):
				continue   # keep what was found last time
			tag  = re.search(r'<meta[^>]+(?:property|name)=["\']og:image["\'][^>]*>', page, re.I)
			link = re.search(r'content=["\']([^"\']+)', tag.group(0)) if tag else None
			state['sites'][p['url']] = urljoin(p['url'], link.group(1)) if link else ''


async def refresh_stars():
	'''Read when each of my public repositories was starred.'''

	for name, repo in public_repos().items():
		if not repo['stars']:
			state['stars'].pop(name, None)
			continue
		url, times = f'/repos/{config["user"]}/{name}/stargazers?per_page=100', []
		while url:
			status, data, _, url = await asyncio.to_thread(github, url, '', 'application/vnd.github.star+json')
			times += [parse(s['starred_at']) for s in data or [] if s.get('starred_at')]
		state['stars'][name] = times


async def refresh_stats(limit: int = 40):
	'''Fill in lines added and removed for commits that do not have them yet, newest first.
	Each costs one API call and never changes. The limit keeps the first backfill inside the hourly rate limit.

	:param limit: most commits to look up in one pass
	'''

	todo = sorted((c for c in state['commits'].values() if 'add' not in c and c['repo'] in state['repos']), key=lambda c: c['t'], reverse=True)[:limit]
	for c in todo:
		status, data, _, _ = await asyncio.to_thread(github, f'/repos/{config["user"]}/{c["repo"]}/commits/{c["sha"]}')
		if data:
			c.update({'add': data['stats']['additions'], 'del': data['stats']['deletions'], 'files': len(data.get('files') or [])})
		else:
			c.update({'add': -1, 'del': -1, 'files': -1})   # GitHub cannot return it; do not ask again


def save():
	'''Write the state to disk so a restart does not refetch the whole year.'''

	CACHE.mkdir(exist_ok=True)
	temp = STATE_FILE.with_suffix('.tmp')
	temp.write_text(json.dumps(state))
	temp.replace(STATE_FILE)


def shrink(data: bytes, width: int = 960) -> bytes:
	'''Scale an image down to a width (never up) and encode it as WebP.

	:param data: the original image
	:param width: widest the result may be
	'''

	image = Image.open(io.BytesIO(data))
	image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
	if image.width > width:
		image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
	out = io.BytesIO()
	image.save(out, 'WEBP', quality=82, method=6)
	return out.getvalue()


def sites(repos: dict, raw: bool = False) -> list:
	'''The sites I host for the Websites tab: each one's own share picture, else its public repository's social preview.

	:param repos: public repositories by name
	:param raw: give the source picture addresses instead of the cached copies
	'''

	found = []
	for p in json.loads(Path(config['projects']).read_text())['projects']:
		if p.get('show', True):
			og = state['sites'].get(p['url']) or (state['extras'].get(p.get('repo', ''), '') if p.get('repo') in repos else '')
			found.append({'name': p['name'], 'url': p['url'], 'group': p['group'], 'description': p.get('description', ''), 'og': og if raw else thumb(og)})
	return found


def thumb(url: str) -> str:
	'''The address the page should load a preview image from: the small cached copy once there is one, else the original.

	:param url: source address of the preview image
	'''

	have = state['thumbs'].get(url)
	return f'thumbs/{have["file"]}' if have and (THUMBS / have['file']).exists() else url



if __name__ == '__main__':
	import argparse

	parser = argparse.ArgumentParser(description='Live feed of my work in public GitHub repositories')
	parser.add_argument('--host',     default='127.0.0.1',                help='address to listen on')
	parser.add_argument('--port',     default=8080, type=int,             help='port to listen on')
	parser.add_argument('--user',     default=config['user'],             help='GitHub user to follow')
	parser.add_argument('--gitea',    default=config['gitea'],            help='Gitea server with mirrors of the same repositories, used for repository icons')
	parser.add_argument('--site',     default='',                         help='public address of this page, used in the Atom feed')
	parser.add_argument('--radio',    default=config['radio'],            help='Acid Radio address for the now playing card')
	parser.add_argument('--pypi',     action='append', default=[],        help='PyPI package to show, can be repeated')
	parser.add_argument('--projects', default=str(config['projects']),    help='JSON file listing public projects')
	parser.add_argument('--blog',     default=config['blog'],             help='RSS feed of my blog, empty to leave posts out')
	parser.add_argument('--interval', default=config['interval'], type=int, help='seconds between checks for new pushes')
	args = parser.parse_args()

	config.update(user=args.user.lower(), gitea=args.gitea.rstrip('/'), interval=args.interval, site=args.site, radio=args.radio.rstrip('/'), pypi=args.pypi, projects=args.projects, blog=args.blog)
	logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s', datefmt='%Y-%m-%d %I:%M:%S %p')
	if not config['token']:
		logging.warning('GITHUB_TOKEN is not set: unauthenticated requests are limited to 60 an hour, too few for the first full read')

	asyncio.run(main(args.host, args.port))
