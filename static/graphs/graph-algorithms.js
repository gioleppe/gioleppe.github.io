/**
 * Pure graph algorithms for the interactive graph sandbox.
 * Works both in the browser (attaches window.GraphAlgorithms) and in Node.js (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.GraphAlgorithms = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPS = 1e-9;

  /* ------------------------------------------------------------------ */
  /* Basic adjacency & component helpers                                */
  /* ------------------------------------------------------------------ */

  function buildAdjacency(nodes, edges) {
    const adj = new Map();
    for (const n of nodes) adj.set(n.id, []);
    for (const e of edges) {
      if (e.source === e.target) continue;
      if (!adj.has(e.source) || !adj.has(e.target)) continue;
      adj.get(e.source).push(e.target);
      adj.get(e.target).push(e.source);
    }
    return adj;
  }

  function computeDegrees(nodes, edges) {
    const degrees = new Map();
    for (const n of nodes) degrees.set(n.id, 0);
    for (const e of edges) {
      if (e.source === e.target) continue;
      if (degrees.has(e.source)) degrees.set(e.source, degrees.get(e.source) + 1);
      if (degrees.has(e.target)) degrees.set(e.target, degrees.get(e.target) + 1);
    }
    return degrees;
  }

  /**
   * Computes the k-core number (coreness) of every vertex via iterative peeling.
   * Returns { coreness: Map<id, number>, maxCore: number }.
   */
  function computeKCores(nodes, edges) {
    const adj = buildAdjacency(nodes, edges);
    const deg = new Map();
    const coreness = new Map();
    const removed = new Set();

    for (const n of nodes) {
      deg.set(n.id, (adj.get(n.id) || []).length);
    }

    let maxCore = 0;
    const total = nodes.length;
    for (let step = 0; step < total; step++) {
      let minNode = null;
      let minDeg = Infinity;
      for (const n of nodes) {
        if (removed.has(n.id)) continue;
        const d = deg.get(n.id);
        if (d < minDeg) {
          minDeg = d;
          minNode = n.id;
        }
      }
      if (minNode === null) break;
      if (minDeg > maxCore) maxCore = minDeg;
      coreness.set(minNode, maxCore);
      removed.add(minNode);

      for (const nbr of (adj.get(minNode) || [])) {
        if (!removed.has(nbr)) {
          deg.set(nbr, deg.get(nbr) - 1);
        }
      }
    }

    return { coreness, maxCore };
  }

  function getConnectedComponents(nodeIds, adj) {
    const visited = new Set();
    const comps = [];
    for (const id of nodeIds) {
      if (visited.has(id)) continue;
      const comp = [];
      const queue = [id];
      visited.add(id);
      while (queue.length) {
        const u = queue.shift();
        comp.push(u);
        for (const v of (adj.get(u) || [])) {
          if (!visited.has(v)) {
            visited.add(v);
            queue.push(v);
          }
        }
      }
      comps.push(comp);
    }
    return comps;
  }

  /* ------------------------------------------------------------------ */
  /* Brandes' algorithm for unweighted undirected betweenness           */
  /* ------------------------------------------------------------------ */

  function computeBetweenness(nodes, edges) {
    const adj = buildAdjacency(nodes, edges);
    const ids = nodes.map((n) => n.id);
    const cb = new Map();
    for (const id of ids) cb.set(id, 0);

    for (const s of ids) {
      const stack = [];
      const pred = new Map();
      const sigma = new Map();
      const dist = new Map();
      for (const id of ids) {
        pred.set(id, []);
        sigma.set(id, 0);
        dist.set(id, -1);
      }
      sigma.set(s, 1);
      dist.set(s, 0);

      const queue = [s];
      let head = 0;
      while (head < queue.length) {
        const v = queue[head++];
        stack.push(v);
        const dv = dist.get(v);
        const sv = sigma.get(v);
        for (const w of adj.get(v)) {
          if (dist.get(w) < 0) {
            queue.push(w);
            dist.set(w, dv + 1);
          }
          if (dist.get(w) === dv + 1) {
            sigma.set(w, sigma.get(w) + sv);
            pred.get(w).push(v);
          }
        }
      }

      const delta = new Map();
      for (const id of ids) delta.set(id, 0);

      while (stack.length > 0) {
        const w = stack.pop();
        const dw = delta.get(w);
        const sw = sigma.get(w);
        for (const v of pred.get(w)) {
          delta.set(v, delta.get(v) + (sigma.get(v) / sw) * (1 + dw));
        }
        if (w !== s) {
          cb.set(w, cb.get(w) + dw);
        }
      }
    }

    // Undirected graph: divide by 2
    const n = ids.length;
    const normFactor = n > 2 ? 2 / ((n - 1) * (n - 2)) : 0;
    const raw = new Map();
    const normalized = new Map();
    for (const id of ids) {
      const val = cb.get(id) / 2;
      raw.set(id, val);
      normalized.set(id, val * normFactor);
    }
    return { raw, normalized };
  }

  /* ------------------------------------------------------------------ */
  /* Edge crossing detection                                            */
  /* ------------------------------------------------------------------ */

  function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
    const rX = bx - ax;
    const rY = by - ay;
    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    const qpx = cx - ax;
    const qpy = cy - ay;

    if (Math.abs(denom) < EPS) {
      // Parallel or collinear: check overlap on interior
      const cross = qpx * rY - qpy * rX;
      if (Math.abs(cross) > 1e-6) return null;
      const rLenSq = rX * rX + rY * rY;
      if (rLenSq < EPS) return null;
      const t0 = ((cx - ax) * rX + (cy - ay) * rY) / rLenSq;
      const t1 = ((dx - ax) * rX + (dy - ay) * rY) / rLenSq;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(1, Math.max(t0, t1));
      if (hi - lo > 1e-4) {
        const tm = (lo + hi) / 2;
        return { x: ax + tm * rX, y: ay + tm * rY, collinear: true };
      }
      return null;
    }

    const t = (qpx * sY - qpy * sX) / denom;
    const u = (qpx * rY - qpy * rX) / denom;

    if (t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5) {
      return { x: ax + t * rX, y: ay + t * rY, collinear: false };
    }
    return null;
  }

  function findCrossings(nodes, edges, posMap) {
    const nodePos = posMap || new Map(nodes.map((n) => [n.id, n]));
    const crossings = [];
    const crossingEdgeIds = new Set();

    for (let i = 0; i < edges.length; i++) {
      const e1 = edges[i];
      const a = nodePos.get(e1.source);
      const b = nodePos.get(e1.target);
      if (!a || !b) continue;

      for (let j = i + 1; j < edges.length; j++) {
        const e2 = edges[j];
        if (
          e1.source === e2.source ||
          e1.source === e2.target ||
          e1.target === e2.source ||
          e1.target === e2.target
        ) {
          continue;
        }
        const c = nodePos.get(e2.source);
        const d = nodePos.get(e2.target);
        if (!c || !d) continue;

        const hit = segmentIntersection(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
        if (hit) {
          crossings.push({
            e1: e1.id,
            e2: e2.id,
            x: hit.x,
            y: hit.y,
            collinear: hit.collinear,
          });
          crossingEdgeIds.add(e1.id);
          crossingEdgeIds.add(e2.id);
        }
      }
    }

    return { count: crossings.length, crossings, crossingEdgeIds };
  }

  function countCrossingsFast(edgesIdx, xs, ys) {
    let count = 0;
    const m = edgesIdx.length;
    for (let i = 0; i < m; i++) {
      const a = edgesIdx[i][0];
      const b = edgesIdx[i][1];
      const ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b];
      const minX1 = ax < bx ? ax : bx;
      const maxX1 = ax > bx ? ax : bx;
      const minY1 = ay < by ? ay : by;
      const maxY1 = ay > by ? ay : by;

      for (let j = i + 1; j < m; j++) {
        const c = edgesIdx[j][0];
        const d = edgesIdx[j][1];
        if (a === c || a === d || b === c || b === d) continue;

        const cx = xs[c], cy = ys[c], dx = xs[d], dy = ys[d];
        if (maxX1 < (cx < dx ? cx : dx) || minX1 > (cx > dx ? cx : dx)) continue;
        if (maxY1 < (cy < dy ? cy : dy) || minY1 > (cy > dy ? cy : dy)) continue;

        const rX = bx - ax, rY = by - ay;
        const sX = dx - cx, sY = dy - cy;
        const denom = rX * sY - rY * sX;
        const qpx = cx - ax, qpy = cy - ay;
        if (Math.abs(denom) < EPS) {
          const cross = qpx * rY - qpy * rX;
          if (Math.abs(cross) > 1e-6) continue;
          const rLenSq = rX * rX + rY * rY;
          if (rLenSq < EPS) continue;
          const t0 = (qpx * rX + qpy * rY) / rLenSq;
          const t1 = ((dx - ax) * rX + (dy - ay) * rY) / rLenSq;
          const lo = Math.max(0, Math.min(t0, t1));
          const hi = Math.min(1, Math.max(t0, t1));
          if (hi - lo > 1e-4) count++;
          continue;
        }
        const t = (qpx * sY - qpy * sX) / denom;
        if (t <= 1e-5 || t >= 1 - 1e-5) continue;
        const u = (qpx * rY - qpy * rX) / denom;
        if (u > 1e-5 && u < 1 - 1e-5) count++;
      }
    }
    return count;
  }

  /* ------------------------------------------------------------------ */
  /* Biconnected components (Tarjan)                                    */
  /* ------------------------------------------------------------------ */

  function findBiconnectedComponents(compIds, adj) {
    let timer = 0;
    const disc = new Map();
    const low = new Map();
    const parent = new Map();
    const edgeStack = [];
    const bccs = [];

    function dfs(u) {
      disc.set(u, timer);
      low.set(u, timer);
      timer++;

      for (const v of (adj.get(u) || [])) {
        if (!disc.has(v)) {
          parent.set(v, u);
          edgeStack.push([u, v]);
          dfs(v);
          low.set(u, Math.min(low.get(u), low.get(v)));
          if (low.get(v) >= disc.get(u)) {
            const compEdges = [];
            while (edgeStack.length) {
              const e = edgeStack.pop();
              compEdges.push(e);
              if (e[0] === u && e[1] === v) break;
            }
            bccs.push(compEdges);
          }
        } else if (v !== parent.get(u) && disc.get(v) < disc.get(u)) {
          edgeStack.push([u, v]);
          low.set(u, Math.min(low.get(u), disc.get(v)));
        }
      }
    }

    for (const id of compIds) {
      if (!disc.has(id)) dfs(id);
    }
    return bccs;
  }

  /* ------------------------------------------------------------------ */
  /* DMP Planarity Test & Combinatorial Face Embedding                  */
  /* ------------------------------------------------------------------ */

  function edgeKey(u, v) {
    return u < v ? `${u}\0${v}` : `${v}\0${u}`;
  }

  /**
   * Finds a simple cycle in a biconnected graph using BFS/DFS.
   */
  function findInitialCycle(vertices, adj) {
    const start = vertices[0];
    const parent = new Map([[start, null]]);
    const depth = new Map([[start, 0]]);
    const stack = [[start, -1]];

    while (stack.length) {
      const [u, idx] = stack[stack.length - 1];
      const nbrs = adj.get(u);
      if (idx + 1 >= nbrs.length) {
        stack.pop();
        continue;
      }
      stack[stack.length - 1][1] = idx + 1;
      const v = nbrs[idx + 1];
      if (!depth.has(v)) {
        parent.set(v, u);
        depth.set(v, depth.get(u) + 1);
        stack.push([v, -1]);
      } else if (v !== parent.get(u) && depth.get(v) < depth.get(u)) {
        const cycle = [];
        let cur = u;
        while (cur !== v) {
          cycle.push(cur);
          cur = parent.get(cur);
        }
        cycle.push(v);
        return cycle;
      }
    }
    return null;
  }

  /**
   * Runs Demoucron-Malgrange-Pertuiset (DMP) planarity test on a simple
   * biconnected graph. Returns { planar: true, faces } or { planar: false }.
   * Each face is an ordered array of vertex IDs.
   */
  function dmpPlanarity(vertices, edgeList) {
    const n = vertices.length;
    const m = edgeList.length;

    if (n <= 2) {
      return { planar: true, faces: [vertices.slice()] };
    }
    if (m > 3 * n - 6) {
      return { planar: false };
    }

    const adj = new Map();
    for (const v of vertices) adj.set(v, []);
    for (const [u, v] of edgeList) {
      adj.get(u).push(v);
      adj.get(v).push(u);
    }

    const cycle = findInitialCycle(vertices, adj);
    if (!cycle || cycle.length < 3) {
      return { planar: true, faces: [vertices.slice()] };
    }

    const embeddedVerts = new Set(cycle);
    const embeddedEdges = new Set();
    for (let i = 0; i < cycle.length; i++) {
      embeddedEdges.add(edgeKey(cycle[i], cycle[(i + 1) % cycle.length]));
    }

    // Two initial faces: inside and outside of the cycle
    let faces = [cycle.slice(), cycle.slice().reverse()];
    let remainingEdges = edgeList.filter(([u, v]) => !embeddedEdges.has(edgeKey(u, v)));

    while (remainingEdges.length > 0) {
      // Build fragments (bridges)
      const fragments = [];
      const remAdj = new Map();
      const chordSet = new Set();

      for (const [u, v] of remainingEdges) {
        const uIn = embeddedVerts.has(u);
        const vIn = embeddedVerts.has(v);
        if (uIn && vIn) {
          // Single-edge chord fragment
          const k = edgeKey(u, v);
          if (!chordSet.has(k)) {
            chordSet.add(k);
            fragments.push({
              isChord: true,
              edges: [[u, v]],
              contacts: new Set([u, v]),
              internalVerts: new Set(),
            });
          }
        } else {
          if (!remAdj.has(u)) remAdj.set(u, []);
          if (!remAdj.has(v)) remAdj.set(v, []);
          remAdj.get(u).push(v);
          remAdj.get(v).push(u);
        }
      }

      // Connected components of unembedded vertices define non-chord fragments
      const visitedInternal = new Set();
      for (const v of vertices) {
        if (embeddedVerts.has(v) || visitedInternal.has(v) || !remAdj.has(v)) continue;
        const internalVerts = new Set();
        const contacts = new Set();
        const fEdges = [];
        const fEdgeKeys = new Set();
        const queue = [v];
        visitedInternal.add(v);
        internalVerts.add(v);

        while (queue.length) {
          const u = queue.shift();
          for (const w of (remAdj.get(u) || [])) {
            const k = edgeKey(u, w);
            if (!fEdgeKeys.has(k)) {
              fEdgeKeys.add(k);
              fEdges.push([u, w]);
            }
            if (embeddedVerts.has(w)) {
              contacts.add(w);
            } else if (!visitedInternal.has(w)) {
              visitedInternal.add(w);
              internalVerts.add(w);
              queue.push(w);
            }
          }
        }

        fragments.push({
          isChord: false,
          edges: fEdges,
          contacts,
          internalVerts,
        });
      }

      // Determine admissible faces for each fragment
      let chosenFrag = null;
      let chosenFaceIdx = -1;
      let minFaces = Infinity;

      const faceSets = faces.map((f) => new Set(f));

      for (const frag of fragments) {
        const admissible = [];
        for (let fi = 0; fi < faceSets.length; fi++) {
          const fs = faceSets[fi];
          let ok = true;
          for (const c of frag.contacts) {
            if (!fs.has(c)) {
              ok = false;
              break;
            }
          }
          if (ok) admissible.push(fi);
        }
        if (admissible.length === 0) {
          return { planar: false };
        }
        if (admissible.length < minFaces) {
          minFaces = admissible.length;
          chosenFrag = frag;
          chosenFaceIdx = admissible[0];
        }
      }

      // Find a path in chosenFrag between two distinct contact vertices
      const contactsArr = Array.from(chosenFrag.contacts);
      let path;
      if (chosenFrag.isChord) {
        path = [chosenFrag.edges[0][0], chosenFrag.edges[0][1]];
      } else {
        const fAdj = new Map();
        for (const [u, v] of chosenFrag.edges) {
          if (!fAdj.has(u)) fAdj.set(u, []);
          if (!fAdj.has(v)) fAdj.set(v, []);
          fAdj.get(u).push(v);
          fAdj.get(v).push(u);
        }
        const src = contactsArr[0];
        const parent = new Map([[src, null]]);
        const queue = [src];
        let target = null;
        while (queue.length && target === null) {
          const u = queue.shift();
          for (const w of (fAdj.get(u) || [])) {
            if (!parent.has(w)) {
              parent.set(w, u);
              if (chosenFrag.contacts.has(w) && w !== src) {
                target = w;
                break;
              }
              if (chosenFrag.internalVerts.has(w)) {
                queue.push(w);
              }
            }
          }
        }
        if (target === null) return { planar: false };
        path = [];
        let cur = target;
        while (cur !== null) {
          path.push(cur);
          cur = parent.get(cur);
        }
        path.reverse();
      }

      // Embed the path by splitting chosenFaceIdx into two faces
      const face = faces[chosenFaceIdx];
      const u = path[0];
      const v = path[path.length - 1];
      const iu = face.indexOf(u);
      const iv = face.indexOf(v);

      const seg1 = [];
      for (let i = iu; ; i = (i + 1) % face.length) {
        seg1.push(face[i]);
        if (i === iv) break;
      }
      const seg2 = [];
      for (let i = iv; ; i = (i + 1) % face.length) {
        seg2.push(face[i]);
        if (i === iu) break;
      }

      const interior = path.slice(1, path.length - 1);
      const interiorRev = interior.slice().reverse();

      // New face 1: seg1 (u -> ... -> v) + interiorRev (v -> ... -> u)
      const face1 = seg1.concat(interiorRev);
      // New face 2: seg2 (v -> ... -> u) + interior (u -> ... -> v)
      const face2 = seg2.concat(interior);

      faces.splice(chosenFaceIdx, 1, face1, face2);

      for (const pv of path) embeddedVerts.add(pv);
      for (let i = 0; i < path.length - 1; i++) {
        embeddedEdges.add(edgeKey(path[i], path[i + 1]));
      }
      remainingEdges = remainingEdges.filter(([a, b]) => !embeddedEdges.has(edgeKey(a, b)));
    }

    return { planar: true, faces };
  }

  /* ------------------------------------------------------------------ */
  /* Straight-line planar embedding (Tutte barycentric + triangulation) */
  /* ------------------------------------------------------------------ */

  /**
   * Augments a simple planar graph (given faces) into a planar graph where
   * every interior face is triangulated (no chords duplicating existing edges),
   * and returns the augmented adjacency map for Tutte embedding.
   */
  function augmentFacesForTutte(vertices, edgeList, faces, outerFaceIdx) {
    const existing = new Set(edgeList.map(([u, v]) => edgeKey(u, v)));
    const adj = new Map();
    for (const v of vertices) adj.set(v, new Set());
    for (const [u, v] of edgeList) {
      adj.get(u).add(v);
      adj.get(v).add(u);
    }

    // Triangulate every non-outer face carefully without creating duplicate edges
    // or breaking planarity (use ear-clipping style fan with fallback vertex insertion).
    const augVerts = vertices.slice();
    let dummyIdx = 0;

    for (let fi = 0; fi < faces.length; fi++) {
      if (fi === outerFaceIdx) continue;
      const f = faces[fi];
      if (f.length <= 3) continue;

      // Try simple fan from a vertex that has no conflicts
      let fanned = false;
      for (let start = 0; start < f.length; start++) {
        const pivot = f[start];
        let canFan = true;
        for (let k = 2; k < f.length - 1; k++) {
          const target = f[(start + k) % f.length];
          if (existing.has(edgeKey(pivot, target)) || pivot === target) {
            canFan = false;
            break;
          }
        }
        if (canFan) {
          for (let k = 2; k < f.length - 1; k++) {
            const target = f[(start + k) % f.length];
            existing.add(edgeKey(pivot, target));
            adj.get(pivot).add(target);
            adj.get(target).add(pivot);
          }
          fanned = true;
          break;
        }
      }

      if (!fanned) {
        // Stellate the face with a dummy vertex (always preserves planarity & strict convexity!)
        const dummy = `__dummy_${dummyIdx++}`;
        augVerts.push(dummy);
        adj.set(dummy, new Set());
        for (const v of f) {
          adj.get(dummy).add(v);
          adj.get(v).add(dummy);
        }
      }
    }

    return { augVerts, adj };
  }

  /**
   * Solves linear system A * x = b via Gaussian elimination with partial pivoting.
   */
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.concat([b[i]]));

    for (let col = 0; col < n; col++) {
      let maxRow = col;
      let maxVal = Math.abs(M[col][col]);
      for (let row = col + 1; row < n; row++) {
        const val = Math.abs(M[row][col]);
        if (val > maxVal) {
          maxVal = val;
          maxRow = row;
        }
      }
      if (maxRow !== col) {
        const tmp = M[col];
        M[col] = M[maxRow];
        M[maxRow] = tmp;
      }
      const pivot = M[col][col];
      if (Math.abs(pivot) < 1e-12) continue;

      for (let row = col + 1; row < n; row++) {
        const factor = M[row][col] / pivot;
        if (factor === 0) continue;
        for (let j = col; j <= n; j++) {
          M[row][j] -= factor * M[col][j];
        }
      }
    }

    const x = new Array(n).fill(0);
    for (let row = n - 1; row >= 0; row--) {
      let sum = M[row][n];
      for (let j = row + 1; j < n; j++) {
        sum -= M[row][j] * x[j];
      }
      x[row] = Math.abs(M[row][row]) > 1e-12 ? sum / M[row][row] : 0;
    }
    return x;
  }

  /**
   * Computes a strictly crossing-free Tutte straight-line drawing for a planar
   * biconnected component given its DMP faces.
   */
  function tutteEmbedding(vertices, edgeList, faces) {
    const coords = new Map();
    if (vertices.length === 0) return coords;
    if (vertices.length === 1) {
      coords.set(vertices[0], { x: 0, y: 0 });
      return coords;
    }
    if (vertices.length === 2) {
      coords.set(vertices[0], { x: -1, y: 0 });
      coords.set(vertices[1], { x: 1, y: 0 });
      return coords;
    }

    // Choose the largest face as the outer face for a well-balanced drawing
    let outerIdx = 0;
    for (let i = 1; i < faces.length; i++) {
      if (faces[i].length > faces[outerIdx].length) outerIdx = i;
    }
    const outerFace = faces[outerIdx];
    const outerSet = new Set(outerFace);

    // Pin outer face vertices on a regular polygon
    const k = outerFace.length;
    for (let i = 0; i < k; i++) {
      const angle = (2 * Math.PI * i) / k - Math.PI / 2;
      coords.set(outerFace[i], { x: Math.cos(angle), y: Math.sin(angle) });
    }

    const { augVerts, adj } = augmentFacesForTutte(vertices, edgeList, faces, outerIdx);
    const interior = augVerts.filter((v) => !outerSet.has(v));

    if (interior.length > 0) {
      const m = interior.length;
      const idxMap = new Map(interior.map((v, i) => [v, i]));
      const A = Array.from({ length: m }, () => new Array(m).fill(0));
      const bx = new Array(m).fill(0);
      const by = new Array(m).fill(0);

      for (let i = 0; i < m; i++) {
        const u = interior[i];
        const nbrs = Array.from(adj.get(u));
        const deg = nbrs.length || 1;
        A[i][i] = deg;
        for (const v of nbrs) {
          if (outerSet.has(v)) {
            const p = coords.get(v);
            bx[i] += p.x;
            by[i] += p.y;
          } else {
            A[i][idxMap.get(v)] = -1;
          }
        }
      }

      const xs = solveLinearSystem(A, bx);
      const ys = solveLinearSystem(A, by);
      for (let i = 0; i < m; i++) {
        const v = interior[i];
        if (vertices.includes(v)) {
          coords.set(v, { x: xs[i], y: ys[i] });
        }
      }
    }

    return coords;
  }

  /**
   * Computes a planar straight-line embedding for a connected component that may
   * contain bridges or cut vertices (by checking each biconnected component with DMP).
   * To embed all BCCs simultaneously without overlap, we first augment the component
   * to be biconnected? Even simpler and exact: add temporary edges connecting cut-vertex
   * neighbors in planar order, or lay out each BCC via Tutte and attach children into
   * the outer space with radial clearance.
   */
  function layoutPlanarComponent(compIds, adj) {
    const compSet = new Set(compIds);
    const edges = [];
    const seen = new Set();
    for (const u of compIds) {
      for (const v of (adj.get(u) || [])) {
        if (!compSet.has(v)) continue;
        const k = edgeKey(u, v);
        if (!seen.has(k)) {
          seen.add(k);
          edges.push([u, v]);
        }
      }
    }

    if (compIds.length <= 2) {
      const c = new Map();
      if (compIds.length === 1) c.set(compIds[0], { x: 0, y: 0 });
      else {
        c.set(compIds[0], { x: -1, y: 0 });
        c.set(compIds[1], { x: 1, y: 0 });
      }
      return { planar: true, coords: c };
    }

    // Check every biconnected component with DMP
    const bccs = findBiconnectedComponents(compIds, adj);
    const bccResults = [];
    for (const bccEdges of bccs) {
      const vSet = new Set();
      for (const [u, v] of bccEdges) {
        vSet.add(u);
        vSet.add(v);
      }
      const bccVerts = Array.from(vSet);
      const res = dmpPlanarity(bccVerts, bccEdges);
      if (!res.planar) {
        return { planar: false, coords: null };
      }
      bccResults.push({ verts: bccVerts, edges: bccEdges, faces: res.faces });
    }

    // Fast path: already biconnected!
    if (bccResults.length === 1) {
      const b = bccResults[0];
      const coords = tutteEmbedding(b.verts, b.edges, b.faces);
      return { planar: true, coords };
    }

    // Multiple BCCs (tree of blocks & cut vertices):
    // Embed each BCC via Tutte, then assemble in BFS order from the largest block.
    // Place child blocks radially outside their attachment vertex so they don't overlap.
    bccResults.sort((a, b) => b.verts.length - a.verts.length);
    const blockCoords = bccResults.map((b) => tutteEmbedding(b.verts, b.edges, b.faces));

    // Build block membership map
    const vertBlocks = new Map();
    for (const id of compIds) vertBlocks.set(id, []);
    bccResults.forEach((b, bi) => {
      for (const v of b.verts) vertBlocks.get(v).push(bi);
    });

    const placed = new Set();
    const globalCoords = new Map();
    const placedBlocks = new Set([0]);
    for (const [v, p] of blockCoords[0].entries()) {
      globalCoords.set(v, { x: p.x * 1.4, y: p.y * 1.4 });
      placed.add(v);
    }

    // Queue of cut vertices ready to expand their unplaced child blocks
    const cutQueue = compIds.filter((v) => vertBlocks.get(v).includes(0) && vertBlocks.get(v).length > 1);
    const usedDirCount = new Map();

    while (cutQueue.length) {
      const cutV = cutQueue.shift();
      const anchor = globalCoords.get(cutV);
      const unplacedChildren = vertBlocks.get(cutV).filter((bi) => !placedBlocks.has(bi));
      if (!unplacedChildren.length) continue;

      // Compute outward direction away from centroid of currently placed vertices
      let cx = 0, cy = 0;
      for (const p of globalCoords.values()) { cx += p.x; cy += p.y; }
      cx /= globalCoords.size;
      cy /= globalCoords.size;
      let baseAngle = Math.atan2(anchor.y - cy, anchor.x - cx);
      if (Math.hypot(anchor.x - cx, anchor.y - cy) < 0.05) {
        baseAngle = (usedDirCount.get(cutV) || 0) * 1.1;
      }

      const spread = Math.min(Math.PI * 0.9, unplacedChildren.length * 0.6);
      unplacedChildren.forEach((bi, idx) => {
        placedBlocks.add(bi);
        const bc = blockCoords[bi];
        const bVerts = bccResults[bi].verts;
        const localAnchor = bc.get(cutV) || { x: 0, y: 0 };

        // Compute block centroid relative to anchor
        let lcx = 0, lcy = 0;
        for (const v of bVerts) {
          const p = bc.get(v);
          lcx += p.x - localAnchor.x;
          lcy += p.y - localAnchor.y;
        }
        lcx /= bVerts.length;
        lcy /= bVerts.length;
        const localAngle = Math.atan2(lcy, lcx);

        const offsetAngle = unplacedChildren.length === 1
          ? baseAngle
          : baseAngle - spread / 2 + (spread * idx) / (unplacedChildren.length - 1);
        const rot = offsetAngle - localAngle;
        const cosR = Math.cos(rot), sinR = Math.sin(rot);
        const scale = bVerts.length <= 2 ? 0.85 : 0.75;

        for (const v of bVerts) {
          if (placed.has(v)) continue;
          const p = bc.get(v);
          const dx = (p.x - localAnchor.x) * scale;
          const dy = (p.y - localAnchor.y) * scale;
          globalCoords.set(v, {
            x: anchor.x + dx * cosR - dy * sinR,
            y: anchor.y + dx * sinR + dy * cosR,
          });
          placed.add(v);
          if (vertBlocks.get(v).length > 1) cutQueue.push(v);
        }
      });
    }

    return { planar: true, coords: globalCoords };
  }

  /* ------------------------------------------------------------------ */
  /* Force-directed layout (Fruchterman-Reingold)                       */
  /* ------------------------------------------------------------------ */

  function forceDirectedLayout(nodes, edges, options = {}) {
    const width = options.width || 900;
    const height = options.height || 620;
    const iterations = options.iterations || 240;
    const n = nodes.length;
    const pos = new Map();

    if (n === 0) return pos;
    if (n === 1) {
      pos.set(nodes[0].id, { x: width / 2, y: height / 2 });
      return pos;
    }

    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    const idToIdx = new Map();
    const cx = width / 2;
    const cy = height / 2;
    const initR = Math.min(width, height) * 0.32;

    nodes.forEach((node, i) => {
      idToIdx.set(node.id, i);
      if (options.useCurrent && Number.isFinite(node.x) && Number.isFinite(node.y)) {
        xs[i] = node.x;
        ys[i] = node.y;
      } else {
        const angle = (2 * Math.PI * i) / n + (options.seedOffset || 0);
        xs[i] = cx + Math.cos(angle) * initR + (Math.random() - 0.5) * 16;
        ys[i] = cy + Math.sin(angle) * initR + (Math.random() - 0.5) * 16;
      }
    });

    const edgesIdx = [];
    for (const e of edges) {
      if (e.source === e.target) continue;
      const a = idToIdx.get(e.source);
      const b = idToIdx.get(e.target);
      if (a !== undefined && b !== undefined) edgesIdx.push([a, b]);
    }

    const area = width * height * 0.6;
    const k = Math.sqrt(area / n);
    let temp = Math.min(width, height) * 0.14;
    const dispX = new Float64Array(n);
    const dispY = new Float64Array(n);

    for (let iter = 0; iter < iterations; iter++) {
      dispX.fill(0);
      dispY.fill(0);

      // Repulsive forces
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          let dx = xs[i] - xs[j];
          let dy = ys[i] - ys[j];
          let d = Math.hypot(dx, dy);
          if (d < 0.01) {
            dx = (Math.random() - 0.5) * 0.1;
            dy = (Math.random() - 0.5) * 0.1;
            d = 0.01;
          }
          const force = (k * k) / d;
          const fx = (dx / d) * force;
          const fy = (dy / d) * force;
          dispX[i] += fx;
          dispY[i] += fy;
          dispX[j] -= fx;
          dispY[j] -= fy;
        }
      }

      // Attractive forces
      for (let i = 0; i < edgesIdx.length; i++) {
        const [a, b] = edgesIdx[i];
        const dx = xs[a] - xs[b];
        const dy = ys[a] - ys[b];
        const d = Math.hypot(dx, dy) || 0.01;
        const force = (d * d) / k;
        const fx = (dx / d) * force;
        const fy = (dy / d) * force;
        dispX[a] -= fx;
        dispY[a] -= fy;
        dispX[b] += fx;
        dispY[b] += fy;
      }

      // Gentle gravity toward center
      for (let i = 0; i < n; i++) {
        dispX[i] -= (xs[i] - cx) * 0.08;
        dispY[i] -= (ys[i] - cy) * 0.08;
      }

      for (let i = 0; i < n; i++) {
        const d = Math.hypot(dispX[i], dispY[i]) || 1;
        const step = Math.min(d, temp);
        xs[i] += (dispX[i] / d) * step;
        ys[i] += (dispY[i] / d) * step;
      }

      temp *= 0.985;
    }

    const res = new Map();
    nodes.forEach((node, i) => {
      res.set(node.id, { x: xs[i], y: ys[i] });
    });
    return fitPositions(res, width, height, 68);
  }

  /* ------------------------------------------------------------------ */
  /* Normalize / pack positions to viewport                             */
  /* ------------------------------------------------------------------ */

  function fitPositions(posMap, width, height, padding = 68) {
    const entries = Array.from(posMap.entries());
    if (entries.length === 0) return posMap;
    if (entries.length === 1) {
      return new Map([[entries[0][0], { x: width / 2, y: height / 2 }]]);
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [, p] of entries) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const availW = Math.max(100, width - padding * 2);
    const availH = Math.max(100, height - padding * 2);
    const scale = Math.min(availW / spanX, availH / spanY);

    const out = new Map();
    const ox = (width - spanX * scale) / 2;
    const oy = (height - spanY * scale) / 2;
    for (const [id, p] of entries) {
      out.set(id, {
        x: ox + (p.x - minX) * scale,
        y: oy + (p.y - minY) * scale,
      });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Crossing-minimization optimizer (for non-planar / fallback)        */
  /* ------------------------------------------------------------------ */

  function computeMinNodeDist(xs, ys, n) {
    let minD = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
        if (d < minD) minD = d;
      }
    }
    return minD;
  }

  function optimizeCrossings(nodes, edges, width, height) {
    const n = nodes.length;
    const idToIdx = new Map(nodes.map((node, i) => [node.id, i]));
    const edgesIdx = [];
    for (const e of edges) {
      if (e.source === e.target) continue;
      const a = idToIdx.get(e.source);
      const b = idToIdx.get(e.target);
      if (a !== undefined && b !== undefined) edgesIdx.push([a, b]);
    }

    if (n <= 3 || edgesIdx.length <= 1) {
      const pos = forceDirectedLayout(nodes, edges, { width, height, iterations: 120 });
      return { positions: pos, crossings: 0 };
    }

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.36;

    // Candidate starting layouts:
    // 1. Current layout
    // 2. Circle layout (good for K5 -> 5 crossings? no, K5 on circle=5, one inside=1!)
    // 3. Concentric 1-inside + (n-1)-circle (optimal 1 crossing for K5!)
    // 4. Concentric 2-inside + (n-2)-circle
    // 5. Force-directed restarts
    const seeds = [];

    // Seed: current positions
    seeds.push({
      xs: Float64Array.from(nodes, (u) => u.x),
      ys: Float64Array.from(nodes, (u) => u.y),
    });

    // Seed: regular polygon
    {
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n - Math.PI / 2;
        xs[i] = cx + Math.cos(a) * radius;
        ys[i] = cy + Math.sin(a) * radius;
      }
      seeds.push({ xs, ys });
    }

    // Seed: 1 vertex inside, rest on circle (try a couple of centers)
    if (n >= 5) {
      for (let inner = 0; inner < Math.min(n, 3); inner++) {
        const xs = new Float64Array(n);
        const ys = new Float64Array(n);
        let k = 0;
        for (let i = 0; i < n; i++) {
          if (i === inner) {
            xs[i] = cx;
            ys[i] = cy;
          } else {
            const a = (2 * Math.PI * k) / (n - 1) - Math.PI / 2;
            xs[i] = cx + Math.cos(a) * radius;
            ys[i] = cy + Math.sin(a) * radius;
            k++;
          }
        }
        seeds.push({ xs, ys });
      }
    }

    // Seed: 2-ring concentric (great for Petersen / Wheel / Prism / K3,3)
    if (n >= 6) {
      const half = Math.ceil(n / 2);
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < half; i++) {
        const a = (2 * Math.PI * i) / half - Math.PI / 2;
        xs[i] = cx + Math.cos(a) * radius;
        ys[i] = cy + Math.sin(a) * radius;
      }
      for (let i = half; i < n; i++) {
        const a = (2 * Math.PI * (i - half)) / (n - half) - Math.PI / 2;
        xs[i] = cx + Math.cos(a) * radius * 0.45;
        ys[i] = cy + Math.sin(a) * radius * 0.45;
      }
      seeds.push({ xs, ys });
    }

    // Seed: Bipartite-friendly 2 rows (great for K3,3!)
    {
      const adj = buildAdjacency(nodes, edges);
      const color = new Map();
      let bipartite = true;
      for (const u of nodes) {
        if (color.has(u.id)) continue;
        color.set(u.id, 0);
        const q = [u.id];
        while (q.length) {
          const cur = q.shift();
          for (const v of adj.get(cur)) {
            if (!color.has(v)) {
              color.set(v, 1 - color.get(cur));
              q.push(v);
            } else if (color.get(v) === color.get(cur)) {
              bipartite = false;
            }
          }
        }
      }
      if (bipartite) {
        const g0 = [], g1 = [];
        nodes.forEach((u, i) => (color.get(u.id) === 0 ? g0 : g1).push(i));
        // Classic 1-crossing embedding for K3,3: put 2 of g0 on outer arc, etc.
        if (g0.length === 3 && g1.length === 3) {
          const xs = new Float64Array(n);
          const ys = new Float64Array(n);
          const r = radius * 0.9;
          const pts = [
            [cx - r, cy - r * 0.65],
            [cx, cy + r * 0.95],
            [cx + r, cy - r * 0.65],
            [cx - r * 0.65, cy + r * 0.3],
            [cx, cy - r * 0.9],
            [cx + r * 0.65, cy + r * 0.3],
          ];
          // Alternating order on circle creates 3 crossings; placing opposite gives 1!
          const order = [g0[0], g1[0], g0[1], g1[1], g0[2], g1[2]];
          order.forEach((idx, k) => {
            const a = (2 * Math.PI * k) / 6 - Math.PI / 2;
            xs[idx] = cx + Math.cos(a) * r;
            ys[idx] = cy + Math.sin(a) * r;
          });
          seeds.push({ xs, ys });
          // And a pinched version
          const xs2 = new Float64Array(n);
          const ys2 = new Float64Array(n);
          g0.forEach((idx, k) => { xs2[idx] = pts[k][0]; ys2[idx] = pts[k][1]; });
          g1.forEach((idx, k) => { xs2[idx] = pts[k + 3][0]; ys2[idx] = pts[k + 3][1]; });
          seeds.push({ xs: xs2, ys: ys2 });
        }
      }
    }

    // Seed: 2 force-directed layouts
    for (let s = 0; s < 2; s++) {
      const fd = forceDirectedLayout(nodes, edges, {
        width,
        height,
        iterations: 160,
        seedOffset: s * 0.7,
      });
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      nodes.forEach((u, i) => {
        const p = fd.get(u.id);
        xs[i] = p.x;
        ys[i] = p.y;
      });
      seeds.push({ xs, ys });
    }

    let bestCross = Infinity;
    let bestXs = null;
    let bestYs = null;
    let bestMinDist = 0;

    // Evaluate all seeds first
    const evalList = seeds.map((s) => {
      const c = countCrossingsFast(edgesIdx, s.xs, s.ys);
      return { xs: s.xs, ys: s.ys, cross: c };
    });
    evalList.sort((a, b) => a.cross - b.cross);

    for (const s of evalList) {
      if (s.cross < bestCross) {
        bestCross = s.cross;
        bestXs = Float64Array.from(s.xs);
        bestYs = Float64Array.from(s.ys);
        bestMinDist = computeMinNodeDist(bestXs, bestYs, n);
      }
    }

    // Run simulated annealing + swap moves on top 3 seeds
    const runs = evalList.slice(0, 3);
    const pad = 64;
    const minSpacing = Math.max(48, Math.min(width, height) / (n + 2));

    for (const seed of runs) {
      if (bestCross === 0) break;

      const xs = Float64Array.from(seed.xs);
      const ys = Float64Array.from(seed.ys);
      let curCross = seed.cross;
      let temp = 1.6;
      const steps = Math.min(2600, Math.max(900, n * 180));

      for (let step = 0; step < steps; step++) {
        if (curCross === 0) break;

        if (Math.random() < 0.25 && n >= 2) {
          // Swap two vertices
          const i = (Math.random() * n) | 0;
          let j = (Math.random() * (n - 1)) | 0;
          if (j >= i) j++;
          const xi = xs[i], yi = ys[i];
          xs[i] = xs[j]; ys[i] = ys[j];
          xs[j] = xi; ys[j] = yi;

          const nextCross = countCrossingsFast(edgesIdx, xs, ys);
          const diff = nextCross - curCross;
          if (diff <= 0 || Math.random() < Math.exp(-diff / temp)) {
            curCross = nextCross;
          } else {
            xs[j] = xs[i]; ys[j] = ys[i];
            xs[i] = xi; ys[i] = yi;
          }
        } else {
          // Move a single vertex
          const i = (Math.random() * n) | 0;
          const oldX = xs[i], oldY = ys[i];
          const moveScale = (0.35 + 0.65 * (1 - step / steps)) * Math.min(width, height) * 0.28;
          let nx = oldX + (Math.random() - 0.5) * 2 * moveScale;
          let ny = oldY + (Math.random() - 0.5) * 2 * moveScale;
          if (nx < pad || nx > width - pad || ny < pad || ny > height - pad) continue;

          // Avoid collapsing onto another vertex
          let tooClose = false;
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            if (Math.hypot(nx - xs[j], ny - ys[j]) < minSpacing * 0.72) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          xs[i] = nx; ys[i] = ny;
          const nextCross = countCrossingsFast(edgesIdx, xs, ys);
          const diff = nextCross - curCross;
          if (diff <= 0 || Math.random() < Math.exp(-diff / temp)) {
            curCross = nextCross;
          } else {
            xs[i] = oldX; ys[i] = oldY;
          }
        }

        if (curCross < bestCross) {
          bestCross = curCross;
          bestXs = Float64Array.from(xs);
          bestYs = Float64Array.from(ys);
          bestMinDist = computeMinNodeDist(bestXs, bestYs, n);
        } else if (curCross === bestCross) {
          const md = computeMinNodeDist(xs, ys, n);
          if (md > bestMinDist * 1.08) {
            bestXs = Float64Array.from(xs);
            bestYs = Float64Array.from(ys);
            bestMinDist = md;
          }
        }

        temp *= 0.9965;
      }
    }

    const posMap = new Map();
    nodes.forEach((node, i) => {
      posMap.set(node.id, { x: bestXs[i], y: bestYs[i] });
    });
    const fitted = fitPositions(posMap, width, height, 68);
    const exactCrossings = findCrossings(nodes, edges, fitted).count;
    return {
      positions: fitted,
      crossings: exactCrossings,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Public: makePlanar(nodes, edges, width, height)                    */
  /* ------------------------------------------------------------------ */

  function makePlanar(nodes, edges, width = 900, height = 620) {
    if (nodes.length === 0) {
      return {
        isPlanar: true,
        method: 'trivial',
        positions: new Map(),
        crossings: 0,
      };
    }

    const adj = buildAdjacency(nodes, edges);
    const ids = nodes.map((n) => n.id);
    const comps = getConnectedComponents(ids, adj);

    // Try exact DMP + Tutte embedding for every component
    let allPlanar = true;
    const compLayouts = [];
    for (const comp of comps) {
      const res = layoutPlanarComponent(comp, adj);
      if (!res.planar) {
        allPlanar = false;
        break;
      }
      compLayouts.push(res.coords);
    }

    if (allPlanar) {
      // Pack connected components neatly left-to-right
      const packed = new Map();
      let offsetX = 0;
      const gap = 0.85;

      for (const cMap of compLayouts) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of cMap.values()) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const w = Math.max(0.5, maxX - minX);
        const h = Math.max(0.5, maxY - minY);
        const midY = (minY + maxY) / 2;
        for (const [id, p] of cMap.entries()) {
          packed.set(id, {
            x: offsetX + (p.x - minX),
            y: p.y - midY,
          });
        }
        offsetX += w + gap + (h > 2 ? 0.3 : 0);
      }

      const fitted = fitPositions(packed, width, height, 68);
      const check = findCrossings(nodes, edges, fitted);

      // Safety fallback if a multi-block planar assembly happened to overlap
      if (check.count === 0) {
        return {
          isPlanar: true,
          method: 'exact-tutte',
          positions: fitted,
          crossings: 0,
        };
      }

      // If multi-BCC packing had an overlap, run crossing optimizer to untangle to 0
      const opt = optimizeCrossings(nodes, edges, width, height);
      if (opt.crossings < check.count) {
        return {
          isPlanar: true,
          method: opt.crossings === 0 ? 'exact-planar-untangled' : 'best-planar',
          positions: opt.positions,
          crossings: opt.crossings,
        };
      }
      return {
        isPlanar: true,
        method: 'exact-tutte',
        positions: fitted,
        crossings: check.count,
      };
    }

    // Graph is provably non-planar: find the most planar (minimum crossing) embedding
    const opt = optimizeCrossings(nodes, edges, width, height);
    return {
      isPlanar: false,
      method: 'crossing-minimization',
      positions: opt.positions,
      crossings: opt.crossings,
    };
  }

  return {
    computeDegrees,
    computeKCores,
    computeBetweenness,
    findCrossings,
    dmpPlanarity,
    forceDirectedLayout,
    makePlanar,
    getConnectedComponents,
    buildAdjacency,
  };
});
