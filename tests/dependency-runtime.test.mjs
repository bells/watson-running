import assert from 'node:assert/strict';
import test from 'node:test';
import optimizeSvg from '@svgr/plugin-svgo';
import React from 'react';

test('React and React DOM can render together after dependency updates', async () => {
  const { renderToString } = await import('react-dom/server');

  assert.equal(
    renderToString(React.createElement('p', null, 'dependency smoke test')),
    '<p>dependency smoke test</p>'
  );
});

test('SVGO can still inline CSS selectors with the patched css-what', () => {
  const svg = optimizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg"><style>g > .run {fill:red}</style><g><rect class="run" width="5" height="2"/></g></svg>',
    { svgo: true, runtimeConfig: false },
    {}
  );

  assert.doesNotMatch(svg, /<style/i);
  assert.match(svg, /fill(?:="|:\s*)red/);
});
