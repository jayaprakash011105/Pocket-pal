// F1Manager: the F1 theme. A straight track runs along the bottom line of the window and an
// F1 car drives left and right on it. The car, the track and the behaviour are customisable
// (settings.f1) and the car is interactive:
//
//   click          burnout (revs against the brakes, smoke, skid marks) then launches
//   double-click   donut
//   drag           pick the car up and move it along the track; flick it to send it off
//   panel          start a race (five lights, three fast laps), pit stop, follow my cursor, ...
//   finish line    lap timer with a saved best lap; the pal cheers as the car passes
//
// It lives inside the extension's shadow-DOM stage (like the Christmas theme), is driven by
// the pals' own frame loop through update(dt) — so there is no second loop and it stops when
// the tab is hidden — and renders into its own small transparent canvas below the pals.
(function (global) {
  const PocketPal = global.PocketPal || (global.PocketPal = {});
  const F1 = PocketPal.F1 || (PocketPal.F1 = {});
  const THREE = global.THREE;

  const TRACK_H = 28; // asphalt height, CSS px
  const KERB_H = 6; // kerb above the asphalt, CSS px
  const STRIP_H = 130; // canvas height: track + room for the car's height
  const BASE_CAR_PX = 170; // car length at size 1
  const TILT = 0.3; // how far the car is tipped towards the viewer so it reads as 3D
  const GROUND = TRACK_H * 0.5; // the centre line: wheels touch here (plus the lane offset), px from the bottom
  const LANE = 4; // the car keeps to a lane either side of the centre line (heading right = near lane)
  const laneFor = (dir) => (dir > 0 ? -LANE : LANE);
  const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10); // zero speed AND acceleration at both ends
  const LIVERY_ORDER = ['ember', 'aurora', 'papaya', 'silver', 'forest'];

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const approach = (cur, target, rate, dt) => cur + (target - cur) * Math.min(1, rate * dt);
  const ease = (t) => t * t * (3 - 2 * t);
  const easeOutBack = (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  const PALETTES = {
    classic: { asphalt: '#3a3d45', grain: 1, kerbA: '#d8231d', kerbB: '#f4f4f1', line: '#f2f2ee', dash: 'rgba(245,245,240,0.9)', exposure: 0.72 },
    night: { asphalt: '#14161f', grain: 0.6, kerbA: '#f5c400', kerbB: '#17171c', line: '#8fdcff', dash: 'rgba(130,215,255,0.85)', exposure: 0.5 },
    desert: { asphalt: '#3b3733', grain: 1.2, kerbA: '#c8552a', kerbB: '#f1dcae', line: '#f3e7c8', dash: 'rgba(250,240,215,0.88)', exposure: 0.78 },
  };

  const PANEL_CSS = `
    .pp-f1-fab { position:absolute; right:12px; bottom:${TRACK_H + KERB_H + 10}px; z-index:240; width:36px; height:36px; border:0; border-radius:50%;
      background:linear-gradient(145deg,#ff3b30,#a30f0a); color:#fff; font-size:17px; line-height:36px; text-align:center; cursor:pointer;
      pointer-events:auto; box-shadow:0 4px 14px rgba(120,10,10,.45), inset 0 1px 0 rgba(255,255,255,.35); opacity:.85; transition:opacity .15s, transform .15s; padding:0; }
    .pp-f1-fab:hover { opacity:1; transform:scale(1.08); }
    .pp-f1-panel { position:absolute; right:12px; bottom:${TRACK_H + KERB_H + 54}px; z-index:241; width:236px; padding:10px; border-radius:18px; pointer-events:auto;
      background:rgba(255,255,255,.97); color:#23242b; box-shadow:0 14px 40px rgba(20,20,40,.3); border:1px solid rgba(225,225,232,.95);
      font:600 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; display:none; flex-direction:column; gap:3px; }
    .pp-f1-panel.open { display:flex; }
    .pp-f1-title { display:flex; align-items:center; justify-content:space-between; padding:2px 4px 6px; font-weight:800; font-size:13px; color:#d10f06; }
    .pp-f1-row { all:unset; box-sizing:border-box; display:flex; align-items:center; gap:9px; padding:8px 9px; border-radius:12px; cursor:pointer; color:#23242b; font:600 13px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
    .pp-f1-row:hover { background:#f3f3f6; }
    .pp-f1-row .pp-f1-ico { width:22px; text-align:center; font-size:16px; }
    .pp-f1-row .pp-f1-state { margin-left:auto; font-size:11px; font-weight:800; color:#7b7d89; }
    .pp-f1-row.on { background:#fde9e8; }
    .pp-f1-row.on .pp-f1-state { color:#d10f06; }
    .pp-f1-slider { display:flex; align-items:center; gap:8px; padding:4px 9px 6px 40px; font-size:11px; color:#7b7d89; }
    .pp-f1-slider input { flex:1; accent-color:#d10f06; height:4px; }
    .pp-f1-hit { position:absolute; z-index:70; pointer-events:auto; cursor:grab; touch-action:none; background:transparent; }
    .pp-f1-hit.drag { cursor:grabbing; }
    .pp-f1-lights { position:absolute; left:50%; bottom:${STRIP_H + 14}px; transform:translateX(-50%); z-index:75; display:none; gap:7px; padding:8px 12px;
      border-radius:14px; background:rgba(18,18,22,.92); box-shadow:0 8px 24px rgba(0,0,0,.35); pointer-events:none; }
    .pp-f1-lights.show { display:flex; }
    .pp-f1-lights i { width:20px; height:20px; border-radius:50%; background:#3a0d0c; box-shadow:inset 0 2px 3px rgba(0,0,0,.6); transition:background .06s; }
    .pp-f1-lights i.on { background:#ff2a1f; box-shadow:0 0 12px #ff2a1f, inset 0 2px 3px rgba(255,255,255,.35); }
    .pp-f1-lights b { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); font:900 20px/1 -apple-system,"Segoe UI",sans-serif; color:#22d36b; opacity:0; text-shadow:0 0 12px #22d36b; }
    .pp-f1-lights.go i { background:#1c3a24; box-shadow:none; }
    .pp-f1-lights.go b { opacity:1; }
    .pp-f1-hud { position:absolute; left:12px; bottom:${TRACK_H + KERB_H + 10}px; z-index:80; display:none; padding:6px 12px; border-radius:999px; pointer-events:none;
      background:rgba(18,18,22,.9); color:#fff; font:700 12.5px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; border-left:4px solid #e10600; box-shadow:0 6px 18px rgba(0,0,0,.3); }
    .pp-f1-hud.show { display:block; }
    .pp-f1-crew { position:absolute; z-index:72; display:none; font-size:26px; line-height:1; pointer-events:none; }
    .pp-f1-crew.show { display:block; }
  `;

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // Sky-and-softbox environment so the glossy paint has something to reflect.
  function buildEnvironment(renderer) {
    const env = new THREE.Scene();
    const geo = new THREE.SphereGeometry(40, 24, 12);
    const colors = [];
    const p = geo.attributes.position;
    const top = new THREE.Color(0x5f9be6);
    const horizon = new THREE.Color(0xf4f6fa);
    const ground = new THREE.Color(0x5f6258);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i += 1) {
      const y = p.getY(i) / 40;
      if (y >= 0) c.copy(horizon).lerp(top, Math.pow(y, 0.6));
      else c.copy(horizon).lerp(ground, Math.min(1, -y * 2.2));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    env.add(dome);
    const boxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.27, 1.2), side: THREE.DoubleSide });
    const mk = (w, h, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), boxMat);
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    mk(26, 9, -8, 24, 10);
    mk(4, 22, 28, 6, 0);
    mk(4, 22, -28, 6, -4);
    mk(18, 3, 0, 8, -30);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(env, 0.02);
    pmrem.dispose();
    geo.dispose();
    dome.material.dispose();
    boxMat.dispose();
    env.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    return rt;
  }

  // The painted strip: asphalt, dashed centre line, edge line, kerb and the finish line.
  // Returns the canvas and its 2D context (kept, so skid marks can be painted on later).
  function paintTrack(widthPx, scale, palette, finishX) {
    const w = Math.max(2, Math.round(widthPx * scale));
    const h = Math.round(STRIP_H * scale);
    const c = createCanvas(w, h);
    const g = c.getContext('2d');
    g.scale(scale, scale);
    g.clearRect(0, 0, widthPx, STRIP_H);

    const asphaltTop = STRIP_H - TRACK_H;
    g.fillStyle = palette.asphalt;
    g.fillRect(0, asphaltTop, widthPx, TRACK_H);
    const rand = rng(7);
    for (let i = 0; i < widthPx * 0.9 * palette.grain; i += 1) {
      g.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.18)';
      g.fillRect(rand() * widthPx, asphaltTop + rand() * TRACK_H, 1.4, 1.4);
    }
    const grad = g.createLinearGradient(0, asphaltTop, 0, STRIP_H);
    grad.addColorStop(0, 'rgba(0,0,0,0.28)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, asphaltTop, widthPx, TRACK_H);
    g.fillStyle = palette.dash;
    const midY = asphaltTop + TRACK_H * 0.5;
    for (let x = 6; x < widthPx; x += 64) g.fillRect(x, midY - 1.5, 34, 3);
    g.fillStyle = palette.line;
    g.fillRect(0, STRIP_H - 4, widthPx, 3);

    // finish line: two columns of black and white squares across the asphalt
    const sq = TRACK_H / 6;
    for (let r = 0; r < 6; r += 1) {
      for (let col = 0; col < 2; col += 1) {
        g.fillStyle = (r + col) % 2 ? '#f6f6f6' : '#111';
        g.fillRect(finishX - sq + col * sq, asphaltTop + r * sq, sq, sq);
      }
    }

    const kerbTop = asphaltTop - KERB_H;
    for (let x = 0, i = 0; x < widthPx; x += 24, i += 1) {
      g.fillStyle = i % 2 ? palette.kerbB : palette.kerbA;
      g.fillRect(x, kerbTop, 24, KERB_H);
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, kerbTop + KERB_H - 1, widthPx, 1);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(0, kerbTop, widthPx, 1);
    return { canvas: c, ctx: g };
  }

  function blobTexture() {
    const c = createCanvas(128, 32);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 16, 0, 64, 16, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.setTransform(1, 0, 0, 0.25, 0, 12);
    g.fillStyle = gr;
    g.fillRect(0, -64, 128, 192);
    return c;
  }

  function puffTexture() {
    const c = createCanvas(64, 64);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const fmtTime = (s) => {
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${r.toFixed(1)}s`;
  };

  function createManager(options) {
    const stage = options.stage;
    const getBounds = options.getBounds;
    const getCfg = () => options.getSettings() || {};
    const reducedMotion = options.reducedMotion || (() => false);
    const noop = () => {};
    const say = options.onSay || noop;
    const act = options.onAct || noop;
    const getPalX = options.getPalX || (() => -1e9);
    const getPointer = options.getPointer || (() => ({ x: 0, y: 0, active: false }));
    const save = options.saveSettings || noop;

    // ---- DOM ----------------------------------------------------------------------------------
    const style = el('style');
    style.textContent = PANEL_CSS;
    stage.appendChild(style);

    const canvas = el('canvas', 'pp-f1-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = `position:absolute;left:0;bottom:0;width:100%;height:${STRIP_H}px;pointer-events:none;z-index:60;display:block;`;
    stage.insertBefore(canvas, stage.firstChild);

    let renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (e) {
      canvas.remove();
      style.remove();
      throw e;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const dpr = Math.min(global.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);

    const hit = el('div', 'pp-f1-hit');
    const lights = el('div', 'pp-f1-lights');
    for (let i = 0; i < 5; i += 1) lights.appendChild(el('i'));
    lights.appendChild(el('b', '', 'GO!'));
    const hud = el('div', 'pp-f1-hud');
    const crew = [el('div', 'pp-f1-crew', '🧑‍🔧'), el('div', 'pp-f1-crew', '🧑‍🔧')];
    const fab = el('button', 'pp-f1-fab', '🏁');
    fab.title = 'F1 controls';
    const panel = el('div', 'pp-f1-panel');
    [hit, lights, hud, crew[0], crew[1], fab, panel].forEach((n) => stage.appendChild(n));

    // ---- Scene ---------------------------------------------------------------------------------
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, 100, STRIP_H, 0, -2000, 2000);
    camera.position.z = 1000;
    const envTarget = buildEnvironment(renderer);
    scene.environment = envTarget.texture;
    scene.add(new THREE.HemisphereLight(0xd4e4ff, 0x6d7258, 0.3));
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.5);
    sun.position.set(-300, 500, 900);
    scene.add(sun);

    const trackMat = new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false });
    const trackMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), trackMat);
    scene.add(trackMesh);
    let trackTexture = null;
    let trackCtx = null;
    let styleKey = '';

    const blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobTexture()), transparent: true, depthWrite: false, toneMapped: false });
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blobMat);
    scene.add(blob);

    // tyre smoke: a ring of sprites
    const puffTex = new THREE.CanvasTexture(puffTexture());
    const puffs = [];
    for (let i = 0; i < 34; i += 1) {
      const m = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0, color: 0xb4b9c4 });
      const s = new THREE.Sprite(m);
      s.visible = false;
      s.position.z = 40;
      scene.add(s);
      puffs.push({ sprite: s, mat: m, age: 99, life: 1, vx: 0, vy: 0, size: 10, grow: 30, a: 0.5 });
    }
    let puffHead = 0;
    function emitPuff(x, y, vx, vy, size, grow, life, alpha) {
      const p = puffs[puffHead];
      puffHead = (puffHead + 1) % puffs.length;
      p.age = 0;
      p.life = life;
      p.vx = vx;
      p.vy = vy;
      p.size = size;
      p.grow = grow;
      p.a = alpha;
      p.sprite.position.set(x, y, 40);
      p.sprite.visible = true;
    }

    // headlight beam (night track only)
    const beamMat = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, color: 0xfff1b8, opacity: 0 });
    const beam = new THREE.Sprite(beamMat);
    beam.position.z = 30;
    scene.add(beam);

    // ---- Car -------------------------------------------------------------------------------------
    const outer = new THREE.Group(); // position + tilt
    const yawGroup = new THREE.Group(); // faces left or right
    outer.add(yawGroup);
    scene.add(outer);
    let car = null;
    let carKey = '';
    function buildCar() {
      const c = getCfg();
      if (car) {
        yawGroup.remove(car.model);
        car.dispose();
      }
      car = F1.CarModel.createCarModel({
        THREE,
        mm: { createCanvas, rng },
        quality: { anisotropy: 4, wheelBlur: true },
        livery: c.livery || 'ember',
        number: c.number,
      });
      yawGroup.add(car.model);
      carKey = `${c.livery}:${c.number}`;
    }
    buildCar();

    // ---- State -------------------------------------------------------------------------------------
    let W = 0;
    let time = 0;
    const run = {
      x: 0, dir: 1, v: 0, a: 0, yaw: 0, phase: 'drive', t: 0, turnDur: 0.95, yawFrom: 0, pitch: 0, steer: 0, top: 0.8,
      launch: 0, lift: 0, spin: { FL: 0, FR: 0, RL: 0, RR: 0 }, swap: [1, 1, 1, 1],
      lane: laneFor(1), turnV: 150, lean: 0,
      pitTime: 0, pitShown: 0,
      drag: { active: false, lastX: 0, lastT: 0, vx: 0, moved: 0, grabDx: 0 },
    };
    const lap = { cross: { 1: -1, '-1': -1 }, last: 0, race: null, banner: 0, bannerText: '' };
    let finishX = 0;
    let lastMarkX = null;
    let marksDirty = false;
    let lastClickAt = 0;
    let lastCheer = -99;
    const wheelKeys = ['FL', 'FR', 'RL', 'RR'];

    const carPx = () => BASE_CAR_PX * clamp(Number(getCfg().size) || 1, 0.6, 1.8);

    function resize(width) {
      W = Math.max(200, Math.round(width));
      renderer.setSize(W, STRIP_H, false);
      camera.right = W;
      camera.updateProjectionMatrix();
      trackMesh.scale.set(W, STRIP_H, 1);
      trackMesh.position.set(W / 2, STRIP_H / 2, -200);
      finishX = Math.round(W / 2);
      paintStrip();
    }

    function paintStrip() {
      styleKey = getCfg().trackStyle || 'classic';
      const palette = PALETTES[styleKey] || PALETTES.classic;
      const painted = paintTrack(W, dpr, palette, finishX);
      trackCtx = painted.ctx;
      if (trackTexture) trackTexture.dispose();
      trackTexture = new THREE.CanvasTexture(painted.canvas);
      trackTexture.encoding = THREE.sRGBEncoding;
      trackTexture.minFilter = THREE.LinearFilter;
      trackTexture.generateMipmaps = false;
      trackMat.map = trackTexture;
      trackMat.needsUpdate = true;
      renderer.toneMappingExposure = palette.exposure;
      lastMarkX = null;
    }

    // skid marks are painted onto the track texture, along both rear tyres
    function paintMarks(x0, x1, heavy) {
      if (!trackCtx || getCfg().skidMarks === false) return;
      const yMid = STRIP_H - (GROUND + run.lane);
      // half the track width of the car, projected through the tilt
      const off = carPx() * 0.142 * Math.sin(TILT);
      trackCtx.strokeStyle = heavy ? 'rgba(0,0,0,0.85)' : 'rgba(0,0,0,0.6)';
      trackCtx.lineWidth = heavy ? 3.8 : 2.8;
      trackCtx.lineCap = 'round';
      [-1, 1].forEach((s) => {
        trackCtx.beginPath();
        trackCtx.moveTo(x0, yMid + s * off);
        trackCtx.lineTo(x1 + 0.01, yMid + s * off);
        trackCtx.stroke();
      });
      marksDirty = true;
    }

    function startLeg() {
      run.top = 0.7 + Math.random() * 0.3;
    }

    const setPhase = (p) => {
      run.phase = p;
      run.t = 0;
    };

    // ---- Actions (the panel, the car itself and the page all use these) --------------------------------
    const busy = () => run.phase === 'pit' || run.phase === 'grid';

    function burnout() {
      if (busy() || run.phase === 'burnout') return;
      setPhase('burnout');
      lastMarkX = null;
      if (getCfg().cheer !== false) say(pick(['Whoa!', 'Smoke show!', 'Hold on!']));
    }

    function donut() {
      if (busy()) return;
      setPhase('donut');
      run.yawFrom = run.yaw;
      lastMarkX = null;
      if (getCfg().cheer !== false) say('Donuts!');
    }

    function pitStop() {
      if (busy()) return;
      setPhase('pit');
      run.pitTime = 0;
      run.pitShown = 0;
      run.swap = [1, 1, 1, 1];
      if (getCfg().cheer !== false) say('Box, box!');
    }

    function startRace() {
      if (busy()) return;
      setPhase('grid');
      lap.race = null;
      lap.banner = 0;
    }

    function cycleLivery() {
      const cur = LIVERY_ORDER.indexOf(getCfg().livery);
      save({ livery: LIVERY_ORDER[(cur + 1) % LIVERY_ORDER.length] });
    }

    // ---- Hit-box: click, double-click, drag ---------------------------------------------------------------
    hit.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || busy()) return;
      hit.setPointerCapture(e.pointerId);
      hit.classList.add('drag');
      const d = run.drag;
      d.active = true;
      d.lastX = e.clientX;
      d.lastT = performance.now();
      d.vx = 0;
      d.moved = 0;
      d.grabDx = run.x - e.clientX;
      e.preventDefault();
    });
    hit.addEventListener('pointermove', (e) => {
      const d = run.drag;
      if (!d.active) return;
      const now = performance.now();
      const dx = e.clientX - d.lastX;
      d.moved += Math.abs(dx);
      if (d.moved > 6 && run.phase !== 'drag') {
        setPhase('drag');
        lastMarkX = null;
      }
      if (run.phase === 'drag') {
        const dtMs = Math.max(1, now - d.lastT);
        d.vx = approach(d.vx, (dx / dtMs) * 1000, 0.5, 1);
        const S = carPx();
        run.x = clamp(e.clientX + d.grabDx, S * 0.55, W - S * 0.55);
      }
      d.lastX = e.clientX;
      d.lastT = now;
    });
    const endDrag = (e) => {
      const d = run.drag;
      if (!d.active) return;
      d.active = false;
      hit.classList.remove('drag');
      try {
        hit.releasePointerCapture(e.pointerId);
      } catch (err) {
        // already released
      }
      if (run.phase === 'drag') {
        // a flick sends the car off in that direction with the flick's speed
        const flick = Math.abs(d.vx) > 140;
        if (flick) {
          run.dir = d.vx > 0 ? 1 : -1;
          run.v = clamp(Math.abs(d.vx), 0, 700);
        } else {
          run.v = 0;
        }
        setPhase('drive');
        startLeg();
        if (flick && getCfg().cheer !== false) say(pick(['Flick!', 'Off you go!']));
      } else {
        // a click, or a quick double-click
        const now = performance.now();
        if (now - lastClickAt < 340) {
          lastClickAt = 0;
          donut();
        } else {
          lastClickAt = now;
          burnout();
        }
      }
    };
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);

    // ---- Panel --------------------------------------------------------------------------------------------------
    // what the panel displays; it is redrawn when this changes (the saved setting arrives a
    // moment after a click, so redrawing straight away would still show the old value)
    const panelKey = () => {
      const c = getCfg();
      return [c.behavior, c.lapTimer, c.pets, c.livery, c.speed].join('|');
    };
    let shownPanelKey = '';

    function buildPanel() {
      const c = getCfg();
      shownPanelKey = panelKey();
      panel.textContent = '';
      const title = el('div', 'pp-f1-title');
      title.appendChild(el('span', '', 'F1 controls'));
      panel.appendChild(title);
      const row = (ico, label, onClick, state, on) => {
        const b = el('button', `pp-f1-row${on ? ' on' : ''}`);
        b.appendChild(el('span', 'pp-f1-ico', ico));
        b.appendChild(el('span', '', label));
        if (state) b.appendChild(el('span', 'pp-f1-state', state));
        b.addEventListener('click', () => {
          onClick();
          buildPanel();
        });
        panel.appendChild(b);
      };
      const close = () => panel.classList.remove('open');
      row('🚦', 'Start a race', () => { close(); startRace(); });
      row('🔧', 'Pit stop', () => { close(); pitStop(); });
      row('💨', 'Burnout', () => { close(); burnout(); });
      row('🌀', 'Donut', () => { close(); donut(); });
      row('🎯', 'Follow my cursor', () => save({ behavior: c.behavior === 'follow' ? 'patrol' : 'follow' }), c.behavior === 'follow' ? 'ON' : 'OFF', c.behavior === 'follow');
      row('⏱️', 'Lap timer', () => save({ lapTimer: c.lapTimer === false }), c.lapTimer !== false ? 'ON' : 'OFF', c.lapTimer !== false);
      row('🐾', 'Show my pal', () => save({ pets: c.pets === false }), c.pets !== false ? 'ON' : 'OFF', c.pets !== false);
      row('🎨', 'Change livery', () => cycleLivery(), (c.livery || 'ember').toUpperCase());
      const sl = el('div', 'pp-f1-slider');
      sl.appendChild(el('span', '', 'Speed'));
      const range = el('input');
      range.type = 'range';
      range.min = '0.5';
      range.max = '1.6';
      range.step = '0.05';
      range.value = String(c.speed || 1);
      range.addEventListener('change', () => save({ speed: Number(range.value) }));
      sl.appendChild(range);
      panel.appendChild(sl);
      if (options.openOptions) row('⚙️', 'More options', () => { close(); options.openOptions('f1'); });
    }
    fab.addEventListener('click', () => {
      buildPanel();
      panel.classList.toggle('open');
    });

    // ---- Per-frame -------------------------------------------------------------------------------------------------
    function showBanner(text, seconds) {
      lap.bannerText = text;
      lap.banner = seconds;
    }

    function handleCrossing(prevX, x) {
      if (!((prevX < finishX && x >= finishX) || (prevX > finishX && x <= finishX))) return;
      const d = x >= prevX ? 1 : -1;
      const c = getCfg();
      const before = lap.cross[d];
      lap.cross[d] = time;
      if (before >= 0) {
        const lapTime = time - before;
        lap.last = lapTime;
        const best = Number(c.bestLap) || 0;
        if (lapTime > 3 && (!best || lapTime < best)) {
          save({ bestLap: Math.round(lapTime * 100) / 100 });
          if (best && c.cheer !== false) say('New best lap!');
        }
      }
      // race laps: crossings in the race's direction
      if (lap.race && d === lap.race.dir) {
        lap.race.count += 1;
        if (lap.race.count > 1) lap.race.lap = lap.race.count - 1;
        if (lap.race.lap >= lap.race.total) {
          showBanner(`🏆 Finished  ${fmtTime(time - lap.race.startedAt)}`, 5);
          lap.race = null;
          if (c.cheer !== false) {
            say('Winner!');
            act('dance');
          }
        }
      }
    }

    // A U-turn that keeps its speed: the nose swings round on an eased curve while the car
    // keeps rolling, and it crosses to the other lane (see update(), the 'turn' phase).
    function beginTurn(speedAlong, duration) {
      run.turnV = speedAlong;
      run.turnDur = duration;
      setPhase('turn'); // the speed is eased towards turnV during the turn, never set in one step
    }

    function drive(dt, S, c, speed) {
      const margin = S * 0.7 + 18;
      const left = margin;
      const right = W - margin;
      const slow = reducedMotion() ? 0.45 : 1;
      const boost = lap.race ? 1.35 : 1;
      const vMax = 430 * run.top * speed * slow * boost;
      const decel = 1000;
      const accel = 640 * slow * (run.launch > 0 ? 1.7 : 1) * (lap.race ? 1.25 : 1);
      let vt;
      const pointer = getPointer();
      if (c.behavior === 'follow' && pointer.active) {
        const tx = clamp(pointer.x, left, right);
        const dx = tx - run.x;
        const adx = Math.abs(dx);
        const wantDir = dx >= 0 ? 1 : -1;
        if (adx < 14) {
          vt = 0; // arrived: wait for the cursor to move
        } else if (wantDir !== run.dir) {
          // the cursor is behind the car: swing round in a U-turn without stopping, then chase it
          beginTurn(Math.max(run.v, 130), 1.4);
          return;
        } else {
          vt = Math.min(vMax, Math.sqrt(2 * decel * Math.max(0, adx - 10)));
        }
      } else {
        // slow down to turning speed, then start the U-turn early enough that the swing
        // out (the car travels on while it curves round) ends at the edge, not beyond it
        const turnV = 150 * clamp(speed, 0.7, 1.3) * slow;
        const turnDur = 1.7;
        const turnDist = 0.42 * turnV * turnDur;
        const toEdge = run.dir > 0 ? right - run.x : run.x - left;
        // plan to be down to turn speed a little before the turn point, braking gently (80% of
        // what the brakes can do) so the lag in the throttle never leaves the car arriving fast
        vt = Math.min(vMax, Math.sqrt(2 * decel * 0.8 * Math.max(0, toEdge - turnDist * 1.8)) + turnV);
        // the swing out is proportional to the speed the turn is entered at, so start it from
        // the car's real speed: a car arriving a little fast simply turns a little earlier
        const swing = 0.42 * clamp(run.v, 60, 400) * turnDur;
        // normally wait until the car has slowed to turn speed; only if it is still fast and
        // nearly out of track does it turn regardless
        if (toEdge <= swing + 2 && (run.v <= turnV * 1.3 || toEdge <= turnDist * 0.6)) {
          beginTurn(clamp(run.v, 60, 400), turnDur);
          return;
        }
      }
      run.a = clamp((vt - run.v) / 0.18, -decel, accel);
      run.v = Math.max(0, run.v + run.a * dt);
      run.x += run.dir * run.v * dt;
      run.x = clamp(run.x, left - 4, right + 4);
    }

    function update(dt) {
      if (!renderer) return;
      const bounds = getBounds();
      const c = getCfg();
      if (!W || Math.abs(bounds.width - W) > 1) {
        const first = !W;
        resize(bounds.width);
        if (first) {
          run.x = W * 0.3;
          startLeg();
        }
      }
      if ((c.trackStyle || 'classic') !== styleKey) paintStrip();
      if (panel.classList.contains('open') && panelKey() !== shownPanelKey) buildPanel();
      if (`${c.livery}:${c.number}` !== carKey) buildCar();
      time += dt;
      const S = carPx();
      const speed = clamp(Number(c.speed) || 1, 0.4, 2);
      const prevX = run.x;
      run.launch = Math.max(0, run.launch - dt);
      let smokeRate = 0; // puffs per second from the rear tyres
      let rearSpin = false;
      let marking = false;

      switch (run.phase) {
        case 'drive':
          drive(dt, S, c, speed);
          if (run.launch > 0 && run.v > 20) {
            smokeRate = 26;
            rearSpin = run.launch > 0.35;
            marking = true;
          }
          break;
        case 'turn': {
          // The heading angle phi goes 0 -> 180 degrees on a smooth curve (no jerk at the start or
          // the end). The car keeps its speed along its heading, so while it is still pointing
          // mostly forward it carries on outwards and then comes back: the swing out and back
          // cancel exactly, so it ends where it began, now heading the other way.
          const prev = clamp(run.t, 0, 1);
          run.t += dt / run.turnDur;
          const t = clamp(run.t, 0, 1);
          const phi = smoother(t) * Math.PI;
          const phiPrev = smoother(prev) * Math.PI;
          const base = run.dir > 0 ? 0 : Math.PI;
          run.yaw = base + phi; // always the same sense of rotation
          const vPrev = run.v;
          run.v = approach(run.v, run.turnV, 5, dt); // a car that starts the turn slowly picks speed up smoothly
          run.x += run.dir * Math.cos((phi + phiPrev) / 2) * run.v * dt;
          run.x = clamp(run.x, carPx() * 0.55, W - carPx() * 0.55);
          run.a = (run.v - vPrev) / Math.max(dt, 1e-3);
          // steer into the turn, lean the body out of it, cross to the other lane
          const arc = Math.sin(phi);
          run.steer = 0.42 * arc;
          run.lean = 0.05 * arc;
          run.lane = laneFor(run.dir) + (laneFor(-run.dir) - laneFor(run.dir)) * smoother(t);
          if (t >= 1) {
            run.dir = -run.dir;
            run.yaw = run.dir > 0 ? 0 : Math.PI;
            run.lane = laneFor(run.dir);
            setPhase('drive');
            run.steer = 0;
            run.lean = 0;
            startLeg();
          }
          break;
        }
        case 'burnout':
          run.t += dt;
          run.v = approach(run.v, 0, 5, dt);
          run.x += run.dir * run.v * dt;
          run.a = approach(run.a, 0, 8, dt);
          rearSpin = true;
          smokeRate = 70;
          marking = true;
          if (run.t > 1.0) {
            run.launch = 0.9;
            run.v = 40;
            setPhase('drive');
            startLeg();
            run.top = 1;
          }
          break;
        case 'donut': {
          run.t += dt;
          const t = clamp(run.t / 1.5, 0, 1);
          run.yaw = run.yawFrom + ease(t) * Math.PI * 4;
          run.steer = 0.45;
          run.v = approach(run.v, 0, 4, dt);
          run.x += run.dir * run.v * dt;
          rearSpin = true;
          smokeRate = 80;
          marking = true;
          if (t >= 1) {
            run.yaw = run.dir > 0 ? 0 : Math.PI;
            run.steer = 0;
            run.launch = 0.5;
            run.v = 30;
            setPhase('drive');
            startLeg();
          }
          break;
        }
        case 'drag': {
          const vx = run.drag.vx;
          if (Math.abs(vx) > 60) run.dir = vx > 0 ? 1 : -1;
          const want = run.dir > 0 ? 0 : Math.PI;
          // turn the nose the way it is being dragged, by the short way round
          const diff = ((want - run.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          run.yaw += diff * Math.min(1, dt * 12);
          run.v = Math.abs(vx) * 0.9;
          run.a = 0;
          run.steer = 0;
          break;
        }
        case 'pit': {
          run.pitTime += dt;
          const stopT = 0.7;
          if (run.pitTime < stopT) {
            run.v = approach(run.v, 0, 7, dt);
            run.x += run.dir * run.v * dt;
            run.a = -600;
          } else {
            run.v = 0;
            run.a = 0;
            const T = run.pitTime - stopT;
            run.lift = approach(run.lift, T < 2.1 ? 1 : 0, 14, dt);
            // each tyre is swapped in turn: it shrinks away, then pops back
            for (let i = 0; i < 4; i += 1) {
              const u = clamp((T - (0.5 + i * 0.35)) / 0.3, 0, 1);
              run.swap[i] = u <= 0 ? 1 : u < 0.35 ? 1 - u / 0.35 : clamp(easeOutBack((u - 0.35) / 0.65), 0, 1.15);
            }
            run.pitShown = clamp(T - 0.25, 0, 1.95);
            if (T > 2.5) {
              run.lift = 0;
              run.swap = [1, 1, 1, 1];
              run.launch = 1.0;
              run.v = 30;
              showBanner(`🔧 Pit stop  ${run.pitShown.toFixed(1)}s`, 3);
              if (c.cheer !== false) say('Go go go!');
              setPhase('drive');
              startLeg();
              run.top = 1;
            }
          }
          break;
        }
        case 'grid': {
          run.t += dt;
          run.v = approach(run.v, 0, 8, dt);
          run.x += run.dir * run.v * dt;
          run.a = 0;
          const on = run.t < 0.5 ? 0 : Math.min(5, Math.floor((run.t - 0.5) / 0.6) + 1);
          const goAt = 0.5 + 5 * 0.6 + 0.8;
          lights.classList.add('show');
          lights.classList.toggle('go', run.t >= goAt);
          Array.from(lights.children).forEach((n, i) => {
            if (n.tagName === 'I') n.classList.toggle('on', i < on && run.t < goAt);
          });
          if (run.t >= goAt) {
            run.top = 1;
            run.launch = 1.0;
            run.v = 40;
            lap.race = { dir: run.dir, count: 0, lap: 0, total: 3, startedAt: time };
            lap.cross = { 1: -1, '-1': -1 };
            setPhase('drive');
            if (c.cheer !== false) say('Lights out!');
            setTimeout(() => lights.classList.remove('show', 'go'), 700);
          }
          break;
        }
        default:
          break;
      }
      if (run.phase !== 'turn' && run.phase !== 'donut' && run.phase !== 'drag') run.steer = approach(run.steer, 0, 10, dt);
      if (run.phase !== 'pit') run.lift = approach(run.lift, 0, 10, dt);
      if (run.phase !== 'turn') {
        // outside a U-turn the car settles into the lane for its direction (this also eases a
        // car that has been dragged or flicked the other way)
        run.lane = approach(run.lane, laneFor(run.dir), 7, dt);
        run.lean = approach(run.lean, 0, 8, dt);
      }
      const gY = GROUND + run.lane; // where the wheels touch right now, px from the bottom

      // laps, race laps, the pal watching
      if (run.phase === 'drive' || run.phase === 'pit' || run.phase === 'drag') handleCrossing(prevX, run.x);
      if (c.cheer !== false && run.phase === 'drive' && run.v > 260 && Math.abs(run.x - getPalX()) < 70 && time - lastCheer > 9) {
        lastCheer = time;
        say(pick(['Vroom!', 'So fast!', 'Go go go!', '🏎️💨']));
        if (Math.random() < 0.4) act('wave');
      }

      // ---- visuals ------------------------------------------------------------------------------------
      const rPx = 0.36 * car.K * S;
      const omega = run.v / rPx;
      const rearOmega = rearSpin ? 60 : omega;
      wheelKeys.forEach((k, i) => {
        const w = car.wheels[k];
        const o = k[0] === 'R' ? Math.max(omega, rearOmega) : omega;
        run.spin[k] -= Math.min(o * dt, 0.95); // capped per frame so wheels never strobe backwards
        w.spin.rotation.z = run.spin[k];
        w.carrier.scale.setScalar(run.phase === 'pit' ? Math.max(0.001, run.swap[i]) : 1);
      });
      car.setWheelBlur(clamp((Math.max(omega, rearOmega) - 45) / 150, 0, 0.8));
      car.wheels.FL.steer.rotation.y = run.steer;
      car.wheels.FR.steer.rotation.y = run.steer;

      // squat on the throttle, dive under braking
      run.pitch = approach(run.pitch, clamp(run.a / 640, -1, 1) * 0.045 + (rearSpin ? 0.03 : 0), 9, dt);
      car.body.rotation.z = run.pitch;
      car.body.rotation.x = run.lean;
      car.body.position.y = car.dims.pivotY + run.lift * 0.07;
      car.setBrakeGlow(clamp(-run.a / 1000, 0, 1) + (run.phase === 'burnout' ? 0.6 : 0));
      car.updateArms();

      const shakeX = run.phase === 'burnout' ? (Math.random() - 0.5) * 2.2 : 0;
      const shakeY = run.phase === 'burnout' ? (Math.random() - 0.5) * 1.4 : 0;
      outer.scale.setScalar(S);
      outer.position.set(run.x + shakeX, gY + shakeY, 0);
      outer.rotation.x = TILT;
      yawGroup.rotation.y = run.yaw;
      blob.position.set(run.x, gY - 2, -50);
      blob.scale.set(S * 1.15, 18, 1);

      // smoke + skid marks from the rear tyres
      const rearX = run.x - (run.dir > 0 ? 1 : -1) * S * 0.33;
      if (c.smoke !== false && smokeRate > 0) {
        const n = smokeRate * dt;
        const count = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
        for (let i = 0; i < count; i += 1) {
          emitPuff(
            rearX + (Math.random() - 0.5) * 8, gY + 4 + Math.random() * 6,
            -run.dir * (20 + Math.random() * 40), 12 + Math.random() * 20,
            14 + Math.random() * 8, 40 + Math.random() * 24, 0.9 + Math.random() * 0.6, 0.62,
          );
        }
      }
      if (marking) {
        const fromX = lastMarkX == null ? rearX : lastMarkX;
        if (Math.abs(rearX - fromX) > 2 || run.phase === 'burnout' || run.phase === 'donut') {
          paintMarks(fromX, rearX, run.phase === 'burnout');
          lastMarkX = rearX;
        }
      } else {
        lastMarkX = null;
      }
      if (marksDirty && Math.floor(time * 20) !== Math.floor((time - dt) * 20)) {
        trackTexture.needsUpdate = true; // re-upload the strip at most 20 times a second
        marksDirty = false;
      }
      puffs.forEach((p) => {
        if (p.age >= p.life) {
          if (p.sprite.visible) {
            p.sprite.visible = false;
            p.mat.opacity = 0;
          }
          return;
        }
        p.age += dt;
        const t = p.age / p.life;
        p.sprite.position.x += p.vx * dt;
        p.sprite.position.y += p.vy * dt;
        p.vx *= 1 - 2 * dt;
        const sz = p.size + p.grow * t;
        p.sprite.scale.set(sz, sz, 1);
        p.mat.opacity = p.a * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85);
      });

      // headlights on the night track
      beamMat.opacity = (c.trackStyle || 'classic') === 'night' ? 0.5 : 0;
      beam.position.set(run.x + (run.dir > 0 ? 1 : -1) * S * 0.78, gY + S * 0.11, 30);
      beam.scale.set(S * 1.1, S * 0.3, 1);

      // DOM that follows the car
      hit.style.left = `${run.x - S * 0.58}px`;
      hit.style.bottom = `${gY - 8}px`;
      hit.style.width = `${S * 1.16}px`;
      hit.style.height = `${S * 0.4}px`;
      hit.style.display = busy() ? 'none' : 'block';
      const crewOn = run.phase === 'pit' && run.pitTime > 0.45 && run.pitTime < 3.1;
      crew.forEach((n, i) => {
        n.classList.toggle('show', crewOn);
        if (crewOn) {
          const side = i === 0 ? 1 : -1;
          n.style.left = `${run.x + run.dir * side * S * 0.52 - 13}px`;
          n.style.bottom = `${gY - 2 + Math.abs(Math.sin(time * 14 + i * 2)) * 7}px`;
        }
      });

      // HUD: race / pit stop / lap timer
      lap.banner = Math.max(0, lap.banner - dt);
      let hudText = '';
      if (run.phase === 'pit' && run.pitTime > 0.95) hudText = `🔧 PIT STOP  ${run.pitShown.toFixed(1)}s`;
      else if (lap.race) hudText = `🏁 RACE  lap ${Math.min(lap.race.total, lap.race.lap + 1)}/${lap.race.total}  ${fmtTime(time - lap.race.startedAt)}`;
      else if (lap.banner > 0) hudText = lap.bannerText;
      else if (c.lapTimer !== false && lap.last > 0) hudText = `⏱ Lap ${fmtTime(lap.last)}${c.bestLap ? `  ·  Best ${fmtTime(c.bestLap)}` : ''}`;
      if (hud.textContent !== hudText) hud.textContent = hudText;
      hud.classList.toggle('show', !!hudText);

      renderer.render(scene, camera);
    }

    function dispose() {
      if (!renderer) return;
      car.dispose();
      scene.remove(outer);
      [blob, trackMesh].forEach((m) => {
        scene.remove(m);
        m.geometry.dispose();
      });
      trackMat.dispose();
      if (trackTexture) trackTexture.dispose();
      blobMat.map.dispose();
      blobMat.dispose();
      puffs.forEach((p) => p.mat.dispose());
      puffTex.dispose();
      beamMat.dispose();
      envTarget.dispose();
      scene.environment = null;
      renderer.renderLists.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss(); // hand the GPU context back at once
      } catch (e) {
        // already lost
      }
      renderer = null;
      [canvas, hit, lights, hud, crew[0], crew[1], fab, panel, style].forEach((n) => n.remove());
    }

    return {
      update, dispose, floorRaise: TRACK_H + KERB_H - 6, state: run,
      actions: { burnout, donut, pitStop, startRace, cycleLivery },
    };
  }

  F1.createManager = createManager;
  F1.LIVERIES = LIVERY_ORDER;
})(window);
