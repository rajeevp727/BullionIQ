import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
test('heavy workspaces are dynamically imported rather than eagerly imported', () => {
  for (const name of ['AlertPanel','PurchaseTracker','SettingsPanel']) {
    assert.ok(source.includes("lazy(() => import('./"+name+".jsx'))"));
    assert.ok(!source.includes('import '+name+' from'));
  }
});
test('lazy workspace has isolated error and loading states with cancellation', () => {
  assert.match(source,/getDerivedStateFromError/);
  assert.match(source,/WorkspaceBoundary key=\{panel\}/);
  assert.match(source,/aria-label="Loading workspace"/);
  assert.match(source,/role="alert"/);
  assert.match(source,/observer.disconnect\(\)/);
});
test('portfolio and observation aggregates depend on their own inputs', () => {
  assert.match(source,/useMemo\(\(\) => portfolioTotals/);
  assert.ok(source.includes('[userData.purchases]'));
  assert.ok(source.includes('[observations]'));
});
