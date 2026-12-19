(function () {
  'use strict';

  const GA = window.GraphAlgorithms;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const VIEW_W = 900;
  const VIEW_H = 620;

  /* ------------------------------------------------------------------ */
  /* State                                                              */
  /* ------------------------------------------------------------------ */

  const state = {
    nodes: [],
    edges: [],
    nextNodeNum: 1,
    nextEdgeNum: 1,
    mode: 'select', // 'select' | 'add-node' | 'connect' | 'delete'
    selectedNodeId: null,
    selectedEdgeId: null,
    connectSourceId: null,
    draggingNodeId: null,
    dragOffset: { x: 0, y: 0 },
    dragMoved: false,
    pointerPos: { x: 0, y: 0 },
    colorMode: 'degree', // 'degree' | 'betweenness' | 'uniform'
    sizeMode: 'degree', // 'fixed' | 'degree' | 'betweenness'
    showMetricsOnNodes: true,
    highlightCrossings: true,
    normalizeBetweenness: true,
    sortKey: 'betweenness',
    sortDir: 'desc',
    undoStack: [],
    animFrame: null,
    planarityInfo: null,
  };

  /* ------------------------------------------------------------------ */
  /* DOM references                                                     */
  /* ------------------------------------------------------------------ */

  const svg = document.getElementById('graph-svg');
  const edgesLayer = document.getElementById('edges-layer');
  const previewLayer = document.getElementById('preview-layer');
  const crossingsLayer = document.getElementById('crossings-layer');
  const nodesLayer = document.getElementById('nodes-layer');

  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const btnUndo = document.getElementById('btn-undo');
  const btnClear = document.getElementById('btn-clear');
  const btnPlanar = document.getElementById('btn-planar');
  const btnForce = document.getElementById('btn-force');
  const presetSelect = document.getElementById('preset-select');

  const colorModeSel = document.getElementById('color-mode');
  const sizeModeSel = document.getElementById('size-mode');
  const chkShowMetrics = document.getElementById('chk-show-metrics');
  const chkHighlightCrossings = document.getElementById('chk-highlight-crossings');
  const chkNormalizeBC = document.getElementById('chk-normalize-bc');

  const canvasHint = document.getElementById('canvas-hint');
  const statNodes = document.getElementById('stat-nodes');
  const statEdges = document.getElementById('stat-edges');
  const statComponents = document.getElementById('stat-components');
  const statMaxCore = document.getElementById('stat-max-core');
  const statCrossings = document.getElementById('stat-crossings');
  const planarityBox = document.getElementById('planarity-box');

  const legend = document.getElementById('legend');
  const legendBar = document.getElementById('legend-bar');
  const legendMin = document.getElementById('legend-min');
  const legendMax = document.getElementById('legend-max');
  const legendTitle = document.getElementById('legend-title');

  const selectionSection = document.getElementById('selection-section');
  const selectedCard = document.getElementById('selected-card');
  const metricsTbody = document.getElementById('metrics-tbody');

  /* ------------------------------------------------------------------ */
  /* Color scales                                                       */
  /* ------------------------------------------------------------------ */

  const DEGREE_STOPS = [
    [0.0, [56, 189, 248]],   // sky blue
    [0.35, [52, 211, 153]],  // emerald
    [0.68, [251, 191, 36]],  // amber
    [1.0, [244, 63, 94]],    // rose
  ];

  const BETWEENNESS_STOPS = [
    [0.0, [96, 165, 250]],   // blue
    [0.4, [167, 139, 250]],  // violet
    [0.75, [232, 121, 249]], // fuchsia
    [1.0, [251, 113, 133]],  // coral
  ];

  const KCORE_STOPS = [
    [0.0, [45, 212, 191]],   // teal
    [0.4, [56, 189, 248]],   // sky
    [0.72, [250, 204, 21]],  // yellow
    [1.0, [249, 115, 22]],   // orange
  ];

  function lerpColor(stops, t) {
    const clamped = Math.max(0, Math.min(1, t));
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, c0] = stops[i];
      const [t1, c1] = stops[i + 1];
      if (clamped >= t0 && clamped <= t1) {
        const u = (clamped - t0) / (t1 - t0 || 1);
        const r = Math.round(c0[0] + (c1[0] - c0[0]) * u);
        const g = Math.round(c0[1] + (c1[1] - c0[1]) * u);
        const b = Math.round(c0[2] + (c1[2] - c0[2]) * u);
        return `rgb(${r}, ${g}, ${b})`;
      }
    }
    const last = stops[stops.length - 1][1];
    return `rgb(${last[0]}, ${last[1]}, ${last[2]})`;
  }

  function stopsToGradient(stops) {
    return `linear-gradient(90deg, ${stops
      .map(([t, c]) => `rgb(${c[0]}, ${c[1]}, ${c[2]}) ${Math.round(t * 100)}%`)
      .join(', ')})`;
  }

  /* ------------------------------------------------------------------ */
  /* Presets                                                            */
  /* ------------------------------------------------------------------ */

  function makeCircleNodes(labels, radius = 210) {
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    return labels.map((label, i) => {
      const a = (2 * Math.PI * i) / labels.length - Math.PI / 2;
      return {
        id: `n${i + 1}`,
        label: String(label),
        x: cx + Math.cos(a) * radius,
        y: cy + Math.sin(a) * radius,
      };
    });
  }

  function makeEdges(pairs) {
    return pairs.map(([a, b], i) => ({
      id: `e${i + 1}`,
      source: `n${a}`,
      target: `n${b}`,
    }));
  }

  const PRESETS = {
    k4: () => ({
      nodes: makeCircleNodes(['A', 'B', 'C', 'D'], 185),
      edges: makeEdges([[1, 2], [2, 3], [3, 4], [4, 1], [1, 3], [2, 4]]),
    }),
    cube: () => ({
      nodes: makeCircleNodes(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 215),
      edges: makeEdges([
        [1, 2], [2, 3], [3, 4], [4, 1],
        [5, 6], [6, 7], [7, 8], [8, 5],
        [1, 5], [2, 6], [3, 7], [4, 8],
      ]),
    }),
    wheel: () => ({
      nodes: makeCircleNodes(['C', '1', '2', '3', '4', '5', '6'], 205),
      edges: makeEdges([
        [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 2],
        [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7],
      ]),
    }),
    bridge: () => ({
      nodes: makeCircleNodes(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 220),
      edges: makeEdges([
        [1, 2], [2, 3], [3, 1], [2, 4], [4, 1],
        [4, 5],
        [5, 6], [6, 7], [7, 8], [8, 5], [5, 7],
      ]),
    }),
    social: () => {
      const coords = [
        ['A', 150, 220], ['B', 260, 120], ['C', 280, 320],
        ['D', 430, 220], ['E', 430, 440], ['F', 590, 160],
        ['G', 610, 340], ['H', 750, 240], ['I', 180, 460],
      ];
      return {
        nodes: coords.map(([label, x, y], i) => ({ id: `n${i + 1}`, label, x, y })),
        edges: makeEdges([
          [1, 2], [1, 3], [2, 3], [2, 4], [3, 4], [3, 5], [3, 9], [5, 9],
          [4, 6], [4, 7], [5, 7], [6, 7], [6, 8], [7, 8], [1, 7],
        ]),
      };
    },
    k5: () => ({
      nodes: makeCircleNodes(['A', 'B', 'C', 'D', 'E'], 200),
      edges: makeEdges([
        [1, 2], [1, 3], [1, 4], [1, 5],
        [2, 3], [2, 4], [2, 5],
        [3, 4], [3, 5], [4, 5],
      ]),
    }),
    k33: () => {
      const nodes = [
        { id: 'n1', label: 'U1', x: 240, y: 150 },
        { id: 'n2', label: 'U2', x: 450, y: 150 },
        { id: 'n3', label: 'U3', x: 660, y: 150 },
        { id: 'n4', label: 'V1', x: 240, y: 450 },
        { id: 'n5', label: 'V2', x: 450, y: 450 },
        { id: 'n6', label: 'V3', x: 660, y: 450 },
      ];
      const edges = makeEdges([
        [1, 4], [1, 5], [1, 6],
        [2, 4], [2, 5], [2, 6],
        [3, 4], [3, 5], [3, 6],
      ]);
      return { nodes, edges };
    },
    petersen: () => ({
      nodes: makeCircleNodes(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], 220),
      edges: makeEdges([
        [1, 2], [2, 3], [3, 4], [4, 5], [5, 1],
        [6, 8], [8, 10], [10, 7], [7, 9], [9, 6],
        [1, 6], [2, 7], [3, 8], [4, 9], [5, 10],
      ]),
    }),
  };

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function svgPoint(evt) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: VIEW_W / 2, y: VIEW_H / 2 };
    const p = pt.matrixTransform(ctm.inverse());
    return {
      x: Math.max(28, Math.min(VIEW_W - 28, p.x)),
      y: Math.max(28, Math.min(VIEW_H - 28, p.y)),
    };
  }

  function defaultNodeLabel(num) {
    // A, B, ..., Z, A1, B1...
    const idx = num - 1;
    const letter = String.fromCharCode(65 + (idx % 26));
    const suffix = Math.floor(idx / 26);
    return suffix === 0 ? letter : `${letter}${suffix}`;
  }

  function pushUndo() {
    state.undoStack.push({
      nodes: state.nodes.map((n) => ({ ...n })),
      edges: state.edges.map((e) => ({ ...e })),
      nextNodeNum: state.nextNodeNum,
      nextEdgeNum: state.nextEdgeNum,
    });
    if (state.undoStack.length > 40) state.undoStack.shift();
    btnUndo.disabled = state.undoStack.length === 0;
  }

  function undo() {
    if (!state.undoStack.length) return;
    stopAnimation();
    const prev = state.undoStack.pop();
    state.nodes = prev.nodes;
    state.edges = prev.edges;
    state.nextNodeNum = prev.nextNodeNum;
    state.nextEdgeNum = prev.nextEdgeNum;
    state.selectedNodeId = null;
    state.selectedEdgeId = null;
    state.connectSourceId = null;
    state.planarityInfo = null;
    btnUndo.disabled = state.undoStack.length === 0;
    render();
  }

  function setMode(mode) {
    state.mode = mode;
    state.connectSourceId = null;
    svg.classList.remove('mode-add-node', 'mode-connect', 'mode-delete');
    if (mode !== 'select') svg.classList.add(`mode-${mode}`);
    modeButtons.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));

    const hints = {
      select: 'Drag nodes to move · Double-click empty space to add a node · Del removes selection',
      'add-node': 'Click anywhere on the canvas to place a new node',
      connect: 'Click a source node, then click a target node to create an edge',
      delete: 'Click any node or edge to delete it',
    };
    canvasHint.textContent = hints[mode] || '';
    renderPreview();
    renderNodesOnlyHighlight();
  }

  function renderNodesOnlyHighlight() {
    for (const g of nodesLayer.querySelectorAll('.node-group')) {
      const id = g.dataset.id;
      g.classList.toggle('selected', id === state.selectedNodeId);
      g.classList.toggle('connect-source', id === state.connectSourceId);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Graph mutations                                                    */
  /* ------------------------------------------------------------------ */

  function addNode(x, y) {
    pushUndo();
    const id = `n${state.nextNodeNum}`;
    const label = defaultNodeLabel(state.nextNodeNum);
    state.nextNodeNum++;
    state.nodes.push({ id, label, x, y });
    state.selectedNodeId = id;
    state.selectedEdgeId = null;
    state.planarityInfo = null;
    render();
  }

  function addEdge(source, target) {
    if (source === target) return;
    const exists = state.edges.some(
      (e) =>
        (e.source === source && e.target === target) ||
        (e.source === target && e.target === source)
    );
    if (exists) return;
    pushUndo();
    state.edges.push({
      id: `e${state.nextEdgeNum++}`,
      source,
      target,
    });
    state.planarityInfo = null;
    render();
  }

  function deleteNode(id) {
    pushUndo();
    state.nodes = state.nodes.filter((n) => n.id !== id);
    state.edges = state.edges.filter((e) => e.source !== id && e.target !== id);
    if (state.selectedNodeId === id) state.selectedNodeId = null;
    if (state.connectSourceId === id) state.connectSourceId = null;
    state.planarityInfo = null;
    render();
  }

  function deleteEdge(id) {
    pushUndo();
    state.edges = state.edges.filter((e) => e.id !== id);
    if (state.selectedEdgeId === id) state.selectedEdgeId = null;
    state.planarityInfo = null;
    render();
  }

  function loadPreset(key) {
    const factory = PRESETS[key];
    if (!factory) return;
    stopAnimation();
    pushUndo();
    const data = factory();
    state.nodes = data.nodes;
    state.edges = data.edges;
    state.nextNodeNum = data.nodes.length + 1;
    state.nextEdgeNum = data.edges.length + 1;
    state.selectedNodeId = null;
    state.selectedEdgeId = null;
    state.connectSourceId = null;
    state.planarityInfo = null;
    render();
  }

  /* ------------------------------------------------------------------ */
  /* Smooth node animation                                              */
  /* ------------------------------------------------------------------ */

  function stopAnimation() {
    if (state.animFrame !== null) {
      cancelAnimationFrame(state.animFrame);
      state.animFrame = null;
    }
  }

  function animateTo(targetPositions, duration = 420) {
    stopAnimation();
    const starts = new Map(state.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    const t0 = performance.now();

    function step(now) {
      const p = Math.min(1, (now - t0) / duration);
      // easeOutCubic
      const ease = 1 - Math.pow(1 - p, 3);
      for (const n of state.nodes) {
        const s = starts.get(n.id);
        const t = targetPositions.get(n.id);
        if (s && t) {
          n.x = s.x + (t.x - s.x) * ease;
          n.y = s.y + (t.y - s.y) * ease;
        }
      }
      render();
      if (p < 1) {
        state.animFrame = requestAnimationFrame(step);
      } else {
        state.animFrame = null;
      }
    }
    state.animFrame = requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                          */
  /* ------------------------------------------------------------------ */

  function fmtBC(val) {
    if (state.normalizeBetweenness) return val.toFixed(3);
    return Number.isInteger(val) ? String(val) : val.toFixed(2);
  }

  function getMetrics() {
    const degrees = GA.computeDegrees(state.nodes, state.edges);
    const { coreness, maxCore } = GA.computeKCores(state.nodes, state.edges);
    const { raw, normalized } = GA.computeBetweenness(state.nodes, state.edges);
    const bc = state.normalizeBetweenness ? normalized : raw;
    const crossingData = GA.findCrossings(state.nodes, state.edges);
    const adj = GA.buildAdjacency(state.nodes, state.edges);
    const components = GA.getConnectedComponents(
      state.nodes.map((n) => n.id),
      adj
    );
    return { degrees, coreness, maxCore, rawBC: raw, normBC: normalized, bc, crossingData, components, adj };
  }

  function getNodeVisuals(id, metrics) {
    const degVals = Array.from(metrics.degrees.values());
    const minDeg = degVals.length ? Math.min(...degVals) : 0;
    const maxDeg = degVals.length ? Math.max(...degVals) : 0;

    const coreVals = Array.from(metrics.coreness.values());
    const minCore = coreVals.length ? Math.min(...coreVals) : 0;
    const maxCore = coreVals.length ? Math.max(...coreVals) : 0;

    const bcVals = Array.from(metrics.bc.values());
    const minBC = bcVals.length ? Math.min(...bcVals) : 0;
    const maxBC = bcVals.length ? Math.max(...bcVals) : 0;

    const deg = metrics.degrees.get(id) || 0;
    const kcore = metrics.coreness.get(id) || 0;
    const bcVal = metrics.bc.get(id) || 0;
    const degT = maxDeg > minDeg ? (deg - minDeg) / (maxDeg - minDeg) : 0.35;
    const coreT = maxCore > minCore ? (kcore - minCore) / (maxCore - minCore) : 0.35;
    const bcT = maxBC > minBC ? (bcVal - minBC) / (maxBC - minBC) : 0.35;

    let color = '#38bdf8';
    if (state.colorMode === 'degree') {
      color = lerpColor(DEGREE_STOPS, maxDeg === minDeg ? 0.25 : degT);
    } else if (state.colorMode === 'kcore') {
      color = lerpColor(KCORE_STOPS, maxCore === minCore ? 0.25 : coreT);
    } else if (state.colorMode === 'betweenness') {
      color = lerpColor(BETWEENNESS_STOPS, maxBC === minBC ? 0.25 : bcT);
    }

    let radius = 19;
    if (state.sizeMode === 'degree') {
      radius = 16 + (maxDeg === minDeg ? 0.2 : degT) * 11;
    } else if (state.sizeMode === 'kcore') {
      radius = 16 + (maxCore === minCore ? 0.2 : coreT) * 11;
    } else if (state.sizeMode === 'betweenness') {
      radius = 16 + (maxBC === minBC ? 0.2 : bcT) * 13;
    }

    return { color, radius, deg, kcore, bcVal, degT, coreT, bcT, minDeg, maxDeg, minCore, maxCore, minBC, maxBC };
  }

  function renderPreview() {
    previewLayer.innerHTML = '';
    if (state.mode !== 'connect' || !state.connectSourceId) return;
    const src = state.nodes.find((n) => n.id === state.connectSourceId);
    if (!src) return;
    previewLayer.appendChild(
      createSvgEl('line', {
        x1: src.x,
        y1: src.y,
        x2: state.pointerPos.x,
        y2: state.pointerPos.y,
        class: 'preview-line',
      })
    );
  }

  function renderLegend(metrics) {
    if (state.colorMode === 'uniform') {
      legend.style.display = 'none';
      return;
    }
    legend.style.display = 'block';
    if (state.colorMode === 'degree') {
      const vals = Array.from(metrics.degrees.values());
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 0;
      legendBar.style.background = stopsToGradient(DEGREE_STOPS);
      legendMin.textContent = String(min);
      legendMax.textContent = String(max);
      legendTitle.textContent = 'Degree';
    } else if (state.colorMode === 'kcore') {
      const vals = Array.from(metrics.coreness.values());
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 0;
      legendBar.style.background = stopsToGradient(KCORE_STOPS);
      legendMin.textContent = String(min);
      legendMax.textContent = String(max);
      legendTitle.textContent = 'k-Core';
    } else {
      const vals = Array.from(metrics.bc.values());
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 0;
      legendBar.style.background = stopsToGradient(BETWEENNESS_STOPS);
      legendMin.textContent = fmtBC(min);
      legendMax.textContent = fmtBC(max);
      legendTitle.textContent = state.normalizeBetweenness
        ? 'Betweenness (norm.)'
        : 'Betweenness (raw)';
    }
  }

  function renderPlanarityBox(metrics) {
    const c = metrics.crossingData.count;
    planarityBox.className = 'planarity-box';
    if (state.nodes.length === 0) {
      planarityBox.innerHTML =
        'Add nodes and connect them, or load a preset to test planarity.';
      return;
    }

    if (state.planarityInfo) {
      const info = state.planarityInfo;
      if (info.isPlanar && c === 0) {
        planarityBox.classList.add('planar');
        planarityBox.innerHTML =
          '<strong>Planar graph</strong> — 0 crossings via exact Tutte embedding.';
      } else if (info.isPlanar && c > 0) {
        planarityBox.classList.add('planar');
        planarityBox.innerHTML =
          `<strong>Planar graph</strong> (currently ${c} crossing${c === 1 ? '' : 's'} after dragging). Click <em>Make Planar</em> to re-embed cleanly.`;
      } else {
        planarityBox.classList.add('non-planar');
        planarityBox.innerHTML =
          `<strong>Non-planar graph</strong> — best embedding found has <strong>${info.crossings}</strong> crossing${info.crossings === 1 ? '' : 's'} (currently ${c}).`;
      }
      return;
    }

    if (c === 0) {
      planarityBox.classList.add('planar');
      planarityBox.innerHTML =
        'Current layout has <strong>0 crossings</strong> (planar drawing).';
    } else {
      planarityBox.innerHTML =
        `Current layout has <strong>${c}</strong> crossing${c === 1 ? '' : 's'}. Click <strong>Make Planar</strong> to find the most planar embedding.`;
    }
  }

  function renderSelectionCard(metrics) {
    if (state.selectedNodeId) {
      const node = state.nodes.find((n) => n.id === state.selectedNodeId);
      if (!node) {
        selectionSection.style.display = 'none';
        return;
      }
      selectionSection.style.display = 'block';
      const vis = getNodeVisuals(node.id, metrics);
      const raw = metrics.rawBC.get(node.id) || 0;
      const norm = metrics.normBC.get(node.id) || 0;
      const nbrLabels = (metrics.adj.get(node.id) || [])
        .map((nid) => state.nodes.find((x) => x.id === nid)?.label || nid)
        .sort()
        .join(', ');

      selectedCard.innerHTML = `
        <div class="selected-header">
          <span class="swatch" style="background:${vis.color}; margin-right:0;"></span>
          <input class="label-input" id="node-label-input" value="${escapeHtml(node.label)}" maxlength="10" aria-label="Node label" />
          <button class="btn btn-danger" id="btn-del-selected">Delete</button>
        </div>
        <div class="kv-grid">
          <div class="kv"><div class="kv-k">Degree</div><div class="kv-v">${vis.deg}</div></div>
          <div class="kv"><div class="kv-k">k-Core</div><div class="kv-v">${vis.kcore}</div></div>
          <div class="kv"><div class="kv-k">BC (norm)</div><div class="kv-v">${norm.toFixed(3)}</div></div>
          <div class="kv"><div class="kv-k">BC (raw)</div><div class="kv-v">${Number.isInteger(raw) ? raw : raw.toFixed(2)}</div></div>
          <div class="kv" style="grid-column: 1 / -1;"><div class="kv-k">Neighbors</div><div class="kv-v" style="font-size:11px;font-weight:500;">${nbrLabels || '—'}</div></div>
        </div>
      `;

      const input = document.getElementById('node-label-input');
      input.addEventListener('input', () => {
        node.label = input.value.trim() || node.id;
        render();
        // keep focus
        const nextInput = document.getElementById('node-label-input');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
        }
      });
      document.getElementById('btn-del-selected').addEventListener('click', () => deleteNode(node.id));
      return;
    }

    if (state.selectedEdgeId) {
      const edge = state.edges.find((e) => e.id === state.selectedEdgeId);
      if (!edge) {
        selectionSection.style.display = 'none';
        return;
      }
      selectionSection.style.display = 'block';
      const a = state.nodes.find((n) => n.id === edge.source)?.label || edge.source;
      const b = state.nodes.find((n) => n.id === edge.target)?.label || edge.target;
      const isCross = metrics.crossingData.crossingEdgeIds.has(edge.id);
      selectedCard.innerHTML = `
        <div class="selected-header" style="justify-content:space-between; margin-bottom:0;">
          <span style="font-family:var(--font-mono);font-weight:600;">Edge ${escapeHtml(a)} — ${escapeHtml(b)}</span>
          <button class="btn btn-danger" id="btn-del-selected">Delete</button>
        </div>
        <div style="margin-top:6px;font-size:11.5px;color:${isCross ? '#fda4af' : 'var(--text-muted)'};">
          ${isCross ? 'Participates in an edge crossing.' : 'No crossing on this edge.'}
        </div>
      `;
      document.getElementById('btn-del-selected').addEventListener('click', () => deleteEdge(edge.id));
      return;
    }

    selectionSection.style.display = 'none';
  }

  function renderMetricsTable(metrics) {
    if (state.nodes.length === 0) {
      metricsTbody.innerHTML = `<tr><td colspan="4" class="empty-state">No nodes yet</td></tr>`;
      return;
    }

    const rows = state.nodes.map((n) => {
      const vis = getNodeVisuals(n.id, metrics);
      return {
        id: n.id,
        label: n.label,
        degree: vis.deg,
        kcore: vis.kcore,
        betweenness: vis.bcVal,
        color: vis.color,
        maxBC: vis.maxBC,
      };
    });

    rows.sort((a, b) => {
      let cmp = 0;
      if (state.sortKey === 'label') cmp = a.label.localeCompare(b.label);
      else cmp = a[state.sortKey] - b[state.sortKey];
      return state.sortDir === 'asc' ? cmp : -cmp;
    });

    metricsTbody.innerHTML = rows
      .map((r) => {
        const pct = r.maxBC > 0 ? Math.round((r.betweenness / r.maxBC) * 100) : 0;
        const selected = r.id === state.selectedNodeId ? 'selected' : '';
        return `
          <tr class="${selected}" data-node-id="${r.id}">
            <td><span class="swatch" style="background:${r.color};"></span>${escapeHtml(r.label)}</td>
            <td class="num">${r.degree}</td>
            <td class="num">${r.kcore}</td>
            <td class="num">
              ${fmtBC(r.betweenness)}
              <div class="mini-bar-track">
                <div class="mini-bar-fill" style="width:${pct}%;background:${r.color};"></div>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    metricsTbody.querySelectorAll('tr[data-node-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        state.selectedNodeId = tr.dataset.nodeId;
        state.selectedEdgeId = null;
        render();
      });
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function render() {
    const metrics = getMetrics();
    const nodeById = new Map(state.nodes.map((n) => [n.id, n]));

    // Edges
    edgesLayer.innerHTML = '';
    for (const e of state.edges) {
      const a = nodeById.get(e.source);
      const b = nodeById.get(e.target);
      if (!a || !b) continue;

      const isCross = state.highlightCrossings && metrics.crossingData.crossingEdgeIds.has(e.id);
      const isSelected = e.id === state.selectedEdgeId;
      const cls = ['edge-line'];
      if (isCross) cls.push('crossing');
      if (isSelected) cls.push('selected');

      const g = createSvgEl('g');
      g.appendChild(
        createSvgEl('line', {
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          class: cls.join(' '),
        })
      );
      const hit = createSvgEl('line', {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        class: 'edge-hit',
      });
      hit.addEventListener('click', (evt) => {
        evt.stopPropagation();
        if (state.mode === 'delete') {
          deleteEdge(e.id);
        } else {
          state.selectedEdgeId = e.id;
          state.selectedNodeId = null;
          render();
        }
      });
      g.appendChild(hit);
      edgesLayer.appendChild(g);
    }

    // Crossing dots
    crossingsLayer.innerHTML = '';
    if (state.highlightCrossings) {
      for (const c of metrics.crossingData.crossings) {
        crossingsLayer.appendChild(
          createSvgEl('circle', {
            cx: c.x,
            cy: c.y,
            r: 4.6,
            class: 'crossing-marker',
          })
        );
      }
    }

    // Nodes
    nodesLayer.innerHTML = '';
    for (const n of state.nodes) {
      const vis = getNodeVisuals(n.id, metrics);
      const g = createSvgEl('g', {
        class: 'node-group',
        transform: `translate(${n.x}, ${n.y})`,
      });
      g.dataset.id = n.id;
      if (n.id === state.selectedNodeId) g.classList.add('selected');
      if (n.id === state.connectSourceId) g.classList.add('connect-source');

      g.appendChild(
        createSvgEl('circle', {
          r: vis.radius,
          fill: vis.color,
          class: 'node-circle',
        })
      );

      const labelEl = createSvgEl('text', { class: 'node-label' });
      labelEl.textContent = n.label;
      g.appendChild(labelEl);

      if (state.showMetricsOnNodes) {
        const tagText = `d:${vis.deg} · k:${vis.kcore} · bc:${fmtBC(vis.bcVal)}`;
        const w = Math.max(88, tagText.length * 5.8 + 10);
        const yOff = vis.radius + 11;
        g.appendChild(
          createSvgEl('rect', {
            x: -w / 2,
            y: yOff - 7.5,
            width: w,
            height: 15,
            rx: 4,
            class: 'node-metric-bg',
          })
        );
        const tagEl = createSvgEl('text', {
          x: 0,
          y: yOff + 3,
          class: 'node-metric-tag',
        });
        tagEl.textContent = tagText;
        g.appendChild(tagEl);
      }

      // Pointer handlers
      g.addEventListener('pointerdown', (evt) => {
        evt.stopPropagation();
        if (state.mode === 'delete') {
          deleteNode(n.id);
          return;
        }
        if (state.mode === 'connect') {
          if (!state.connectSourceId) {
            state.connectSourceId = n.id;
            state.pointerPos = { x: n.x, y: n.y };
            renderNodesOnlyHighlight();
            renderPreview();
          } else if (state.connectSourceId === n.id) {
            state.connectSourceId = null;
            renderNodesOnlyHighlight();
            renderPreview();
          } else {
            addEdge(state.connectSourceId, n.id);
            state.connectSourceId = null;
            renderPreview();
          }
          return;
        }

        // Select / drag mode
        stopAnimation();
        state.selectedNodeId = n.id;
        state.selectedEdgeId = null;
        state.draggingNodeId = n.id;
        state.dragMoved = false;
        const p = svgPoint(evt);
        state.dragOffset = { x: n.x - p.x, y: n.y - p.y };
        svg.setPointerCapture(evt.pointerId);
        render();
      });

      nodesLayer.appendChild(g);
    }

    renderPreview();

    // Status pills
    statNodes.textContent = `Nodes: ${state.nodes.length}`;
    statEdges.textContent = `Edges: ${state.edges.length}`;
    statComponents.textContent = `Components: ${metrics.components.length}`;
    statMaxCore.textContent = `Max Core: ${metrics.maxCore}`;
    const cc = metrics.crossingData.count;
    statCrossings.textContent = cc === 0 ? 'Crossings: 0 (planar)' : `Crossings: ${cc}`;
    statCrossings.className = `pill ${cc === 0 ? 'ok' : 'err'}`;

    renderLegend(metrics);
    renderPlanarityBox(metrics);
    renderSelectionCard(metrics);
    renderMetricsTable(metrics);
  }

  /* ------------------------------------------------------------------ */
  /* Event listeners                                                    */
  /* ------------------------------------------------------------------ */

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  svg.addEventListener('pointermove', (evt) => {
    const p = svgPoint(evt);
    state.pointerPos = p;

    if (state.draggingNodeId) {
      const node = state.nodes.find((n) => n.id === state.draggingNodeId);
      if (node) {
        if (!state.dragMoved) {
          pushUndo();
          state.dragMoved = true;
        }
        node.x = Math.max(28, Math.min(VIEW_W - 28, p.x + state.dragOffset.x));
        node.y = Math.max(28, Math.min(VIEW_H - 28, p.y + state.dragOffset.y));
        render();
      }
      return;
    }

    if (state.mode === 'connect' && state.connectSourceId) {
      renderPreview();
    }
  });

  svg.addEventListener('pointerup', (evt) => {
    if (state.draggingNodeId) {
      try {
        svg.releasePointerCapture(evt.pointerId);
      } catch (_) {}
      state.draggingNodeId = null;
      state.dragMoved = false;
    }
  });

  svg.addEventListener('click', (evt) => {
    if (evt.target !== svg) return;
    const p = svgPoint(evt);
    if (state.mode === 'add-node') {
      addNode(p.x, p.y);
      return;
    }
    if (state.mode === 'connect' && state.connectSourceId) {
      state.connectSourceId = null;
      renderNodesOnlyHighlight();
      renderPreview();
      return;
    }
    if (state.selectedNodeId || state.selectedEdgeId) {
      state.selectedNodeId = null;
      state.selectedEdgeId = null;
      render();
    }
  });

  svg.addEventListener('dblclick', (evt) => {
    if (evt.target !== svg) return;
    if (state.mode === 'select') {
      const p = svgPoint(evt);
      addNode(p.x, p.y);
    }
  });

  btnUndo.addEventListener('click', undo);

  btnClear.addEventListener('click', () => {
    if (!state.nodes.length) return;
    stopAnimation();
    pushUndo();
    state.nodes = [];
    state.edges = [];
    state.selectedNodeId = null;
    state.selectedEdgeId = null;
    state.connectSourceId = null;
    state.planarityInfo = null;
    render();
  });

  btnForce.addEventListener('click', () => {
    if (state.nodes.length < 2) return;
    pushUndo();
    const pos = GA.forceDirectedLayout(state.nodes, state.edges, {
      width: VIEW_W,
      height: VIEW_H,
      iterations: 260,
    });
    animateTo(pos, 420);
  });

  btnPlanar.addEventListener('click', () => {
    if (state.nodes.length === 0) return;
    pushUndo();
    const result = GA.makePlanar(state.nodes, state.edges, VIEW_W, VIEW_H);
    state.planarityInfo = {
      isPlanar: result.isPlanar,
      crossings: result.crossings,
      method: result.method,
    };
    animateTo(result.positions, 520);
  });

  presetSelect.addEventListener('change', () => {
    if (!presetSelect.value) return;
    loadPreset(presetSelect.value);
    presetSelect.value = '';
  });

  colorModeSel.addEventListener('change', () => {
    state.colorMode = colorModeSel.value;
    render();
  });

  sizeModeSel.addEventListener('change', () => {
    state.sizeMode = sizeModeSel.value;
    render();
  });

  chkShowMetrics.addEventListener('change', () => {
    state.showMetricsOnNodes = chkShowMetrics.checked;
    render();
  });

  chkHighlightCrossings.addEventListener('change', () => {
    state.highlightCrossings = chkHighlightCrossings.checked;
    render();
  });

  chkNormalizeBC.addEventListener('change', () => {
    state.normalizeBetweenness = chkNormalizeBC.checked;
    render();
  });

  document.querySelectorAll('.metrics-table th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        state.sortDir = key === 'label' ? 'asc' : 'desc';
      }
      render();
    });
  });

  window.addEventListener('keydown', (evt) => {
    if (evt.target && (evt.target.tagName === 'INPUT' || evt.target.tagName === 'SELECT')) {
      return;
    }
    if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'z') {
      evt.preventDefault();
      undo();
      return;
    }
    if (evt.key === '1') setMode('select');
    else if (evt.key === '2') setMode('add-node');
    else if (evt.key === '3') setMode('connect');
    else if (evt.key === '4') setMode('delete');
    else if (evt.key === 'Escape') {
      state.connectSourceId = null;
      state.selectedNodeId = null;
      state.selectedEdgeId = null;
      setMode('select');
      render();
    } else if (evt.key === 'Delete' || evt.key === 'Backspace') {
      if (state.selectedNodeId) deleteNode(state.selectedNodeId);
      else if (state.selectedEdgeId) deleteEdge(state.selectedEdgeId);
    }
  });

  // Boot with a tangled K4 so the user immediately sees crossings + Make Planar in action!
  loadPreset('k4');
  state.undoStack = [];
  btnUndo.disabled = true;
})();
