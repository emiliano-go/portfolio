// Paints the hero's ASCII field off the main thread.
//
// The field is ~16k glyphs; drawing it on the main thread cost seconds of
// blocking time under CPU throttling. The same drawing code runs here instead,
// so scrolling, input and paint stay responsive even when a frame is late.
//
// Protocol: {type:'init'|'resize'|'theme'|'pause'|'resume', ...}

var LEVELS = 8;
var ALPHA_FLOOR = 0.035;
var MIN_FRAME_MS = 45;   // ~22 fps is plenty for a slow shimmer
var CHARS = '/\\|_-~=+<>{}[]()#*^:.';

var canvas = null;
var ctx = null;
var dpr = 1;
var cols = 0;
var rows = 0;
var cellW = 6.2;
var cellH = 10;
var dims = [];
var phases = [];
var light = false;
var running = false;
var timer = 0;

function seed() {
  dims = new Array(cols * rows);
  phases = new Array(cols * rows);
  for (var i = 0; i < cols * rows; i++) {
    dims[i] = 0.2 + Math.random() * 0.8;
    phases[i] = Math.random() * Math.PI * 2;
  }
}

function size(w, h, ratio) {
  dpr = ratio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  cols = Math.ceil(w / cellW);
  rows = Math.ceil(h / cellH);
  seed();
}

function draw(time) {
  if (!ctx) return;
  var w = canvas.width / dpr;
  var h = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  var color = light ? '30,40,55' : '140,160,180';
  var baseAlpha = light ? 0.4 : 0.3;
  ctx.font = '10px monospace';
  ctx.textBaseline = 'top';
  var t = time * 0.001;
  var idx = 0;
  for (var r = 0; r < rows; r++) {
    var rowFade = r / rows > 0.7 ? 1 - Math.pow((r / rows - 0.7) / 0.3, 2) : 1;
    var runLevel = -2;
    var runStart = 0;
    var run = '';
    for (var c = 0; c < cols; c++) {
      var wave = Math.sin(t * 0.3 + phases[idx]);
      var ci = Math.floor((wave * 0.5 + 0.5) * CHARS.length) % CHARS.length;
      var a = baseAlpha * dims[idx] * Math.abs(wave) * rowFade;
      idx++;
      var level = a < ALPHA_FLOOR ? -1 : Math.min(LEVELS - 1, (a * LEVELS / baseAlpha) | 0);
      if (level !== runLevel) {
        if (runLevel >= 0 && run) {
          ctx.fillStyle = 'rgba(' + color + ',' + (((runLevel + 0.5) / LEVELS) * baseAlpha) + ')';
          ctx.fillText(run, runStart * cellW, r * cellH);
        }
        runLevel = level;
        runStart = c;
        run = '';
      }
      if (level >= 0) run += CHARS[ci];
    }
    if (runLevel >= 0 && run) {
      ctx.fillStyle = 'rgba(' + color + ',' + (((runLevel + 0.5) / LEVELS) * baseAlpha) + ')';
      ctx.fillText(run, runStart * cellW, r * cellH);
    }
  }
}

function tick() {
  if (!running) return;
  var now = performance.now();
  draw(now);
  self.postMessage({ type: 'frame' });
  timer = setTimeout(tick, MIN_FRAME_MS);
}

function start() {
  if (running || !ctx) return;
  running = true;
  tick();
}

function stop() {
  running = false;
  if (timer) clearTimeout(timer);
  timer = 0;
}

self.onmessage = function (event) {
  var data = event.data || {};
  switch (data.type) {
    case 'init':
      canvas = data.canvas;
      ctx = canvas.getContext('2d');
      light = !!data.light;
      size(data.w, data.h, data.dpr);
      if (data.animate) start();
      else draw(0);
      break;
    case 'resize':
      if (!canvas) break;
      size(data.w, data.h, data.dpr);
      if (running) draw(performance.now());
      break;
    case 'theme':
      light = !!data.light;
      if (!running) draw(0);
      break;
    case 'pause':
      stop();
      break;
    case 'resume':
      start();
      break;
  }
};
