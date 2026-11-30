// CarModel: an original Formula-style single-seater built entirely from code
// (no external model file). Dimensions are real metres; the whole car is wrapped in
// a group scaled by K so 1 world unit ~ 5.5 m.
//
// Node contract (so a hand-modelled GLB can replace this procedural car later —
// give the glTF nodes these names and map them into the same structure):
//   body            pivot that pitches / rolls / heaves with the suspension
//   wheel_FL/FR/RL/RR   carrier nodes at the wheel centres (y = tyre radius)
//     steer_*       yaw pivot (front wheels steer)
//     spin_*        rotates about the axle (local Z)
//   brakeDisc_*     child of spin_*, material gets emissive when braking
//
// Axes: +X forward, +Y up, +Z to the car's right.
(function (global) {
  const PocketPal = global.PocketPal || (global.PocketPal = {});
  const R = PocketPal.F1 || (PocketPal.F1 = {});

  const K = 1 / 5.5;

  const LIVERIES = {
    aurora: { primary: '#4a35e8', secondary: '#ff7a1a', trim: '#ffffff', number: '07', helmet: '#ffffff', helmetAccent: '#ff7a1a' },
    ember: { primary: '#e23b24', secondary: '#ffd23f', trim: '#ffffff', number: '19', helmet: '#fff7e0', helmetAccent: '#1f1f24' },
    papaya: { primary: '#ff8a00', secondary: '#0a5cff', trim: '#ffffff', number: '4', helmet: '#ffffff', helmetAccent: '#0a5cff' },
    silver: { primary: '#c3c9d3', secondary: '#00a79d', trim: '#15181d', number: '44', helmet: '#15181d', helmetAccent: '#00a79d' },
    forest: { primary: '#0d6b3d', secondary: '#ffd23f', trim: '#ffffff', number: '3', helmet: '#ffffff', helmetAccent: '#ffd23f' },
  };

  function createCarModel(ctx) {
    const { THREE, mm, quality } = ctx;
    const livery = LIVERIES[ctx.livery] || LIVERIES.ember;
    const numberText = String(ctx.number || livery.number).slice(0, 2);
    const owned = [];
    const own = (o) => {
      owned.push(o);
      return o;
    };

    // ---- Dimensions (metres) ---------------------------------------------------
    const D = {
      frontX: 1.8,
      rearX: -1.8,
      trackF: 1.62,
      trackR: 1.56,
      rF: 0.33,
      rR: 0.36,
      wF: 0.305,
      wR: 0.4,
      rimF: 0.215,
      rimR: 0.23,
      pivotY: 0.25,
    };
    D.wheelbase = D.frontX - D.rearX;

    // ---- Materials ----------------------------------------------------------------
    function canvas(w, h) {
      return mm.createCanvas(w, h);
    }
    function tex(c, linear) {
      const t = own(new THREE.CanvasTexture(c));
      t.encoding = linear ? THREE.LinearEncoding : THREE.sRGBEncoding;
      t.anisotropy = Math.min(quality.anisotropy, 4);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    }

    function liveryTexture() {
      const c = canvas(512, 256);
      const g = c.getContext('2d');
      g.fillStyle = livery.primary;
      g.fillRect(0, 0, 512, 256);
      // centre stripe (v wraps top <-> bottom of the canvas) and side flashes
      g.fillStyle = livery.secondary;
      g.fillRect(0, 0, 512, 14);
      g.fillRect(0, 242, 512, 14);
      g.fillStyle = livery.trim;
      g.fillRect(0, 18, 512, 5);
      g.fillRect(0, 233, 512, 5);
      g.fillStyle = livery.secondary;
      g.beginPath();
      g.moveTo(0, 120); g.lineTo(380, 96); g.lineTo(512, 100); g.lineTo(512, 118); g.lineTo(380, 116); g.lineTo(0, 140);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(0, 150); g.lineTo(380, 176); g.lineTo(512, 172); g.lineTo(512, 154); g.lineTo(380, 158); g.lineTo(0, 130);
      g.closePath();
      g.fill();
      return c;
    }

    function carbonTexture() {
      const c = canvas(64, 64);
      const g = c.getContext('2d');
      g.fillStyle = '#17181b';
      g.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 8; x += 1) {
          g.fillStyle = (x + y) % 2 ? '#202226' : '#101113';
          g.fillRect(x * 8, y * 8, 8, 8);
          g.strokeStyle = 'rgba(255,255,255,0.05)';
          g.beginPath();
          g.moveTo(x * 8, y * 8 + ((x + y) % 2 ? 8 : 0));
          g.lineTo(x * 8 + 8, y * 8 + ((x + y) % 2 ? 0 : 8));
          g.stroke();
        }
      }
      return c;
    }

    function tyreTexture() {
      const c = canvas(256, 128);
      const g = c.getContext('2d');
      g.fillStyle = '#141414';
      g.fillRect(0, 0, 256, 128);
      const rand = mm.rng(9);
      for (let i = 0; i < 700; i += 1) {
        g.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
        g.fillRect(rand() * 256, rand() * 128, 1, 1);
      }
      // compound stripe + a mark that only covers part of the circumference, so
      // the wheel's rotation is readable
      g.fillStyle = livery.secondary;
      g.fillRect(0, 22, 256, 5);
      g.fillRect(0, 101, 256, 5);
      g.fillStyle = '#f2f2f2';
      g.fillRect(8, 36, 70, 12);
      g.font = '700 11px "Segoe UI", Arial, sans-serif';
      g.fillStyle = '#d9d9d9';
      g.fillText('PP  SOFT', 90, 46);
      g.fillStyle = '#f2f2f2';
      g.fillRect(8, 80, 70, 12);
      return c;
    }

    function rimTexture() {
      const c = canvas(256, 256);
      const g = c.getContext('2d');
      g.clearRect(0, 0, 256, 256);
      // dark wheel cover with five open slots (alpha) so the brake disc shows through
      g.fillStyle = '#26282d';
      g.beginPath();
      g.arc(128, 128, 126, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = livery.secondary;
      g.lineWidth = 6;
      g.beginPath();
      g.arc(128, 128, 116, 0, Math.PI * 2);
      g.stroke();
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        g.beginPath();
        g.arc(128, 128, 100, a, a + 0.85);
        g.arc(128, 128, 48, a + 0.85, a, true);
        g.closePath();
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#c9a45b';
      g.beginPath();
      g.arc(128, 128, 22, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.beginPath();
      g.arc(128, 128, 7, 0, Math.PI * 2);
      g.fill();
      return c;
    }

    function blurTexture() {
      const c = canvas(128, 128);
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 8, 64, 64, 64);
      gr.addColorStop(0, 'rgba(20,20,22,0.15)');
      gr.addColorStop(0.55, 'rgba(18,18,20,0.55)');
      gr.addColorStop(1, 'rgba(10,10,12,0.85)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(64, 64, 63, 0, Math.PI * 2);
      g.fill();
      return c;
    }

    function helmetTexture() {
      const c = canvas(128, 64);
      const g = c.getContext('2d');
      g.fillStyle = livery.helmet;
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = livery.helmetAccent;
      g.fillRect(0, 8, 128, 12);
      g.fillRect(0, 36, 128, 5);
      return c;
    }

    function numberTexture() {
      const c = canvas(128, 64);
      const g = c.getContext('2d');
      g.clearRect(0, 0, 128, 64);
      g.font = '900 54px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 8;
      g.strokeStyle = livery.primary;
      g.strokeText(numberText, 64, 34);
      g.fillStyle = livery.trim;
      g.fillText(numberText, 64, 34);
      return c;
    }

    const liveryTex = tex(liveryTexture());
    const carbonTex = tex(carbonTexture());
    carbonTex.repeat.set(6, 6);
    const tyreTex = tex(tyreTexture());
    const rimTex = tex(rimTexture());
    const blurTex = tex(blurTexture());
    const helmetTex = tex(helmetTexture());
    const numberTex = tex(numberTexture());
    [blurTex, rimTex, numberTex].forEach((t) => {
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    });

    const paint = own(new THREE.MeshPhysicalMaterial({
      map: liveryTex, roughness: 0.34, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.0,
    }));
    const paintPlain = own(new THREE.MeshPhysicalMaterial({
      color: livery.primary, roughness: 0.34, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.0,
    }));
    const accent = own(new THREE.MeshStandardMaterial({ color: livery.secondary, roughness: 0.42, metalness: 0.15, envMapIntensity: 0.45 }));
    const carbon = own(new THREE.MeshStandardMaterial({ map: carbonTex, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.5 }));
    const carbonDark = own(new THREE.MeshStandardMaterial({ color: 0x0e0f11, roughness: 0.5, metalness: 0.4, envMapIntensity: 0.7 }));
    const titanium = own(new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.2 }));
    const burnt = own(new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.28, metalness: 1, envMapIntensity: 1.2 }));
    const rubber = own(new THREE.MeshStandardMaterial({ map: tyreTex, roughness: 0.92, metalness: 0, envMapIntensity: 0.25 }));
    const visor = own(new THREE.MeshPhysicalMaterial({ color: 0x07090c, roughness: 0.08, metalness: 0.6, clearcoat: 1, envMapIntensity: 1.6 }));
    const helmetMat = own(new THREE.MeshPhysicalMaterial({ map: helmetTex, roughness: 0.25, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.1 }));
    const rimMat = own(new THREE.MeshStandardMaterial({ map: rimTex, transparent: true, alphaTest: 0.4, roughness: 0.4, metalness: 0.8, envMapIntensity: 1, side: THREE.DoubleSide }));
    const rimBarrel = own(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.45, metalness: 0.8 }));
    const nutMat = own(new THREE.MeshStandardMaterial({ color: 0xc9a45b, roughness: 0.3, metalness: 1 }));
    const armMat = own(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5, metalness: 0.6 }));
    const decalMat = own(new THREE.MeshBasicMaterial({ map: numberTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const rearLampMat = own(new THREE.MeshStandardMaterial({ color: 0x300606, emissive: 0xff1010, emissiveIntensity: 0.25, roughness: 0.4 }));
    const blurMat = own(new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));

    // ---- Geometry helpers ----------------------------------------------------------------
    function geo(g) {
      return own(g);
    }

    // Superellipse cross-section loft. sections: [x, cz, halfWidth, cy, halfHeight, power]
    function loft(sections, ringN) {
      const n = ringN || 26;
      const rows = sections.length;
      const pos = new Float32Array(rows * (n + 1) * 3);
      const uv = new Float32Array(rows * (n + 1) * 2);
      const centres = [];
      for (let i = 0; i < rows; i += 1) {
        const [x, cz, w, cy, h, p] = sections[i];
        centres.push([x, cy, cz]);
        const e = 2 / (p || 2);
        for (let j = 0; j <= n; j += 1) {
          const a = (j / n) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const k = (i * (n + 1) + j) * 3;
          pos[k] = x;
          pos[k + 1] = cy + h * Math.sign(c) * Math.pow(Math.abs(c), e);
          pos[k + 2] = cz + w * Math.sign(s) * Math.pow(Math.abs(s), e);
          const u = (i * (n + 1) + j) * 2;
          uv[u] = i / (rows - 1);
          uv[u + 1] = j / n;
        }
      }
      const idx = [];
      for (let i = 0; i < rows - 1; i += 1) {
        for (let j = 0; j < n; j += 1) {
          const a = i * (n + 1) + j;
          const b = a + 1;
          const c = a + (n + 1);
          const d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      // make the seam (first / last vertex of every ring) share one normal
      const nor = g.attributes.normal;
      for (let i = 0; i < rows; i += 1) {
        const a = i * (n + 1);
        const b = a + n;
        const nx = nor.getX(a) + nor.getX(b);
        const ny = nor.getY(a) + nor.getY(b);
        const nz = nor.getZ(a) + nor.getZ(b);
        const l = Math.hypot(nx, ny, nz) || 1;
        nor.setXYZ(a, nx / l, ny / l, nz / l);
        nor.setXYZ(b, nx / l, ny / l, nz / l);
      }
      return geo(g);
    }

    // Inverted wing element: leading edge at +X, the hump on the underside.
    function wingElement(chord, thick, span) {
      const sh = new THREE.Shape();
      const c = chord;
      const t = -thick;
      sh.moveTo(c / 2, 0);
      sh.quadraticCurveTo(c / 2 - c * 0.1, t * 1.15, c / 2 - c * 0.42, t);
      sh.quadraticCurveTo(-c / 2 + c * 0.14, t * 0.6, -c / 2, t * 0.12);
      sh.lineTo(-c / 2, 0);
      sh.lineTo(c / 2 - c * 0.08, thick * 0.12);
      sh.quadraticCurveTo(c / 2, thick * 0.1, c / 2, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: span, bevelEnabled: false, curveSegments: 6 });
      g.translate(0, 0, -span / 2);
      return geo(g);
    }

    function plate(points, thick) {
      const sh = new THREE.Shape();
      points.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
      g.translate(0, 0, -thick / 2);
      return geo(g);
    }

    function mesh(g, m, x, y, z) {
      const o = new THREE.Mesh(g, m);
      o.position.set(x || 0, y || 0, z || 0);
      o.castShadow = true;
      o.receiveShadow = true;
      return o;
    }

    // ---- Root / body --------------------------------------------------------------------------
    const model = new THREE.Group();
    model.name = 'f1-car';
    model.scale.setScalar(K);

    const body = new THREE.Group(); // pivot
    body.name = 'body';
    body.position.set(0, D.pivotY, 0);
    model.add(body);
    const inner = new THREE.Group();
    inner.position.set(0, -D.pivotY, 0);
    body.add(inner);

    // monocoque + nose
    inner.add(mesh(loft([
      [2.56, 0, 0.035, 0.205, 0.035, 2.2],
      [2.4, 0, 0.075, 0.215, 0.06, 2.3],
      [2.1, 0, 0.13, 0.235, 0.095, 2.4],
      [1.75, 0, 0.19, 0.275, 0.135, 2.5],
      [1.35, 0, 0.26, 0.32, 0.17, 2.6],
      [0.95, 0, 0.31, 0.36, 0.2, 2.6],
      [0.55, 0, 0.33, 0.42, 0.23, 2.8],
      [0.15, 0, 0.32, 0.43, 0.22, 2.8],
      [-0.3, 0, 0.3, 0.45, 0.22, 2.6],
    ]), paint));

    // engine cover + airbox
    inner.add(mesh(loft([
      [-0.3, 0, 0.3, 0.45, 0.22, 2.6],
      [-0.7, 0, 0.27, 0.58, 0.3, 2.6],
      [-1.1, 0, 0.23, 0.57, 0.26, 2.6],
      [-1.55, 0, 0.17, 0.5, 0.19, 2.6],
      [-1.95, 0, 0.1, 0.42, 0.12, 2.5],
      [-2.3, 0, 0.055, 0.4, 0.065, 2.4],
    ]), paint));

    // shark fin
    {
      const sh = new THREE.Shape();
      sh.moveTo(-0.75, 0.84);
      sh.lineTo(-2.15, 0.52);
      sh.lineTo(-1.2, 0.5);
      sh.lineTo(-0.75, 0.62);
      sh.closePath();
      const g = geo(new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: false }));
      g.translate(0, 0, -0.007);
      inner.add(mesh(g, accent, 0, 0.06, 0));
    }

    // airbox intake
    {
      const intake = mesh(geo(new THREE.CircleGeometry(1, 20)), carbonDark, -0.61, 0.8, 0);
      intake.scale.set(0.1, 0.125, 1);
      intake.rotation.y = Math.PI / 2;
      intake.castShadow = false;
      inner.add(intake);
    }

    // sidepods
    [1, -1].forEach((sgn) => {
      const pts = [
        [0.65, 0.4, 0.085, 0.27, 0.115, 2.6],
        [0.3, 0.43, 0.14, 0.3, 0.15, 2.6],
        [-0.2, 0.45, 0.17, 0.32, 0.17, 2.6],
        [-0.8, 0.42, 0.17, 0.3, 0.15, 2.6],
        [-1.35, 0.33, 0.14, 0.27, 0.12, 2.6],
        [-1.85, 0.21, 0.1, 0.25, 0.09, 2.5],
        [-2.05, 0.17, 0.06, 0.24, 0.06, 2.3],
      ].map((s) => [s[0], s[1] * sgn, s[2], s[3], s[4], s[5]]);
      inner.add(mesh(loft(pts), paint));
      const inlet = mesh(geo(new THREE.CircleGeometry(1, 16)), carbonDark, 0.655, 0.27, 0.4 * sgn);
      inlet.scale.set(0.08, 0.1, 1);
      inlet.rotation.y = Math.PI / 2;
      inlet.castShadow = false;
      inner.add(inlet);
      const decal = new THREE.Mesh(geo(new THREE.PlaneGeometry(0.34, 0.17)), decalMat);
      decal.position.set(-0.28, 0.34, 0.624 * sgn);
      if (sgn < 0) decal.rotation.y = Math.PI;
      inner.add(decal);
    });

    // floor + bargeboards + diffuser
    {
      const pts = [[2.05, 0.3], [1.2, 0.55], [0.5, 0.72], [-0.2, 0.75], [-1.2, 0.66], [-1.9, 0.5], [-2.3, 0.42]];
      const sh = new THREE.Shape();
      pts.forEach((p, i) => (i ? sh.lineTo(p[0], -p[1]) : sh.moveTo(p[0], -p[1])));
      for (let i = pts.length - 1; i >= 0; i -= 1) sh.lineTo(pts[i][0], pts[i][1]);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      geo(g);
      inner.add(mesh(g, carbon, 0, 0.055, 0));

      const fin = geo(new THREE.BoxGeometry(0.62, 0.17, 0.012));
      [1, -1].forEach((sgn) => {
        inner.add(mesh(fin, carbon, 0.78, 0.15, 0.58 * sgn));
        inner.add(mesh(fin, carbon, 0.42, 0.13, 0.66 * sgn));
      });

      const dsh = new THREE.Shape();
      dsh.moveTo(-1.5, 0.05);
      dsh.lineTo(-2.45, 0.34);
      dsh.lineTo(-2.45, 0.37);
      dsh.lineTo(-1.5, 0.1);
      dsh.closePath();
      const dg = geo(new THREE.ExtrudeGeometry(dsh, { depth: 1.0, bevelEnabled: false }));
      dg.translate(0, 0, -0.5);
      inner.add(mesh(dg, carbon, 0, 0, 0));
      const finG = geo(new THREE.ExtrudeGeometry(dsh, { depth: 0.012, bevelEnabled: false }));
      [-0.3, 0, 0.3].forEach((z) => {
        const f = mesh(finG, carbonDark, 0, 0.012, z);
        f.scale.y = 1.12;
        inner.add(f);
      });
    }

    // front wing (inverted wing + flaps + endplates + nose pylons)
    {
      const main = mesh(wingElement(0.42, 0.045, 1.9), carbon, 2.72, 0.07, 0);
      main.rotation.z = -0.07;
      inner.add(main);
      const f1 = mesh(wingElement(0.3, 0.032, 1.84), carbon, 2.63, 0.13, 0);
      f1.rotation.z = -0.2;
      inner.add(f1);
      const f2 = mesh(wingElement(0.22, 0.026, 1.78), accent, 2.57, 0.185, 0);
      f2.rotation.z = -0.32;
      inner.add(f2);
      const epG = plate([[2.98, 0.01], [2.42, 0.01], [2.42, 0.18], [2.62, 0.29], [2.98, 0.22]], 0.016);
      [1, -1].forEach((sgn) => {
        inner.add(mesh(epG, paintPlain, 0, 0, 0.955 * sgn));
        const cap = mesh(geo(new THREE.BoxGeometry(0.34, 0.012, 0.022)), accent, 2.76, 0.265, 0.955 * sgn);
        cap.rotation.z = 0.2;
        inner.add(cap);
        inner.add(mesh(geo(new THREE.BoxGeometry(0.05, 0.1, 0.03)), carbon, 2.55, 0.14, 0.08 * sgn));
      });
    }

    // rear wing, beam wing, endplates, pylons, rear light
    {
      const main = mesh(wingElement(0.36, 0.05, 0.96), carbon, -2.52, 0.82, 0);
      main.rotation.z = -0.1;
      inner.add(main);
      const flap = mesh(wingElement(0.26, 0.036, 0.96), accent, -2.6, 0.93, 0);
      flap.rotation.z = -0.38;
      inner.add(flap);
      const beam = mesh(wingElement(0.2, 0.025, 0.74), carbon, -2.44, 0.52, 0);
      beam.rotation.z = -0.12;
      inner.add(beam);
      const epG = plate([[-2.2, 0.62], [-2.74, 0.62], [-2.74, 1.06], [-2.34, 1.06], [-2.2, 0.82]], 0.015);
      [1, -1].forEach((sgn) => {
        inner.add(mesh(epG, paintPlain, 0, 0, 0.49 * sgn));
        inner.add(mesh(geo(new THREE.BoxGeometry(0.045, 0.36, 0.034)), carbonDark, -2.35, 0.66, 0.065 * sgn));
      });
      const lamp = mesh(geo(new THREE.BoxGeometry(0.03, 0.09, 0.07)), rearLampMat, -2.46, 0.5, 0);
      lamp.castShadow = false;
      inner.add(lamp);
    }

    // cockpit: opening, padding, headrest, steering wheel, helmet, halo, mirrors
    {
      const open = mesh(geo(new THREE.CircleGeometry(1, 24)), carbonDark, 0.08, 0.665, 0);
      open.scale.set(0.36, 0.17, 1);
      open.rotation.x = -Math.PI / 2;
      open.castShadow = false;
      inner.add(open);
      const rim = mesh(geo(new THREE.TorusGeometry(1, 0.07, 6, 28)), carbon, 0.08, 0.668, 0);
      rim.scale.set(0.36, 0.17, 0.4);
      rim.rotation.x = -Math.PI / 2;
      rim.castShadow = false;
      inner.add(rim);
      inner.add(mesh(geo(new THREE.BoxGeometry(0.2, 0.2, 0.3)), carbonDark, -0.3, 0.74, 0));
      const wheel = mesh(geo(new THREE.BoxGeometry(0.035, 0.1, 0.17)), carbonDark, 0.43, 0.73, 0);
      wheel.rotation.z = 0.6;
      inner.add(wheel);

      const helmet = mesh(geo(new THREE.SphereGeometry(0.145, 20, 14)), helmetMat, -0.1, 0.775, 0);
      helmet.scale.set(1.12, 1, 0.95);
      inner.add(helmet);
      const vis = mesh(geo(new THREE.SphereGeometry(0.149, 16, 6, Math.PI - 0.95, 1.9, Math.PI * 0.34, Math.PI * 0.2)), visor, -0.1, 0.775, 0);
      vis.scale.set(1.12, 1, 0.95);
      vis.castShadow = false;
      inner.add(vis);

      // halo
      const tube = (pts, r) => {
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
        return mesh(geo(new THREE.TubeGeometry(curve, 24, r, 6, false)), titanium);
      };
      inner.add(tube([[0.6, 0.65, 0], [0.5, 0.82, 0], [0.42, 0.94, 0]], 0.02));
      [1, -1].forEach((sgn) => {
        inner.add(tube([[0.42, 0.94, 0], [0.3, 0.93, 0.13 * sgn], [0.1, 0.92, 0.27 * sgn], [-0.15, 0.82, 0.3 * sgn], [-0.3, 0.68, 0.3 * sgn]], 0.017));
        // mirror stalk + housing
        inner.add(mesh(geo(new THREE.BoxGeometry(0.03, 0.025, 0.14)), carbonDark, 0.52, 0.7, 0.4 * sgn));
        inner.add(mesh(geo(new THREE.BoxGeometry(0.1, 0.07, 0.05)), paintPlain, 0.5, 0.74, 0.5 * sgn));
      });
    }

    // exhaust
    const exhaustLocal = new THREE.Vector3(-2.38, 0.53, 0);
    {
      const pipe = mesh(geo(new THREE.CylinderGeometry(0.035, 0.04, 0.18, 12, 1, true)), burnt, -2.3, 0.53, 0);
      pipe.rotation.z = Math.PI / 2;
      pipe.material = own(new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.28, metalness: 1, side: THREE.DoubleSide }));
      inner.add(pipe);
    }

    // ---- Wheels -----------------------------------------------------------------------------------------
    const tyreGeos = {};
    function tyreGeometry(radius, rim, width) {
      const key = `${radius}_${width}`;
      if (tyreGeos[key]) return tyreGeos[key];
      const hw = width / 2;
      const pts = [
        [rim, -hw * 0.8], [rim + 0.03, -hw * 0.98], [radius - 0.07, -hw], [radius - 0.025, -hw * 0.97],
        [radius - 0.004, -hw * 0.82], [radius, -hw * 0.45], [radius, hw * 0.45], [radius - 0.004, hw * 0.82],
        [radius - 0.025, hw * 0.97], [radius - 0.07, hw], [rim + 0.03, hw * 0.98], [rim, hw * 0.8],
      ].map((p) => new THREE.Vector2(p[0], p[1]));
      const g = new THREE.LatheGeometry(pts, 36);
      g.rotateX(Math.PI / 2);
      tyreGeos[key] = geo(g);
      return tyreGeos[key];
    }

    const wheels = {};
    const wheelDefs = [
      ['FL', D.frontX, -D.trackF / 2, true],
      ['FR', D.frontX, D.trackF / 2, true],
      ['RL', D.rearX, -D.trackR / 2, false],
      ['RR', D.rearX, D.trackR / 2, false],
    ];
    wheelDefs.forEach(([name, x, z, front]) => {
      const radius = front ? D.rF : D.rR;
      const rim = front ? D.rimF : D.rimR;
      const width = front ? D.wF : D.wR;
      const side = z > 0 ? 1 : -1;

      const carrier = new THREE.Group();
      carrier.name = `wheel_${name}`;
      carrier.position.set(x, radius, z);
      const steer = new THREE.Group();
      steer.name = `steer_${name}`;
      carrier.add(steer);
      const spin = new THREE.Group();
      spin.name = `spin_${name}`;
      steer.add(spin);

      spin.add(mesh(tyreGeometry(radius, rim, width), rubber, 0, 0, 0));
      const barrel = mesh(geo(new THREE.CylinderGeometry(rim + 0.005, rim + 0.005, width * 0.86, 28, 1, true)), rimBarrel, 0, 0, 0);
      barrel.rotation.x = Math.PI / 2;
      spin.add(barrel);

      // wheel cover with slots, both faces
      const coverG = geo(new THREE.CircleGeometry(rim * 0.98, 32));
      [1, -1].forEach((face) => {
        const cover = mesh(coverG, rimMat, 0, 0, (width / 2 - 0.045) * face);
        if (face < 0) cover.rotation.y = Math.PI;
        cover.castShadow = false;
        spin.add(cover);
      });
      // hub nut on the outside
      const nut = mesh(geo(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 12)), nutMat, 0, 0, (width / 2 - 0.03) * side);
      nut.rotation.x = Math.PI / 2;
      spin.add(nut);

      // brake disc, behind the cover, glows when braking
      const discMat = own(new THREE.MeshStandardMaterial({ color: 0x4a4c52, roughness: 0.45, metalness: 0.9, emissive: 0xff5a14, emissiveIntensity: 0, side: THREE.DoubleSide }));
      const disc = mesh(geo(new THREE.RingGeometry(0.1, rim * 0.9, 28)), discMat, 0, 0, (width / 2 - 0.1) * side);
      disc.castShadow = false;
      spin.add(disc);
      const disc2 = mesh(geo(new THREE.RingGeometry(0.1, rim * 0.9, 28)), discMat, 0, 0, (width / 2 - 0.12) * side);
      disc2.castShadow = false;
      spin.add(disc2);

      // caliper (does not spin)
      const caliper = mesh(geo(new THREE.BoxGeometry(0.12, 0.09, 0.04)), accent, -rim * 0.72, 0.02, (width / 2 - 0.11) * side);
      steer.add(caliper);

      // motion-blur disc over the outside
      const blur = new THREE.Mesh(geo(new THREE.CircleGeometry(radius * 0.97, 32)), blurMat);
      blur.position.set(0, 0, (width / 2 + 0.004) * side);
      if (side < 0) blur.rotation.y = Math.PI;
      blur.renderOrder = 5;
      blur.visible = quality.wheelBlur;
      steer.add(blur);

      model.add(carrier);
      wheels[name] = { name, carrier, steer, spin, blur, discMat, radius, rim, width, front, side, x, z, bump: 0 };
    });

    // ---- Suspension arms ----------------------------------------------------------------------------------
    const armGeo = geo(new THREE.CylinderGeometry(1, 1, 1, 5));
    armGeo.translate(0, 0.5, 0);
    const arms = [];
    function addArm(wheel, bodyPt, wheelPt, radius) {
      const m = new THREE.Mesh(armGeo, armMat);
      m.scale.set(radius, 1, radius);
      m.castShadow = true;
      model.add(m);
      arms.push({ mesh: m, wheel, bodyPt: new THREE.Vector3(...bodyPt), wheelPt: new THREE.Vector3(...wheelPt) });
    }
    wheelDefs.forEach(([name, x, , front]) => {
      const w = wheels[name];
      const s = w.side;
      const zIn = s * (w.width / 2 - 0.06 - 0.03);
      const lowerY = -0.17;
      const upperY = 0.15;
      // wheel-side points are relative to the wheel carrier
      const wl = [0, lowerY, zIn - s * (front ? 0.28 : 0.3)];
      const wu = [0, upperY, zIn - s * (front ? 0.28 : 0.3)];
      // body-side points, in the body's inner frame
      const bx = front
        ? { lf: [1.98, 0.15, 0.17 * s], lr: [1.55, 0.15, 0.27 * s], uf: [1.92, 0.34, 0.14 * s], ur: [1.58, 0.37, 0.24 * s], rocker: [1.7, 0.47, 0.1 * s] }
        : { lf: [-1.58, 0.15, 0.22 * s], lr: [-2.04, 0.16, 0.18 * s], uf: [-1.6, 0.36, 0.2 * s], ur: [-2.0, 0.36, 0.16 * s], rocker: [-1.86, 0.5, 0.1 * s] };
      addArm(w, bx.lf, wl, 0.011);
      addArm(w, bx.lr, wl, 0.011);
      addArm(w, bx.uf, wu, 0.01);
      addArm(w, bx.ur, wu, 0.01);
      addArm(w, bx.rocker, wu, 0.009); // pushrod
    });

    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    // Re-aims every arm from its body mount (moves with the body) to the wheel upright
    // (moves with the wheel carrier). Call after the body and wheels have been posed.
    function updateArms() {
      body.updateMatrix();
      arms.forEach((a) => {
        tmpA.copy(a.bodyPt);
        tmpA.y -= D.pivotY; // body mounts are given in the inner frame (origin at ground level)
        tmpA.applyMatrix4(body.matrix);
        const c = a.wheel.carrier.position;
        const steer = a.wheel.steer.rotation.y;
        // the upright follows the steering rotation about the carrier's vertical axis
        const cs = Math.cos(steer);
        const sn = Math.sin(steer);
        tmpB.set(a.wheelPt.x * cs + a.wheelPt.z * sn, a.wheelPt.y, -a.wheelPt.x * sn + a.wheelPt.z * cs);
        tmpB.add(c);
        const dx = tmpB.x - tmpA.x;
        const dy = tmpB.y - tmpA.y;
        const dz = tmpB.z - tmpA.z;
        const len = Math.hypot(dx, dy, dz) || 1e-3;
        a.mesh.position.copy(tmpA);
        a.mesh.scale.y = len;
        a.mesh.quaternion.setFromUnitVectors(up, tmpB.set(dx / len, dy / len, dz / len));
      });
    }

    // underbody plank contact points (body inner frame, metres): x, z
    const plank = [
      { name: 'nose', x: 2.0, z: 0, y: 0.055 },
      { name: 'mid', x: 0.1, z: 0, y: 0.055 },
      { name: 'rear', x: -1.7, z: 0, y: 0.055 },
      { name: 'diffuser', x: -2.4, z: 0, y: 0.32 },
    ];

    function setBrakeGlow(v) {
      Object.keys(wheels).forEach((k) => {
        wheels[k].discMat.emissiveIntensity = (wheels[k].front ? 1.0 : 0.65) * v * 2.2;
      });
      rearLampMat.emissiveIntensity = 0.25 + v * 2.2;
    }

    // wheel blur: 0 (crisp) .. 1 (fully smeared)
    function setWheelBlur(v) {
      blurMat.opacity = v;
    }

    model.traverse((o) => {
      if (o.isMesh && o.material !== blurMat && o.material !== decalMat) {
        o.castShadow = o.castShadow !== false;
        o.receiveShadow = true;
      }
    });

    function dispose() {
      owned.forEach((o) => o.dispose && o.dispose());
      owned.length = 0;
    }

    return { model, body, inner, wheels, arms, updateArms, plank, dims: D, K, exhaustLocal, setBrakeGlow, setWheelBlur, dispose };
  }

  R.CarModel = { createCarModel, LIVERIES, K };
})(window);
