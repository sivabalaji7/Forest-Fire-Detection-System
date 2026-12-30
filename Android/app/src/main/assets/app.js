/* Forest Guard — Flicker-Free GPU-Accelerated Canvas Vector Map Engine
 * 100% Offline · Single viewport-sized DPR canvas · Zero SVG tile blinking
 * Pre-cached Path2D geometry · O(1) indexed maps · MinHeap cached Dijkstra
 */

(function () {
  "use strict";

  const DATA = window.FOREST_DATA;
  const MAP_W = DATA.map.width;
  const MAP_H = DATA.map.height;
  const SVG_NS = "http://www.w3.org/2000/svg";

  const state = {
    mode: "guard",          // "guard" | "tourist"
    selectedId: "S-07",     // Highlight primary live sensor directly on startup
    selectedTrailId: null,
    activeRouteId: null,
    activeAlertId: null,
    showMesh: true,
    soundOn: true,
    alerts: [],
    sensors: DATA.sensors.map(s => ({ ...s })),
    audioCtx: null
  };

  // DOM refs
  const mapStage = document.getElementById("map-stage");
  const canvas = document.getElementById("map-canvas");
  const ctx = canvas.getContext("2d", { alpha: false });

  const hudNodes = document.getElementById("hud-nodes");
  const hudAlerts = document.getElementById("hud-alerts");
  const hudAlertChip = document.getElementById("hud-alert-chip");
  const hudZoom = document.getElementById("hud-zoom");
  const hudRouteChip = document.getElementById("hud-route-chip");
  const hudRouteVal = document.getElementById("hud-route-val");

  const scaleLabel = document.getElementById("scale-label");
  const scaleTrack = document.getElementById("scale-track");
  const mapMinimap = document.getElementById("map-minimap");
  const minimapTrails = document.getElementById("minimap-trails");
  const minimapViewport = document.getElementById("minimap-viewport");

  const alertBanner = document.getElementById("alert-banner");
  const alertSevBadge = document.getElementById("alert-sev-badge");
  const alertTime = document.getElementById("alert-time");
  const alertSensorId = document.getElementById("alert-sensor-id");
  const alertTypeText = document.getElementById("alert-type-text");
  const alertSub = document.getElementById("alert-sub");

  const sheetIdle = document.getElementById("sheet-idle");
  const sheetIdleKicker = document.getElementById("sheet-idle-kicker");
  const sheetIdleTitle = document.getElementById("sheet-idle-title");
  const sheetRoute = document.getElementById("sheet-route");
  const sheetDetail = document.getElementById("sheet-detail");
  const btnRouteSensor = document.getElementById("btn-route-sensor");
  const btnClearRoute = document.getElementById("btn-clear-route");
  const btnSwitchMode = document.getElementById("btn-switch-mode");
  const switchTabLabel = document.getElementById("switch-tab-label");
  const brandName = document.getElementById("brand-name");

  const navAlertBadge = document.getElementById("nav-alert-badge");
  const alertsList = document.getElementById("alerts-list");
  const alertsEmpty = document.getElementById("alerts-empty");
  const sensorRoster = document.getElementById("sensor-roster");
  const demoModal = document.getElementById("demo-modal");
  const smsInput = document.getElementById("sms-input");

  // O(1) pre-indexed lookup maps
  const sensorMap = new Map();
  const routeMap = new Map();
  const routeSegmentsMap = new Map();
  const trailChipNodes = new Map();
  const routeCache = new Map();

  function rebuildSensorIndex() {
    sensorMap.clear();
    for (let i = 0; i < state.sensors.length; i++) {
      sensorMap.set(state.sensors[i].id, state.sensors[i]);
    }
  }
  rebuildSensorIndex();

  for (let i = 0; i < DATA.routes.length; i++) {
    const r = DATA.routes[i];
    routeMap.set(r.id, r);
    routeSegmentsMap.set(r.id, []);
  }
  for (let i = 0; i < DATA.trailSegments.length; i++) {
    const seg = DATA.trailSegments[i];
    if (!routeSegmentsMap.has(seg.route)) routeSegmentsMap.set(seg.route, []);
    routeSegmentsMap.get(seg.route).push(seg);
  }
  document.querySelectorAll(".trail-chip").forEach(btn => {
    trailChipNodes.set(btn.dataset.route, btn);
  });

  const getSensor = id => sensorMap.get(id) || null;
  const getRouteMeta = id => routeMap.get(id) || null;

  function bearingDeg(a, b) {
    const rad = Math.atan2(b.x - a.x, -(b.y - a.y));
    return (Math.round((rad * 180) / Math.PI) + 360) % 360;
  }

  function degToCompass(deg) {
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    return dirs[Math.round(deg / 45) % 8];
  }

  function createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Build adjacency graph + cached MinHeap Dijkstra
  const graph = Object.create(null);
  Object.keys(DATA.trailNodes).forEach(k => (graph[k] = []));
  DATA.trailSegments.forEach(seg => {
    if (!graph[seg.a] || !graph[seg.b]) return;
    graph[seg.a].push({ to: seg.b, w: seg.km, seg });
    graph[seg.b].push({ to: seg.a, w: seg.km, seg });
  });

  class MinHeap {
    constructor() { this.items = []; }
    push(node) {
      const a = this.items;
      a.push(node);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].d <= a[i].d) break;
        const t = a[p]; a[p] = a[i]; a[i] = t;
        i = p;
      }
    }
    pop() {
      const a = this.items;
      if (!a.length) return null;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        const n = a.length;
        while (true) {
          let l = (i << 1) + 1, r = l + 1, s = i;
          if (l < n && a[l].d < a[s].d) s = l;
          if (r < n && a[r].d < a[s].d) s = r;
          if (s === i) break;
          const t = a[i]; a[i] = a[s]; a[s] = t;
          i = s;
        }
      }
      return top;
    }
    get size() { return this.items.length; }
  }

  function computeShortestTrail(fromId, toId) {
    const key = `${fromId}|${toId}`;
    const hit = routeCache.get(key);
    if (hit) return hit;

    const d = Object.create(null);
    const prev = Object.create(null);
    const keys = Object.keys(graph);
    for (let i = 0; i < keys.length; i++) d[keys[i]] = Infinity;
    d[fromId] = 0;

    const heap = new MinHeap();
    heap.push({ id: fromId, d: 0 });
    while (heap.size > 0) {
      const cur = heap.pop();
      if (cur.d > d[cur.id]) continue;
      if (cur.id === toId) break;
      const edges = graph[cur.id];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const alt = cur.d + e.w;
        if (alt < d[e.to]) {
          d[e.to] = alt;
          prev[e.to] = { node: cur.id, seg: e.seg };
          heap.push({ id: e.to, d: alt });
        }
      }
    }

    const ids = [];
    const segments = [];
    let u = toId;
    while (u) {
      ids.unshift(u);
      if (u === fromId) break;
      const st = prev[u];
      if (!st) break;
      segments.unshift(st.seg);
      u = st.node;
    }

    if (ids[0] !== fromId) {
      return { ids: [fromId, toId], segments: [], km: 0, etaMin: 0, bearing: "—" };
    }

    const km = Math.max(0.2, d[toId]);
    const etaMin = Math.max(4, Math.round((km / DATA.sector.baseWalkSpeedKmh) * 60));
    const deg = bearingDeg(DATA.trailNodes[fromId], DATA.trailNodes[toId]);
    const res = {
      ids,
      segments,
      km: Number(km.toFixed(1)),
      etaMin,
      bearing: `${deg}° ${degToCompass(deg)}`
    };
    routeCache.set(key, res);
    return res;
  }

  // Pre-build Path2D geometry once at boot for ultra-fast 60fps canvas rendering
  const p2d = {
    canopyZones: DATA.canopyZones.map(z => ({ path: new Path2D(z.d), fill: z.fill })),
    contours: DATA.contours.map(c => ({ path: new Path2D(c.d), major: c.major })),
    mainRiver: new Path2D(DATA.water.mainRiver),
    southCreek: new Path2D(DATA.water.southCreek),
    northStream: DATA.water.northStream ? new Path2D(DATA.water.northStream) : null,
    westCreek: DATA.water.westCreek ? new Path2D(DATA.water.westCreek) : null,
    emeraldLake: DATA.water.emeraldLake ? new Path2D(DATA.water.emeraldLake) : null,
    secondaryTracks: (DATA.secondaryTracks || []).map(d => new Path2D(d)),
    segmentsById: new Map(),
    routePaths: new Map(),
    campAccess: []
  };

  DATA.trailSegments.forEach(seg => {
    const path = new Path2D(seg.d);
    p2d.segmentsById.set(seg.id, path);
    if (seg.route === "camp-access") {
      p2d.campAccess.push(path);
    } else {
      if (!p2d.routePaths.has(seg.route)) p2d.routePaths.set(seg.route, []);
      p2d.routePaths.get(seg.route).push(path);
    }
  });

  // Pre-generate deterministic forest canopy + animated swaying pine & oak trees
  const canopyBase = [];
  const forestTrees = [];
  (function buildCanopyArrays() {
    const rng = createRng(42077);
    const baseColors = ["#183316", "#1D3B19", "#24471E", "#2D5223", "#1F381A", "#294820", "#162C14"];
    for (let i = 0; i < 420; i++) {
      const x = rng() * MAP_W;
      const y = rng() * MAP_H;
      if (Math.hypot(x - 1505, y - 935) < 105) continue;
      if (Math.hypot(x - 410, y - 845) < 140) continue;
      canopyBase.push({ x, y, r: 22 + rng() * 34, c: baseColors[Math.floor(rng() * baseColors.length)], a: 0.4 + rng() * 0.28 });
    }
    // 320 detailed animated swaying trees (viewport-culled for 60fps!)
    for (let i = 0; i < 320; i++) {
      const x = 40 + rng() * (MAP_W - 80);
      const y = 40 + rng() * (MAP_H - 80);
      if (Math.hypot(x - 1505, y - 935) < 110) continue; // Keep Campground open
      if (Math.hypot(x - 410, y - 845) < 145) continue;  // Keep Emerald Lake open
      forestTrees.push({
        x, y,
        kind: rng() > 0.36 ? 0 : 1,   // 0 = 3-tier pine, 1 = broadleaf oak
        scale: 0.72 + rng() * 0.62,
        phase: rng() * Math.PI * 2,
        sway: 1.6 + rng() * 2.2,
        tint: Math.floor(rng() * 3)
      });
    }
  })();

  function smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  const PINE_PAL = [
    ["#183B1A", "#255726", "#3E7D34"],
    ["#1A4020", "#2A5E2B", "#46893B"],
    ["#153618", "#204D23", "#387130"]
  ];
  const OAK_PAL = [
    ["#234A22", "#356B2D", "#58943D"],
    ["#295122", "#3D732D", "#66A142"],
    ["#1F4522", "#2F612C", "#4E883B"]
  ];

  // Viewport-culled animated swaying pine & broadleaf trees (runs at 60fps!)
  function drawAnimatedTrees(alpha, tSec, minX, maxX, minY, maxY, showTips) {
    if (alpha <= 0.02) return;
    const baseAlpha = alpha;
    for (let i = 0; i < forestTrees.length; i++) {
      const tr = forestTrees[i];
      if (tr.x < minX || tr.x > maxX || tr.y < minY || tr.y > maxY) continue;
      const sway = Math.sin(tSec * 1.45 + tr.phase) * tr.sway;
      const sc = tr.scale;
      const x = tr.x;
      const y = tr.y;

      // Ground shadow
      ctx.globalAlpha = baseAlpha * 0.34;
      ctx.fillStyle = "#061007";
      ctx.beginPath();
      ctx.ellipse(x + 4 * sc, y + 6 * sc, 13 * sc, 6.5 * sc, 0, 0, 6.28318);
      ctx.fill();

      ctx.globalAlpha = baseAlpha;
      if (tr.kind === 0) {
        // 3-tier swaying conifer / pine
        const pal = PINE_PAL[tr.tint];
        ctx.fillStyle = pal[0];
        ctx.beginPath();
        ctx.moveTo(x + sway * 0.45, y - 16 * sc);
        ctx.lineTo(x - 14 * sc, y + 5 * sc);
        ctx.lineTo(x + 14 * sc, y + 5 * sc);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal[1];
        ctx.beginPath();
        ctx.moveTo(x + sway * 0.85, y - 24 * sc);
        ctx.lineTo(x - 11 * sc, y - 5 * sc);
        ctx.lineTo(x + 11 * sc, y - 5 * sc);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal[2];
        ctx.beginPath();
        ctx.moveTo(x + sway * 1.25, y - 31 * sc);
        ctx.lineTo(x - 7.5 * sc, y - 14 * sc);
        ctx.lineTo(x + 7.5 * sc, y - 14 * sc);
        ctx.closePath();
        ctx.fill();

        if (showTips) {
          ctx.fillStyle = "rgba(182, 232, 130, 0.42)";
          ctx.beginPath();
          ctx.arc(x + sway * 1.25, y - 28 * sc, 2.2 * sc, 0, 6.28318);
          ctx.fill();
        }
      } else {
        // Swaying clustered broadleaf / oak canopy
        const pal = OAK_PAL[tr.tint];
        ctx.fillStyle = pal[0];
        ctx.beginPath();
        ctx.arc(x + sway * 0.55 - 5 * sc, y - 2 * sc, 11 * sc, 0, 6.28318);
        ctx.arc(x + sway * 0.55 + 6 * sc, y - 1 * sc, 10 * sc, 0, 6.28318);
        ctx.fill();

        ctx.fillStyle = pal[1];
        ctx.beginPath();
        ctx.arc(x + sway * 0.9, y - 7 * sc, 11.5 * sc, 0, 6.28318);
        ctx.fill();

        ctx.fillStyle = pal[2];
        ctx.beginPath();
        ctx.arc(x + sway * 1.15 - 3.5 * sc, y - 11 * sc, 6.5 * sc, 0, 6.28318);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Cached gradients in world space
  const terrainGrad = ctx.createRadialGradient(MAP_W * 0.5, MAP_H * 0.48, 80, MAP_W * 0.5, MAP_H * 0.48, MAP_W * 0.72);
  terrainGrad.addColorStop(0, "#1D331B");
  terrainGrad.addColorStop(0.55, "#142615");
  terrainGrad.addColorStop(1, "#0B160D");

  const riverGrad = ctx.createLinearGradient(0, MAP_H, MAP_W, 0);
  riverGrad.addColorStop(0, "#1A6587");
  riverGrad.addColorStop(0.42, "#2889AC");
  riverGrad.addColorStop(0.72, "#2E96B8");
  riverGrad.addColorStop(1, "#1E7194");

  const lakeGrad = ctx.createRadialGradient(385, 818, 12, 410, 845, 140);
  lakeGrad.addColorStop(0, "#4CB4D0");
  lakeGrad.addColorStop(0.58, "#257E9F");
  lakeGrad.addColorStop(1, "#14506C");

  // Camera state (single source of truth)
  const cam = {
    x: 0,
    y: 0,
    zoom: 1,
    fitZoom: 1,
    viewW: 360,
    viewH: 640,
    dpr: 1,
    animRaf: null,
    drawRaf: null,
    vx: 0,
    vy: 0
  };

  const hudCache = {
    zoomLabel: "",
    scaleText: "",
    scaleW: 0,
    miniVisible: null,
    lod: 0
  };

  function resizeCanvas() {
    const w = mapStage.clientWidth || window.innerWidth || 360;
    const h = mapStage.clientHeight || window.innerHeight || 640;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cam.viewW = w;
    cam.viewH = h;
    cam.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    scheduleDraw();
  }

  function getSafeInsets() {
    const h = cam.viewH || 640;
    const compact = h < 540;
    return {
      top: compact ? 66 : 82,
      bottom: compact ? 84 : 112,
      left: 8,
      right: 8
    };
  }

  function computeFitZoom() {
    const ins = getSafeInsets();
    const aw = Math.max(120, cam.viewW - ins.left - ins.right);
    const ah = Math.max(120, cam.viewH - ins.top - ins.bottom);
    return Math.min(aw / MAP_W, ah / MAP_H);
  }

  const getMinZoom = () => computeFitZoom() * 0.88;
  const getMaxZoom = () => computeFitZoom() * 6.5;
  const getRelZoom = () => (cam.fitZoom > 0 ? cam.zoom / cam.fitZoom : 1);

  function clampCamera(x, y, z) {
    const sw = MAP_W * z;
    const sh = MAP_H * z;
    const margin = 56;
    let nx = x, ny = y;
    if (sw <= cam.viewW) {
      nx = (cam.viewW - sw) / 2;
    } else {
      nx = Math.min(margin, Math.max(cam.viewW - sw - margin, x));
    }
    if (sh <= cam.viewH) {
      const ins = getSafeInsets();
      ny = ins.top + (cam.viewH - ins.top - ins.bottom - sh) / 2;
    } else {
      ny = Math.min(margin, Math.max(cam.viewH - sh - margin, y));
    }
    return { x: nx, y: ny };
  }

  function computeLod(rel, prev) {
    if (rel >= (prev >= 3 ? 3.0 : 3.2)) return 3;
    if (rel >= (prev >= 2 ? 1.95 : 2.1)) return 2;
    if (rel >= (prev >= 1 ? 1.25 : 1.35)) return 1;
    return 0;
  }

  function updateHud() {
    const rel = getRelZoom();
    hudCache.lod = computeLod(rel, hudCache.lod);

    const zl = `${rel.toFixed(1)}×`;
    if (hudZoom && zl !== hudCache.zoomLabel) {
      hudCache.zoomLabel = zl;
      hudZoom.textContent = zl;
    }

    const metersPerPx = (1000 / DATA.sector.unitsPerKm) / cam.zoom;
    const steps = [50, 100, 200, 250, 500, 1000, 2000, 3000];
    let chosen = 3000, barPx = 80;
    for (let i = 0; i < steps.length; i++) {
      const px = steps[i] / metersPerPx;
      if (px >= 40 && px <= 108) { chosen = steps[i]; barPx = px; break; }
    }
    const st = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
    const sw = Math.round(Math.max(34, Math.min(116, barPx)));
    if (scaleLabel && st !== hudCache.scaleText) {
      hudCache.scaleText = st;
      scaleLabel.textContent = st;
    }
    if (scaleTrack && sw !== hudCache.scaleW) {
      hudCache.scaleW = sw;
      scaleTrack.style.width = `${sw}px`;
    }

    if (mapMinimap && minimapViewport) {
      const show = rel > 1.32;
      if (show !== hudCache.miniVisible) {
        hudCache.miniVisible = show;
        mapMinimap.classList.toggle("hidden", !show);
      }
      if (show) {
        const vx = Math.max(0, -cam.x / cam.zoom);
        const vy = Math.max(0, -cam.y / cam.zoom);
        const vw = Math.min(MAP_W - vx, cam.viewW / cam.zoom);
        const vh = Math.min(MAP_H - vy, cam.viewH / cam.zoom);
        minimapViewport.setAttribute("x", vx.toFixed(0));
        minimapViewport.setAttribute("y", vy.toFixed(0));
        minimapViewport.setAttribute("width", Math.max(40, vw).toFixed(0));
        minimapViewport.setAttribute("height", Math.max(24, vh).toFixed(0));
      }
    }
  }

  // Helper: draw pill label in screen space (razor crisp at every zoom level!)
  function drawOutlinedText(text, x, y, font, fill, stroke = "#0B160D", lw = 4, align = "center") {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  // SINGLE-PASS GPU CANVAS RENDERER (ZERO FLICKER!)
  function drawFrame() {
    cam.drawRaf = null;
    updateHud();

    const dpr = cam.dpr;
    const z = cam.zoom;
    const rel = getRelZoom();
    // Smooth progressive zoom-in data loading alphas (zero popping, zero lag!)
    const aMid = smoothstep(1.06, 1.36, rel);
    const aDet = smoothstep(1.38, 1.82, rel);
    const aUltra = smoothstep(1.96, 2.45, rel);
    const tNow = performance.now();
    const tSec = tNow * 0.001;
    const isTourist = state.mode === "tourist";
    const hasAlertPulse = !isTourist && state.activeAlertId;

    // Visible world rectangle for fast viewport culling
    const pad = 60;
    const visMinX = -cam.x / z - pad;
    const visMaxX = (cam.viewW - cam.x) / z + pad;
    const visMinY = -cam.y / z - pad;
    const visMaxY = (cam.viewH - cam.y) / z + pad;

    // Clear viewport in device pixels
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0B160D";
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);

    // Apply camera transform
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * cam.x, dpr * cam.y);

    // 1. Forest terrain background
    ctx.fillStyle = terrainGrad;
    ctx.fillRect(0, 0, MAP_W, MAP_H);

    // Subtle map border
    ctx.strokeStyle = "rgba(160, 220, 185, 0.16)";
    ctx.lineWidth = 2 / z;
    ctx.strokeRect(0, 0, MAP_W, MAP_H);

    // 2. Canopy tint zones
    for (let i = 0; i < p2d.canopyZones.length; i++) {
      ctx.fillStyle = p2d.canopyZones[i].fill;
      ctx.fill(p2d.canopyZones[i].path);
    }

    // 3. Base regional canopy silhouettes + smooth animated swaying trees on zoom-in!
    for (let i = 0; i < canopyBase.length; i++) {
      const t = canopyBase[i];
      if (t.x + t.r < visMinX || t.x - t.r > visMaxX || t.y + t.r < visMinY || t.y - t.r > visMaxY) continue;
      ctx.globalAlpha = t.a;
      ctx.fillStyle = t.c;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, 6.28318);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawAnimatedTrees(smoothstep(1.02, 1.48, rel), tSec, visMinX, visMaxX, visMinY, visMaxY, aUltra > 0.3);

    // 4. Elevation contours (minor dashed contours fade in dynamically!)
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 0; i < p2d.contours.length; i++) {
      const c = p2d.contours[i];
      if (!c.major) {
        if (aDet <= 0.02) continue;
        ctx.globalAlpha = aDet;
      } else {
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = c.major ? "rgba(18, 28, 18, 0.56)" : "rgba(175, 218, 185, 0.2)";
      ctx.lineWidth = c.major ? 2.2 : 1.1;
      ctx.setLineDash(c.major ? [] : [7, 7]);
      ctx.stroke(c.path);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // 5. NATURAL FLOWING RIVERS & LAKE
    ctx.strokeStyle = "rgba(138, 126, 92, 0.34)";
    ctx.lineWidth = 54;
    ctx.stroke(p2d.mainRiver);
    ctx.strokeStyle = "rgba(62, 162, 186, 0.55)";
    ctx.lineWidth = 42;
    ctx.stroke(p2d.mainRiver);
    ctx.strokeStyle = riverGrad;
    ctx.lineWidth = 31;
    ctx.stroke(p2d.mainRiver);
    ctx.strokeStyle = "rgba(12, 68, 96, 0.4)";
    ctx.lineWidth = 15;
    ctx.stroke(p2d.mainRiver);

    // Offset animated water shimmer streaks (smooth drift, never looks like a road!)
    if (aMid > 0.02) {
      ctx.save();
      ctx.globalAlpha = aMid;
      ctx.translate(0, -6.5);
      ctx.strokeStyle = "rgba(195, 240, 255, 0.4)";
      ctx.lineWidth = 1.9;
      ctx.setLineDash([46, 36, 18, 42]);
      ctx.lineDashOffset = -(tSec * 9);
      ctx.stroke(p2d.mainRiver);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = aMid;
      ctx.translate(2, 6.5);
      ctx.strokeStyle = "rgba(175, 232, 250, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([28, 48, 60, 34]);
      ctx.lineDashOffset = -(tSec * 6);
      ctx.stroke(p2d.mainRiver);
      ctx.restore();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }

    // South Creek
    ctx.strokeStyle = "rgba(128, 120, 88, 0.28)";
    ctx.lineWidth = 28;
    ctx.stroke(p2d.southCreek);
    ctx.strokeStyle = "rgba(60, 158, 184, 0.5)";
    ctx.lineWidth = 20;
    ctx.stroke(p2d.southCreek);
    ctx.strokeStyle = "#1F789B";
    ctx.lineWidth = 14;
    ctx.stroke(p2d.southCreek);

    // North & West streams (fade in dynamically with zoom)
    if (aMid > 0.02) {
      ctx.globalAlpha = aMid;
      [p2d.northStream, p2d.westCreek].forEach(sp => {
        if (!sp) return;
        ctx.strokeStyle = "rgba(66, 168, 194, 0.38)";
        ctx.lineWidth = 13;
        ctx.stroke(sp);
        ctx.strokeStyle = "#2886AA";
        ctx.lineWidth = 8.5;
        ctx.stroke(sp);
      });
      ctx.globalAlpha = 1;
    }

    // Emerald Lake
    if (p2d.emeraldLake) {
      ctx.strokeStyle = "rgba(138, 128, 96, 0.36)";
      ctx.lineWidth = 16;
      ctx.stroke(p2d.emeraldLake);
      ctx.fillStyle = lakeGrad;
      ctx.fill(p2d.emeraldLake);
      ctx.strokeStyle = "rgba(92, 192, 212, 0.52)";
      ctx.lineWidth = 5;
      ctx.stroke(p2d.emeraldLake);
    }

    // Wooden footbridges (fade in dynamically at aDet)
    if (aDet > 0.02) {
      ctx.globalAlpha = aDet;
      (DATA.bridges || []).forEach(br => {
        ctx.save();
        ctx.translate(br.x, br.y);
        ctx.rotate((br.angle * Math.PI) / 180);
        ctx.fillStyle = "#8E6F4B";
        ctx.strokeStyle = "#3A2B1B";
        ctx.lineWidth = 2;
        ctx.fillRect(-18, -9, 36, 18);
        ctx.strokeRect(-18, -9, 36, 18);
        ctx.beginPath();
        for (let px = -12; px <= 12; px += 6) {
          ctx.moveTo(px, -8);
          ctx.lineTo(px, 8);
        }
        ctx.stroke();
        ctx.restore();
      });
      ctx.globalAlpha = 1;
    }

    // 6. Secondary backcountry fire tracks (fade in dynamically at aDet!)
    if (aDet > 0.02) {
      ctx.globalAlpha = aDet;
      ctx.strokeStyle = "rgba(18, 22, 16, 0.52)";
      ctx.lineWidth = 5;
      ctx.setLineDash([]);
      p2d.secondaryTracks.forEach(p => ctx.stroke(p));
      ctx.strokeStyle = "rgba(210, 198, 168, 0.5)";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 8]);
      p2d.secondaryTracks.forEach(p => ctx.stroke(p));
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // 7. Campground dirt access path
    ctx.strokeStyle = "rgba(38, 28, 18, 0.65)";
    ctx.lineWidth = 11;
    p2d.campAccess.forEach(p => ctx.stroke(p));
    ctx.strokeStyle = "#BFA27A";
    ctx.lineWidth = 6;
    p2d.campAccess.forEach(p => ctx.stroke(p));

    // 8. 8 SEPARATED INTERACTIVE TRAIL ROUTES
    const activeTrail = state.selectedTrailId;
    for (let i = 0; i < DATA.routes.length; i++) {
      const route = DATA.routes[i];
      const paths = p2d.routePaths.get(route.id) || [];
      const dimmed = activeTrail && activeTrail !== route.id;
      ctx.globalAlpha = dimmed ? 0.2 : 1;

      // Soft halo
      ctx.strokeStyle = route.color;
      ctx.lineWidth = activeTrail === route.id ? 18 : 13;
      ctx.globalAlpha = dimmed ? 0.05 : 0.22;
      paths.forEach(p => ctx.stroke(p));

      // Dark casing
      ctx.globalAlpha = dimmed ? 0.2 : 0.85;
      ctx.strokeStyle = "#081209";
      ctx.lineWidth = activeTrail === route.id ? 9.5 : 7.4;
      paths.forEach(p => ctx.stroke(p));

      // Crisp colored dashed line
      ctx.globalAlpha = dimmed ? 0.25 : 1;
      ctx.strokeStyle = route.color;
      ctx.lineWidth = activeTrail === route.id ? 5.6 : 4.2;
      ctx.setLineDash([14, 8]);
      paths.forEach(p => ctx.stroke(p));
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;

    // 9. Guard Mode: Mesh network links
    if (!isTourist && state.showMesh) {
      const drawn = new Set();
      const activeSensor = state.activeAlertId ? getSensor(state.activeAlertId) : null;
      const hotPairs = new Set();
      if (activeSensor && activeSensor.hops) {
        for (let i = 0; i < activeSensor.hops.length - 1; i++) {
          hotPairs.add([activeSensor.hops[i], activeSensor.hops[i + 1]].sort().join("|"));
        }
      }
      const pos = id => (id === "BASE-01" ? DATA.base : getSensor(id));
      state.sensors.forEach(s => {
        (s.neighbors || []).forEach(nId => {
          const key = [s.id, nId].sort().join("|");
          if (drawn.has(key)) return;
          drawn.add(key);
          const a = pos(s.id), b = pos(nId);
          if (!a || !b) return;
          const hot = hotPairs.has(key);
          ctx.strokeStyle = hot ? "rgba(255, 110, 74, 0.92)" : "rgba(110, 231, 183, 0.22)";
          ctx.lineWidth = hot ? 3.5 : 1.3;
          ctx.setLineDash(hot ? [10, 7] : [4, 8]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        });
      });
      ctx.setLineDash([]);
    }

    // 10. Guard Mode: Active shortest trail route overlay
    if (!isTourist && state.activeRouteId) {
      const route = computeShortestTrail("BASE-01", state.activeRouteId);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.34)";
      ctx.lineWidth = 20;
      route.segments.forEach(seg => {
        const p = p2d.segmentsById.get(seg.id);
        if (p) ctx.stroke(p);
      });
      ctx.strokeStyle = "#0EA5E9";
      ctx.lineWidth = 6.5;
      route.segments.forEach(seg => {
        const p = p2d.segmentsById.get(seg.id);
        if (p) ctx.stroke(p);
      });
      ctx.strokeStyle = "#F0F9FF";
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = -((performance.now() * 0.04) % 22);
      route.segments.forEach(seg => {
        const p = p2d.segmentsById.get(seg.id);
        if (p) ctx.stroke(p);
      });
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }

    // 11. Forest Campground (BASE-01)
    drawCampground(isTourist);

    // 12. Landmarks & POIs (smooth progressive zoom-in loading!)
    if (aMid > 0.02) {
      ctx.globalAlpha = aMid;
      const rl = DATA.water.mainLabelPos;
      ctx.save();
      ctx.translate(rl.x, rl.y);
      ctx.rotate((rl.rotate * Math.PI) / 180);
      drawOutlinedText(rl.text, 0, 0, "italic 700 22px ui-sans-serif, sans-serif", "#E6F4FA", "#0D3A50", 4.5);
      ctx.restore();

      // Scenic Lookout icon + label
      ctx.fillStyle = "#5B6F7E";
      ctx.strokeStyle = "#0C1821";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(1170, 758, 10, 0, 6.28318); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(1200, 758, 10, 0, 6.28318); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#38BDF8";
      ctx.beginPath(); ctx.arc(1170, 758, 6, 0, 6.28318); ctx.fill();
      ctx.beginPath(); ctx.arc(1200, 758, 6, 0, 6.28318); ctx.fill();
      drawOutlinedText("Scenic Lookout", 1252, 754, "800 16px ui-sans-serif, sans-serif", "#FFFFFF", "#0B160D", 4.5);

      (DATA.poi || []).forEach(p => {
        const pa = p.minLod >= 2 ? aDet : aMid;
        if (pa <= 0.02) return;
        ctx.globalAlpha = pa;
        if (p.kind !== "lake") {
          ctx.fillStyle = "rgba(11, 22, 13, 0.88)";
          ctx.strokeStyle = "#94C9A9";
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, 6.28318); ctx.fill(); ctx.stroke();
          ctx.fillStyle = p.kind === "water" ? "#38BDF8" : p.kind === "tower" ? "#FBBF24" : "#4ADE80";
          ctx.beginPath(); ctx.arc(p.x, p.y, 3.8, 0, 6.28318); ctx.fill();
        }
        drawOutlinedText(
          p.label,
          p.x,
          p.kind === "lake" ? p.y : p.y - 18,
          p.kind === "lake" ? "italic 800 20px ui-sans-serif, sans-serif" : "800 15px ui-sans-serif, sans-serif",
          p.kind === "lake" ? "#CBEFFF" : "#EAF4EE",
          "#0B160D",
          4
        );
      });

      // Route names & distances
      DATA.routes.forEach(route => {
        const lp = route.labelPos;
        const dimmed = activeTrail && activeTrail !== route.id;
        ctx.globalAlpha = aMid * (dimmed ? 0.25 : 1);
        ctx.save();
        ctx.translate(lp.x, lp.y);
        ctx.rotate(((lp.rotate || 0) * Math.PI) / 180);
        drawOutlinedText(lp.text, 0, 0, "800 20px ui-sans-serif, sans-serif", route.color, "#0B160D", 5.5);
        if (lp.sub) {
          drawOutlinedText(lp.sub, 0, 22, "700 14px ui-monospace, monospace", "#EBF5EE", "#0B160D", 4);
        }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
    }

    // 13. Elevation spot heights & Wildlife Area (fade in dynamically at aDet!)
    if (aDet > 0.02) {
      ctx.globalAlpha = aDet;
      drawOutlinedText("Wildlife Area", 1300, 822, "700 14px ui-sans-serif, sans-serif", "#F5F5DC", "#0B160D", 4);
      (DATA.elevations || []).forEach(ev => {
        ctx.fillStyle = "#C9E0CC";
        ctx.beginPath();
        ctx.moveTo(ev.x, ev.y - 5);
        ctx.lineTo(ev.x - 4, ev.y + 3);
        ctx.lineTo(ev.x + 4, ev.y + 3);
        ctx.closePath();
        ctx.fill();
        drawOutlinedText(ev.label, ev.x + 8, ev.y, "700 12px ui-monospace, monospace", "#CBE2CE", "#0B160D", 3.5, "left");
      });
      ctx.globalAlpha = 1;
    }

    // 14. Coordinate grid labels (fade in dynamically at aUltra!)
    if (aUltra > 0.02) {
      ctx.globalAlpha = aUltra;
      for (let x = 240; x < MAP_W; x += 360) {
        const lon = (78.32 + (x / MAP_W) * 0.08).toFixed(3);
        drawOutlinedText(`${lon}°E`, x, 28, "700 11px ui-monospace, monospace", "rgba(180,224,198,0.75)", "#0B160D", 3);
      }
      for (let y = 240; y < MAP_H; y += 360) {
        const lat = (22.49 - (y / MAP_H) * 0.07).toFixed(3);
        drawOutlinedText(`${lat}°N`, 28, y, "700 11px ui-monospace, monospace", "rgba(180,224,198,0.75)", "#0B160D", 3, "left");
      }
      ctx.globalAlpha = 1;
    }

    // 15. Guard Mode: 12 glowing beacon sensors
    if (!isTourist) {
      const tNow = performance.now();
      for (let i = 0; i < state.sensors.length; i++) {
        const s = state.sensors[i];
        const isAlert = s.status === "alert";
        const isWarn = s.status === "warn";
        const isSel = state.selectedId === s.id;
        const color = isAlert ? "#FF4D2E" : isWarn ? "#FBBF24" : "#4ADE80";

        if (isAlert || isWarn) {
          const pulse = (tNow % 1600) / 1600;
          ctx.strokeStyle = color;
          ctx.globalAlpha = 1 - pulse;
          ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.arc(s.x, s.y, 16 + pulse * 42, 0, 6.28318); ctx.stroke();
          ctx.globalAlpha = 0.25;
          ctx.fillStyle = color;
          ctx.beginPath(); ctx.arc(s.x, s.y, 44, 0, 6.28318); ctx.fill();
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = "rgba(74, 222, 128, 0.16)";
          ctx.beginPath(); ctx.arc(s.x, s.y, 24, 0, 6.28318); ctx.fill();
        }

        if (isSel) {
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 2.8;
          ctx.setLineDash([6, 4]);
          ctx.beginPath(); ctx.arc(s.x, s.y, 25, 0, 6.28318); ctx.stroke();
          ctx.setLineDash([]);
        }

        // Core dot
        ctx.fillStyle = color;
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(s.x, s.y, isAlert ? 12 : isWarn ? 10.5 : 9, 0, 6.28318); ctx.fill(); ctx.stroke();

        // Sensor ID pill
        const pw = isAlert ? 60 : 52;
        const ph = isAlert ? 22 : 19;
        ctx.fillStyle = isAlert ? "#FF4D2E" : isWarn ? "#78350F" : "rgba(240, 246, 238, 0.94)";
        ctx.strokeStyle = isAlert ? "#FFFFFF" : isWarn ? "#FBBF24" : "#182B19";
        ctx.lineWidth = 1.6;
        roundRect(ctx, s.x - pw / 2, s.y + 15, pw, ph, 5);
        ctx.fill();
        ctx.stroke();
        ctx.font = `800 ${isAlert ? 13 : 12}px ui-monospace, monospace`;
        ctx.fillStyle = isAlert ? "#FFFFFF" : isWarn ? "#FEF3C7" : "#0F1E10";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(s.id, s.x, s.y + 15 + ph / 2 + 0.5);

        if (aUltra > 0.02) {
          ctx.globalAlpha = aUltra;
          drawOutlinedText(`${s.temp.toFixed(0)}°C · ${s.smoke}ppm`, s.x, s.y + 46, "700 10.5px ui-monospace, monospace", isAlert ? "#FFD3C9" : "#DDF0E5", "#0B160D", 3.5);
          ctx.globalAlpha = 1;
        }
      }
    }

    // Keep animating smoothly when swaying trees are visible, alert pulsing, or route active
    if (aMid > 0.05 || hasAlertPulse || (!isTourist && state.activeRouteId)) {
      scheduleDraw();
    }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function drawCampground(isTourist) {
    const cx = DATA.base.x, cy = DATA.base.y;
    ctx.save();
    ctx.translate(cx, cy);

    // Clearing
    ctx.fillStyle = "rgba(92, 128, 62, 0.34)";
    ctx.strokeStyle = "rgba(182, 210, 140, 0.18)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(10, 12, 92, 66, 0, 0, 6.28318); ctx.fill(); ctx.stroke();

    // Pines
    [[-50, -14], [-30, -24], [46, -12], [-56, 12]].forEach(([px, py]) => {
      ctx.fillStyle = "#5C4028"; ctx.fillRect(px - 2, py + 8, 4, 10);
      ctx.fillStyle = "#285828";
      ctx.beginPath(); ctx.moveTo(px, py - 24); ctx.lineTo(px - 14, py + 2); ctx.lineTo(px + 14, py + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#2E642C";
      ctx.beginPath(); ctx.moveTo(px, py - 12); ctx.lineTo(px - 16, py + 10); ctx.lineTo(px + 16, py + 10); ctx.closePath(); ctx.fill();
    });

    // Tent
    ctx.fillStyle = "#E09A42"; ctx.strokeStyle = "#4A2E10"; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-12, -28); ctx.lineTo(-42, 16); ctx.lineTo(18, 16); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#3B240E";
    ctx.beginPath(); ctx.moveTo(-12, -28); ctx.lineTo(-22, 16); ctx.lineTo(-2, 16); ctx.closePath(); ctx.fill();

    // Campfire
    ctx.fillStyle = "#F97316";
    ctx.beginPath(); ctx.arc(-22, 28, 7, 0, 6.28318); ctx.fill();
    ctx.fillStyle = "#FDE047";
    ctx.beginPath(); ctx.arc(-22, 29, 3.5, 0, 6.28318); ctx.fill();

    drawOutlinedText("Forest Campground", 4, -46, "800 19px ui-sans-serif, sans-serif", "#FFF8E7", "#0B160D", 5);
    if (!isTourist) {
      ctx.fillStyle = "#0B2533"; ctx.strokeStyle = "#38BDF8"; ctx.lineWidth = 1.6;
      roundRect(ctx, -34, 48, 68, 20, 5); ctx.fill(); ctx.stroke();
      ctx.font = "800 11px ui-monospace, monospace";
      ctx.fillStyle = "#BAE6FD";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("BASE-01", 0, 58.5);
    }
    ctx.restore();
  }

  function scheduleDraw() {
    if (cam.drawRaf === null) {
      cam.drawRaf = requestAnimationFrame(drawFrame);
    }
  }

  function stopAnim() {
    if (cam.animRaf) { cancelAnimationFrame(cam.animRaf); cam.animRaf = null; }
    cam.vx = 0; cam.vy = 0;
  }

  function animateCameraTo(tx, ty, tz, ms = 360) {
    stopAnim();
    const cz = Math.max(getMinZoom(), Math.min(getMaxZoom(), tz));
    const cp = clampCamera(tx, ty, cz);
    const sx = cam.x, sy = cam.y, sz = cam.zoom;
    const t0 = performance.now();
    function step(now) {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      cam.x = sx + (cp.x - sx) * e;
      cam.y = sy + (cp.y - sy) * e;
      cam.zoom = sz + (cz - sz) * e;
      scheduleDraw();
      cam.animRaf = p < 1 ? requestAnimationFrame(step) : null;
    }
    cam.animRaf = requestAnimationFrame(step);
  }

  function zoomAt(sx, sy, nextZoom, animate = false) {
    const z = Math.max(getMinZoom(), Math.min(getMaxZoom(), nextZoom));
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    const nx = sx - wx * z;
    const ny = sy - wy * z;
    if (animate) {
      animateCameraTo(nx, ny, z, 220);
    } else {
      stopAnim();
      const c = clampCamera(nx, ny, z);
      cam.x = c.x; cam.y = c.y; cam.zoom = z;
      scheduleDraw();
    }
  }

  function focusMapOn(wx, wy, relZoom = 2.0) {
    cam.fitZoom = computeFitZoom();
    const tz = Math.max(getMinZoom(), Math.min(getMaxZoom(), cam.fitZoom * relZoom));
    const ins = getSafeInsets();
    const cx = cam.viewW / 2;
    const cy = ins.top + (cam.viewH - ins.top - ins.bottom) / 2;
    animateCameraTo(cx - wx * tz, cy - wy * tz, tz, 380);
  }

  function fitBounds(points, padding = 70) {
    if (!points || !points.length) { resetMapView(false); return; }
    cam.fitZoom = computeFitZoom();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    points.forEach(p => {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    });
    const bw = Math.max(200, (maxX - minX) + padding * 2);
    const bh = Math.max(160, (maxY - minY) + padding * 2);
    const ins = getSafeInsets();
    const aw = Math.max(120, cam.viewW - ins.left - ins.right);
    const ah = Math.max(120, cam.viewH - ins.top - ins.bottom);
    const tz = Math.max(getMinZoom(), Math.min(getMaxZoom(), Math.min(aw / bw, ah / bh)));
    const cx = cam.viewW / 2;
    const cy = ins.top + (cam.viewH - ins.top - ins.bottom) / 2;
    animateCameraTo(cx - ((minX + maxX) / 2) * tz, cy - ((minY + maxY) / 2) * tz, tz, 400);
  }

  function resetMapView(instant = false) {
    cam.fitZoom = computeFitZoom();
    const ins = getSafeInsets();
    const tz = cam.fitZoom;
    const tx = (cam.viewW - MAP_W * tz) / 2;
    const ty = ins.top + (cam.viewH - ins.top - ins.bottom - MAP_H * tz) / 2;
    if (instant) {
      stopAnim();
      cam.x = tx; cam.y = ty; cam.zoom = tz;
      scheduleDraw();
    } else {
      animateCameraTo(tx, ty, tz, 360);
    }
  }

  // Canvas hit-testing for sensors & trail routes
  function handleTap(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;

    // 1. Sensors (Guard Mode only)
    if (state.mode !== "tourist") {
      const hitR = 26 / cam.zoom;
      let bestS = null, bestD = Math.max(30, hitR);
      for (let i = 0; i < state.sensors.length; i++) {
        const s = state.sensors[i];
        const d = Math.hypot(s.x - wx, s.y - wy);
        if (d < bestD) { bestD = d; bestS = s; }
      }
      if (bestS) { selectSensor(bestS.id, false); return; }
    }

    // 2. Trail routes via native Canvas isPointInStroke on pre-cached Path2D!
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = Math.max(22, 34 / cam.zoom);
    for (let i = 0; i < DATA.routes.length; i++) {
      const r = DATA.routes[i];
      const paths = p2d.routePaths.get(r.id) || [];
      for (let j = 0; j < paths.length; j++) {
        if (ctx.isPointInStroke(paths[j], wx, wy)) {
          ctx.restore();
          selectTrail(r.id);
          return;
        }
      }
    }
    ctx.restore();

    // 3. Tapped Campground -> reset view
    if (Math.hypot(wx - DATA.base.x, wy - DATA.base.y) < 75) {
      resetMapView(false);
    }
  }

  // Pointer gestures: pan, focal-point pinch, inertia, tap, double-tap
  const ptrs = new Map();
  let lastPinch = 0, lx = 0, ly = 0, lt = 0, lastTap = 0, dragDist = 0, down = false;

  canvas.addEventListener("pointerdown", e => {
    stopAnim();
    down = true;
    dragDist = 0;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lt = performance.now();
    if (ptrs.size === 1) {
      lx = e.clientX; ly = e.clientY;
    } else if (ptrs.size === 2) {
      const a = Array.from(ptrs.values());
      lastPinch = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      lx = (a[0].x + a[1].x) / 2; ly = (a[0].y + a[1].y) / 2;
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });

  canvas.addEventListener("pointermove", e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = performance.now();
    const dt = Math.max(8, now - lt);
    lt = now;
    if (ptrs.size === 1) {
      const dx = e.clientX - lx, dy = e.clientY - ly;
      dragDist += Math.hypot(dx, dy);
      const c = clampCamera(cam.x + dx, cam.y + dy, cam.zoom);
      cam.vx = dx / dt; cam.vy = dy / dt;
      cam.x = c.x; cam.y = c.y;
      lx = e.clientX; ly = e.clientY;
      scheduleDraw();
    } else if (ptrs.size === 2) {
      dragDist += 10;
      const a = Array.from(ptrs.values());
      const cx = (a[0].x + a[1].x) / 2, cy = (a[0].y + a[1].y) / 2;
      const d = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      const rect = canvas.getBoundingClientRect();
      if (lastPinch > 0) {
        cam.x += cx - lx; cam.y += cy - ly;
        zoomAt(cx - rect.left, cy - rect.top, cam.zoom * (d / lastPinch), false);
      }
      lastPinch = d; lx = cx; ly = cy;
    }
  });

  function startInertia() {
    if (Math.hypot(cam.vx, cam.vy) < 0.08) return;
    let prev = performance.now();
    function glide(now) {
      const dt = Math.min(32, now - prev);
      prev = now;
      cam.vx *= Math.pow(0.92, dt / 16);
      cam.vy *= Math.pow(0.92, dt / 16);
      const c = clampCamera(cam.x + cam.vx * dt, cam.y + cam.vy * dt, cam.zoom);
      cam.x = c.x; cam.y = c.y;
      scheduleDraw();
      cam.animRaf = Math.hypot(cam.vx, cam.vy) > 0.04 ? requestAnimationFrame(glide) : null;
    }
    cam.animRaf = requestAnimationFrame(glide);
  }

  function endPtr(e) {
    const single = ptrs.size === 1;
    ptrs.delete(e.pointerId);
    if (ptrs.size === 1) {
      const p = Array.from(ptrs.values())[0];
      lx = p.x; ly = p.y; lastPinch = 0; return;
    }
    lastPinch = 0;
    if (single && down) {
      if (dragDist > 12) {
        startInertia();
      } else {
        const now = performance.now();
        if (now - lastTap < 280) {
          const rect = canvas.getBoundingClientRect();
          if (getRelZoom() > 1.8) resetMapView(false);
          else zoomAt(e.clientX - rect.left, e.clientY - rect.top, cam.zoom * 2.1, true);
          lastTap = 0;
        } else {
          lastTap = now;
          handleTap(e.clientX, e.clientY);
        }
      }
    }
    down = false;
  }
  canvas.addEventListener("pointerup", endPtr);
  canvas.addEventListener("pointercancel", endPtr);

  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, cam.zoom * (e.deltaY < 0 ? 1.18 : 0.85), false);
  }, { passive: false });

  // Minimap trails & drag-jump
  function renderMinimapTrails() {
    if (!minimapTrails) return;
    minimapTrails.innerHTML = "";
    DATA.routes.forEach(route => {
      (routeSegmentsMap.get(route.id) || []).forEach(seg => {
        const p = document.createElementNS(SVG_NS, "path");
        p.setAttribute("d", seg.d);
        p.setAttribute("fill", "none");
        p.setAttribute("stroke", route.color);
        p.setAttribute("stroke-width", 22);
        p.setAttribute("stroke-linecap", "round");
        minimapTrails.appendChild(p);
      });
    });
  }

  if (mapMinimap) {
    let md = false;
    function jump(e) {
      const r = mapMinimap.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      const c = clampCamera(cam.viewW / 2 - nx * MAP_W * cam.zoom, cam.viewH / 2 - ny * MAP_H * cam.zoom, cam.zoom);
      stopAnim(); cam.x = c.x; cam.y = c.y; scheduleDraw();
    }
    mapMinimap.addEventListener("pointerdown", e => { e.stopPropagation(); md = true; mapMinimap.setPointerCapture(e.pointerId); jump(e); });
    mapMinimap.addEventListener("pointermove", e => { if (md) { e.stopPropagation(); jump(e); } });
    mapMinimap.addEventListener("pointerup", () => (md = false));
    mapMinimap.addEventListener("pointercancel", () => (md = false));
  }

  window.addEventListener("resize", () => {
    const prevFit = cam.fitZoom;
    resizeCanvas();
    cam.fitZoom = computeFitZoom();
    if (!prevFit || Math.abs(cam.zoom - prevFit) < 0.08) resetMapView(true);
    else {
      const c = clampCamera(cam.x, cam.y, cam.zoom);
      cam.x = c.x; cam.y = c.y; scheduleDraw();
    }
  });

  // UI Sync Helpers
  function applyTrailChips() {
    const active = state.selectedTrailId;
    trailChipNodes.forEach((btn, rId) => {
      btn.classList.toggle("active", (!active && rId === "all") || rId === active);
    });
  }

  function selectSensor(id, focus) {
    if (state.mode === "tourist") return;
    state.selectedId = id;
    updateInspectorSheet();
    scheduleDraw();
    if (focus) {
      const s = getSensor(id);
      if (s) focusMapOn(s.x, s.y, Math.max(getRelZoom(), 2.2));
    }
  }

  function selectTrail(routeId) {
    if (!routeId || routeId === "all") {
      state.selectedTrailId = null;
      applyTrailChips();
      updateInspectorSheet();
      resetMapView(false);
      return;
    }
    state.selectedId = null;
    state.selectedTrailId = routeId;
    applyTrailChips();
    updateInspectorSheet();
    scheduleDraw();
    const meta = getRouteMeta(routeId);
    if (meta && meta.sensors) {
      const pts = meta.sensors.map(sid => getSensor(sid)).filter(Boolean).map(s => ({ x: s.x, y: s.y }));
      if (meta.labelPos) pts.push({ x: meta.labelPos.x, y: meta.labelPos.y });
      fitBounds(pts, 75);
    }
  }

  function renderRoster() {
    sensorRoster.innerHTML = "";
    state.sensors.forEach(s => {
      const row = document.createElement("div");
      row.className = "roster-row";
      row.innerHTML = `
        <div class="roster-left">
          <span class="roster-dot ${s.status === "ok" ? "" : s.status}"></span>
          <div class="roster-info">
            <span class="roster-id">${s.id}</span>
            <span class="roster-zone">${s.zone} · ${s.hops.length - 1} hop${s.hops.length > 2 ? "s" : ""}</span>
          </div>
        </div>
        <div class="roster-right">
          <div>${s.temp.toFixed(1)}°C · ${s.smoke}ppm</div>
          <div>${s.batt}% · ${s.rssi}dBm</div>
        </div>`;
      row.addEventListener("click", () => { switchView("view-map"); selectSensor(s.id, true); });
      sensorRoster.appendChild(row);
    });
  }

  function renderAlertsLog() {
    const activeCount = state.alerts.filter(a => !a.acked).length;
    hudAlerts.textContent = `${activeCount}!`;
    hudAlertChip.classList.toggle("has-alert", activeCount > 0);
    navAlertBadge.textContent = String(activeCount);
    navAlertBadge.classList.toggle("hidden", activeCount === 0);

    Array.from(alertsList.querySelectorAll(".alert-card")).forEach(n => n.remove());
    if (!state.alerts.length) { alertsEmpty.classList.remove("hidden"); return; }
    alertsEmpty.classList.add("hidden");

    state.alerts.forEach(a => {
      const card = document.createElement("div");
      card.className = `alert-card ${a.severity === "WARN" ? "is-warn" : ""}`;
      card.innerHTML = `
        <div class="alert-card-top">
          <div class="alert-card-id"><strong>${a.sensorId}</strong><span class="sensor-status-tag ${a.severity === "WARN" ? "warn" : "alert"}">${a.severity}</span></div>
          <span class="alert-card-time">${a.time}</span>
        </div>
        <div class="alert-card-title">${a.label} — ${a.zone}</div>
        <div class="alert-card-meta">Reasons: ${a.reasons || a.type} · Temp ${a.temp}°C · Hum ${a.hum}% · Status ${a.status || a.severity}</div>
        <div class="alert-card-raw">${a.raw}</div>`;
      card.addEventListener("click", () => {
        switchView("view-map");
        state.activeAlertId = a.sensorId;
        state.activeRouteId = a.sensorId;
        state.selectedTrailId = null;
        selectSensor(a.sensorId, true);
        renderAll();
      });
      alertsList.appendChild(card);
    });
  }

  function updateInspectorSheet() {
    const s = state.selectedId && state.mode !== "tourist" ? getSensor(state.selectedId) : null;
    const r = !s && state.selectedTrailId ? getRouteMeta(state.selectedTrailId) : null;

    sheetIdle.classList.toggle("hidden", Boolean(s || r));
    sheetRoute.classList.toggle("hidden", !r);
    sheetDetail.classList.toggle("hidden", !s);

    if (r) {
      const sw = document.getElementById("rdetail-swatch");
      sw.style.background = r.color; sw.style.color = r.color;
      document.getElementById("rdetail-diff").textContent = r.difficulty;
      document.getElementById("rdetail-km").textContent = `${r.distanceKm} km`;
      document.getElementById("rdetail-elev").textContent = r.elevGain;
      document.getElementById("rdetail-name").textContent = r.name;
      document.getElementById("rdetail-desc").textContent = r.description;
      const box = document.getElementById("rdetail-sensors");
      box.innerHTML = "";
      r.sensors.forEach(sid => {
        const sn = getSensor(sid);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `route-sensor-pill ${sn && sn.status === "alert" ? "is-alert" : sn && sn.status === "warn" ? "is-warn" : ""}`;
        btn.textContent = sid;
        btn.addEventListener("click", () => selectSensor(sid, true));
        box.appendChild(btn);
      });
      return;
    }

    if (!s) return;
    document.getElementById("detail-id").textContent = s.id;
    const tag = document.getElementById("detail-status");
    tag.textContent = s.status === "alert" ? "ALERT" : s.status === "warn" ? "WARNING" : "NORMAL";
    tag.className = `sensor-status-tag ${s.status === "ok" ? "" : s.status}`;
    document.getElementById("detail-zone").textContent = s.zone;
    document.getElementById("detail-coords").textContent = `${s.coords} · Elev ${s.elev}m`;

    const tT = document.getElementById("tele-temp");
    const tH = document.getElementById("tele-hum");
    const tS = document.getElementById("tele-smoke");
    tT.textContent = `${s.temp.toFixed(1)}°C`;
    tH.textContent = `${s.hum}%`;
    tS.textContent = `${s.smoke} ppm`;
    document.getElementById("tele-wind").textContent = s.wind;
    document.getElementById("tele-soil").textContent = `${s.soil}%`;
    document.getElementById("tele-batt").textContent = `${s.batt}%`;

    tT.parentElement.className = `tele-cell ${s.temp >= 44 ? "is-hot" : s.temp >= 37 ? "is-warn" : ""}`;
    tH.parentElement.className = `tele-cell ${s.hum <= 18 ? "is-hot" : s.hum <= 28 ? "is-warn" : ""}`;
    tS.parentElement.className = `tele-cell ${s.smoke >= 200 ? "is-hot" : s.smoke >= 65 ? "is-warn" : ""}`;

    const rt = computeShortestTrail("BASE-01", s.id);
    document.getElementById("route-metrics").textContent = `${rt.km} km · ${rt.etaMin} min · ${rt.bearing}`;
    document.getElementById("route-hops").textContent = `Mesh: ${s.hops.join(" → ")}`;
    hudRouteChip.classList.toggle("hidden", state.activeRouteId !== s.id);
    hudRouteVal.textContent = `${rt.km} km · ${rt.etaMin}m`;
    btnRouteSensor.textContent = state.activeRouteId === s.id ? "Route Active" : "Highlight Way";
    btnClearRoute.classList.toggle("hidden", state.activeRouteId !== s.id);
  }

  function renderAll() {
    applyTrailChips();
    renderRoster();
    renderAlertsLog();
    updateInspectorSheet();
    hudNodes.textContent = String(state.sensors.length);
    scheduleDraw();
  }

  // Audio alert ping
  function playAlertTone(isCrit) {
    if (!state.soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!state.audioCtx) state.audioCtx = new AC();
      const c = state.audioCtx;
      if (c.state === "suspended") c.resume();
      const now = c.currentTime;
      (isCrit ? [0, 0.19, 0.38] : [0, 0.24]).forEach(off => {
        const osc = c.createOscillator(), g = c.createGain();
        osc.type = isCrit ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(isCrit ? 880 : 620, now + off);
        g.gain.setValueAtTime(0.001, now + off);
        g.gain.exponentialRampToValueAtTime(0.08, now + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.14);
        osc.connect(g); g.connect(c.destination);
        osc.start(now + off); osc.stop(now + off + 0.15);
      });
    } catch (_) {}
    if (navigator.vibrate) navigator.vibrate(isCrit ? [180, 90, 180] : [120, 80]);
  }

  function parsePayload(input) {
    if (typeof input === "object" && input !== null) {
      const reasons = String(input.reasons || input.reason || input.type || "SMOKE").trim();
      const status = String(input.status || input.severity || "CRITICAL").toUpperCase();
      const isWarn = status.includes("WARN") && !reasons.toUpperCase().includes("SOS") && !reasons.toUpperCase().includes("SMOKE");
      return {
        sensorId: String(input.sensorId || input.id || "S-07").toUpperCase(),
        severity: isWarn ? "WARN" : "CRITICAL",
        status,
        reasons,
        type: String(input.type || "SMOKE").toUpperCase(),
        temp: input.temp !== undefined ? Number(input.temp) : 46,
        hum: input.hum !== undefined ? Number(input.hum) : 14,
        smoke: input.smoke !== undefined ? Number(input.smoke) : 320,
        wind: String(input.wind || "24NE"),
        message: input.message ? String(input.message) : "",
        updatedAt: input.updatedAt ? String(input.updatedAt) : "",
        raw: JSON.stringify(input)
      };
    }
    const raw = String(input || "").trim();
    let severity = "CRITICAL", status = "CRITICAL", sensorId = "S-07", type = "FIRE", temp = 46, hum = 14, smoke = 310, wind = "24NE";
    raw.split("|").forEach(p => {
      const up = p.trim().toUpperCase();
      if (up === "WARN" || up === "WARNING") { severity = "WARN"; status = "WARN"; }
      else if (up === "ALERT" || up === "CRITICAL" || up === "CRIT") { severity = "CRITICAL"; status = "CRITICAL"; }
      else if (/^S-\d{2}$/.test(up)) sensorId = up;
      else if (["FIRE", "SMOKE", "HIGH_TEMP", "SOS", "HEAT", "WIND", "STORM"].includes(up)) type = up;
      else if (up.startsWith("T:")) temp = parseFloat(up.slice(2)) || temp;
      else if (up.startsWith("H:")) hum = parseInt(up.slice(2), 10) || hum;
      else if (up.startsWith("SMK:")) smoke = parseInt(up.slice(4), 10) || smoke;
      else if (up.startsWith("W:")) wind = up.slice(2);
    });
    return { sensorId, severity, status, reasons: type, type, temp, hum, smoke, wind, raw };
  }

  function alertLabelFor(t, reasons) {
    if (reasons && String(reasons).trim()) {
      return String(reasons).toUpperCase().replace(/,/g, " · ");
    }
    return ({
      SOS: "SOS · EMERGENCY ALERT",
      SMOKE: "SMOKE DETECTED",
      HIGH_TEMP: "HIGH TEMP ANOMALY",
      FIRE: "WILDFIRE · HIGH HEAT & SMOKE",
      HEAT: "EXTREME HEAT ANOMALY",
      WIND: "DRY GALE · FIRE SPREAD RISK",
      STORM: "SEVERE WEATHER ALERT"
    })[t] || `${t} ALERT`;
  }

  function receiveAlert(payload) {
    const parsed = parsePayload(payload);
    const sensor = getSensor(parsed.sensorId) || getSensor("S-07");
    if (!sensor) return false;
    sensor.temp = parsed.temp; sensor.hum = parsed.hum;
    sensor.smoke = parsed.smoke; sensor.wind = parsed.wind;
    sensor.status = parsed.severity === "WARN" ? "warn" : "alert";

    const rt = computeShortestTrail("BASE-01", sensor.id);
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const displayLabel = parsed.message || alertLabelFor(parsed.type, parsed.reasons);
    state.alerts.unshift({
      ...parsed,
      zone: sensor.zone,
      label: displayLabel,
      km: rt.km,
      etaMin: rt.etaMin,
      time: nowStr,
      acked: false
    });
    state.activeAlertId = sensor.id;
    state.activeRouteId = sensor.id;
    state.selectedId = sensor.id;
    state.selectedTrailId = null;

    if (state.mode === "guard") {
      alertBanner.classList.remove("hidden");
      alertBanner.classList.toggle("is-warn", parsed.severity === "WARN");
      alertSevBadge.textContent = parsed.status || parsed.severity;
      alertTime.textContent = nowStr;
      alertSensorId.textContent = sensor.id;
      alertTypeText.textContent = displayLabel;
      alertSub.textContent = `Temp ${parsed.temp}°C · Hum ${parsed.hum}% · Status ${parsed.status}`;
      switchView("view-map");
      playAlertTone(parsed.severity !== "WARN");
    }
    renderAll();
    fitBounds([DATA.base, sensor], 90);
    return true;
  }

  function switchView(id) {
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === id));
    document.querySelectorAll(".nav-tab").forEach(t => t.classList.toggle("active", t.dataset.view === id));
  }

  function setMode(nextMode) {
    const isTourist = nextMode === "tourist";
    state.mode = isTourist ? "tourist" : "guard";
    document.body.classList.toggle("mode-tourist", isTourist);
    if (brandName) brandName.textContent = isTourist ? "TOURIST MODE" : "FOREST GUARD";
    if (switchTabLabel) switchTabLabel.textContent = isTourist ? "Guard" : "Tourist";
    if (sheetIdleKicker) sheetIdleKicker.textContent = isTourist ? "EXPLORE · 8 TRAILS" : "BASE-01 · 8 TRAILS";
    if (sheetIdleTitle) sheetIdleTitle.textContent = isTourist ? "Tap any trail to inspect" : "Forest Campground";
    if (btnSwitchMode) {
      btnSwitchMode.title = isTourist ? "Switch back to Guard Mode" : "Switch to Tourist Mode";
    }
    if (isTourist) {
      state.selectedId = null;
      switchView("view-map");
      demoModal.classList.add("hidden");
      alertBanner.classList.add("hidden");
    } else if (state.activeAlertId) {
      alertBanner.classList.remove("hidden");
    }
    updateInspectorSheet();
    scheduleDraw();
  }

  // Event wiring
  if (btnSwitchMode) btnSwitchMode.addEventListener("click", () => setMode(state.mode === "tourist" ? "guard" : "tourist"));
  document.querySelectorAll(".nav-tab[data-view]").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));
  document.querySelectorAll(".trail-chip").forEach(b => b.addEventListener("click", () => selectTrail(b.dataset.route)));
  document.getElementById("btn-close-route").addEventListener("click", () => selectTrail("all"));
  document.getElementById("btn-zoom-in").addEventListener("click", () => zoomAt(cam.viewW / 2, cam.viewH / 2, cam.zoom * 1.4, true));
  document.getElementById("btn-zoom-out").addEventListener("click", () => zoomAt(cam.viewW / 2, cam.viewH / 2, cam.zoom * 0.72, true));
  document.getElementById("btn-recenter").addEventListener("click", () => resetMapView(false));
  document.getElementById("btn-toggle-mesh").addEventListener("click", e => {
    state.showMesh = !state.showMesh;
    e.currentTarget.classList.toggle("active", state.showMesh);
    scheduleDraw();
  });
  document.getElementById("btn-sound").addEventListener("click", () => {
    state.soundOn = !state.soundOn;
    document.getElementById("icon-sound-on").classList.toggle("hidden", !state.soundOn);
    document.getElementById("icon-sound-off").classList.toggle("hidden", state.soundOn);
  });
  document.getElementById("btn-close-detail").addEventListener("click", () => {
    state.selectedId = null; updateInspectorSheet(); scheduleDraw();
  });
  btnRouteSensor.addEventListener("click", () => {
    if (!state.selectedId) return;
    state.activeRouteId = state.selectedId;
    updateInspectorSheet(); scheduleDraw();
    const s = getSensor(state.selectedId);
    if (s) fitBounds([DATA.base, s], 90);
  });
  btnClearRoute.addEventListener("click", () => {
    state.activeRouteId = null;
    hudRouteChip.classList.add("hidden");
    updateInspectorSheet(); scheduleDraw();
  });
  document.getElementById("btn-banner-route").addEventListener("click", () => {
    if (!state.activeAlertId) return;
    switchView("view-map");
    state.activeRouteId = state.activeAlertId;
    state.selectedId = state.activeAlertId;
    state.selectedTrailId = null;
    applyTrailChips(); updateInspectorSheet(); scheduleDraw();
    const s = getSensor(state.activeAlertId);
    if (s) fitBounds([DATA.base, s], 90);
  });
  document.getElementById("btn-banner-ack").addEventListener("click", () => {
    alertBanner.classList.add("hidden");
    const a = state.alerts.find(item => item.sensorId === state.activeAlertId && !item.acked);
    if (a) a.acked = true;
    renderAlertsLog();
  });

  const openDemo = () => demoModal.classList.remove("hidden");
  const closeDemo = () => demoModal.classList.add("hidden");
  document.getElementById("btn-open-demo").addEventListener("click", openDemo);
  document.getElementById("btn-idle-sim").addEventListener("click", openDemo);
  document.getElementById("btn-empty-sim").addEventListener("click", openDemo);
  document.getElementById("btn-close-demo").addEventListener("click", closeDemo);
  demoModal.addEventListener("click", e => { if (e.target === demoModal) closeDemo(); });
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = DATA.presets[btn.dataset.preset];
      if (!p) return;
      smsInput.value = p; closeDemo(); receiveAlert(p);
    });
  });
  document.getElementById("btn-send-sms").addEventListener("click", () => {
    const v = smsInput.value.trim();
    if (!v) return;
    closeDemo(); receiveAlert(v);
  });
  document.getElementById("btn-clear-alerts").addEventListener("click", () => {
    state.alerts = [];
    state.activeAlertId = null;
    state.activeRouteId = null;
    state.selectedTrailId = null;
    state.selectedId = null;
    state.sensors = DATA.sensors.map(s => ({ ...s }));
    rebuildSensorIndex();
    alertBanner.classList.add("hidden");
    hudRouteChip.classList.add("hidden");
    renderAll(); resetMapView(false);
  });

  const topLiveBar = document.getElementById("top-live-bar");
  const tlbNode = document.getElementById("tlb-node");
  const tlbTemp = document.getElementById("tlb-temp");
  const tlbHum = document.getElementById("tlb-hum");
  const tlbSmoke = document.getElementById("tlb-smoke");
  const tlbStatus = document.getElementById("tlb-status");

  function updateLiveBar(sensor) {
    if (!topLiveBar || !sensor) return;
    if (tlbNode) tlbNode.textContent = sensor.id;
    if (tlbTemp) tlbTemp.textContent = `${Number(sensor.temp).toFixed(1)}°C`;
    if (tlbHum) tlbHum.textContent = `${Math.round(Number(sensor.hum))}%`;
    if (tlbSmoke) tlbSmoke.textContent = `${Math.round(Number(sensor.smoke))} ppm`;
    const stText = sensor.rtdbStatus || (sensor.status === "alert" ? "ALERT" : sensor.status === "warn" ? "WARN" : "OK");
    if (tlbStatus) tlbStatus.textContent = stText;
    topLiveBar.classList.toggle("is-alert", sensor.status === "alert");
    topLiveBar.classList.toggle("is-warn", sensor.status === "warn");
  }

  // Real-time Firebase RTDB telemetry update (no alert banner/sound spam on routine ticks)
  function updateTelemetry(data) {
    if (!data || typeof data !== "object") return false;
    const id = String(data.sensorId || "S-07").toUpperCase();
    const sensor = getSensor(id);
    if (!sensor) return false;

    if (data.temp !== undefined && !Number.isNaN(Number(data.temp))) sensor.temp = Number(data.temp);
    if (data.hum !== undefined && !Number.isNaN(Number(data.hum))) sensor.hum = Math.round(Number(data.hum));
    if (data.smoke !== undefined && !Number.isNaN(Number(data.smoke))) sensor.smoke = Math.round(Number(data.smoke));

    const smokeAlert = Boolean(data.smokeAlert === true || String(data.smokeAlert).toLowerCase() === "true");
    const sos = Boolean(data.sos === true || String(data.sos).toLowerCase() === "true");
    const rawStatus = String(data.status || "").toUpperCase();
    const reasonsStr = Array.isArray(data.reasons)
      ? data.reasons.join(", ")
      : (data.reasons ? String(data.reasons) : "");

    sensor.smokeAlert = smokeAlert;
    sensor.sos = sos;
    sensor.reasons = reasonsStr;
    sensor.rtdbStatus = rawStatus;
    if (data.updatedAt) sensor.updatedAt = String(data.updatedAt);

    if (sos || smokeAlert || ["ALERT", "CRITICAL", "SOS", "DANGER"].some(k => rawStatus.includes(k))) {
      sensor.status = "alert";
    } else if (["WARN", "HIGH_TEMP", "ELEVATED"].some(k => rawStatus.includes(k))) {
      sensor.status = "warn";
    } else if (rawStatus) {
      sensor.status = "ok";
    }

    updateLiveBar(sensor);
    renderRoster();
    if (state.selectedId === id) {
      updateInspectorSheet();
    }
    scheduleDraw();
    return true;
  }

  // Real-time Firebase RTDB alerts/latest handler (fires ONLY when alert_dispatcher.py updates alerts/latest)
  let lastLatestAlertKey = "";
  function updateLatestAlert(data) {
    if (!data || typeof data !== "object") return false;
    const isActive = data.active === true || String(data.active).toLowerCase() === "true" || Number(data.active) === 1;
    const updatedAt = data.updatedAt ? String(data.updatedAt) : "";
    const id = String(data.sensorId || "S-07").toUpperCase();
    const sensor = getSensor(id) || getSensor("S-07");

    if (!isActive) {
      if (sensor && state.activeAlertId === sensor.id) {
        alertBanner.classList.add("hidden");
        state.activeAlertId = null;
        updateLiveBar(sensor);
        scheduleDraw();
      }
      return true;
    }

    const alertKey = `${id}|${updatedAt}|${data.status || ""}`;
    const isNew = alertKey !== lastLatestAlertKey;
    lastLatestAlertKey = alertKey;

    const reasonsStr = Array.isArray(data.reasons)
      ? data.reasons.join(", ")
      : (data.reasons ? String(data.reasons) : "ALERT");
    const rawStatus = String(data.status || "CRITICAL").toUpperCase();
    const isWarn = rawStatus.includes("WARN") && !reasonsStr.toUpperCase().includes("SOS") && !reasonsStr.toUpperCase().includes("SMOKE");
    const msg = data.message ? String(data.message) : "";

    if (sensor) {
      if (data.temp !== undefined && !Number.isNaN(Number(data.temp))) sensor.temp = Number(data.temp);
      if (data.hum !== undefined && !Number.isNaN(Number(data.hum))) sensor.hum = Math.round(Number(data.hum));
      if (data.smoke !== undefined && !Number.isNaN(Number(data.smoke))) sensor.smoke = Math.round(Number(data.smoke));
      sensor.reasons = reasonsStr;
      sensor.rtdbStatus = rawStatus;
      sensor.status = isWarn ? "warn" : "alert";
      updateLiveBar(sensor);
    }

    const targetId = sensor ? sensor.id : id;
    const rt = computeShortestTrail("BASE-01", targetId);
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const displayLabel = msg || alertLabelFor(rawStatus, reasonsStr);

    state.activeAlertId = targetId;
    state.activeRouteId = targetId;
    state.selectedId = targetId;
    state.selectedTrailId = null;

    if (isNew) {
      state.alerts.unshift({
        sensorId: targetId,
        severity: isWarn ? "WARN" : "CRITICAL",
        status: rawStatus,
        reasons: reasonsStr,
        type: rawStatus,
        temp: sensor ? sensor.temp : data.temp,
        hum: sensor ? sensor.hum : data.hum,
        smoke: sensor ? sensor.smoke : data.smoke,
        zone: sensor ? sensor.zone : targetId,
        label: displayLabel,
        km: rt.km,
        etaMin: rt.etaMin,
        time: nowStr,
        acked: false,
        raw: JSON.stringify(data)
      });
    }

    if (state.mode === "guard") {
      alertBanner.classList.remove("hidden");
      alertBanner.classList.toggle("is-warn", isWarn);
      alertSevBadge.textContent = rawStatus;
      alertTime.textContent = nowStr;
      alertSensorId.textContent = targetId;
      alertTypeText.textContent = displayLabel;
      const tVal = sensor ? sensor.temp : (data.temp ?? "—");
      const hVal = sensor ? sensor.hum : (data.hum ?? "—");
      const sVal = sensor ? sensor.smoke : (data.smoke ?? "—");
      alertSub.textContent = `Reasons: ${reasonsStr} · Temp ${tVal}°C · Hum ${hVal}% · Smoke ${sVal} ppm`;
      if (isNew) playAlertTone(!isWarn);
    }

    renderAll();
    if (sensor) fitBounds([DATA.base, sensor], 90);
    return true;
  }

  // Tourist Mode "I'm Lost" SOS controls (2-tap confirm + 15s cooldown + live RTDB status)
  const lostStatusCard = document.getElementById("lost-status-card");
  const lostStatusBadge = document.getElementById("lost-status-badge");
  const lostStatusTime = document.getElementById("lost-status-time");
  const lostStatusCoords = document.getElementById("lost-status-coords");
  const btnImLost = document.getElementById("btn-im-lost");
  const btnMarkFound = document.getElementById("btn-mark-found");

  let lostConfirmTimer = null;
  let lostAwaitingConfirm = false;
  let lostCooldownRemaining = 0;
  let lostCooldownInterval = null;

  function formatLostTime(val) {
    if (!val) return "Just now";
    const num = Number(val);
    const d = !Number.isNaN(num) && num > 1e10 ? new Date(num) : new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function updateLostStatus(data) {
    if (!data || typeof data !== "object") return false;
    const isActive = data.active === true || String(data.active).toLowerCase() === "true" || Number(data.active) === 1;
    if (lostStatusCard) lostStatusCard.classList.toggle("hidden", !isActive);
    if (btnMarkFound) btnMarkFound.classList.toggle("hidden", !isActive);
    if (!isActive) return true;

    const status = String(data.status || "LOST").toUpperCase();
    if (lostStatusBadge) lostStatusBadge.textContent = `${status} · ACTIVE`;
    if (lostStatusTime) lostStatusTime.textContent = formatLostTime(data.updatedAt);

    const hasCoords = data.lat !== null && data.lat !== undefined && data.lng !== null && data.lng !== undefined &&
      !Number.isNaN(Number(data.lat)) && !Number.isNaN(Number(data.lng));
    if (lostStatusCoords) {
      if (hasCoords) {
        const lat = Number(data.lat).toFixed(5);
        const lng = Number(data.lng).toFixed(5);
        const acc = data.accuracyM !== null && data.accuracyM !== undefined && !Number.isNaN(Number(data.accuracyM))
          ? ` (±${Math.round(Number(data.accuracyM))}m)`
          : "";
        lostStatusCoords.textContent = `GPS: ${lat}, ${lng}${acc}`;
      } else {
        lostStatusCoords.textContent = "GPS unavailable (no location fix)";
      }
    }
    return true;
  }

  function startLostCooldown(seconds = 15) {
    lostCooldownRemaining = seconds;
    if (lostCooldownInterval) clearInterval(lostCooldownInterval);
    if (btnImLost) {
      btnImLost.disabled = true;
      btnImLost.classList.remove("is-confirm");
      btnImLost.textContent = `SOS Sent (${lostCooldownRemaining}s)`;
    }
    lostCooldownInterval = setInterval(() => {
      lostCooldownRemaining -= 1;
      if (lostCooldownRemaining <= 0) {
        clearInterval(lostCooldownInterval);
        lostCooldownInterval = null;
        if (btnImLost) {
          btnImLost.disabled = false;
          btnImLost.textContent = "I'm Lost";
        }
      } else if (btnImLost) {
        btnImLost.textContent = `SOS Sent (${lostCooldownRemaining}s)`;
      }
    }, 1000);
  }

  if (btnImLost) {
    btnImLost.addEventListener("click", () => {
      if (lostCooldownRemaining > 0) return;
      if (!lostAwaitingConfirm) {
        lostAwaitingConfirm = true;
        btnImLost.classList.add("is-confirm");
        btnImLost.textContent = "Tap Again to Send SOS";
        clearTimeout(lostConfirmTimer);
        lostConfirmTimer = setTimeout(() => {
          lostAwaitingConfirm = false;
          btnImLost.classList.remove("is-confirm");
          if (lostCooldownRemaining <= 0) btnImLost.textContent = "I'm Lost";
        }, 4000);
        return;
      }

      clearTimeout(lostConfirmTimer);
      lostAwaitingConfirm = false;
      startLostCooldown(15);

      if (window.AndroidBridge && typeof window.AndroidBridge.reportLost === "function") {
        window.AndroidBridge.reportLost();
      } else {
        updateLostStatus({ active: true, status: "LOST", lat: null, lng: null, accuracyM: null, updatedAt: Date.now() });
      }
    });
  }

  if (btnMarkFound) {
    btnMarkFound.addEventListener("click", () => {
      if (window.AndroidBridge && typeof window.AndroidBridge.clearLost === "function") {
        window.AndroidBridge.clearLost();
      } else {
        updateLostStatus({ active: false, status: "FOUND", updatedAt: Date.now() });
      }
    });
  }

  // Public Android WebView JS Bridge
  window.ForestGuard = {
    receiveAlert,
    updateTelemetry,
    updateLatestAlert,
    updateLostStatus,
    setMode,
    selectSensor: id => selectSensor(id, true),
    selectTrail,
    highlightRoute: id => { state.activeRouteId = id; state.selectedId = id; state.selectedTrailId = null; renderAll(); },
    clearAll: () => document.getElementById("btn-clear-alerts").click(),
    getState: () => ({ ...state })
  };

  // Boot — highlight S-07 live sensor directly and populate top live bar
  renderMinimapTrails();
  resizeCanvas();
  updateLiveBar(getSensor("S-07"));
  renderAll();
  resetMapView(true);
  requestAnimationFrame(() => { resizeCanvas(); resetMapView(true); });

  // 3-second slow zoom-out splash screen -> smooth reveal of home map
  const splashEl = document.getElementById("splash-screen");
  if (splashEl) {
    setTimeout(() => {
      splashEl.classList.add("is-leaving");
      setTimeout(() => {
        splashEl.style.display = "none";
      }, 480);
    }, 3000);
  }
})();
