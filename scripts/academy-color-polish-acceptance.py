#!/usr/bin/env python3
"""Finite Academy shell acceptance. Fresh Chromium; no CDP, live API, DB,
private lesson HTML, uploaded images, or approved media is accessed.
Run with DATABASE_URL='' python3 scripts/academy-color-polish-acceptance.py.
Requires frontend-only Vite on --base and Playwright + Chromium + ffmpeg.
"""
import argparse
import asyncio
import copy
import json
import os
from pathlib import Path
import re
import subprocess
import traceback
from urllib.parse import parse_qs, unquote, urlparse
from playwright.async_api import async_playwright, expect

REPO = Path(__file__).resolve().parents[1]
MUTATIONS = {"training.startToolModule", "training.reportToolPlayback", "training.acknowledgeToolModule"}


def metadata(out):
    env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TZ") if k in os.environ}
    env["DATABASE_URL"] = ""
    script = 'import {ACADEMY_MODULES} from "./shared/trainingAcademy"; import {ACADEMY_TOOLS} from "./shared/academyToolsCatalog"; console.log(JSON.stringify({modules:ACADEMY_MODULES,tools:ACADEMY_TOOLS}));'
    meta = json.loads(subprocess.check_output([str(REPO / 'node_modules/.bin/tsx'), '-e', script], cwd=REPO, env=env))
    video = out / 'fictional-neutral.mp4'
    duration = meta['tools'][0]['media']['duration']
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
        f'color=c=0x27334a:s=320x180:r=2:d={duration}', '-c:v', 'libx264', '-preset', 'ultrafast',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(video)], check=True, env=env)
    return meta, video.read_bytes()


