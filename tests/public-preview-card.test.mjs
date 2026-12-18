import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const account = read('account.html');
const css = read('account.css');
const shared = read('explore-premium.css');

test('Account Public Preview loads the canonical Explore card CSS', () => {
  assert.match(account, /href="explore-premium\.css\?v=[^"]+"/);
  assert.match(account, /class="directory account-preview-directory"/);
  assert.match(account, /id="results" class="companion-grid"/);
  assert.match(read('companions.html'), /href="explore-premium\.css\?v=[^"]+"/);
});

test('location pin has the same compact outline on Explore and Public Preview', () => {
  assert.match(shared, /body\.explore-premium:not\(\.saved-companions-view\) #results \.explore-location-icon svg,body\.account-page\.sathivo-2d \.account-public-preview #results \.explore-location-icon svg\{width:13px;height:13px;fill:none;stroke:currentColor;/);
  assert.match(shared, /\.account-public-preview #results \.explore-location-icon\{display:inline-flex;flex:0 0 13px;/);
});

test('preview shares the portrait, title and footer styles but keeps its single compact card', () => {
  assert.match(shared, /\.account-public-preview #results \.companion-card \.portrait\{[^}]*aspect-ratio:4\/5/);
  assert.match(shared, /\.account-public-preview #results \.portrait\.is-builtin-avatar img\{object-fit:contain\}/);
  assert.match(shared, /\.account-public-preview #results \.card-heading-row h2\{font:700 1rem\/1\.3/);
  assert.match(shared, /\.account-public-preview #results \.explore-card-footer\{/);
  assert.doesNotMatch(shared, /\.account-public-preview #results\.companion-grid/);
  assert.match(css, /\.account-public-preview \.account-preview-directory\{[^}]*max-width:230px;margin-inline:auto/);
  assert.match(css, /\.account-public-preview #results\{grid-template-columns:minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /\.account-public-preview #results \.card-copy h2\{font-size:1\.7rem/);
  assert.match(css, /\[data-account-view="public-preview"\] \.account-layout\{padding-bottom:calc\(112px \+ env\(safe-area-inset-bottom\)\)/);
});
