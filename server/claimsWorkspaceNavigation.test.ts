import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { referenceResources } from '../shared/claimsDeskNavigation';

describe('Claims Workspace navigation and retained inactive floating panel', () => {
  const layout = fs.readFileSync(path.resolve(process.cwd(), 'client/src/components/WhipLayout.tsx'), 'utf8');
  const floating = fs.readFileSync(path.resolve(process.cwd(), 'client/src/components/FloatingClaimsWorkspace.tsx'), 'utf8');

  it('includes Claims Workspace in Reference Hub for administrators and handlers', () => {
    for (const admin of [true, false]) {
      expect(referenceResources({ authenticated: true, admin, isImpersonating: false }).filter(item => item.href === '/claims-workspace')).toHaveLength(1);
    }
    expect(layout).toContain('ClaimsDeskSidebar');
    expect(fs.readFileSync(path.resolve(process.cwd(), 'client/src/pages/ReferenceHub.tsx'), 'utf8')).toContain('referenceResources');
  });

  it('retains the inactive component with a labelled pointer-drag control and persists the user-selected panel position', () => {
    expect(floating).toContain('aria-label="Move Claims Workspace panel"');
    expect(floating).toContain('onPointerDown={startDrag}');
    expect(floating).toContain('onPointerMove={moveDrag}');
    expect(floating).toContain('whip.claimsWorkspace.floatingOffset');
  });

  it('preserves inactive collapsed floating workpad to be moved or closed and reopened from the sidebar', () => {
    expect(floating).toContain('aria-label="Move Claims Workspace bubble"');
    expect(floating).toContain('aria-label="Close Claims Workspace"');
    expect(floating).toContain('whip.claimsWorkspace.floatingDismissed');
    expect(floating).toContain('reopen from the sidebar');
  });
  it('does not mount the unused floating workpad globally, while retaining its route and persistent phone', () => {
    const app = fs.readFileSync(path.resolve(process.cwd(), 'client/src/App.tsx'), 'utf8');
    expect(app).not.toContain('FloatingClaimsWorkspace');
    expect(app).toContain('<FloatingSoftphone />');
    expect(app).toContain('<Route path="/claims-workspace" component={ClaimsWorkspace} />');
  });

});
