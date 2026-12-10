(() => {
  'use strict';

  // Deterministic PRNG so pine needles, ornaments, and frost stay consistent across resizes
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  const LIGHT_MODES = [
    {
      id: 'classic',
      name: '暖金经典',
      palette: ['#ffd98a', '#ffae42', '#ff5e4d', '#fff0c2', '#ffb85c']
    },
    {
      id: 'aurora',
      name: '极光星梦',
      palette: ['#7ef9ff', '#b892ff', '#ffe28a', '#6ef3b4', '#ffd0f0']
    },
    {
      id: 'waltz',
      name: '烛光华尔兹',
      palette: ['#fff6dc', '#ffd88c', '#ffbe66', '#fff2cc', '#ffd07a']
    }
  ];

  const SNOW_MODES = [
    { id: 'gentle', name: '微雪轻飘', mult: 0.55, wind: 0.35 },
    { id: 'heavy', name: '漫天飞雪', mult: 1.0, wind: 0.75 },
    { id: 'blizzard', name: '风雪夜归', mult: 1.55, wind: 1.45 }
  ];

  class ChristmasRoomScene {
    constructor(canvas, callbacks = {}) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
      if (!this.ctx) {
        console.warn('2D Canvas context unavailable.');
        return;
      }
      this.callbacks = callbacks;

      // Safe roundRect fallback for older engines
      if (!CanvasRenderingContext2D.prototype.roundRect) {
        CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
          const rad = typeof r === 'number' ? r : Array.isArray(r) ? r[0] : 0;
          this.moveTo(x + rad, y);
          this.lineTo(x + w - rad, y);
          this.quadraticCurveTo(x + w, y, x + w, y + rad);
          this.lineTo(x + w, y + h - rad);
          this.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
          this.lineTo(x + rad, y + h);
          this.quadraticCurveTo(x, y + h, x, y + h - rad);
          this.lineTo(x, y + rad);
          this.quadraticCurveTo(x, y, x + rad, y);
          this.closePath();
          return this;
        };
      }

      this.width = 1280;
      this.height = 720;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      // Offscreen static backdrop cache (walls, floor, fireplace body, window frame, rug, table)
      this.staticCanvas = document.createElement('canvas');
      this.staticCtx = this.staticCanvas.getContext('2d');

      // Offscreen tree pine foliage cache (rebuilt only on resize)
      this.treeCanvas = document.createElement('canvas');
      this.treeCtx = this.treeCanvas.getContext('2d');

      // Scene state
      this.time = 0;
      this.lastFrame = performance.now();
      this.lightModeIndex = 0;
      this.snowModeIndex = 1;
      this.stokeEnergy = 0;       // 0..1 smooth surge when user stokes fireplace
      this.stokeTarget = 0;
      this.treeRipple = 0;        // 0..1 wave triggered on tree click
      this.cocoaBoost = 0;        // 0..1 extra steam on mug click
      this.pointer = { x: 0.5, y: 0.5 };

      // Dynamic geometry & entities
      this.layout = {};
      this.snowflakes = [];
      this.sparks = [];
      this.stardust = [];
      this.steamPuffs = [];
      this.fairyLights = [];
      this.ornaments = [];
      this.garlands = [];
      this.gifts = [];
      this.windowStars = [];

      this._bindEvents();
      this.resize();
      this._initParticles();
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    getLightMode() {
      return LIGHT_MODES[this.lightModeIndex];
    }

    getSnowMode() {
      return SNOW_MODES[this.snowModeIndex];
    }

    cycleLightMode() {
      this.lightModeIndex = (this.lightModeIndex + 1) % LIGHT_MODES.length;
      this.treeRipple = 1;
      this._spawnTreeBurst(this.layout.tree.cx, this.layout.tree.topY + this.layout.tree.h * 0.45, 28);
      return this.getLightMode();
    }

    cycleSnowMode() {
      this.snowModeIndex = (this.snowModeIndex + 1) % SNOW_MODES.length;
      return this.getSnowMode();
    }

    stokeFire() {
      // Immediate spark burst, followed by rising flame & warm glow surge
      this.stokeTarget = 1.0;
      const fp = this.layout.fireplace;
      if (fp) {
        for (let i = 0; i < 34; i++) {
          this.sparks.push({
            x: fp.fireX + (Math.random() - 0.5) * fp.fireW * 0.65,
            y: fp.fireY - Math.random() * fp.fireH * 0.25,
            vx: (Math.random() - 0.5) * 85,
            vy: -95 - Math.random() * 145,
            size: 1.4 + Math.random() * 2.6,
            life: 1,
            decay: 0.55 + Math.random() * 0.75,
            hue: 22 + Math.random() * 28
          });
        }
      }
      if (this.callbacks.onStoke) this.callbacks.onStoke();
    }

    _bindEvents() {
      window.addEventListener('resize', () => this.resize());

      this.canvas.addEventListener('pointermove', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.width / (rect.width || 1);
        const scaleY = this.height / (rect.height || 1);
        const x = (e.clientX - rect.left) * scaleX;
        const y = (e.clientY - rect.top) * scaleY;
        this.pointer.x = x / this.width;
        this.pointer.y = y / this.height;

        const hit = this._hitTest(x, y);
        this.canvas.style.cursor = hit ? 'pointer' : 'default';
      });

      this.canvas.addEventListener('click', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const scaleX = this.width / (rect.width || 1);
        const scaleY = this.height / (rect.height || 1);
        const x = (e.clientX - rect.left) * scaleX;
        const y = (e.clientY - rect.top) * scaleY;
        const hit = this._hitTest(x, y);

        if (!hit) {
          this._spawnTreeBurst(x, y, 10);
          return;
        }

        if (hit.type === 'gift') {
          this._triggerGift(hit.gift);
        } else if (hit.type === 'fireplace') {
          this.stokeFire();
        } else if (hit.type === 'tree') {
          this.treeRipple = 1;
          this._spawnTreeBurst(x, y, 26);
          if (this.callbacks.onTreeClick) this.callbacks.onTreeClick();
        } else if (hit.type === 'cocoa') {
          this.cocoaBoost = 1;
          if (this.callbacks.onCocoaClick) this.callbacks.onCocoaClick();
        } else if (hit.type === 'window') {
          const mode = this.cycleSnowMode();
          if (this.callbacks.onSnowChange) this.callbacks.onSnowChange(mode);
        }
      });
    }

    _hitTest(x, y) {
      // 1. Check gifts first (foreground)
      for (let i = this.gifts.length - 1; i >= 0; i--) {
        const g = this.gifts[i];
        if (x >= g.x - 6 && x <= g.x + g.w + 6 && y >= g.y - 16 && y <= g.y + g.h + 4) {
          return { type: 'gift', gift: g };
        }
      }

      // 2. Cocoa mug
      const mug = this.layout.mug;
      if (mug && Math.hypot(x - mug.cx, y - mug.cy) < mug.r * 2.1) {
        return { type: 'cocoa' };
      }

      // 3. Fireplace firebox
      const fp = this.layout.fireplace;
      if (
        fp &&
        x >= fp.x &&
        x <= fp.x + fp.w &&
        y >= fp.y + fp.h * 0.25 &&
        y <= fp.y + fp.h
      ) {
        return { type: 'fireplace' };
      }

      // 4. Christmas Tree triangle bounds
      const tr = this.layout.tree;
      if (tr && y >= tr.topY - 28 && y <= tr.baseY) {
        const progress = clamp((y - tr.topY) / tr.h, 0, 1);
        const halfW = tr.maxHalfW * (0.12 + progress * 0.92);
        if (Math.abs(x - tr.cx) <= halfW) {
          return { type: 'tree' };
        }
      }

      // 5. Window
      const win = this.layout.window;
      if (win && x >= win.x && x <= win.x + win.w && y >= win.y && y <= win.y + win.h) {
        return { type: 'window' };
      }

      return null;
    }

    _triggerGift(gift) {
      if (gift.state === 'closed') {
        gift.state = 'opening';
        gift.anim = 0;
      } else {
        // Re-pop sparkle & re-open card
        gift.anim = Math.max(gift.anim, 0.55);
      }
      this._spawnTreeBurst(gift.x + gift.w * 0.5, gift.y, 26);
      if (this.callbacks.onGiftOpen) {
        this.callbacks.onGiftOpen(gift.blessingIndex);
      }
    }

    _spawnTreeBurst(x, y, count) {
      const palette = this.getLightMode().palette;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 28 + Math.random() * 110;
        this.stardust.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 25,
          size: 1.5 + Math.random() * 3.2,
          color: palette[i % palette.length],
          life: 1,
          decay: 0.7 + Math.random() * 0.85
        });
      }
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.width = Math.max(360, rect.width || window.innerWidth);
      this.height = Math.max(360, rect.height || window.innerHeight);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);

      this.staticCanvas.width = this.canvas.width;
      this.staticCanvas.height = this.canvas.height;

      this.treeCanvas.width = this.canvas.width;
      this.treeCanvas.height = this.canvas.height;

      this._computeLayout();
      this._buildTreeDecor();
      this._buildGifts();
      this._buildWindowStars();
      this._renderStaticRoom();
      this._renderStaticTree();
    }

    _computeLayout() {
      const W = this.width;
      const H = this.height;
      const floorY = H * 0.77;

      // Fireplace on the left
      const fpW = clamp(W * 0.23, 190, 340);
      const fpH = clamp(H * 0.44, 240, 390);
      const fpX = clamp(W * 0.06, 22, 110);
      const fpY = floorY - fpH + 14;
      const fireW = fpW * 0.54;
      const fireH = fpH * 0.44;
      const fireX = fpX + fpW * 0.5;
      const fireY = fpY + fpH - 12;

      // Cozy window on the right
      const winW = clamp(W * 0.26, 200, 390);
      const winH = clamp(H * 0.42, 220, 370);
      const winX = W - winW - clamp(W * 0.06, 24, 105);
      const winY = clamp(H * 0.19, 98, 175);

      // Christmas tree in the warm center
      const treeCx = W * 0.505;
      const treeTopY = clamp(H * 0.18, 105, 165);
      const treeBaseY = floorY + H * 0.035;
      const treeH = treeBaseY - treeTopY;
      const treeMaxHalfW = clamp(Math.min(W * 0.165, treeH * 0.43), 105, 225);

      // Side table & hot cocoa between fireplace and tree
      const tableX = fpX + fpW + clamp(W * 0.025, 14, 42);
      const tableY = floorY - H * 0.04;
      const mug = {
        cx: tableX + 28,
        cy: tableY - 14,
        r: 13
      };

      this.layout = {
        floorY,
        fireplace: { x: fpX, y: fpY, w: fpW, h: fpH, fireX, fireY, fireW, fireH },
        window: { x: winX, y: winY, w: winW, h: winH },
        tree: { cx: treeCx, topY: treeTopY, baseY: treeBaseY, h: treeH, maxHalfW: treeMaxHalfW },
        table: { x: tableX, y: tableY, w: 60, h: H * 0.095 },
        mug
      };
    }

    _buildWindowStars() {
      const rand = mulberry32(20261225);
      this.windowStars = [];
      for (let i = 0; i < 42; i++) {
        this.windowStars.push({
          rx: rand(),
          ry: rand() * 0.62,
          size: 0.7 + rand() * 1.5,
          phase: rand() * Math.PI * 2,
          speed: 1.2 + rand() * 2.4
        });
      }
    }

    _initParticles() {
      // 3-layer parallax snowflakes inside window
      this.snowflakes = [];
      for (let i = 0; i < 135; i++) {
        const layer = i < 55 ? 0 : i < 105 ? 1 : 2;
        this.snowflakes.push({
          rx: Math.random(),
          ry: Math.random(),
          layer,
          r: layer === 0 ? 0.9 + Math.random() * 0.9 : layer === 1 ? 1.7 + Math.random() * 1.3 : 2.8 + Math.random() * 2.2,
          vy: layer === 0 ? 0.035 + Math.random() * 0.02 : layer === 1 ? 0.065 + Math.random() * 0.035 : 0.11 + Math.random() * 0.055,
          swayAmp: 0.008 + layer * 0.008,
          phase: Math.random() * Math.PI * 2
        });
      }

      // Continuous hot cocoa steam puffs
      this.steamPuffs = [];
      for (let i = 0; i < 12; i++) {
        this.steamPuffs.push({
          progress: Math.random(),
          drift: (Math.random() - 0.5) * 14,
          phase: Math.random() * Math.PI * 2,
          size: 5 + Math.random() * 7
        });
      }
    }

    _buildTreeDecor() {
      const tr = this.layout.tree;
      const rand = mulberry32(122599);

      this.garlands = [];
      this.fairyLights = [];
      this.ornaments = [];

      const tiers = 7;
      for (let i = 0; i < tiers; i++) {
        const t = (i + 0.65) / (tiers + 0.4);
        const yL = tr.topY + tr.h * (t - 0.025);
        const yR = tr.topY + tr.h * (t + 0.032);
        const halfW = tr.maxHalfW * (0.14 + Math.pow(t, 0.92) * 0.84);

        const x1 = tr.cx - halfW * 0.9;
        const x2 = tr.cx + halfW * 0.9;
        const ctrlX = tr.cx + (i % 2 === 0 ? 8 : -8);
        const ctrlY = (yL + yR) * 0.5 + 16 + t * 18;

        this.garlands.push({ x1, y1: yL, cx: ctrlX, cy: ctrlY, x2, y2: yR });

        // Place fairy lights along each draped curve
        const bulbCount = Math.round(5 + i * 1.8);
        for (let b = 0; b <= bulbCount; b++) {
          const u = b / bulbCount;
          const inv = 1 - u;
          const lx = inv * inv * x1 + 2 * inv * u * ctrlX + u * u * x2;
          const ly = inv * inv * yL + 2 * inv * u * ctrlY + u * u * yR + (rand() - 0.5) * 6;
          this.fairyLights.push({
            x: lx,
            y: ly,
            phase: rand() * Math.PI * 2,
            speed: 1.8 + rand() * 2.4,
            colorIndex: Math.floor(rand() * 5),
            normY: clamp((ly - tr.topY) / tr.h, 0, 1)
          });
        }
      }

      // Ornaments (ruby, gold, emerald, midnight blue)
      const ornamentStyles = [
        { base: '#b81d24', dark: '#4d080c', light: '#ff7b7b' },
        { base: '#d9a441', dark: '#5e3d0a', light: '#fff0b3' },
        { base: '#1e6b52', dark: '#0a291f', light: '#7ae0be' },
        { base: '#c43b2b', dark: '#54120c', light: '#ff9c7a' },
        { base: '#e5be6a', dark: '#6b4c14', light: '#fff6d1' }
      ];

      const ornamentCount = 24;
      for (let i = 0; i < ornamentCount; i++) {
        const ny = 0.14 + (i / ornamentCount) * 0.75 + (rand() - 0.5) * 0.04;
        const halfW = tr.maxHalfW * (0.1 + Math.pow(ny, 0.92) * 0.78);
        const side = (i % 2 === 0 ? -1 : 1) * (0.18 + rand() * 0.72);
        const ox = tr.cx + side * halfW;
        const oy = tr.topY + ny * tr.h;
        const r = clamp(tr.maxHalfW * (0.042 + rand() * 0.022), 5.5, 11.5);
        this.ornaments.push({
          x: ox,
          y: oy,
          r,
          style: ornamentStyles[i % ornamentStyles.length],
          fireExposure: clamp(1 - (ox - (tr.cx - tr.maxHalfW)) / (tr.maxHalfW * 2), 0.15, 1)
        });
      }
    }

    _buildGifts() {
      const tr = this.layout.tree;
      const baseY = tr.baseY + 2;
      const prevStates = this.gifts.map((g) => ({ state: g.state, anim: g.anim }));

      const specs = [
        { dx: -tr.maxHalfW * 0.72, dy: -8, w: 54, h: 42, body: '#b3282d', ribbon: '#f2c76e', blessingIndex: 0 },
        { dx: -tr.maxHalfW * 0.25, dy: 4, w: 46, h: 36, body: '#1f5e4b', ribbon: '#ffd98a', blessingIndex: 1 },
        { dx: tr.maxHalfW * 0.18, dy: 2, w: 58, h: 44, body: '#c98a2e', ribbon: '#a82026', blessingIndex: 2 },
        { dx: tr.maxHalfW * 0.64, dy: -10, w: 44, h: 38, body: '#304c7a', ribbon: '#f5d487', blessingIndex: 3 }
      ];

      this.gifts = specs.map((s, idx) => ({
        x: tr.cx + s.dx - s.w * 0.5,
        y: baseY + s.dy - s.h,
        w: s.w,
        h: s.h,
        body: s.body,
        ribbon: s.ribbon,
        blessingIndex: s.blessingIndex,
        state: prevStates[idx] ? prevStates[idx].state : 'closed',
        anim: prevStates[idx] ? prevStates[idx].anim : 0
      }));
    }

    // Offscreen render of static warm wooden cabin + fireplace shell + window frame + rug + side table
    _renderStaticRoom() {
      const ctx = this.staticCtx;
      const W = this.width;
      const H = this.height;
      const { floorY, fireplace: fp, window: win, tree: tr, table } = this.layout;

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Warm timber wall gradient
      const wallGrad = ctx.createLinearGradient(0, 0, W, floorY);
      wallGrad.addColorStop(0, '#361f16');
      wallGrad.addColorStop(0.45, '#2b1912');
      wallGrad.addColorStop(0.85, '#1d1414');
      wallGrad.addColorStop(1, '#161318');
      ctx.fillStyle = wallGrad;
      ctx.fillRect(0, 0, W, floorY);

      // Horizontal wood planks on wall
      const plankH = 44;
      const rand = mulberry32(4201);
      for (let y = 0; y < floorY; y += plankH) {
        const shade = (rand() - 0.5) * 12;
        ctx.fillStyle = `rgba(${48 + shade}, ${26 + shade * 0.5}, ${18 + shade * 0.3}, 0.26)`;
        ctx.fillRect(0, y, W, plankH - 1.5);
        ctx.fillStyle = 'rgba(10, 5, 3, 0.42)';
        ctx.fillRect(0, y + plankH - 1.5, W, 1.5);
      }

      // Baseboard trim
      ctx.fillStyle = '#22130d';
      ctx.fillRect(0, floorY - 12, W, 14);
      ctx.fillStyle = 'rgba(255, 198, 138, 0.1)';
      ctx.fillRect(0, floorY - 12, W, 2);

      // 2. Perspective wooden floor
      const floorGrad = ctx.createLinearGradient(0, floorY, 0, H);
      floorGrad.addColorStop(0, '#2a1810');
      floorGrad.addColorStop(0.55, '#1f120c');
      floorGrad.addColorStop(1, '#120a07');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, floorY, W, H - floorY);

      // Floorboard perspective seams
      ctx.strokeStyle = 'rgba(8, 4, 2, 0.48)';
      ctx.lineWidth = 1.2;
      for (let i = -8; i <= 8; i++) {
        const topX = W * 0.5 + i * (W * 0.085);
        const botX = W * 0.5 + i * (W * 0.155);
        ctx.beginPath();
        ctx.moveTo(topX, floorY);
        ctx.lineTo(botX, H);
        ctx.stroke();
      }

      // 3. Cozy woven oval rug under the Christmas tree
      ctx.save();
      ctx.translate(tr.cx, tr.baseY + 8);
      ctx.scale(1, 0.28);
      const rugR = tr.maxHalfW * 1.18;
      const rugGrad = ctx.createRadialGradient(0, 0, rugR * 0.1, 0, 0, rugR);
      rugGrad.addColorStop(0, '#6e2420');
      rugGrad.addColorStop(0.65, '#4d1917');
      rugGrad.addColorStop(0.86, '#7a5228');
      rugGrad.addColorStop(1, '#361211');
      ctx.fillStyle = rugGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rugR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(240, 194, 120, 0.35)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, rugR * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 4. Brick & Stone Fireplace structure (left)
      this._drawFireplaceShell(ctx, fp, rand);

      // 5. Small wooden side table & ceramic mug
      this._drawSideTableAndMug(ctx, table, this.layout.mug);

      // 6. Window outer wooden casing (glass panes drawn dynamically)
      this._drawWindowFrameOuter(ctx, win);

      ctx.restore();
    }

    _drawFireplaceShell(ctx, fp, rand) {
      // Chimney breast rising to ceiling
      const chimneyW = fp.w * 0.76;
      const chimneyX = fp.x + (fp.w - chimneyW) * 0.5;
      const chimGrad = ctx.createLinearGradient(chimneyX, 0, chimneyX + chimneyW, 0);
      chimGrad.addColorStop(0, '#2e1e18');
      chimGrad.addColorStop(0.5, '#3b261e');
      chimGrad.addColorStop(1, '#231612');
      ctx.fillStyle = chimGrad;
      ctx.fillRect(chimneyX, 0, chimneyW, fp.y + 8);

      // Main brick hearth body
      const bodyGrad = ctx.createLinearGradient(fp.x, fp.y, fp.x + fp.w, fp.y + fp.h);
      bodyGrad.addColorStop(0, '#4a291f');
      bodyGrad.addColorStop(0.55, '#3a2018');
      bodyGrad.addColorStop(1, '#291611');
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(fp.x, fp.y, fp.w, fp.h);

      // Procedural brick texture
      const brickH = 16;
      const brickW = 34;
      for (let row = 0; row * brickH < fp.h; row++) {
        const y = fp.y + row * brickH;
        const offset = (row % 2) * (brickW * 0.5);
        for (let x = fp.x - offset; x < fp.x + fp.w; x += brickW) {
          const bx = Math.max(x, fp.x);
          const bw = Math.min(x + brickW - 2, fp.x + fp.w) - bx;
          if (bw <= 2) continue;
          const tone = Math.floor(rand() * 18);
          ctx.fillStyle = `rgba(${96 + tone}, ${46 + tone * 0.5}, ${34 + tone * 0.4}, 0.42)`;
          ctx.fillRect(bx, y + 1, bw, brickH - 2);
        }
      }

      // Hearth base slab
      ctx.fillStyle = '#33241d';
      ctx.fillRect(fp.x - 14, fp.y + fp.h - 10, fp.w + 28, 16);
      ctx.fillStyle = 'rgba(255, 200, 140, 0.14)';
      ctx.fillRect(fp.x - 14, fp.y + fp.h - 10, fp.w + 28, 2);

      // Dark firebox recess (arched top)
      const fbX = fp.fireX - fp.fireW * 0.5;
      const fbY = fp.fireY - fp.fireH;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(fbX, fp.fireY);
      ctx.lineTo(fbX, fbY + 24);
      ctx.quadraticCurveTo(fp.fireX, fbY - 14, fbX + fp.fireW, fbY + 24);
      ctx.lineTo(fbX + fp.fireW, fp.fireY);
      ctx.closePath();
      ctx.fillStyle = '#0d0604';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#23130e';
      ctx.stroke();
      ctx.restore();

      // Thick oak mantelpiece shelf
      const mantelY = fp.y - 6;
      const mantelGrad = ctx.createLinearGradient(0, mantelY, 0, mantelY + 22);
      mantelGrad.addColorStop(0, '#693d24');
      mantelGrad.addColorStop(0.5, '#4b2a18');
      mantelGrad.addColorStop(1, '#2b160c');
      ctx.fillStyle = mantelGrad;
      ctx.fillRect(fp.x - 18, mantelY, fp.w + 36, 20);
      ctx.fillStyle = 'rgba(255, 214, 158, 0.18)';
      ctx.fillRect(fp.x - 18, mantelY, fp.w + 36, 2);

      // Evergreen garland resting on mantel
      ctx.save();
      ctx.strokeStyle = '#1d4d32';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fp.x - 10, mantelY + 2);
      ctx.quadraticCurveTo(fp.x + fp.w * 0.25, mantelY + 12, fp.x + fp.w * 0.5, mantelY + 4);
      ctx.quadraticCurveTo(fp.x + fp.w * 0.75, mantelY + 12, fp.x + fp.w + 10, mantelY + 2);
      ctx.stroke();

      // Red berries on mantel garland
      ctx.fillStyle = '#d93636';
      for (let i = 0; i < 9; i++) {
        const bx = fp.x + (fp.w / 8) * i;
        const by = mantelY + 4 + Math.sin(i * 1.4) * 3;
        ctx.beginPath();
        ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Three cozy knitted stockings hanging from the mantelpiece
      const stockingColors = ['#b52b2b', '#235e46', '#c43a2f'];
      for (let i = 0; i < 3; i++) {
        const sx = fp.x + fp.w * (0.2 + i * 0.3);
        const sy = mantelY + 18;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate((i - 1) * 0.06);
        // Stocking body
        ctx.fillStyle = stockingColors[i];
        ctx.beginPath();
        ctx.roundRect(-8, 6, 16, 28, 4);
        ctx.fill();
        // Foot
        ctx.beginPath();
        ctx.ellipse(5, 32, 11, 7, 0.12, 0, Math.PI * 2);
        ctx.fill();
        // Fluffy cream cuff
        ctx.fillStyle = '#f2e3cc';
        ctx.beginPath();
        ctx.roundRect(-10, 0, 20, 9, 4);
        ctx.fill();
        ctx.restore();
      }

      // Two pillar candles on mantelpiece (flames animated dynamically)
      const candleXs = [fp.x + fp.w * 0.16, fp.x + fp.w * 0.84];
      candleXs.forEach((cx, i) => {
        const ch = i === 0 ? 34 : 26;
        ctx.fillStyle = '#f3e4c8';
        ctx.beginPath();
        ctx.roundRect(cx - 6, mantelY - ch, 12, ch, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 190, 110, 0.35)';
        ctx.fillRect(cx - 5, mantelY - ch, 4, ch);
      });
    }

    _drawSideTableAndMug(ctx, table, mug) {
      // Side table top
      ctx.fillStyle = '#4f2d1b';
      ctx.beginPath();
      ctx.roundRect(table.x - 4, table.y, table.w + 8, 9, 3);
      ctx.fill();
      // Legs
      ctx.fillStyle = '#361d11';
      ctx.fillRect(table.x + 6, table.y + 8, 6, table.h);
      ctx.fillRect(table.x + table.w - 12, table.y + 8, 6, table.h);

      // Ceramic hot cocoa mug
      ctx.fillStyle = '#b9362e';
      ctx.beginPath();
      ctx.roundRect(mug.cx - mug.r, mug.cy - 9, mug.r * 2, 22, [3, 3, 6, 6]);
      ctx.fill();
      // Mug handle
      ctx.strokeStyle = '#b9362e';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(mug.cx + mug.r, mug.cy + 2, 6, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      // Rim & cocoa surface
      ctx.fillStyle = '#f7e6cf';
      ctx.beginPath();
      ctx.ellipse(mug.cx, mug.cy - 9, mug.r, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4e2715';
      ctx.beginPath();
      ctx.ellipse(mug.cx, mug.cy - 9, mug.r - 2.2, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    _drawWindowFrameOuter(ctx, win) {
      // Outer dark wood surround
      ctx.fillStyle = '#2d1a11';
      ctx.beginPath();
      ctx.roundRect(win.x - 14, win.y - 14, win.w + 28, win.h + 28, 6);
      ctx.fill();

      // Deep windowsill
      ctx.fillStyle = '#492b1b';
      ctx.fillRect(win.x - 22, win.y + win.h + 8, win.w + 44, 14);
      ctx.fillStyle = 'rgba(170, 210, 255, 0.22)';
      ctx.fillRect(win.x - 20, win.y + win.h + 8, win.w + 40, 2.5);
    }

    // Offscreen render of lush procedural pine-needle Christmas tree (Codex blueprint: curved drooping boughs + multi-layered seeded needles)
    _renderStaticTree() {
      const ctx = this.treeCtx;
      const tr = this.layout.tree;
      const rand = mulberry32(20261224);

      ctx.clearRect(0, 0, this.treeCanvas.width, this.treeCanvas.height);
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // Sturdy wooden trunk & stand
      const trunkW = tr.maxHalfW * 0.16;
      const trunkGrad = ctx.createLinearGradient(tr.cx - trunkW, 0, tr.cx + trunkW, 0);
      trunkGrad.addColorStop(0, '#5a331d');
      trunkGrad.addColorStop(0.5, '#3b2012');
      trunkGrad.addColorStop(1, '#1e1009');
      ctx.fillStyle = trunkGrad;
      ctx.fillRect(tr.cx - trunkW * 0.5, tr.baseY - 46, trunkW, 50);

      // Draw 11 overlapping tiers of curved drooping pine boughs from bottom to top
      const boughTiers = 11;
      for (let tier = boughTiers - 1; tier >= 0; tier--) {
        const ny = (tier + 0.35) / boughTiers; // 0 = top, 1 = bottom
        const yAnchor = tr.topY + ny * (tr.h - 26);
        const tierHalfW = tr.maxHalfW * (0.13 + Math.pow(ny, 0.88) * 0.9);
        const branchCount = Math.round(5 + ny * 9);

        // 1. Deep shadow silhouette core so tree feels full & dense
        ctx.fillStyle = '#081b14';
        ctx.beginPath();
        ctx.moveTo(tr.cx, yAnchor - 18 - ny * 10);
        ctx.quadraticCurveTo(tr.cx - tierHalfW * 0.6, yAnchor + 14, tr.cx - tierHalfW * 0.92, yAnchor + 22 + ny * 12);
        ctx.quadraticCurveTo(tr.cx, yAnchor + 36 + ny * 14, tr.cx + tierHalfW * 0.92, yAnchor + 22 + ny * 12);
        ctx.quadraticCurveTo(tr.cx + tierHalfW * 0.6, yAnchor + 14, tr.cx, yAnchor - 18 - ny * 10);
        ctx.fill();

        // 2. Curved individual boughs fanning out with seeded pine needles
        for (let b = 0; b < branchCount; b++) {
          const spread = branchCount === 1 ? 0 : (b / (branchCount - 1)) * 2 - 1; // -1 left .. +1 right
          const endX = tr.cx + spread * tierHalfW * (0.86 + rand() * 0.18);
          const droop = (14 + ny * 24) * (0.45 + Math.abs(spread) * 0.65);
          const endY = yAnchor + droop + (rand() - 0.5) * 10;
          const midX = lerp(tr.cx, endX, 0.52);
          const midY = yAnchor + droop * 0.25;

          // Determine side lighting: left faces warm fireplace, right faces cool snowy window
          const leftWarmth = clamp((1 - spread) * 0.5, 0, 1);
          const needleSteps = Math.round(12 + ny * 10);

          for (let n = 0; n < needleSteps; n++) {
            const u = n / needleSteps;
            const inv = 1 - u;
            const px = inv * inv * tr.cx + 2 * inv * u * midX + u * u * endX;
            const py = inv * inv * (yAnchor - 4) + 2 * inv * u * midY + u * u * endY;

            // Layered needles: shadow -> mid emerald -> highlighted tips
            for (let k = 0; k < 3; k++) {
              const angle = Math.atan2(endY - yAnchor, endX - tr.cx) + (rand() - 0.5) * 1.45;
              const len = (7 + rand() * 9) * (0.65 + ny * 0.45);
              const nx = px + Math.cos(angle) * len;
              const ny2 = py + Math.sin(angle) * len;

              if (k === 0) {
                ctx.strokeStyle = '#0c291e';
                ctx.lineWidth = 2.1;
              } else if (k === 1) {
                const g = Math.round(62 + u * 28 + rand() * 14);
                const r = Math.round(16 + leftWarmth * 18 * u);
                const bl = Math.round(38 + (1 - leftWarmth) * 20 * u);
                ctx.strokeStyle = `rgb(${r}, ${g}, ${bl})`;
                ctx.lineWidth = 1.5;
              } else {
                // Tip highlights: warm olive-emerald on fire side, frosted teal on window side
                const r = Math.round(28 + leftWarmth * 44 * u);
                const g = Math.round(92 + u * 34);
                const bl = Math.round(52 + (1 - leftWarmth) * 34 * u);
                ctx.strokeStyle = `rgba(${r}, ${g}, ${bl}, 0.85)`;
                ctx.lineWidth = 1.05;
              }

              ctx.beginPath();
              ctx.moveTo(px, py);
              ctx.lineTo(nx, ny2);
              ctx.stroke();
            }
          }
        }
      }

      // 3. Delicate golden tinsel garlands draped across the boughs
      ctx.lineCap = 'round';
      this.garlands.forEach((g) => {
        // Subtle shadow
        ctx.strokeStyle = 'rgba(15, 8, 4, 0.42)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(g.x1, g.y1 + 2);
        ctx.quadraticCurveTo(g.cx, g.cy + 2, g.x2, g.y2 + 2);
        ctx.stroke();

        // Shimmering gold strand
        const grad = ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
        grad.addColorStop(0, 'rgba(255, 206, 120, 0.85)');
        grad.addColorStop(0.5, 'rgba(255, 234, 176, 0.72)');
        grad.addColorStop(1, 'rgba(180, 198, 224, 0.55)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(g.x1, g.y1);
        ctx.quadraticCurveTo(g.cx, g.cy, g.x2, g.y2);
        ctx.stroke();
      });

      ctx.restore();
    }

    _loop(now) {
      const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
      this.lastFrame = now;
      this.time += dt;

      this._update(dt);
      this._draw();

      requestAnimationFrame(this._loop);
    }

    _update(dt) {
      // Smooth fire stoke surge
      this.stokeTarget = Math.max(0, this.stokeTarget - dt * 0.28);
      this.stokeEnergy = lerp(this.stokeEnergy, this.stokeTarget, Math.min(1, dt * 4.5));
      this.treeRipple = Math.max(0, this.treeRipple - dt * 0.8);
      this.cocoaBoost = Math.max(0, this.cocoaBoost - dt * 0.45);

      // Update snowflakes
      const snowMode = this.getSnowMode();
      for (const s of this.snowflakes) {
        s.ry += s.vy * snowMode.mult * dt;
        s.rx += (Math.sin(this.time * 1.1 + s.phase) * s.swayAmp + 0.025 * snowMode.wind) * dt;
        if (s.ry > 1.04) {
          s.ry = -0.04;
          s.rx = Math.random();
        }
        if (s.rx > 1.05) s.rx -= 1.1;
        if (s.rx < -0.05) s.rx += 1.1;
      }

      // Ambient fireplace sparks
      const fp = this.layout.fireplace;
      const sparkRate = (7 + this.stokeEnergy * 18) * dt;
      if (Math.random() < sparkRate) {
        this.sparks.push({
          x: fp.fireX + (Math.random() - 0.5) * fp.fireW * 0.55,
          y: fp.fireY - 12 - Math.random() * fp.fireH * 0.25,
          vx: (Math.random() - 0.5) * 32,
          vy: -45 - Math.random() * (65 + this.stokeEnergy * 75),
          size: 1.1 + Math.random() * 2.0,
          life: 1,
          decay: 0.5 + Math.random() * 0.65,
          hue: 24 + Math.random() * 26
        });
      }

      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i];
        p.x += (p.vx + Math.sin(this.time * 7 + i) * 14) * dt;
        p.y += p.vy * dt;
        p.vy *= 0.985;
        p.life -= p.decay * dt;
        if (p.life <= 0) this.sparks.splice(i, 1);
      }

      // Interactive golden stardust
      for (let i = this.stardust.length - 1; i >= 0; i--) {
        const p = this.stardust[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 22 * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) this.stardust.splice(i, 1);
      }

      // Hot cocoa steam puffs
      const steamSpeed = 0.26 + this.cocoaBoost * 0.35;
      for (const puff of this.steamPuffs) {
        puff.progress += steamSpeed * dt;
        if (puff.progress >= 1) {
          puff.progress = 0;
          puff.drift = (Math.random() - 0.5) * 18;
        }
      }

      // Gift box opening animation (0..0.45 ribbon unties, 0.45..1.0 lid pops open)
      for (const g of this.gifts) {
        if (g.state === 'opening') {
          g.anim = Math.min(1, g.anim + dt * 1.45);
          if (g.anim >= 1) g.state = 'opened';
        }
      }
    }

    _draw() {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      const t = this.time;

      // Unified low-frequency fireplace pulse shared by flames, room glow, and ornament reflections
      const firePulse =
        0.84 +
        Math.sin(t * 5.2) * 0.065 +
        Math.sin(t * 11.7 + 1.3) * 0.045 +
        Math.sin(t * 2.3) * 0.04 +
        this.stokeEnergy * 0.42;

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Blit cached static room backdrop
      ctx.drawImage(this.staticCanvas, 0, 0, W, H);

      // 2. Dynamic winter night & parallax snowfall clipped inside window panes
      this._drawWindowScene(ctx, firePulse);

      // 3. Animated fireplace logs, embers, flames & mantel candle flames
      this._drawFireplaceFlames(ctx, firePulse);

      // 4. Steaming hot cocoa wisps
      this._drawCocoaSteam(ctx);

      // 5. Blit cached lush pine tree + dynamic warm firelight rim on left side
      ctx.drawImage(this.treeCanvas, 0, 0, W, H);
      this._drawTreeDynamicLighting(ctx, firePulse);

      // 6. Ornaments with dual reflections (left firelight orange, right moonlight blue)
      this._drawOrnaments(ctx, firePulse);

      // 7. Fairy lights (crisp filament cores + restrained bokeh halos) & Bethlehem Star topper
      this._drawFairyLights(ctx);
      this._drawStarTopper(ctx);

      // 8. Interactive wrapped gift boxes under the tree
      this._drawGifts(ctx, firePulse);

      // 9. Cinematic unified lighting pass: multiply shadow depth + screen warm hearth spill + lighter sparks/stardust
      this._drawCinematicLighting(ctx, firePulse);
      this._drawSparksAndStardust(ctx);

      ctx.restore();
    }

    _drawWindowScene(ctx, firePulse) {
      const win = this.layout.window;
      const t = this.time;

      ctx.save();
      ctx.beginPath();
      ctx.rect(win.x, win.y, win.w, win.h);
      ctx.clip();

      // Cold midnight blue winter sky gradient
      const skyGrad = ctx.createLinearGradient(win.x, win.y, win.x, win.y + win.h);
      skyGrad.addColorStop(0, '#071429');
      skyGrad.addColorStop(0.55, '#112a4c');
      skyGrad.addColorStop(1, '#1e426b');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(win.x, win.y, win.w, win.h);

      // Subtle northern winter moon & atmospheric halo
      const moonX = win.x + win.w * 0.72;
      const moonY = win.y + win.h * 0.24;
      const moonHalo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, win.w * 0.34);
      moonHalo.addColorStop(0, 'rgba(218, 240, 255, 0.55)');
      moonHalo.addColorStop(0.35, 'rgba(130, 185, 240, 0.18)');
      moonHalo.addColorStop(1, 'rgba(30, 66, 110, 0)');
      ctx.fillStyle = moonHalo;
      ctx.fillRect(win.x, win.y, win.w, win.h);

      ctx.fillStyle = '#eef8ff';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 15, 0, Math.PI * 2);
      ctx.fill();

      // Twinkling stars
      for (const st of this.windowStars) {
        const alpha = 0.3 + 0.65 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
        ctx.fillStyle = `rgba(225, 244, 255, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(win.x + st.rx * win.w, win.y + st.ry * win.h, st.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Distant snowy hill & pine tree silhouettes
      ctx.fillStyle = '#153152';
      ctx.beginPath();
      ctx.moveTo(win.x, win.y + win.h);
      ctx.lineTo(win.x, win.y + win.h * 0.76);
      ctx.quadraticCurveTo(win.x + win.w * 0.35, win.y + win.h * 0.68, win.x + win.w * 0.68, win.y + win.h * 0.78);
      ctx.quadraticCurveTo(win.x + win.w * 0.88, win.y + win.h * 0.82, win.x + win.w, win.y + win.h * 0.74);
      ctx.lineTo(win.x + win.w, win.y + win.h);
      ctx.closePath();
      ctx.fill();

      // Distant snow-capped pines
      const pinePositions = [0.12, 0.24, 0.42, 0.64, 0.82, 0.93];
      pinePositions.forEach((px, idx) => {
        const x = win.x + win.w * px;
        const baseY = win.y + win.h * (0.77 + (idx % 2) * 0.04);
        const ph = 34 + (idx % 3) * 14;
        ctx.fillStyle = '#0d223b';
        ctx.beginPath();
        ctx.moveTo(x, baseY - ph);
        ctx.lineTo(x - ph * 0.34, baseY);
        ctx.lineTo(x + ph * 0.34, baseY);
        ctx.closePath();
        ctx.fill();

        // Moonlight snow dust on pine tip
        ctx.fillStyle = 'rgba(205, 232, 255, 0.36)';
        ctx.beginPath();
        ctx.moveTo(x, baseY - ph);
        ctx.lineTo(x - ph * 0.14, baseY - ph * 0.56);
        ctx.lineTo(x + ph * 0.18, baseY - ph * 0.52);
        ctx.closePath();
        ctx.fill();
      });

      // Foreground snowbank on bottom edge of window
      ctx.fillStyle = '#c8dff5';
      ctx.beginPath();
      ctx.moveTo(win.x, win.y + win.h);
      ctx.quadraticCurveTo(win.x + win.w * 0.3, win.y + win.h - 14, win.x + win.w * 0.62, win.y + win.h - 7);
      ctx.quadraticCurveTo(win.x + win.w * 0.85, win.y + win.h - 16, win.x + win.w, win.y + win.h - 6);
      ctx.lineTo(win.x + win.w, win.y + win.h);
      ctx.closePath();
      ctx.fill();

      // 3-layer parallax snowflakes (Codex polish: dim tiny far flakes, crisp mid, near diagonal wind-streaked bokeh)
      const snowMode = this.getSnowMode();
      for (const s of this.snowflakes) {
        const sx = win.x + s.rx * win.w;
        const sy = win.y + s.ry * win.h;
        if (s.layer === 0) {
          ctx.fillStyle = 'rgba(205, 228, 250, 0.34)';
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 0.85, 0, Math.PI * 2);
          ctx.fill();
        } else if (s.layer === 1) {
          ctx.fillStyle = 'rgba(232, 244, 255, 0.72)';
          ctx.beginPath();
          ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Near layer: soft wind-streaked bokeh flake
          const dx = snowMode.wind * 5.5;
          const dy = 5.5 * snowMode.mult;
          ctx.strokeStyle = 'rgba(240, 249, 255, 0.38)';
          ctx.lineWidth = s.r * 1.1;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx - dx, sy - dy);
          ctx.lineTo(sx, sy);
          ctx.stroke();

          const bg = ctx.createRadialGradient(sx, sy, 0.3, sx, sy, s.r * 1.5);
          bg.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
          bg.addColorStop(0.55, 'rgba(225, 242, 255, 0.45)');
          bg.addColorStop(1, 'rgba(225, 242, 255, 0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Delicate frost in window corners
      const frostCorners = [
        [win.x, win.y],
        [win.x + win.w, win.y],
        [win.x, win.y + win.h],
        [win.x + win.w, win.y + win.h]
      ];
      frostCorners.forEach(([cx, cy]) => {
        const fg = ctx.createRadialGradient(cx, cy, 4, cx, cy, win.w * 0.22);
        fg.addColorStop(0, 'rgba(220, 240, 255, 0.38)');
        fg.addColorStop(0.55, 'rgba(185, 222, 255, 0.12)');
        fg.addColorStop(1, 'rgba(185, 222, 255, 0)');
        ctx.fillStyle = fg;
        ctx.fillRect(win.x, win.y, win.w, win.h);
      });

      // Subtle warm indoor fire reflection on the left glass pane
      const glassReflect = ctx.createLinearGradient(win.x, win.y + win.h, win.x + win.w * 0.65, win.y);
      glassReflect.addColorStop(0, `rgba(255, 166, 82, ${(0.11 * firePulse).toFixed(3)})`);
      glassReflect.addColorStop(1, 'rgba(255, 166, 82, 0)');
      ctx.fillStyle = glassReflect;
      ctx.fillRect(win.x, win.y, win.w, win.h);

      ctx.restore();

      // Wooden mullions (cross bars) + snow ledges on mullions
      ctx.fillStyle = '#331d13';
      const midX = win.x + win.w * 0.5;
      const midY = win.y + win.h * 0.48;
      ctx.fillRect(midX - 5, win.y, 10, win.h);
      ctx.fillRect(win.x, midY - 5, win.w, 10);

      // Soft snow accumulation sitting on the horizontal mullion
      ctx.fillStyle = 'rgba(224, 240, 255, 0.72)';
      ctx.beginPath();
      ctx.roundRect(win.x + 2, midY - 8, win.w - 4, 4.5, 3);
      ctx.fill();

      // Subtle cool moonlight spilling onto wall around window
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const moonSpill = ctx.createRadialGradient(
        win.x + win.w * 0.45,
        win.y + win.h * 0.5,
        win.w * 0.15,
        win.x + win.w * 0.45,
        win.y + win.h * 0.5,
        win.w * 1.15
      );
      moonSpill.addColorStop(0, 'rgba(110, 172, 235, 0.13)');
      moonSpill.addColorStop(1, 'rgba(40, 90, 160, 0)');
      ctx.fillStyle = moonSpill;
      ctx.fillRect(win.x - win.w * 0.6, win.y - 80, win.w * 2, win.h + 240);
      ctx.restore();
    }

    _drawFireplaceFlames(ctx, firePulse) {
      const fp = this.layout.fireplace;
      const t = this.time;
      const cx = fp.fireX;
      const baseY = fp.fireY - 8;

      // Clip interior fire & glowing embers cleanly to arched firebox recess
      const fbX = fp.fireX - fp.fireW * 0.5;
      const fbY = fp.fireY - fp.fireH;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(fbX, fp.fireY);
      ctx.lineTo(fbX, fbY + 24);
      ctx.quadraticCurveTo(fp.fireX, fbY - 14, fbX + fp.fireW, fbY + 24);
      ctx.lineTo(fbX + fp.fireW, fp.fireY);
      ctx.closePath();
      ctx.clip();

      // Glowing fireback brick illumination inside hearth
      const backGlow = ctx.createRadialGradient(cx, baseY - 14, 6, cx, baseY - 22, fp.fireW * 0.75);
      backGlow.addColorStop(0, `rgba(255, 118, 32, ${clamp(0.45 * firePulse, 0, 0.85)})`);
      backGlow.addColorStop(0.6, `rgba(150, 38, 12, ${clamp(0.26 * firePulse, 0, 0.6)})`);
      backGlow.addColorStop(1, 'rgba(20, 6, 3, 0)');
      ctx.fillStyle = backGlow;
      ctx.fillRect(fbX, fbY - 16, fp.fireW, fp.fireH + 20);

      // Glowing ember bed
      const emberGrad = ctx.createRadialGradient(cx, baseY, 4, cx, baseY, fp.fireW * 0.52);
      emberGrad.addColorStop(0, `rgba(255, 196, 88, ${clamp(0.85 * firePulse, 0, 1)})`);
      emberGrad.addColorStop(0.45, `rgba(235, 76, 18, ${clamp(0.75 * firePulse, 0, 1)})`);
      emberGrad.addColorStop(1, 'rgba(90, 18, 4, 0)');
      ctx.fillStyle = emberGrad;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 2, fp.fireW * 0.46, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crossed charred oak logs with pulsing red-hot ember cracks along the wood grain
      const drawCharredLog = (angle, lenRatio, thickness) => {
        ctx.save();
        ctx.translate(cx, baseY - 2);
        ctx.rotate(angle);
        const halfL = fp.fireW * lenRatio * 0.5;
        ctx.fillStyle = '#24120c';
        ctx.beginPath();
        ctx.roundRect(-halfL, -thickness * 0.5, halfL * 2, thickness, 5);
        ctx.fill();

        // Pulsing red-orange glowing cracks bound to firePulse
        const crackAlpha = clamp(0.48 + 0.42 * firePulse, 0, 1);
        ctx.strokeStyle = `rgba(255, 118, 34, ${crackAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-halfL * 0.68, 1);
        ctx.lineTo(-halfL * 0.18, -1.5);
        ctx.lineTo(halfL * 0.25, 1.8);
        ctx.lineTo(halfL * 0.62, -0.5);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 214, 110, ${(crackAlpha * 0.65).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(-halfL * 0.35, 2.5);
        ctx.lineTo(halfL * 0.12, 0.5);
        ctx.stroke();
        ctx.restore();
      };

      drawCharredLog(-0.16, 0.68, 11);
      drawCharredLog(0.16, 0.62, 10);

      // Multi-layered procedural flame tongues (outer crimson-orange -> mid amber -> bright additive core)
      const tongues = [
        { dx: -16, w: 22, h: 52, speed: 6.2, phase: 0.2 },
        { dx: 15, w: 21, h: 48, speed: 6.8, phase: 2.1 },
        { dx: 0, w: 30, h: 68, speed: 5.4, phase: 1.0 },
        { dx: -6, w: 18, h: 46, speed: 8.1, phase: 3.4 },
        { dx: 7, w: 17, h: 44, speed: 7.5, phase: 4.8 }
      ];

      const heightBoost = 0.88 + this.stokeEnergy * 0.55;

      // Outer & mid flames
      tongues.forEach((f, idx) => {
        const sway = Math.sin(t * f.speed + f.phase) * 7 + Math.sin(t * 2.8 + idx) * 3;
        const fh = f.h * heightBoost * (0.9 + 0.14 * Math.sin(t * (f.speed + 1.5) + f.phase));
        const fx = cx + f.dx;

        const grad = ctx.createLinearGradient(fx, baseY - 4, fx + sway, baseY - fh);
        grad.addColorStop(0, 'rgba(255, 86, 18, 0.92)');
        grad.addColorStop(0.55, 'rgba(255, 168, 42, 0.78)');
        grad.addColorStop(1, 'rgba(255, 226, 120, 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(fx - f.w * 0.5, baseY - 4);
        ctx.quadraticCurveTo(fx - f.w * 0.6, baseY - fh * 0.55, fx + sway, baseY - fh);
        ctx.quadraticCurveTo(fx + f.w * 0.6, baseY - fh * 0.55, fx + f.w * 0.5, baseY - 4);
        ctx.closePath();
        ctx.fill();
      });

      // Additive bright flame core ('lighter' reserved strictly for flame core & sparks)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const coreH = 38 * heightBoost;
      const coreSway = Math.sin(t * 7.2) * 4;
      const coreGrad = ctx.createRadialGradient(cx + coreSway * 0.3, baseY - 12, 2, cx, baseY - 16, coreH * 0.85);
      coreGrad.addColorStop(0, 'rgba(255, 250, 210, 0.92)');
      coreGrad.addColorStop(0.45, 'rgba(255, 188, 72, 0.55)');
      coreGrad.addColorStop(1, 'rgba(255, 110, 20, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(cx + coreSway * 0.25, baseY - coreH * 0.38, fp.fireW * 0.26, coreH * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore(); // end additive flame core
      ctx.restore(); // end firebox clip

      // Mantel candle flames (drawn outside firebox clip)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const mantelY = fp.y - 6;
      const candleTops = [
        [fp.x + fp.w * 0.16, mantelY - 36],
        [fp.x + fp.w * 0.84, mantelY - 28]
      ];
      candleTops.forEach(([x, y], i) => {
        const flick = Math.sin(t * 9 + i * 2.4) * 1.4;
        const cg = ctx.createRadialGradient(x, y - 4, 1, x, y - 4, 18);
        cg.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
        cg.addColorStop(0.35, 'rgba(255, 178, 74, 0.45)');
        cg.addColorStop(1, 'rgba(255, 140, 40, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(x, y - 4, 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff8dc';
        ctx.beginPath();
        ctx.ellipse(x + flick * 0.4, y - 5, 2.3, 5.2, flick * 0.08, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    _drawCocoaSteam(ctx) {
      const mug = this.layout.mug;
      ctx.save();
      for (const puff of this.steamPuffs) {
        const p = puff.progress;
        const x = mug.cx + Math.sin(this.time * 2.2 + puff.phase) * (5 + p * 8) + puff.drift * p;
        const y = mug.cy - 14 - p * (36 + this.cocoaBoost * 24);
        const alpha = Math.sin(p * Math.PI) * (0.22 + this.cocoaBoost * 0.16);
        const r = puff.size * (0.65 + p * 1.15);

        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255, 244, 228, ${alpha.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255, 244, 228, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawTreeDynamicLighting(ctx, firePulse) {
      const tr = this.layout.tree;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Warm firelight sweeping across the fireplace-facing (left) side of the tree
      const fireWash = ctx.createRadialGradient(
        tr.cx - tr.maxHalfW * 0.95,
        tr.baseY - tr.h * 0.22,
        12,
        tr.cx - tr.maxHalfW * 0.25,
        tr.baseY - tr.h * 0.3,
        tr.maxHalfW * 1.45
      );
      fireWash.addColorStop(0, `rgba(255, 148, 52, ${(0.22 * firePulse).toFixed(3)})`);
      fireWash.addColorStop(0.55, `rgba(255, 120, 36, ${(0.09 * firePulse).toFixed(3)})`);
      fireWash.addColorStop(1, 'rgba(255, 100, 20, 0)');

      ctx.beginPath();
      ctx.moveTo(tr.cx, tr.topY);
      ctx.lineTo(tr.cx - tr.maxHalfW * 1.02, tr.baseY);
      ctx.lineTo(tr.cx + tr.maxHalfW * 0.4, tr.baseY);
      ctx.closePath();
      ctx.fillStyle = fireWash;
      ctx.fill();

      // Cool moonlight kissing the window-facing (right) bough tips
      const moonWash = ctx.createRadialGradient(
        tr.cx + tr.maxHalfW * 1.05,
        tr.topY + tr.h * 0.35,
        10,
        tr.cx + tr.maxHalfW * 0.4,
        tr.topY + tr.h * 0.45,
        tr.maxHalfW * 1.1
      );
      moonWash.addColorStop(0, 'rgba(130, 195, 255, 0.14)');
      moonWash.addColorStop(1, 'rgba(80, 140, 220, 0)');
      ctx.beginPath();
      ctx.moveTo(tr.cx, tr.topY);
      ctx.lineTo(tr.cx + tr.maxHalfW * 1.02, tr.baseY);
      ctx.lineTo(tr.cx - tr.maxHalfW * 0.2, tr.baseY);
      ctx.closePath();
      ctx.fillStyle = moonWash;
      ctx.fill();

      ctx.restore();
    }

    _drawOrnaments(ctx, firePulse) {
      for (const o of this.ornaments) {
        // Tiny golden cap
        ctx.fillStyle = '#d4a94e';
        ctx.fillRect(o.x - 2.2, o.y - o.r - 2.5, 4.4, 3);

        // Off-center radial gradient sphere
        const grad = ctx.createRadialGradient(
          o.x - o.r * 0.35,
          o.y - o.r * 0.3,
          o.r * 0.1,
          o.x,
          o.y,
          o.r
        );
        grad.addColorStop(0, o.style.light);
        grad.addColorStop(0.45, o.style.base);
        grad.addColorStop(1, o.style.dark);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        ctx.fill();

        // Left-side warm orange firelight reflection
        ctx.fillStyle = `rgba(255, 186, 98, ${(0.55 * o.fireExposure * firePulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(o.x - o.r * 0.42, o.y + o.r * 0.08, o.r * 0.24, o.r * 0.42, -0.25, 0, Math.PI * 2);
        ctx.fill();

        // Right-side cool blue moonlight rim reflection
        ctx.fillStyle = 'rgba(165, 218, 255, 0.34)';
        ctx.beginPath();
        ctx.ellipse(o.x + o.r * 0.48, o.y - o.r * 0.15, o.r * 0.15, o.r * 0.32, 0.2, 0, Math.PI * 2);
        ctx.fill();

        // Crisp specular pinpoint
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.beginPath();
        ctx.arc(o.x - o.r * 0.32, o.y - o.r * 0.36, o.r * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawFairyLights(ctx) {
      const mode = this.getLightMode();
      const t = this.time;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (const b of this.fairyLights) {
        let intensity;
        if (mode.id === 'waltz') {
          const wave = Math.sin(t * 2.6 - b.normY * 6.5);
          intensity = 0.45 + 0.55 * (0.5 + 0.5 * wave);
        } else {
          intensity = 0.5 + 0.5 * Math.sin(t * b.speed + b.phase);
        }

        // Click ripple boost
        if (this.treeRipple > 0) {
          const waveY = 1 - this.treeRipple;
          const dist = Math.abs(b.normY - waveY);
          intensity = clamp(intensity + Math.max(0, 1 - dist * 4) * 0.65, 0, 1.3);
        }

        const color = mode.palette[b.colorIndex % mode.palette.length];
        const haloR = 8 + intensity * 9;

        // Restrained bokeh halo
        const halo = ctx.createRadialGradient(b.x, b.y, 0.5, b.x, b.y, haloR);
        halo.addColorStop(0, color);
        halo.addColorStop(0.32, `${color}66`);
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = clamp(0.42 + intensity * 0.42, 0, 0.9);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(b.x, b.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp bright filament core
        ctx.globalAlpha = clamp(0.75 + intensity * 0.25, 0, 1);
        ctx.fillStyle = '#fffdf5';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.7 + intensity * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    _drawStarTopper(ctx) {
      const tr = this.layout.tree;
      const sx = tr.cx;
      const sy = tr.topY - 6;
      const t = this.time;
      const pulse = 0.88 + 0.12 * Math.sin(t * 3.1) + this.treeRipple * 0.35;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Warm golden halo
      const halo = ctx.createRadialGradient(sx, sy, 2, sx, sy, 48 * pulse);
      halo.addColorStop(0, 'rgba(255, 250, 214, 0.92)');
      halo.addColorStop(0.32, 'rgba(255, 210, 108, 0.44)');
      halo.addColorStop(1, 'rgba(255, 170, 50, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, 48 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // 8-point Bethlehem star geometry
      ctx.translate(sx, sy);
      ctx.rotate(Math.sin(t * 0.9) * 0.05);

      const drawStar = (outerR, innerR, points, fill) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        for (let i = 0; i < points * 2; i++) {
          const r = i % 2 === 0 ? outerR : innerR;
          const a = (i * Math.PI) / points - Math.PI / 2;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      };

      drawStar(20 * pulse, 6.5 * pulse, 5, '#ffd773');
      drawStar(13 * pulse, 3.8 * pulse, 4, '#fff9e2');

      ctx.restore();
    }

    _drawGifts(ctx, firePulse) {
      for (const g of this.gifts) {
        const ribbonLoose = clamp(g.anim / 0.45, 0, 1);
        const lidPop = clamp((g.anim - 0.42) / 0.58, 0, 1);
        const easeLid = 1 - Math.pow(1 - lidPop, 3);

        ctx.save();

        // Soft floor shadow
        ctx.fillStyle = 'rgba(8, 3, 2, 0.45)';
        ctx.beginPath();
        ctx.ellipse(g.x + g.w * 0.5, g.y + g.h + 2, g.w * 0.58, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        // Warm golden glow escaping from inside when lid opens
        if (lidPop > 0.05) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const glow = ctx.createRadialGradient(
            g.x + g.w * 0.5,
            g.y + 4,
            2,
            g.x + g.w * 0.5,
            g.y - 6,
            g.w * 0.8
          );
          glow.addColorStop(0, `rgba(255, 224, 130, ${(0.72 * easeLid).toFixed(3)})`);
          glow.addColorStop(1, 'rgba(255, 170, 50, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(g.x + g.w * 0.5, g.y, g.w * 0.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Box body
        ctx.fillStyle = g.body;
        ctx.beginPath();
        ctx.roundRect(g.x, g.y + 8, g.w, g.h - 8, 4);
        ctx.fill();

        // Warm firelight highlight on left edge of box
        ctx.fillStyle = `rgba(255, 180, 90, ${(0.2 * firePulse).toFixed(3)})`;
        ctx.fillRect(g.x, g.y + 8, g.w * 0.25, g.h - 8);

        // Vertical ribbon
        ctx.fillStyle = g.ribbon;
        ctx.fillRect(g.x + g.w * 0.5 - 4, g.y + 8, 8, g.h - 8);

        // Lid (lifts & tilts when opened)
        ctx.save();
        ctx.translate(g.x + g.w * 0.5, g.y + 8);
        ctx.translate(easeLid * 8, -easeLid * 18);
        ctx.rotate(easeLid * 0.34);

        ctx.fillStyle = g.body;
        ctx.beginPath();
        ctx.roundRect(-g.w * 0.5 - 3, -9, g.w + 6, 11, 3);
        ctx.fill();
        ctx.fillStyle = g.ribbon;
        ctx.fillRect(-4, -9, 8, 11);

        // Ribbon bow (loosens & spreads first before lid pops!)
        const bowSpread = 1 + ribbonLoose * 0.55;
        const bowAlpha = 1 - lidPop * 0.65;
        ctx.globalAlpha = bowAlpha;
        ctx.strokeStyle = g.ribbon;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(-6 * bowSpread, -12 - ribbonLoose * 4, 6.5, 4, -0.35 - ribbonLoose * 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(6 * bowSpread, -12 - ribbonLoose * 4, 6.5, 4, 0.35 + ribbonLoose * 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      }
    }

    _drawCinematicLighting(ctx, firePulse) {
      const W = this.width;
      const H = this.height;
      const fp = this.layout.fireplace;

      // 1. Subtle multiply vignette for cozy cabin framing
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      const vig = ctx.createRadialGradient(W * 0.48, H * 0.55, W * 0.22, W * 0.5, H * 0.5, W * 0.72);
      vig.addColorStop(0, 'rgba(255, 255, 255, 1)');
      vig.addColorStop(0.75, 'rgba(220, 200, 195, 1)');
      vig.addColorStop(1, 'rgba(110, 92, 96, 1)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();

      // 2. Screen-blended warm firelight radiating from the fireplace across the floor, rug, and room
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const roomGlow = ctx.createRadialGradient(
        fp.fireX,
        fp.fireY - 24,
        16,
        fp.fireX + W * 0.1,
        fp.fireY - 10,
        W * 0.56
      );
      roomGlow.addColorStop(0, `rgba(255, 156, 56, ${(0.34 * firePulse).toFixed(3)})`);
      roomGlow.addColorStop(0.32, `rgba(255, 122, 38, ${(0.17 * firePulse).toFixed(3)})`);
      roomGlow.addColorStop(0.68, `rgba(210, 88, 28, ${(0.06 * firePulse).toFixed(3)})`);
      roomGlow.addColorStop(1, 'rgba(140, 50, 10, 0)');
      ctx.fillStyle = roomGlow;
      ctx.fillRect(0, 0, W, H);

      // Floor firelight bounce pool
      const floorPool = ctx.createRadialGradient(
        fp.fireX + 26,
        fp.fireY + 26,
        10,
        fp.fireX + 55,
        fp.fireY + 34,
        W * 0.34
      );
      floorPool.addColorStop(0, `rgba(255, 174, 78, ${(0.28 * firePulse).toFixed(3)})`);
      floorPool.addColorStop(1, 'rgba(255, 120, 30, 0)');
      ctx.fillStyle = floorPool;
      ctx.beginPath();
      ctx.ellipse(fp.fireX + 55, fp.fireY + 34, W * 0.34, H * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawSparksAndStardust(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (const p of this.sparks) {
        ctx.fillStyle = `hsla(${p.hue}, 100%, 72%, ${clamp(p.life, 0, 1).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const s of this.stardust) {
        ctx.globalAlpha = clamp(s.life, 0, 1);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * s.life, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // Render a downloadable postcard PNG with the current custom blessing text painted on top
    exportPostcardDataURL(titleText, subtitleText) {
      const out = document.createElement('canvas');
      out.width = this.canvas.width;
      out.height = this.canvas.height;
      const octx = out.getContext('2d');
      octx.drawImage(this.canvas, 0, 0);

      octx.save();
      octx.scale(this.dpr, this.dpr);

      // Subtle top vignette for crisp postcard typography
      const grad = octx.createLinearGradient(0, 0, 0, 130);
      grad.addColorStop(0, 'rgba(14, 7, 5, 0.58)');
      grad.addColorStop(1, 'rgba(14, 7, 5, 0)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, this.width, 130);

      octx.textAlign = 'center';
      octx.fillStyle = '#ffd89b';
      octx.font = '600 12px "Segoe UI", "PingFang SC", sans-serif';
      octx.fillText('MERRY CHRISTMAS · 冬夜暖炉', this.width * 0.5, 36);

      octx.fillStyle = '#fff8ec';
      octx.shadowColor = 'rgba(0, 0, 0, 0.7)';
      octx.shadowBlur = 14;
      octx.font = '600 28px "PingFang SC", "Microsoft YaHei", serif';
      octx.fillText(titleText, this.width * 0.5, 72);

      octx.shadowBlur = 8;
      octx.fillStyle = 'rgba(255, 240, 218, 0.88)';
      octx.font = '400 14px "Segoe UI", "PingFang SC", sans-serif';
      octx.fillText(subtitleText, this.width * 0.5, 100);

      octx.restore();
      return out.toDataURL('image/png');
    }
  }

  window.ChristmasRoomScene = ChristmasRoomScene;
})();
