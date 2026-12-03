# Claims Academy modules: integration notes

Each `<id>.html` is one self-contained module (36 total, order and tracks in `manifest.json`). Shared images are in `img/`. Serve the folder as static files from the same origin as Claims Desk and load a module in an iframe.

## Progress messages
When a module runs inside an iframe it posts messages to `window.parent`:

    { source: 'whip-claims-academy', version: 1, module: 'o-desk', title: '...', type: 'ready',    slides: 10 }
    { source: 'whip-claims-academy', version: 1, module: 'o-desk', type: 'progress', slide: 4, of: 10 }
    { source: 'whip-claims-academy', version: 1, module: 'o-desk', type: 'complete', correct: 2, total: 2, passed: true, completedAt: '<ISO time>' }
    { source: 'whip-claims-academy', version: 1, module: 'o-desk', type: 'navigate', target: 'next' | 'prev' | 'index' }

`complete` fires once the learner reaches the last slide. A module cannot be advanced until every flip card is flipped and every knowledge-check question is answered, so `complete` means the learner went through all slides and answered every question. `passed` is true at 70 percent or better.

## What Claims Desk should do
1. Accept messages only when `event.origin` is your own origin and `event.source` is the module iframe. Ignore everything else.
2. Check `data.source === 'whip-claims-academy'` and that `data.module` is an id in `manifest.json`.
3. On `complete`, save for the signed-in user: module id, correct, total, passed, completedAt (use your server time, not the client value).
4. On `navigate`, load the next or previous module from `manifest.json`, or return to the course list.

A module run outside an iframe sends nothing and its final-slide buttons link to the sibling files.

## Limits
Progress inside a module is not saved if the learner reloads mid-module. Completion is only as trustworthy as the client, so record it server-side from the message and treat the quiz as a knowledge check, not proof. Trainer notes and group activities are not in these files.