class Case:
    def __init__(self, browser, args, meta, video, width, theme, preview=False, forced=False):
        self.browser, self.args, self.meta, self.video = browser, args, meta, video
        self.width, self.theme, self.preview, self.forced = width, theme, preview, forced
        self.tag = f'{width}-{theme}' + ('-preview' if preview else '') + ('-forced' if forced else '')
        self.calls, self.unknown, self.errors, self.blocked, self.shots, self.checks = [], [], [], [], [], []
        self.baseline = False
        self.run = None

    def summary(self):
        modules = [{**m, 'complete': i < 5, 'finished': i < 5, 'passed': i < 5,
            'correct': m['quizTotal'] if i < 5 else None, 'total': m['quizTotal'] if i < 5 else None,
            'completedAt': 1796400000000 if i < 5 else None, 'slide': 2 if i == 5 else 0}
            for i, m in enumerate(self.meta['modules'])]
        tools = [{**copy.deepcopy(m), 'available': True, 'watched': False, 'coveredSeconds': 0, 'position': 0,
                  'ended': False, 'completedAt': None} for m in self.meta['tools']]
        for tool in tools:
            tool['media']['transcript'] = [{'title': 'Fictional QA transcript', 'text': 'Fictional acceptance fixture. No source recording is loaded.'}]
        return {'modules': modules, 'completed': 5, 'finished': 5, 'total': 36,
            'viewer': {'name': 'Fictional Preview Learner' if self.preview else 'Fictional Academy Reviewer',
                'canWrite': not self.preview, 'isPreview': self.preview, 'accountLinked': True},
            'canViewTeam': False, 'tools': {'total': 9, 'planned': 9, 'watched': 0, 'modules': tools}}

    def value(self, name, payload):
        if name == 'auth.me':
            return {'id': 7001, 'openId': 'fictional-academy-qa', 'name': 'Fictional Academy Reviewer',
                'email': 'academy@example.invalid', 'role': 'admin' if self.preview else 'user',
                'handlerProfileId': 7001, 'onboardingSeenAt': '2026-12-01T17:00:00Z'}
        if name == 'handlers.list':
            return [{'id': 7001, 'name': 'Fictional Academy Reviewer', 'email': 'academy@example.invalid', 'role': 'handler', 'active': True},
                {'id': 7002, 'name': 'Fictional Preview Learner', 'email': 'preview@example.invalid', 'role': 'handler', 'active': True}]
        if name == 'training.academySummary':
            return self.summary()
        if name == 'claimsDesk.snapshot':
            return {'intakeToReturn': 0, 'assignedClaims': 0, 'callbacksDue': 0, 'openTickets': 0}
        if name == 'settings.getMailFeatureControls':
            return {'mailroomEnabled': False, 'mailBotEnabled': False}
        if name == 'academyPresenter.access':
            return None
        if name == 'kb.certificateAccess':
            return {'viewerId': 7001, 'effectiveHandlerId': 7001, 'isImpersonating': self.preview, 'canUseOriginalMetroCarsCoi': False}
        if name == 'training.startToolModule':
            assert not self.preview
            module = next(m for m in self.meta['tools'] if m['id'] == payload['moduleId'])
            self.run = {'attemptId': 'fictional-attempt', 'moduleId': module['id'], 'version': module['version'],
                'ranges': [], 'position': 0, 'ended': False, 'coveredSeconds': 0, 'watched': False, 'completedAt': None}
            return copy.deepcopy(self.run)
        if name == 'training.reportToolPlayback':
            assert not self.preview and self.run
            if payload['segment']:
                self.run['ranges'].append(payload['segment'])
                self.run['coveredSeconds'] += payload['segment'][1] - payload['segment'][0]
            self.run['position'] = payload['position']
            return copy.deepcopy(self.run)
        raise AssertionError('Unreviewed fixture contract: ' + name)

    async def route(self, route):
        req = route.request
        u = urlparse(req.url)
        try:
            if req.resource_type == 'image' or re.search(r'\.(png|jpe?g|webp|gif|svg|ico)$', u.path, re.I):
                self.blocked.append(req.url)
                await route.abort()
                return
            if u.scheme + '://' + u.netloc != self.args.base:
                self.blocked.append(req.url)
                await route.fulfill(status=200, content_type='text/css' if req.resource_type == 'stylesheet' else 'text/plain', body='')
                return
            if u.path in ['/__manus__/logs', '/api/v2/logs'] or u.path.endswith('/umami'):
                await route.fulfill(status=204)
                return
            if u.path == '/__manus__/debug-collector.js':
                await route.fulfill(content_type='application/javascript', body='/* fixture collector disabled */')
                return
            if self.baseline and 'academyColorPolish.css' in u.path:
                await route.fulfill(content_type='application/javascript', body='/* baseline: visual layer omitted */')
                return
            if u.path.startswith('/api/trpc/'):
                names = unquote(u.path.split('/api/trpc/')[1]).split(',')
                raw = json.loads(req.post_data or parse_qs(u.query).get('input', ['{}'])[0])
                result = []
                for i, name in enumerate(names):
                    env = raw.get(str(i), raw)
                    payload = env.get('json') or {}
                    self.calls.append({'name': name, 'payload': payload})
                    value = self.value(name, payload)
                    result.append({'result': {'data': {'json': value}}})
                await route.fulfill(content_type='application/json', body=json.dumps(result if 'batch=1' in req.url else result[0]))
                return
            if u.path.startswith('/api/academy-tools/'):
                if u.path.endswith('/captions'):
                    await route.fulfill(content_type='text/vtt', body='WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nFictional neutral QA media\n')
                    return
                if u.path.endswith('/video'):
                    start, end = 0, len(self.video) - 1
                    rng = req.headers.get('range')
                    if rng:
                        m = re.fullmatch(r'bytes=(\d+)-(\d*)', rng)
                        assert m
                        start = int(m[1]); end = min(end, int(m[2])) if m[2] else end
                    headers = {'Accept-Ranges': 'bytes', 'Content-Type': 'video/mp4'}
                    if rng: headers['Content-Range'] = f'bytes {start}-{end}/{len(self.video)}'
                    await route.fulfill(status=206 if rng else 200, headers=headers, body=self.video[start:end+1])
                    return
            if u.path.startswith('/api/'):
                raise AssertionError('Unknown API denied: ' + u.path)
            allowed = u.path in ['/training', '/my-dashboard'] or u.path.startswith(('/src/', '/@vite/', '/@react-refresh', '/node_modules/', '/@fs/home/ubuntu/whip-ivr/', '/@id/'))
            assert allowed and req.method in ('GET', 'HEAD'), 'Nonstatic request denied: ' + req.url
            await route.continue_()
        except Exception as e:
            self.unknown.append(str(e))
            await route.fulfill(status=503, body='Fixture denied')

    async def shot(self, name):
        path = self.args.out / f'{self.tag}-{name}.png'
        await self.page.screenshot(path=str(path), animations='disabled', mask=[self.page.locator('video'), self.page.locator('img')], mask_color='#ddd8d0')
        self.shots.append(str(path))

    async def layout(self):
        state = await self.page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth, academy:document.querySelector(".claims-academy").scrollWidth, client:document.querySelector(".claims-academy").clientWidth})')
        assert state['scroll'] <= state['width'] + 1 and state['academy'] <= state['client'] + 1, state
        return state

    async def check(self):
        self.ctx = await self.browser.new_context(viewport={'width': self.width, 'height': 1080}, reduced_motion='reduce',
            forced_colors='active' if self.forced else 'none', service_workers='block')
        await self.ctx.add_init_script(f"if(location.origin==={json.dumps(self.args.base)})localStorage.setItem('whip-theme',{json.dumps(self.theme)});")
        await self.ctx.route('**/*', self.route)
        await self.ctx.route_web_socket('**/*', lambda ws: ws.close())
        self.page = await self.ctx.new_page()
        p = self.page
        p.on('pageerror', lambda e: self.errors.append(str(e)))
        p.set_default_timeout(20000)
        if self.width == 1440 and self.theme == 'light' and not self.preview:
            self.baseline = True
            await p.goto(self.args.base + '/training')
            await expect(p.locator('.ca-module')).to_have_count(36)
            await self.shot('before')
            self.baseline = False
        await p.goto(self.args.base + '/training?source=fictional-visual-qa')
        await expect(p.locator('.ca-module')).to_have_count(36)
        await expect(p.locator('.aw-video-list > li')).to_have_count(9)
        assert await p.locator('details.ca-track').evaluate_all('(els)=>els.map(e=>e.open)') == [True, False, False, False]
        assert not await p.locator('video, .claims-academy iframe').count()
        assert not [c for c in self.calls if c['name'] in MUTATIONS]
        await self.layout()
        self.checks.append('36 lessons, four native tracks, expanded nine-video discovery, progress and continue retained')
        await self.shot('training')
        colors = await p.evaluate('''()=>({canvas:getComputedStyle(document.querySelector('.claims-academy')).backgroundColor,
            progress:getComputedStyle(document.querySelector('.ca-progress-continue button')).backgroundColor,
            tracks:[...document.querySelectorAll('.ca-track-heading')].map(e=>getComputedStyle(e).backgroundColor)})''')
        if self.theme == 'light' and not self.forced:
            assert colors['canvas'] == 'rgb(255, 252, 247)', colors
            assert len(set(colors['tracks'])) == 4, colors
        self.colors = colors
        # Native summary keyboard, filters, and focus-visible without modifying behavior.
        await p.get_by_role('button', name='Collapse all', exact=True).click()
        assert await p.locator('details.ca-track').evaluate_all('(els)=>els.every(e=>!e.open)')
        summary = p.locator('details.ca-track').nth(1).locator('summary')
        await summary.focus(); await summary.press('Space')
        assert await p.locator('details.ca-track').nth(1).evaluate('(e)=>e.open')
        assert await summary.evaluate('(e)=>getComputedStyle(e).outlineStyle!=="none"')
        await summary.press('Enter')
        assert not await p.locator('details.ca-track').nth(1).evaluate('(e)=>e.open')
        await p.get_by_role('searchbox', name='Search academy modules', exact=True).fill('Welcome to Whip')
        await expect(p.locator('.ca-module')).to_have_count(1)
        await p.get_by_role('searchbox', name='Search academy modules', exact=True).fill('')
        await p.get_by_label('Filter by track', exact=True).select_option('Injury Track')
        await expect(p.locator('details.ca-track')).to_have_count(1)
        await p.get_by_label('Filter by track', exact=True).select_option('all')
        await expect(p.locator('.ca-module')).to_have_count(36)
        await p.get_by_role('button', name='Collapse all', exact=True).click()
        await p.locator('details.ca-track').first.scroll_into_view_if_needed()
        await p.locator('#claims-desk-content').evaluate('(e)=>e.scrollTop+=220')
        await self.shot('track-accents')
        self.checks.append('native Enter/Space, focus-visible, expand/collapse, search and track filters preserved')
        # Exact existing two-child sidebar Academy navigation.
        if self.width < 1024:
            await p.get_by_role('button', name='Open navigation', exact=True).click()
        aside = p.get_by_label('Claims Desk sidebar', exact=True)
        group = aside.get_by_role('button', name='Claims Academy', exact=True)
        children = aside.locator('#' + await group.get_attribute('aria-controls'))
        assert await children.get_by_role('link').all_text_contents() == ['Training', 'Tools']
        await children.get_by_role('link', name='Tools', exact=True).click()
        await expect(p.locator('.ca-tool-card')).to_have_count(9)
        await self.layout(); await self.shot('tools')
        self.checks.append('exact Training + Tools navigation and nine Tools cards retained')
        await p.get_by_role('button', name='Lessons · 36 modules', exact=True).click()
        # Persistent native video in all four modes using only generated neutral media.
        opener = p.locator('.aw-video-link').first
        await opener.focus(); await opener.press('Enter')
        await expect(p.locator('[role="dialog"][aria-modal="true"]')).to_be_visible()
        v = p.locator('video.ca-tool-video')
        await expect(v).to_be_visible()
        await p.wait_for_function('document.querySelector("video")?.readyState>=2')
        assert await v.evaluate('(v)=>v.paused&&!v.autoplay&&v.controls&&v.currentTime===0')
        await v.evaluate('(v)=>{window.__academyNativeVideo=v;v.muted=true;}')
        await v.focus(); await v.press('Space')
        await expect(v).to_have_js_property('paused', False)
        last = 0
        for label, mode in [('Side panel', 'side'), ('Corner player', 'corner'), ('Full training page', 'page'), ('Overlay', 'overlay')]:
            await asyncio.sleep(.6)
            await p.locator('.ca-video-modes').get_by_role('button', name=label, exact=True).click()
            await expect(p.locator('.ca-video-workspace')).to_have_attribute('data-video-view', mode)
            assert await v.evaluate('(v)=>v===window.__academyNativeVideo&&document.querySelectorAll("video").length===1&&!v.paused')
            now = await v.evaluate('(v)=>v.currentTime'); assert now > last; last = now
            await self.layout()
        assert len([c for c in self.calls if c['name'] == 'training.startToolModule']) == (0 if self.preview else 1)
        assert not [c for c in self.calls if c['name'] in ['training.reportToolPlayback', 'training.acknowledgeToolModule']]
        await v.evaluate('v=>v.pause()')
        await p.keyboard.press('Escape')
        await expect(p.locator('video')).to_have_count(0)
        await expect(p.locator('.aw-video-link').first).to_be_focused()
        self.checks.append('native controls, no autoplay, same video/one attempt through four modes, uninterrupted neutral playback, Escape focus restore; no watched credit')
        assert not self.unknown and not self.errors, self.unknown + self.errors
        assert not [c for c in self.calls if c['name'] == 'training.acknowledgeToolModule']
        self.checks.append('zero forwarded APIs, zero external/image access, zero private lessons or approved media')


