# Vendored front-end libraries

Static ES modules served by express.static (no build step, SPEC 0012/0016).

## three.js
- Version: 0.155.0
- License: MIT (© three.js authors)
- Source: npm package `three@0.155.0`
  - three.module.js      ← three/build/three.module.js
  - OrbitControls.js     ← three/examples/jsm/controls/OrbitControls.js
  - GLTFLoader.js        ← three/examples/jsm/loaders/GLTFLoader.js
- Resolved via the <script type="importmap"> in index.html ("three" bare specifier).
- To update: bump `three` in the repo, re-copy the three files above, update this version.

## uPlot (SPEC 0014)
- uplot.iife.min.js / uplot.min.css — see SPEC 0014.
