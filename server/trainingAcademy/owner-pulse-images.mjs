import { sourceHash } from './source-guidance.mjs';

export const PULSE_IMAGE_BASE_RENDERED_SHA256 = '8f3071f798d3ef12269ab5ca6649be19fa152c78cdebd6fa889d532bf84c3956';
export const PULSE_IMAGE_LEARNING_VERSION = '0959eaca7118d791f432e39ebd279f1e38a298a3076ac803f5a6b270901e9825';
export const PULSE_IMAGE_REFERENCES = {
 'pulse-home.png': { id: 'pulse-home', src: '__ACADEMY_PRIVATE_PULSE_HOME_PNG__', alt: 'Actual Claims Pulse open and draft exposure aging, named handlers, stale counts and displayed data date from the approved December 6 recording.', guidance: 'Read the displayed data date, compare exposure aging and stale counts, then check the current claim in Snapsheet before acting.' },
 'pulse-quality.png': { id: 'pulse-quality', src: '__ACADEMY_PRIVATE_PULSE_QUALITY_PNG__', alt: 'Actual Claims Quality beta expanded metrics and standards with handler comparison from the approved December 6 recording.', guidance: 'Open Claims Quality and expand All metrics and standards. Read the reporting week, rating and supporting context; beta labels are not a new policy.' },
};
const fail = reason => { throw Error('Owner Pulse lesson images: ' + reason); };
const once = (text, from, to) => {
 if (text.split(from).length !== 2) fail('render target changed');
 return text.replace(from, () => to);
};
const anchor = 'function block(b,mid,idx){\n';
const nativeShot = "  if(b.shot)return '<figure class=\"fig rv\" style=\"margin:16px 0\"><div class=\"shot'+(b.shot.narrow?' narrow':'')+(b.shot.mid?' mid':'')+'\">'+'<img src=\"'+ACADEMY_IMAGES[b.shot.f]+'\" alt=\"'+b.shot.cap+'\" class=\"zoom\" onerror=\"if(EDITION===\\'trainee\\'){this.closest(\\'.shot\\').remove();return}this.outerHTML=\\'<div class=miss><div><b>Screenshot goes here</b>'+b.shot.want.replace(/\\'/g,'')+'</div></div>\\'\">'+'</div><ol>'+b.shot.calls.map(c=>'<li><span>'+c+'</span></li>').join('')+'</ol><figcaption>'+b.shot.cap+'</figcaption></figure>';";
const layer = '/* academy-owner-pulse-images: compatible rendering only */\nconst ACADEMY_PULSE_IMAGES=' + JSON.stringify(PULSE_IMAGE_REFERENCES) + ';\n';
const render = "  if(SINGLE?.id==='o-pulse'&&b.shot&&Object.hasOwn(ACADEMY_PULSE_IMAGES,b.shot.f)){const image=ACADEMY_PULSE_IMAGES[b.shot.f];return '<figure class=\"fig rv\" data-academy-pulse-image=\"'+image.id+'\" style=\"margin:16px 0\">'+(image.src?'<div class=\"shot\"><img src=\"'+image.src+'\" alt=\"'+image.alt+'\" width=\"1280\" height=\"942\" style=\"height:auto;max-width:100%;display:block\" class=\"zoom\" onerror=\"this.parentElement.hidden=true;this.closest(\\'figure\\').querySelector(\\'[data-image-guidance]\\').hidden=false\"></div>':'')+'<p data-image-guidance role=\"note\"'+(image.src?' hidden':'')+'>'+image.guidance+'</p><ol>'+b.shot.calls.map(c=>'<li><span>'+c+'</span></li>').join('')+'</ol><figcaption>'+b.shot.cap+' <span>Recorded December 6, 2026; illustrative snapshot, not live figures.</span></figcaption></figure>';}\n";
const shotGuard = '  if(b.shot&&!ACADEMY_IMAGES[b.shot.f])return ';

/** A fixed render-only later layer, never a rewrite of source/asset/history baselines. */
export function applyPulseLessonImages(html, item, version) {
 if (item.id !== 'o-pulse') return html;
 if (version !== PULSE_IMAGE_LEARNING_VERSION) fail('learning version changed');
 if (sourceHash(html) !== PULSE_IMAGE_BASE_RENDERED_SHA256) fail('base rendered fingerprint changed');
 const single = JSON.parse(html.match(/const SINGLE=(.*);\n/)?.[1] || 'null');
 const records = JSON.parse(html.match(/const M=(.*);\n/)?.[1] || 'null');
 const selected = records?.filter(m => m.id === 'o-pulse');
 if (single?.id !== 'o-pulse' || selected?.length !== 1) fail('selected target changed');
 const shots = selected[0].blocks.flatMap((b, index) => b.shot ? [{ index, ...b.shot }] : []);
 if (shots.length !== 2 || shots[0].index !== 1 || shots[0].f !== 'pulse-home.png' || shots[1].index !== 6 || shots[1].f !== 'pulse-quality.png') fail('shot inventory changed');
 if (!html.includes(nativeShot)) fail('native shot renderer changed');
 return once(once(html, anchor, layer + anchor), shotGuard, render + shotGuard);
}

/** Historical tests reverse only this exact later adapter, then retain their original hashes. */
export function restoreBeforePulseLessonImages(html, id) {
 if (id !== 'o-pulse') return html;
 const restored = once(once(html, layer + anchor, anchor), render + shotGuard, shotGuard);
 if (sourceHash(restored) !== PULSE_IMAGE_BASE_RENDERED_SHA256) fail('reverse rendered fingerprint changed');
 return restored;
}

export function restoreBeforePulseImageAudit(row) {
 if (row.id !== 'o-pulse') return row;
 const { pulseImageBaseRenderedSha256, pulseImageReviewedOn, pulseImageCount, ...rest } = row;
 if (pulseImageBaseRenderedSha256 !== PULSE_IMAGE_BASE_RENDERED_SHA256 || pulseImageReviewedOn !== '2026-12-07' || pulseImageCount !== 2) fail('audit changed');
 return { ...rest, renderedSha256: pulseImageBaseRenderedSha256 };
}
