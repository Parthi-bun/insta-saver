(() => {
  'use strict';

  // One cell is one art pixel. Light comes from the upper left.
  const palette = {
    k: '#1a1a1f', c: '#efe4d3', a: '#f0b48a', r: '#c97b74', g: '#93a98d', b: '#7d8ba6',
    w: '#fff5df', t: '#d5bdac', o: '#db8e68', d: '#914f50', s: '#607972', m: '#c2d2a3',
    l: '#abb9cc', n: '#475169', i: '#292d40', v: '#343b51'
  };

  function stamp(ctx, rows, x, y) {
    for (const row of rows) {
      for (let i = 0; i < row.length;) {
        const color = row[i];
        let end = i + 1;
        while (row[end] === color) end++;
        if (color !== '.') {
          ctx.fillStyle = palette[color];
          ctx.fillRect(x + i, y, end - i, 1);
        }
        i = end;
      }
      y++;
    }
  }

  const heart = ['.rr.rr', 'rcrrrrr', 'rrrrrrr', '.rrrrr', '..rrr', '...r'];
  const note = ['..bbbb', '..bccb', '..b..b', '..b.bb', '.bb.bb', 'bbb', 'bb'];
  const snore = ['bbbb', '...b', '..b', '.b', 'bbbb'];
  const biscuit = ['.aa', 'acad', 'aoad', '.dd'];
  const paw = [
    '..cc.cc', '..cc.cc', 'c......c', 'c..aa..c',
    '..aaaa', '.aaaaaa', '.ao..oa'
  ];
  const moon = [
    '...ccc', '..cc', '.wc', 'cwc', 'ccc', 'ccc.....b',
    '.ccc...bc', '..cccccc', '...tttc'
  ];

  // All three animals use the point between their feet as the origin.
  const catFace = [
    '..c..........a',
    '.cca........aao',
    '.craa......aora',
    '.crraacccaaorra',
    '.arraaoaoaoarra',
    '.araaaoraroaaoo',
    '.aaaaaaaoaaaaao',
    '.aaaaaaccaaaaao',
    'caaaaaccccaaaaao',
    'aaaaaaccccaaaaao',
    'aaaaaccccccaaaao',
    'aarrcccddcccrrao',
    'occcckckkckcccco',
    '.ccccckcckcccct',
    '..tcccccccccct',
    '....ttcccttt'
  ];
  const tails = [
    ['....cc', '...act', '...aao', '...roo', '..aao', '.aao', 'ooo'],
    ['...cc', '...cct', '....aa', '....ao', '...roo', '...ro', '..aao', '.aao', 'ooo'],
    ['..cc', '.cctt', '...aaa', '....ao', '....ao', '...orr', '...ao', '..aao', '.aao', 'ooo']
  ];

  function drawCat(ctx, pose, frame, eyes, dx, dy) {
    const walking = pose === 'walk';
    const curled = pose === 'sleep';
    const low = pose === 'squash' || curled;
    const step = frame % 4;
    let x = -12, y = -18;
    if (pose === 'hold') {
      stamp(ctx, [
        '...oaaaaaaaao', '..oacccccccaoo', '.oaccctcctccaoo',
        '.aactcccccctaoo', '.cctccccccctct.oo..cc', '.ttocccccccott..ooact',
        '...aacccttaao...aaao', '...oaaaooaaao.oooo', '...oaao..oaaoddd',
        '...occt..occt', '...tctt..tctt'
      ], -8, -11);
      x = -8;
      y = -25;
    } else if (curled) {
      stamp(ctx, [
        '......cccaaaaa', '....caaaaaoaaoao', '...caaaaaaroarooao',
        '..aaaaaaaaoaaaoaaao', '.aaaaaaaaaaaaaaaaao', 'aaaaaaaaaaaaaaaaaaao',
        'aaaaaaaaaaaaaaaooaro', 'aaaaaaaaaaaaaooaarro', 'oaaaaaaaaaaaooaaaaoo',
        '.ooooooooooodoooaao', '..ddddddddddddddoo'
      ], -10, -11);
      x = -11;
      y = -16;
    } else {
      const stretching = pose === 'stretch' || pose === 'eat';
      const raised = walking || stretching || pose === 'alert';
      const tail = tails[stretching ? 2 : frame % 4 === 3 ? 1 : frame % 4];
      stamp(ctx, tail, 6, -tail.length - (raised ? 4 : 1));
      const back = raised ? -13 : low ? -10 : -11;
      stamp(ctx, [
        '....caaaaoaa', '..ccaaaoaroro', '.caaaaaaararao', 'aaaaaaaaaoaaao',
        'aaaaaaaaaaaaaao', 'aaaaaaaaaaaooro', 'aaaaaaaaaaarooo', 'ccaaaaaaaaaaaoo',
        'ccccccaaaaooao', '.tctttooooooo'
      ], -6, back);
      if (walking) {
        const stride = [2, 0, -2, 0][step];
        for (const foot of [-7, 5]) {
          stamp(ctx, ['ooo', 'ooo', 'roo', 'ttt'], foot - stride, -5);
          stamp(ctx, ['aaaa', 'aaao', 'aaao', 'ccct', 'ccct'], foot + stride, -5);
        }
        y = -21 + step % 2;
      } else if (stretching) {
        stamp(ctx, [
          '................aaao', '......cccccct...aaao', '..aaaaccccct....aaao',
          '.cccaaaaaoo.....ccct', 'ccctdddd........ccct'
        ], -12, -5);
        x--;
        y = -17;
      } else {
        stamp(ctx, [
          '....cccccctttaaaaoo', '..cccccccccctaaaaoo', '.cttcccccttooooooo',
          'cccccctccccctooooo', 'cttcctdcttctddddd'
        ], -10, -5);
        if (low) y += 2;
        if (raised) y -= 2;
      }
    }
    if (pose === 'alert') y--;
    if (pose === 'happy' || pose === 'eat') y += frame % 2;
    stamp(ctx, catFace, x, y);
    for (const left of [x + 3, x + 11]) {
      if (eyes === 'happy') stamp(ctx, ['.kk', 'k..k'], left - 1, y + 9);
      else if (eyes === 'shut') stamp(ctx, ['kkk'], left - 1, y + 10);
      else stamp(ctx, eyes === 'wide' ? ['kkk', 'kwk', 'kkk'] : ['wk', 'kk', 'kk'],
        left + dx, y + 8 + dy);
    }
    if (curled) {
      stamp(ctx, [
        '.................aoo', '...cccaaaaaooaaoaaoo', '..ccttaaooaaaooaaao',
        '..tttaaaorraaorroo', '....oooooooooooo'
      ], -10, -5);
    }
    if (pose === 'happy') stamp(ctx, ['..b', 'b..b', '.b..b', '..b'], x - 4, y - 3);
  }

  const frogFace = [
    '..mmmm....mmmm',
    '.mccccm..mccccm',
    'mccccccmmccccccg',
    'mccccccggccccccg',
    'gccccccggccccccs',
    'ggccccggggccccgs',
    'grrggggggggggrrs',
    'ggggkggggggkgggs',
    '.ggggkkkkkkgggs',
    '..sgmmmmmmmmgs'
  ];

  function drawFrog(ctx, pose, frame, eyes, dx, dy) {
    const flying = pose === 'hop' || pose === 'hold';
    const pulse = pose === 'throat' ? 1 : 0;
    const low = pose === 'sleep' || pose === 'squash' || pose === 'eat';
    const y = flying ? -19 : low ? -13 : pose === 'alert' ? -16 : -15 - pulse;
    if (flying) {
      stamp(ctx, [
        '...ggmcccccgg', '..ggmcccccccmg', '..gmgccccccgmg', '.ggmgccccccgmgg',
        '.ggmsmcccctsmgg', '..smmgmmmmsmmg', '..gg..ssss..gg',
        '.gg..........gg', '.gs..........sg',
        'mgs..........sgm', 'g.g..........g.g'
      ], -8, -11);
    } else {
      stamp(ctx, [
        '..mgggggggggggg', '.mgggmmmmmmmmggg', 'mgggmccccccccmggg',
        'ggggmcccccccctgggs', 'gsggmcccccccctggss', 'sgggggccttccggggss',
        '.ssgmggttttggmgss', 'gmgggmgg..ggmgggmg'
      ], -9, -8);
      if (pulse) stamp(ctx, ['mccccccccm', 'cccccccccc', 'tcccccccct', '.tttttttt'], -5, -6);
    }
    stamp(ctx, frogFace, -8, y);
    for (const left of [-6, 3]) {
      if (eyes === 'happy') stamp(ctx, ['.kk', 'k..k'], left - 1, y + 2);
      else if (eyes === 'shut') stamp(ctx, ['.mmmm', 'mmmmmm', 'gkkkkg', 'gggggg', 'gggggg'],
        left < 0 ? -7 : 1, y + 1);
      else stamp(ctx, eyes === 'wide' ? ['.kk', 'kwkk', 'kkkk', '.kk'] : ['wkk', 'kkk', 'kkk'],
        left + dx, y + 2 + dy);
    }
    if (pose === 'eat' || eyes === 'wide') stamp(ctx, ['gggkkggg', 'gggkkggg'], -4, y + 7);
    if (pose === 'eat' && frame) stamp(ctx, ['rr', '.rr', '..rr', '...rr', '...rr'], 0, -5);
  }

  const feathers = [
    ['.lllb', 'llbbbb', 'lbbbbbn', '.bbbbn', '..nnn'],
    ['...lll', '.llbbbbl', 'llbbbbn', 'bbbbbn', 'bbnnn'],
    ['....ll', '..llbl', '.lbbbl', 'lbbbn', 'lbbbn', 'bbbn', 'bbn']
  ];

  function drawBird(ctx, pose, frame, eyes, dx, dy) {
    const flying = pose === 'flap' || pose === 'hold';
    const pecking = pose === 'peck' || pose === 'eat';
    const low = pose === 'sleep' || pose === 'squash';
    const y = pose === 'hold' ? -18 : flying || pose === 'alert' ? -16 : low ? -13 : -15;
    if (pecking) {
      stamp(ctx, [
        '.........ll..lb', '......wwclllbbb', '....wwccccllbbn',
        '..wwccccccclln', '.wwccccclbbbl', '.wccccclbbbbn', 'wccccccbbbbnt',
        'cccwkcccnnnt', 'ccckkccccct', 'cccrrccctta', 'aaocttt.aoao', 'ao.....aa'
      ], -8, -12);
      return;
    }
    if (pose === 'hold') stamp(ctx, ['.o...o', '.o...o', '.a...a', '.a...a', '.ao..ao'], -4, -5);
    else if (flying) stamp(ctx, ['.o...o', '.a...a', '.ao..ao'], -4, -3);
    else stamp(ctx, ['.a...a', '.o...o', 'aa..aa'], -4, -3);
    stamp(ctx, [
      '...ww.w', '....wwc', '...wwwccl', '..wwcccccl', '.wwcccccccl',
      '.wccccccccll', 'wcccccccccll', 'cccccccccccl...l', 'cccccccccccl.llb',
      'cccccccccclllbb', '.cccccccccllbn', '.tcccccccttbn', '..tttcccctt'
    ], -6, y);
    const face = y + 6 + dy;
    stamp(ctx, ['.ao', 'aao', '.o'], -8, face + 1);
    stamp(ctx, ['rr'], -2, face + 3);
    if (eyes === 'happy') stamp(ctx, ['.kk', 'k..k'], -4, face);
    else if (eyes === 'shut') stamp(ctx, ['kkk'], -4, face + 1);
    else stamp(ctx, eyes === 'wide' ? ['kkk', 'kwk', 'kkk'] : ['wk', 'kk', 'kk'], -3 + dx, face);
    const wing = flying ? [1, 2, 1, 0][frame % 4] : 0;
    stamp(ctx, feathers[wing], 0, y + [7, 5, 2][wing]);
  }

  function drawRadio(ctx, on) {
    stamp(ctx, [
      '..l', '...b', '....b', '.....b', '......b...cc',
      '.aaaaaaaaaaa', 'accccccccccao', 'aciiiiriinnco', 'actttttttttco',
      'acninincrrdco', 'acininictttco', 'acnininckkkco', 'acininickbico',
      'actttttckkkco', '.ooooooooood', '..dd.....dd'
    ], -6, -16);
    stamp(ctx, [on ? 'gg' : 'dd'], 2, -7);
  }

  function drawJar(ctx, open) {
    stamp(ctx, [
      '..lbbbb', '.lbiiinb', 'lciiiiiin', 'lwiririin', 'lcrrrrrin', 'liirrriin',
      'liairooan', 'laaoiaaon', 'loodoaodb', '.bbbbbbb'
    ], -4, -10);
    stamp(ctx, ['.rraarr', 'roooooor', '.dddddd'], -4, open ? -15 : -12);
  }

  // Scene controls. A small canvas travels with each button, even off the ledge.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const storageKey = 'insta-saver.pets-tucked';
  const height = 60;
  const floor = height - 9;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const random = (min, max) => min + Math.random() * (max - min);

  function element(tag, name, parent) {
    const node = document.createElement(tag);
    node.className = name;
    parent.append(node);
    return node;
  }

  function canvas(parent, name) {
    const node = element('canvas', name, parent);
    node.setAttribute('aria-hidden', 'true');
    return node.getContext('2d');
  }

  // Keep the backing grid at art resolution. An integer CSS multiple means
  // each cell maps to a complete 6x6 block at 3x on a Retina display.
  function size(ctx, w, h, zoom) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
    ctx.canvas.style.width = w * zoom + 'px';
    ctx.canvas.style.height = h * zoom + 'px';
    ctx.imageSmoothingEnabled = false;
  }

  function button(parent, name, label, activate) {
    const node = element('button', name, parent);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.addEventListener('click', event => {
      const pointer = event.detail > 0 || !!event.pointerType;
      if (pointer) node.blur();
      if (pointer && suppressed === node) return;
      activity(true);
      activate(pointer);
    });
    return node;
  }

  const scene = element('div', 'saver-pets', document.body);
  scene.setAttribute('role', 'group');
  scene.setAttribute('aria-label', 'Pixel pets');
  const stage = element('div', 'pets-stage', scene);
  const ledge = canvas(stage, 'pets-ledge');
  const radio = button(stage, 'pets-prop', 'Turn on rain sounds', () => toggleRadio());
  radio.setAttribute('aria-pressed', 'false');

  function animal(kind, draw, w, h) {
    const node = button(stage, 'pets-animal', 'Pet the ' + kind, () => pet(a));
    const a = {
      kind, draw, w, h, node, ctx: canvas(node, 'pets-sprite'),
      home: 0, x: 0, y: floor, asleep: false, pets: 0, happyUntil: 0,
      landUntil: 0, eatUntil: 0, nextIdle: 0, idleUntil: 0, blinkAt: -Infinity
    };
    node.addEventListener('pointerdown', event => grab(event, a));
    return a;
  }

  const frog = animal('frog', drawFrog, 18, 16);
  const cat = animal('cat', drawCat, 26, 19);
  const bird = animal('bird', drawBird, 18, 16);
  const animals = [frog, cat, bird];
  const jar = button(stage, 'pets-prop', 'Give a treat', giveTreat);
  const effects = canvas(stage, 'pets-effects');
  const hideButton = button(stage, 'pets-hide', 'Tuck pets away', pointer => setTucked(true, !pointer));
  const showButton = button(scene, 'pets-paw', 'Show pets', pointer => setTucked(false, !pointer));
  const chevron = canvas(hideButton, '');
  size(chevron, 7, 4, 2);
  stamp(chevron, ['bb...bb', '.bb.bb', '..bbb', '...b'], 0, 0);
  const tab = canvas(showButton, '');
  size(tab, 8, 7, 2);
  stamp(tab, paw, 0, 0);

  let room = 0, width, scale, left, top, viewportWidth, viewportHeight;
  let running = false, tucked = false, raf = 0, lastFrame = 0;
  let lastActive = performance.now(), pointer = null, near = false;
  let press = null, suppressed = null, falling = null;
  let syncing = false, startledUntil = 0, celebration = -Infinity;
  let glance = 0, glanceAt = -Infinity;
  const confetti = [];
  const treats = [];
  let diner = null, lidUntil = 0;
  try { tucked = localStorage.getItem(storageKey) === 'true'; } catch { /* Memory only. */ }

  function place(node, x, y) {
    node.style.transform = 'translate(' + Math.round(x * scale) + 'px,' +
      Math.round((y - height) * scale) + 'px)';
  }

  function hitbox(node, x, w, h) {
    node.style.width = w * scale + 'px';
    node.style.height = h * scale + 'px';
    node.style.left = -w * scale / 2 + 'px';
    place(node, x, floor);
  }

  // The space to the right of a centred reel and its buttons (or a photo, which is wider).
  // Mirrors the .media-frame sizes in app.css, so the animals fit the feed and never move it.
  function roomBesideFeed() {
    const content = document.querySelector('#content');
    if (viewportWidth < 961 || viewportHeight < 560 || !content) return 0;
    const columns = content.clientWidth - 296;
    const rows = content.clientHeight - (viewportHeight <= 580 ? 12 : 2 * clamp(.027 * viewportHeight, 14, 30));
    const reel = Math.min(columns, rows * (rows < 510 ? .8 : .5625), 550);
    const photo = Math.min(columns - (viewportWidth < 1400 ? 112 : 284), rows * .8, 650);
    // 16px clear on both sides: the sidebar on the left, the reel on the right.
    return Math.floor(content.clientWidth / 2 - 32 - Math.max(reel, photo) / 2);
  }

  function layout() {
    const available = Math.min(260, room);
    scale = available >= 258 ? 3 : 2;
    width = Math.floor(available / scale);
    top = viewportHeight - height * scale;
    stage.style.width = width * scale + 'px';
    stage.style.height = height * scale + 'px';
    stage.style.setProperty('--pets-peek', 17 * scale + 'px');
    size(ledge, width, height, scale);
    size(effects, width, height, scale);
    hitbox(radio, 7, 14, 16);
    hitbox(jar, width - 5, scale === 2 ? 12 : 10, 13);
    const extra = width - 86;
    frog.home = 23 + Math.round(extra / 4);
    cat.home = 45 + Math.round(extra / 2);
    bird.home = 66 + Math.round(3 * extra / 4);
    for (const a of animals) {
      a.x = a.home;
      a.y = floor;
      hitbox(a.node, a.x, a.w, a.h);
      size(a.ctx, 40, 32, scale);
      a.ctx.canvas.style.left = (a.w / 2 - 20) * scale + 'px';
      a.frameKey = '';
      a.nextIdle = performance.now() + random(1800, 5500);
    }
    drawLedge();
  }

  function drawLedge() {
    ledge.clearRect(0, 0, width, height);
    ledge.save();
    ledge.translate(0, floor);
    for (const [y, color, inset] of [[0, 'b', 0], [1, 'n', 0], [2, 'v', 1], [3, 'i', 2]]) {
      ledge.fillStyle = palette[color];
      ledge.fillRect(inset, y, width - 2 * inset, 1);
    }
    stamp(ledge, ['lllll..ll', '', '...n.nnn', '.ss', '..sgg', '..s', '.gs', '.s'], 3, 0);
    stamp(ledge, ['.nn..n', 'ii', '..s..gg', '..sg.gs', '...sss', '...s', '..gs'], width - 13, 2);
    stamp(ledge, ['nnn..iiiii...nn'], Math.floor(width / 2), 2);
    ledge.translate(6, 0);
    drawRadio(ledge, radioOn);
    ledge.translate(width - 11, 0);
    drawJar(ledge, lidUntil > 0);
    ledge.restore();
  }

  function sky(now) {
    effects.clearRect(0, 0, width, height);
    stamp(effects, moon, 4, 5);
    stamp(effects, ['.b', 'bcb', '.b'], width - 15, 8);
    stamp(effects, ['.n', 'nbn', '.n'], 29, 15);
    stamp(effects, ['b'], 36, 8);
    stamp(effects, ['b'], width - 30, 21);
    stamp(effects, ['n'], 3, 24);
    stamp(effects, ['n'], width - 37, 12);
    if (radioOn) {
      const t = reduced.matches ? 0 : (now % 2300) / 2300;
      stamp(effects, note, 8 + Math.round(4 * t), 28 - Math.round(10 * t));
    }
  }

  // Rain and vinyl. No context or audio nodes exist before the first press.
  let audio, volume, poll = 0, suspendTimer = 0, radioOn = false, audible = false;
  function makeRain() {
    audio = new AudioContext();
    volume = audio.createGain();
    volume.gain.value = 0;
    volume.connect(audio.destination);
    const rate = audio.sampleRate;
    const rain = audio.createBuffer(1, 5 * rate, rate);
    const samples = rain.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const drops = audio.createBuffer(1, 13 * rate, rate);
    const vinyl = drops.getChannelData(0);
    for (let i = 0; i < vinyl.length; i += Math.floor(random(.16, 1.3) * rate)) {
      const peak = random(.08, .48);
      for (let j = 0; j < rate * .005 && i + j < vinyl.length; j++) {
        vinyl[i + j] = peak * random(-1, 1) * Math.exp(-j / (rate * .0007));
      }
    }
    const low = audio.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1850;
    const high = audio.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 240;
    low.connect(high);
    high.connect(volume);
    for (const buffer of [rain, drops]) {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(buffer === rain ? low : volume);
      source.start();
    }
  }

  function fade(play) {
    if (!audio) return;
    clearTimeout(suspendTimer);
    audible = play;
    const gain = volume.gain, time = audio.currentTime, level = gain.value;
    gain.cancelScheduledValues(time);
    gain.setValueAtTime(level, time);
    if (play) {
      audio.resume().catch(() => toggleRadio(false));
      gain.linearRampToValueAtTime(.035, time + .75);
    } else if (!running || !level) {
      gain.setValueAtTime(0, time);
      audio.suspend().catch(() => {});
    } else {
      gain.linearRampToValueAtTime(0, time + .25);
      suspendTimer = setTimeout(() => audio.suspend().catch(() => {}), 300);
    }
  }

  function checkReels(force = false) {
    const play = ![...document.querySelectorAll('#feed video')].some(video => !video.paused && !video.muted);
    if (force || play !== audible) fade(play);
  }

  function updateAudio() {
    clearInterval(poll);
    if (running && radioOn) {
      checkReels(true);
      poll = setInterval(checkReels, 1000);
    } else {
      fade(false);
    }
  }

  function toggleRadio(on = !radioOn) {
    if (on && !audio) {
      try { makeRain(); } catch {
        audio?.close().catch(() => {});
        audio = null;
        return;
      }
    }
    radioOn = on;
    radio.setAttribute('aria-pressed', String(on));
    radio.setAttribute('aria-label', on ? 'Turn off rain sounds' : 'Turn on rain sounds');
    drawLedge();
    updateAudio();
  }

  function activity(wake) {
    lastActive = performance.now();
    if (wake) for (const a of animals) a.asleep = false;
  }

  function pet(a) {
    const now = performance.now();
    a.pets = now < a.happyUntil + 400 ? Math.min(3, a.pets + 1) : 1;
    a.happyUntil = now + 1300;
    a.idleUntil = 0;
    a.nextIdle = now + 3000;
  }

  function giveTreat() {
    if (treats.length >= 5) return;
    const now = performance.now();
    // Reserve six landing spots along the lip of the shelf, leaving room
    // for the next biscuit even when the jar is clicked in quick succession.
    const spots = [frog.home - 6, frog.home + 7, cat.home - 10,
      cat.home + 10, bird.home - 7, bird.home + 6];
    const free = spots.filter(x => treats.every(t => Math.abs(t.x - x) >= 4));
    const x = free[Math.floor(Math.random() * free.length)];
    treats.push({ x, born: now });
    if (!reduced.matches) {
      lidUntil = now + 320;
      drawLedge();
    }
  }

  function serve(now) {
    if (lidUntil && now >= lidUntil) {
      lidUntil = 0;
      drawLedge();
    }
    const first = treats[0];
    if (!first || diner || now - first.born < 800 || animals.some(a => a.eatUntil > now)) return;
    for (const a of animals) {
      if (a.asleep || a === press?.animal || a === falling?.animal) continue;
      if (!diner || Math.abs(a.x - first.x) < Math.abs(diner.x - first.x)) diner = a;
    }
  }

  function drawTreats(now) {
    for (const treat of treats) {
      const t = reduced.matches ? 1 : clamp((now - treat.born) / 600, 0, 1);
      const x = (width - 5) * (1 - t) + treat.x * t;
      const y = floor - 2 - (1 - t) * (14 + 60 * t);
      stamp(effects, biscuit, Math.round(x) - 2, Math.round(y));
    }
  }

  function watch(event) {
    if (!running) return;
    const x = event.clientX - left, y = event.clientY - top;
    const close = x > -155 && x < width * scale + 155 && y > -100;
    pointer = close ? { x: x / scale, y: y / scale } : null;
    activity(close);
    const over = x >= -4 && x <= width * scale + 4 && y >= (near ? 0 : 20) * scale;
    if (over !== near) {
      near = over;
      scene.classList.toggle('pets-near', near);
    }
    if (press && press.id === event.pointerId) track(event);
  }

  function grab(event, a) {
    if (press || event.button !== 0 || !event.isPrimary) return;
    if (falling) land(performance.now());
    press = { animal: a, id: event.pointerId, x: event.clientX, y: event.clientY, held: false };
    a.node.setPointerCapture(event.pointerId);
  }

  function track(event) {
    const { animal: a, x, y } = press;
    if (!press.held) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 5) return;
      press.held = true;
      suppressed = a.node;
      if (diner === a) diner = null;
      a.happyUntil = a.idleUntil = a.eatUntil = 0;
      stage.classList.add('pets-carrying');
      a.node.classList.add('pets-held');
      paint(a, 'hold', 0, 'wide');
    }
    const h = a === cat ? 25 : a === frog ? 19 : 18;
    a.x = clamp((event.clientX - left) / scale, a.w / 2 - left / scale,
      (viewportWidth - left) / scale - a.w / 2);
    a.y = clamp((event.clientY - top) / scale + h - 3, h - top / scale, floor);
  }

  function release(event) {
    if (!press || (event.pointerId != null && press.id !== event.pointerId)) return;
    if (event.type === 'pointerup') track(event);
    const { animal: a, id, held } = press;
    press = null;
    if (a.node.hasPointerCapture(id)) a.node.releasePointerCapture(id);
    a.node.blur();
    if (!held) return;
    const now = performance.now();
    falling = { animal: a, x: a.x, y: a.y, start: now };
    if (reduced.matches) land(now);
  }

  function land(now) {
    const a = falling.animal;
    a.x = a.home;
    a.y = floor;
    a.landUntil = now + 220;
    a.node.classList.remove('pets-held');
    stage.classList.remove('pets-carrying');
    place(a.node, a.x, a.y);
    paint(a, 'squash', 0, 'shut');
    falling = null;
  }

  function moveHeld(now) {
    if (press?.held) {
      const a = press.animal;
      place(a.node, a.x, a.y);
    } else if (falling) {
      const { animal: a, start, x, y } = falling;
      const t = clamp((now - start) / 450, 0, 1);
      if (t === 1 || reduced.matches) return land(now);
      a.x = x + (a.home - x) * t * (2 - t);
      a.y = y + (floor - y) * t * t;
      place(a.node, a.x, a.y);
    }
  }

  scene.addEventListener('pointerdown', () => {
    if (!press?.held) suppressed = null;
    activity(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    scene.addEventListener(type, release);
  }
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup',
    'click', 'dblclick', 'auxclick']) {
    scene.addEventListener(type, event => event.stopPropagation());
  }
  scene.addEventListener('keydown', event => {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
  });
  scene.addEventListener('focusin', () => activity(true));
  window.addEventListener('pointermove', watch, { passive: true });
  window.addEventListener('keydown', () => activity(false), true);
  window.addEventListener('blur', release);
  function clearPointer() {
    pointer = null;
    near = false;
    scene.classList.remove('pets-near');
  }
  document.addEventListener('pointerleave', clearPointer);

  document.addEventListener('saver:sync', event => {
    syncing = !!event.detail?.active;
    if (syncing) activity(true);
  });
  document.addEventListener('saver:new', event => {
    if (!running) return;
    activity(true);
    celebration = performance.now();
    confetti.length = 0;
    if (reduced.matches) return;
    const count = clamp(Number(event.detail?.count) || 1, 1, 5);
    for (let i = 0; i < 6 + count; i++) {
      confetti.push({ x: random(4, width - 4), y: random(1, 15), color: 'argcb'[i % 5] });
    }
  });
  document.addEventListener('saver:delete', () => {
    if (!running) return;
    activity(true);
    startledUntil = performance.now() + 780;
  });
  document.addEventListener('saver:step', event => {
    const now = performance.now();
    if (!running || now - glanceAt < 550) return;
    glance = Math.sign(event.detail?.direction || 0);
    glanceAt = now;
  });

  function paint(a, pose, frame, eyes, dx = 0, dy = 0, flip = false, spin = 0) {
    const key = [pose, frame, eyes, dx, dy, flip, spin].join('/');
    if (a.frameKey === key) return;
    a.frameKey = key;
    const ctx = a.ctx;
    ctx.clearRect(0, 0, 40, 32);
    ctx.save();
    ctx.translate(20, 32);
    if (flip) ctx.scale(-1, 1);
    if (spin) {
      ctx.translate(0, -13);
      ctx.rotate(spin * Math.PI / 2);
      ctx.translate(0, 9);
    }
    a.draw(ctx, pose, frame, eyes, dx, dy);
    ctx.restore();
  }

  function idle(a, now) {
    if (now >= a.blinkAt + 160) a.blinkAt = now + random(2300, 6200);
    if (now < a.nextIdle) return;
    const options = a === cat ? ['stretch', 'walk', 'stretch'] :
      a === frog ? ['throat', 'throat', 'hop'] : ['peck', 'look', 'flap'];
    a.idle = options[Math.floor(Math.random() * options.length)];
    a.direction = Math.random() < .5 ? -1 : 1;
    a.idleStart = now;
    a.idleUntil = now + (a.idle === 'walk' ? 1250 : a.idle === 'stretch' ? 1050 : 580);
    a.nextIdle = a.idleUntil + random(2800, 7600);
  }

  function showAffection(a, now) {
    const t = reduced.matches ? 0 : (now - a.happyUntil + 1300) / 1300;
    const clearance = !reduced.matches && a.pets === 3 ? 16 : 12;
    for (let i = 0; i < (reduced.matches ? 1 : a.pets); i++) {
      const icon = a === bird && !i ? note : heart;
      const x = a.x - 3 + [0, -8, 8][i];
      const y = a.y - a.h - clearance - t * 6 + (i ? 3 : 0);
      stamp(effects, icon, Math.round(x), Math.round(y));
    }
  }

  function jump(t, duration, distance) {
    const f = clamp(t / duration, 0, 1);
    return Math.round(4 * f * (1 - f) * distance);
  }

  // Advance in art pixels on the sprite clock. Only the carried sprite
  // and the trip back to the shelf need display-rate positioning.
  function animate(a, now, index) {
    if (a === falling?.animal || (press?.held && a === press.animal)) return;
    const still = reduced.matches;
    const tick = still ? 0 : Math.floor(now / 120) + index * 3;
    const happy = now < a.happyUntil;
    const startled = now < startledUntil;
    const cheering = now - celebration < 1200;
    let eating = now < a.eatUntil;
    if (!syncing && !press && !treats.length && !eating && now - lastActive > 45000 + index * 4200) {
      a.asleep = true;
    }
    if (!still) idle(a, now);
    const busy = a.asleep || syncing || happy || startled || cheering || eating;
    const action = !still && !busy && !treats.length && now < a.idleUntil ? a.idle : '';
    const distance = pointer ? pointer.x - a.x : 0;
    let dx = Math.abs(distance) > 4 ? Math.sign(distance) : 0;
    let dy = pointer ? Math.sign(Math.round((pointer.y - floor + 9) / 10)) : 0;
    let flip = a === bird && dx > 0;
    let pose = 'rest', eyes = '', spin = 0, lift = 0;
    let frame = a === cat && tick % 36 < 4 ? tick % 36 : 0;
    let goal = a.home;
    if (a === diner) {
      const x = treats[0].x;
      const mouth = a === cat ? 7 : a === bird ? 5 : 4;
      goal = x + (x < a.home ? mouth : -mouth);
      flip = x > a.home;
    } else if (action === 'walk' && !near) {
      goal += a.direction * (2 + Math.floor((width - 86) / 5));
    }
    const oldX = a.x;
    if (still) a.x = a.home;
    const delta = goal - a.x;
    const moving = !still && delta !== 0 && !happy && !eating && !a.asleep;
    if (moving) {
      const speed = a === cat ? 1 : 2;
      a.x += clamp(delta, -speed, speed);
      flip = delta > 0;
    }
    if (a === diner && (still || !delta) && !happy && !startled && !cheering) {
      a.eatUntil = now + 620;
      eating = true;
      a.biteRight = treats[0].x > a.home;
      diner = null;
      treats.shift();
    }

    if (a.asleep) {
      eyes = 'shut';
      pose = 'sleep';
      stamp(effects, snore, a.x + 3, floor - a.h - 6 - (still ? 0 : Math.floor(tick / 5) % 4));
    } else if (startled) {
      pose = 'alert';
      eyes = 'wide';
      stamp(effects, ['a', 'a', 'a', '', 'a'], a.x, floor - a.h - 9);
    } else if (happy || cheering) {
      const t = happy ? Math.max(0, now - a.happyUntil + 1300) : now - celebration - index * 100;
      eyes = 'happy';
      if (happy && a === cat) pose = 'happy';
      if (!still) {
        if (a === bird && t < 850) pose = 'flap';
        if (a === frog && t < 550) pose = 'hop';
        if (!happy || a !== cat || a.pets === 3) lift = jump(t, 570, 8);
        if (happy && a.pets === 3 && t < 460) spin = Math.floor(t / 115);
        frame = tick % 4;
      }
    } else if (now < a.landUntil) {
      pose = 'squash';
      eyes = 'shut';
    } else if (eating) {
      pose = 'eat';
      eyes = 'shut';
      frame = a === frog ? Number(!still && a.eatUntil - now > 320) : tick % 2;
      flip = a.biteRight;
    } else if (moving) {
      pose = a === cat ? 'walk' : a === frog ? 'hop' : 'flap';
      frame = tick % 4;
      if (a !== cat) lift = 3;
    } else if (syncing) {
      pose = 'alert';
      dx = dy = -1;
      flip = false;
    } else if (action === 'look') {
      flip = !flip;
    } else if (action && action !== 'walk') {
      pose = action;
      if (pose === 'stretch') eyes = 'shut';
      if (pose === 'hop' || pose === 'flap') {
        lift = jump(now - a.idleStart, 580, 5);
        frame = tick % 4;
      }
    }
    if (!still && !busy && now >= a.blinkAt) eyes = 'shut';
    if (now - glanceAt < 300) dy = glance;
    if (flip) dx = -dx;
    if (!still && radioOn && !busy && !moving && tick % 8 < 3) lift++;
    const front = !still && (a === diner || eating);
    if (a.inFront !== front) {
      a.node.classList.toggle('pets-front', front);
      a.inFront = front;
    }
    const y = floor - lift + (front ? 1 : 0);
    if (a.y !== y || oldX !== a.x) place(a.node, a.x, y);
    a.y = y;
    paint(a, pose, frame, eyes, dx, dy, flip, spin);
    if (happy) showAffection(a, now);
  }

  function loop(now) {
    if (!running) return;
    moveHeld(now);
    if (now - lastFrame >= 88) {
      lastFrame = now;
      sky(now);
      serve(now);
      animals.forEach((a, i) => animate(a, now, i));
      drawTreats(now);
      const t = (now - celebration) / 1200;
      if (!reduced.matches && t < 1) {
        for (const bit of confetti) {
          const x = bit.x + 3 * Math.sin(t * 6 + bit.y);
          stamp(effects, [bit.color, bit.color], Math.round(x), Math.round(bit.y + t * 35));
        }
      }
    }
    raf = requestAnimationFrame(loop);
  }

  function refresh() {
    const wasRunning = running;
    viewportWidth = window.innerWidth;
    viewportHeight = window.innerHeight;
    if (!document.fullscreenElement) room = roomBesideFeed();
    left = Math.round(document.querySelector('#content')?.getBoundingClientRect().left || 0) + 16;
    scene.style.left = left + 'px';
    scene.hidden = room < 172 || !!document.fullscreenElement;
    stage.hidden = tucked;
    showButton.hidden = !tucked;
    running = !scene.hidden && !tucked && !document.hidden;
    cancelAnimationFrame(raf);
    if (press) release({ type: 'cancel' });
    if (falling) land(performance.now());
    diner = null;
    treats.length = 0;
    lidUntil = 0;
    if (running) {
      layout();
      lastFrame = -Infinity;
      raf = requestAnimationFrame(loop);
    } else clearPointer();
    if (wasRunning !== running) updateAudio();
  }

  function setTucked(value, keyboard = false) {
    if (value === tucked) return;
    tucked = value;
    try { localStorage.setItem(storageKey, String(tucked)); } catch { /* Memory only. */ }
    refresh();
    if (keyboard) (tucked ? showButton : hideButton).focus({ preventScroll: true });
  }

  window.addEventListener('resize', refresh);
  document.addEventListener('saver:layout', refresh);
  document.addEventListener('fullscreenchange', refresh);
  document.addEventListener('visibilitychange', refresh);
  window.saverPets = { tuck: () => setTucked(true), untuck: () => setTucked(false) };
  refresh();
})();