async def main(args):
    args.out.mkdir(parents=True, exist_ok=True)
    meta, video = metadata(args.out)
    report = {'scope': 'Academy scoped visual polish; fictional API data and generated neutral media only', 'cases': []}
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
            args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking'])
        try:
            for width, theme, forced in [(1440, 'light', False), (390, 'light', False), (390, 'dark', False),
                                        (320, 'high-contrast', False), (390, 'light', True)]:
                case = Case(browser, args, meta, video, width, theme, forced=forced)
                error = None
                try: await case.check()
                except Exception: error = traceback.format_exc(); print(error, flush=True)
                finally:
                    report['cases'].append({'tag': case.tag, 'passed': error is None, 'checks': case.checks,
                        'colors': getattr(case, 'colors', None), 'error': error, 'unknown': case.unknown,
                        'pageErrors': case.errors, 'screenshots': case.shots, 'apiForwarded': 0,
                        'blockedImagesAndExternals': len(case.blocked)})
                    await case.ctx.close()
                    (args.out / 'browser-results.json').write_text(json.dumps(report, indent=2) + '\n')
                print(case.tag, 'PASS' if error is None else 'FAIL', flush=True)
        finally: await browser.close()
    assert all(c['passed'] for c in report['cases']), 'See browser-results.json'


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:5192')
    parser.add_argument('--out', type=Path, default=Path('/home/ubuntu/academy-color-polish-20261207'))
    asyncio.run(main(parser.parse_args()))
