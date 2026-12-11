/* The book-local SVG renderer. The state engine has no knowledge of these assets or coordinates. */
(() => {
  'use strict';

  const { clamp, otherSide } = window.BTP;
  const paintings = ['affinities.webp', 'reflection.webp', 'flame-frost.webp', 'spread4.png', 'empire.webp'];
  const roman = ['I', 'II', 'III', 'IV', 'V'];
  // The props are drawn separately over the painting, so a "-clean" plate (props painted out) is laid over the
  // original when it exists; a missing file simply does not render and the original shows through.
  const cleanArt = new Set(['affinities.webp', 'spread4.png', 'empire.webp']);
  const paintingImg = name => {
    const img = `<image href="art/${name}" x="24" y="19" width="852" height="558" preserveAspectRatio="none"/>`;
    if (!cleanArt.has(name)) return img;
    return img + img.replace(`art/${name}`, `art/${name.replace(/\.(\w+)$/, '-clean.$1')}`);
  };
  const spreadShape = 'M24 28Q220 13 450 32Q680 13 876 28V560Q676 550 450 578Q224 550 24 560Z';
  const leftPage = 'M24 28Q220 13 450 32V578Q224 550 24 560Z';
  const rightPage = 'M450 32Q680 13 876 28V560Q676 550 450 578Z';
  const line = (x1, y1, x2, y2, color, width = 2, extra = '') =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${extra}/>`;
  const circle = (x, y, r, color, outline = 'none', width = 1) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${outline}" stroke-width="${width}"/>`;
  const ellipse = (x, y, rx, ry, color, extra = '') =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${color}" ${extra}/>`;
  const path = (d, color = 'none', outline = 'none', width = 1, extra = '') =>
    `<path d="${d}" fill="${color}" stroke="${outline}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
  const group = (art, x, y, extra = '') => `<g transform="translate(${x} ${y}) ${extra}">${art}</g>`;

  function surface(level) {
    return `
      <defs>
        <clipPath id="spread-clip"><path d="${spreadShape}"/></clipPath>
        <clipPath id="left-page"><path d="${leftPage}"/></clipPath>
        <clipPath id="right-page"><path d="${rightPage}"/></clipPath>
        <clipPath id="mirror-window"><path d="M514 151h92v122h-92Z"/></clipPath>
        <clipPath id="bolt-rail"><rect x="215" y="403" width="118" height="23"/></clipPath>
        <linearGradient id="leaf" x2="0" y2="1">
          <stop stop-color="#f8eaca"/><stop offset="1" stop-color="#a98f6a"/>
        </linearGradient>
        <linearGradient id="fold">
          <stop stop-color="#2f2115" stop-opacity="0"/>
          <stop offset=".44" stop-color="#36251a" stop-opacity=".2"/>
          <stop offset=".5" stop-color="#2c1b13" stop-opacity=".64"/>
          <stop offset=".53" stop-color="#36251a" stop-opacity=".38"/>
          <stop offset=".66" stop-color="#edd5ad" stop-opacity=".13"/>
          <stop offset="1" stop-color="#edd5ad" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="brass" x2=".8" y2="1">
          <stop stop-color="#f2d794"/><stop offset=".28" stop-color="#cba668"/>
          <stop offset=".52" stop-color="#8c6438"/><stop offset=".7" stop-color="#e0b778"/><stop offset="1" stop-color="#624222"/>
        </linearGradient>
        <linearGradient id="iron" x2=".8" y2="1">
          <stop stop-color="#b8afa0"/><stop offset=".29" stop-color="#506263"/>
          <stop offset=".62" stop-color="#263a42"/><stop offset="1" stop-color="#151f29"/>
        </linearGradient>
        <radialGradient id="ice" cx=".37" cy=".24" r=".78">
          <stop stop-color="#e4ecdf" stop-opacity=".79"/><stop offset=".53" stop-color="#91b8ca" stop-opacity=".77"/>
          <stop offset="1" stop-color="#4f7895" stop-opacity=".9"/>
        </radialGradient>
        <linearGradient id="fire" x2="0" y2="1">
          <stop stop-color="#a34332" stop-opacity=".28"/><stop offset=".55" stop-color="#d38256" stop-opacity=".7"/>
          <stop offset="1" stop-color="#f9c98a" stop-opacity=".45"/>
        </linearGradient>
        <linearGradient id="lead" x2="0" y2="1">
          <stop stop-color="#ffedc8" stop-opacity=".74"/><stop offset=".56" stop-color="#d9b677" stop-opacity=".2"/>
          <stop offset="1" stop-color="#cdc8a5" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="cold" x2="0" y2="1">
          <stop stop-color="#badbe8" stop-opacity=".12"/><stop offset="1" stop-color="#234b6c" stop-opacity=".47"/>
        </linearGradient>
        <radialGradient id="sun" cx=".37" cy=".35">
          <stop stop-color="#fff1ba"/><stop offset=".7" stop-color="#efd18b"/>
          <stop offset="1" stop-color="#bc7f43"/>
        </radialGradient>
        <linearGradient id="empire-night" x2="0" y2="1">
          <stop stop-color="#1c2340" stop-opacity=".2"/><stop offset=".25" stop-color="#151b33" stop-opacity=".85"/>
          <stop offset="1" stop-color="#0e1222" stop-opacity=".95"/>
        </linearGradient>
        <radialGradient id="aureole"><stop stop-color="#f4cf90" stop-opacity=".51"/><stop offset="1" stop-color="#efbb72" stop-opacity="0"/></radialGradient>
        <filter id="book-shadow" x="-.1" y="-.2" width="1.2" height="1.5">
          <feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#3e2e21" flood-opacity=".28"/>
        </filter>
        <filter id="object-shadow" x="-.35" y="-.35" width="1.7" height="1.85">
          <feDropShadow dx="1" dy="4" stdDeviation="3" flood-color="#2b2117" flood-opacity=".4"/>
        </filter>
      </defs>
      ${path('M10 26Q224 3 450 26Q676 3 890 26V577Q676 567 450 592Q224 567 10 577Z', '#40312a', '#594334', 2, 'filter="url(#book-shadow)"')}
      ${path('M15 27Q224 7 450 29Q676 7 885 27V571Q676 559 450 586Q224 559 15 571Z', 'url(#leaf)', '#b69469', 1)}
      ${path('M17 566Q224 556 450 584Q676 556 883 566 M17 569Q224 560 450 587Q676 560 883 569', 'none', '#9d7c58', .9, 'opacity=".77"')}
      ${path('M19 26Q224 9 450 31Q676 9 881 26V565Q676 554 450 581Q224 554 19 565Z', '#efe4c9', '#fbebcd', 1)}
      <g clip-path="url(#spread-clip)">
        ${path(spreadShape, '#837c68')}
        ${paintingImg(paintings[level])}
      </g>
      ${path(spreadShape, 'none', '#fff1cf', .9, 'opacity=".75"')}
      <rect x="423" y="22" width="54" height="560" fill="url(#fold)" clip-path="url(#spread-clip)"/>
      ${path('M450 32V577', 'none', '#4d3021', .65, 'opacity=".48"')}
    `;
  }

  function guide(ui, key, x, y, radius) {
    if (ui.cue?.[0] !== key) return '';
    const direction = ui.cue[1];
    let d;
    if (direction === 'clockwise') {
      d = `M${x - 37} ${y - 14}a40 40 0 0 1 77 17m0 0 6-11m-6 11-8-10`;
    } else {
      const offset = radius + 16;
      const directions = {
        left: [-offset, 0, 'M12 0h-24m0 0 8-7m-8 7 8 7'],
        right: [offset, 0, 'M-12 0h24m0 0-8-7m8 7-8 7'],
        up: [-offset, -5, 'M0 12v-24m0 0-7 8m7-8 7 8'],
        down: [offset, 0, 'M0-12v24m0 0-7-8m7 8 7-8'],
        place: [offset, -12, 'M-11-7L11 7m0 0-12 1m12-1-4-10']
      };
      const [dx, dy, arrow] = directions[direction];
      return `<g class="gesture-cue" pointer-events="none">${group(
        path(arrow, 'none', '#1F2A33', 5.2, 'opacity=".72"') +
        path(arrow, 'none', '#F3EDE1', 2.6), x + dx, y + dy)}</g>`;
    }
    return `<g class="gesture-cue" pointer-events="none">${path(d, 'none', '#1F2A33', 5.2, 'opacity=".72"')}
      ${path(d, 'none', '#F3EDE1', 2.6)}</g>`;
  }

  function handle(ui, key, id, x, y, art, options) {
    const { r = 30, value = 0, span = 100, axis = 'x', sign = 1, label, blocked = false, pivot, mark = true, hit = '' } = options;
    const active = ui.drag?.key === key;
    const pivotData = pivot ? `data-pivot-x="${pivot[0]}" data-pivot-y="${pivot[1]}"` : '';
    const ring = `M${x - r - 1} ${y - 5}a${r + 1} ${r + 1} 0 0 1 ${r + 6} ${-r + 4}
      M${x + 5} ${y + r + 1}a${r + 1} ${r + 1} 0 0 0 ${r - 4} ${-r - 6}`;
    const reach = Math.max(r, 44);
    return `<g class="handle${active ? ' active' : ''}${blocked ? ' blocked' : ''}${ui.solved || ui.failed ? ' locked' : ''}" tabindex="${ui.solved || ui.failed ? -1 : 0}"
      role="button" aria-disabled="${Boolean(ui.solved || ui.failed)}" aria-label="${label}" data-key="${key}" data-id="${id}" data-axis="${axis}"
      data-sign="${sign}" data-span="${span}" data-value="${value}" ${pivotData}>
      <g pointer-events="none">${art}</g>
      ${path(ring, 'none', '#1F2A33', 4.5, 'class="focus-ring" pointer-events="none"')}
      ${path(ring, 'none', '#D8B165', 2, 'class="focus-ring" pointer-events="none"')}
      ${mark ? `<circle class="touch-point" cx="${x + r * .56}" cy="${y - r * .56}" r="3.3" pointer-events="none"/>` : ''}
      ${hit}<circle class="target" cx="${x}" cy="${y}" r="${reach}" fill="transparent"/>
      ${guide(ui, key, x, y, r)}
      </g>`;
  }

  function fitting(x, y, size = 1, glow = false) {
    return group(circle(0, 0, 12, 'url(#brass)', '#5b3e28', 1.8) +
      circle(0, 0, 8, glow ? '#f6dca3' : '#af8a56', '#f4d18e', .8) +
      line(-3.5, 1, 3.5, -1, '#5e432e', 1.4) +
      circle(-2.5, -2.7, 1.3, '#ffe6ad'), x, y, `scale(${size})`);
  }

  function rail(x1, y1, x2, y2) {
    return line(x1, y1, x2, y2, '#47372c', 7, 'opacity=".68"') +
      line(x1, y1 - 1.4, x2, y2 - 1.4, '#e1c28c', 1.4, 'opacity=".94"') +
      fitting(x1, y1, .52) + fitting(x2, y2, .52);
  }

  function signal(d, strength, reverse = false, color = '#ffe4a8') {
    if (strength <= 0) return '';
    return '<g pointer-events="none">' + path(d, 'none', '#694731', 4, `opacity="${.13 * strength}"`) +
      path(d, 'none', color, 1.8, `opacity="${.76 * strength}"`) +
      path(d, 'none', color, 3.8, `class="propel" opacity="${.89 * strength}"
        stroke-dasharray="2 12" style="${reverse ? 'animation-direction:reverse' : ''}"`) + '</g>';
  }


  /* ---- Keepsakes: objects that leave one spread and arrive in the next. ---- */
  const fold = { x: 450, y: 540 };
  const seats = {
    // The bird snaps to the cage top, but dropping it anywhere on the egg's cage counts.
    0: { bird: { x: 228, y: 196, rx: 70, ry: 60, zone: { x: 236, y: 345, rx: 125, ry: 195 } } },
    1: { bird: { x: 560, y: 212, rx: 62, ry: 72 } },
    2: { shard: { x: 450, y: 158, rx: 62, ry: 52 } },
    3: { bird: { x: 350, y: 338, rx: 56, ry: 44 } },
    4: { ember: { x: 395, y: 300, rx: 46, ry: 46 } }
  };
  const aimPivot = { x: 450, y: 158 };
  const fireSource = { x: 712, y: 70 };
  const iceTarget = { x: 404, y: 346 };

  function seatFor(level, id) {
    return id === 'wedge' && level === 4 ? null : seats[level]?.[id] || null;
  }
  function inSeat(level, id, point) {
    if (id === 'wedge' && level === 4) return wedgeSeat(point);
    const seat = seatFor(level, id);
    const zone = seat?.zone || seat;
    return Boolean(zone && point && Math.hypot((point.x - zone.x) / zone.rx, (point.y - zone.y) / zone.ry) <= 1);
  }

  function shardArt(x, y, angle = -24, scale = 1, glow = 0) {
    return group(
      (glow ? ellipse(0, 0, 46, 40, 'url(#aureole)', `opacity="${glow}"`) : '') +
      path('M-24-9L-4-20 26-6 14 12-18 9Z', '#cfe0e6', '#f4e6c6', 1.6, 'fill-opacity=".82"') +
      path('M-18-6L-3-15 19-5', 'none', '#ffffff', 1.4, 'opacity=".8"') +
      path('M-4-20L-2 10', 'none', '#9fb8c4', .8, 'opacity=".7"') +
      (glow > .5 ? circle(4, -2, 5, '#ffcf7a', '#fff1c8', 1) : ''),
      x, y, `rotate(${angle}) scale(${scale})`);
  }

  function emberArt(x, y, scale = 1) {
    return group(ellipse(0, 0, 34, 30, 'url(#aureole)', 'opacity=".95"') +
      shardArt(0, 0, -24, .8) +
      circle(2, -2, 7.5, '#ffb35c', '#fff0c4', 1.3) + circle(1, -4, 3, '#fff4d6'),
      x, y, `scale(${scale})`);
  }

  function keepsakeArt(name, x, y, scale = 1) {
    if (name === 'bird') return group('<image href="art/bird-rest.webp" x="-52" y="-62" width="104" height="104"/>', x, y, `scale(${.62 * scale})`);
    if (name === 'shard') return shardArt(x, y, -24, scale, .6);
    if (name === 'ember') return emberArt(x, y, scale);
    return '';
  }

  // A carried object: a handle at rest, art under the pointer while dragged, and a lit outline where it fits.
  function carry(ui, level, key, id, home, art, label, ready = true, hit = null) {
    const carrying = ui.drag?.id === id && ui.drag.moved;
    const seat = seatFor(level, id);
    const near = carrying && ready && inSeat(level, id, ui.drag.point);
    let out = '';
    if (carrying && seat && ready) {
      out += ellipse(seat.x, seat.y, seat.rx * .72, seat.ry * .72, 'none',
        `stroke="#F3EDE1" stroke-width="1.8" stroke-dasharray="4 5" opacity="${near ? .95 : .55}"`);
      if (near) out += ellipse(seat.x, seat.y, seat.rx, seat.ry, 'url(#aureole)');
    }
    if (carrying) {
      const at = near ? seat : ui.drag.point;
      return out + `<g pointer-events="none">${art(at.x, at.y)}</g>`;
    }
    return out + handle(ui, key, id, home.x, home.y, art(home.x, home.y),
      { label, axis: 'free', r: 34, hit: hit ? hit(home.x, home.y) : '' });
  }

  // The player's hand, mirrored across the gutter while they drag: every link reads as one gesture in two places.
  function ghostHand(ui) {
    const p = ui.drag?.moved && ui.drag.point;
    if (!p) return '';
    const x = 900 - p.x;
    return `<g class="ghost-hand" pointer-events="none" opacity=".72">
      ${circle(x, p.y, 17, 'none', '#fff3d2', 1.6).replace('/>', ' stroke-dasharray="3 4"/>')}
      ${circle(x - 5, p.y - 2, 3.2, '#fff3d2')}${circle(x + 5, p.y + 2, 3.2, '#fff3d2')}
      ${circle(p.x, p.y, 17, 'none', '#fff3d2', 1).replace('/>', ' opacity=".5"/>')}</g>`;
  }

  // Progress you can see: one brass stud on the spine for each beat of the spread.
  function beatStuds(beats = []) {
    return beats.map((on, i) => fitting(450, 52 + i * 19, .42, on) +
      (on ? circle(450, 52 + i * 19, 9, 'url(#aureole)') : '')).join('');
  }


  function cageFrame(x, base) {
    const outline = 'M-95 0V-162C-95-224-59-269 0-269S95-224 95-162V0';
    let bars = '';
    for (const i of [-78, -60, -39, -18, 18, 39, 60, 78]) {
      const top = -162 - 107 * Math.sqrt(1 - (i / 95) ** 2);
      bars += line(i, top, i, 0, '#46392d', 2.3, `opacity="${Math.abs(i) < 40 ? '.25' : '.75'}"`);
      bars += line(i + 1, top, i + 1, 0, '#ead2a0', 1.2, 'opacity=".56"');
    }
    return group(ellipse(2, 1, 123, 19, '#372a22', 'opacity=".22"') +
      path(outline, '#52483c', '#513d2e', 4.2, 'fill-opacity=".12"') +
      bars + path(outline, 'none', 'url(#brass)', 2.9) +
      path('M-97-157Q0-144 97-157M-98-131Q0-118 98-131', 'none', '#b69160', 3) +
      path('M-97-159Q0-146 97-159', 'none', '#f2d7a4', 1.1) +
      ellipse(0, -277, 10, 14, 'none', 'stroke="#513b29" stroke-width="4"') +
      ellipse(0, -277, 9.5, 13, 'none', 'stroke="#d9b580" stroke-width="2"') +
      path('M-103-1Q0-12 103-1v14Q0 24-103 13Z', '#6c5034', '#463526', 1.7) +
      path('M-103-1Q0-12 103-1v6Q0 16-103 5Z', 'url(#brass)', '#d8b27d', .8), x, base);
  }

  function nestArt(x, y, sheltered) {
    return group(ellipse(0, 18, 54, 12, '#3c2b23', 'opacity=".25"') +
      `<image href="art/nest.webp" x="-54" y="-80" width="108" height="108"${sheltered ? ' opacity=".89"' : ''}/>`, x, y);
  }

  function cageDoor(x, y, openness, left, jiggle) {
    const angle = openness * 1.72;
    const width = Math.cos(angle) * 93;
    const rise = Math.sin(angle) * 21;
    const side = left ? -1 : 1;
    const hinge = x - side * 47;
    const lip = width * side;
    const barShade = '#5c432e';
    let art = path(`M0 0L${lip} ${-rise}v${127 + rise}L0 127Z`, '#7a6447', barShade, 2.4, 'fill-opacity=".15"');
    art += path(`M0 0L${lip} ${-rise}v${127 + rise}L0 127Z`, 'none', 'url(#brass)', 3.4);
    for (const t of [.18, .34, .5, .67, .84]) {
      art += line(lip * t, -rise * t, lip * t, 126, barShade, 2.9);
      art += line(lip * t + .7, -rise * t, lip * t + .7, 126, '#eee0ac', 1.15);
    }
    art += ellipse(0, 15, 3, 10, 'url(#brass)') + ellipse(0, 112, 3, 10, 'url(#brass)');
    const hx = hinge + lip + jiggle;
    const hy = y + 60 - rise * .57;
    const leaf = `M0 0L${lip} ${-rise}v${127 + rise}L0 127Z`;
    const hit = group(path(leaf, 'transparent', 'transparent', 26), hinge + jiggle, y);
    return { art: group(art, hinge + jiggle, y) + fitting(hx, hy, .94), hx, hy, hit };
  }

  // The resting bird's body, head and tail, for picking it up anywhere on the drawing.
  const birdHit = (x, y) => ellipse(x - 4, y - 14, 50, 44, 'transparent');

  function birdArt(x, y, flight, tilt = 0, facingLeft = false) {
    if (flight === null) {
      return group(ellipse(-2, 35, 28, 4, '#463628', 'opacity=".28"') +
        '<image href="art/bird-rest.webp" x="-54" y="-62" width="104" height="104"/>', x, y, facingLeft ? 'scale(-1 1)' : '');
    }
    const flap = 1 + .14 * Math.sin(flight * 46) * (1 - flight);
    const size = 1 - .41 * flight;
    return group('<image href="art/bird-flight.webp" x="-69" y="-68" width="138" height="138"/>',
      x, y, `rotate(${tilt}) scale(${size} ${size * flap})`);
  }

  function affinities(s, d, ui) {
    const base = 498;
    const nx = 110 + 128 * s.nest;
    const perch = 650 + 63 * s.nest;
    const perchY = 448;
    const pulse = ui.drag?.id === 'nest' ? .95 : s.nest * .47;
    const bump = ui.nudge * (ui.drag?.id === 'door' ? 1 : 0);
    const left = cageDoor(239, 359, 1 - s.door, true, -bump);
    const right = cageDoor(661, 359, d.birdFree ? 1 : s.door, false, bump);
    let art = cageFrame(239, base) + cageFrame(661, base);
    art += rail(91, 482, 273, 482) + rail(631, perchY + 3, 747, perchY + 3);
    art += path('M270 481Q330 466 381 459Q452 453 486 449Q539 445 631 450',
      'none', '#b58e5e', 1.5, 'opacity=".57"');
    art += signal('M273 482C338 465 395 456 450 452S551 446 631 450', pulse, ui.drag?.key === 'perch');
    art += line(631, perchY, perch + 24, perchY, '#4d4034', 9) +
      line(632, perchY - 2, perch + 24, perchY - 2, '#d6b384', 3);
    if (!d.birdFree) art += birdArt(654 + 14 * s.nest, 423, null);
    else if (d.perched) {
      art += ellipse(228, 214, 64 + 40 * ui.celebrate, 52 + 30 * ui.celebrate, 'url(#aureole)', `opacity="${.4 + .5 * Math.sin(ui.celebrate * Math.PI)}"`);
      art += birdArt(228, 196, null, 0, true);
    } else {
      art += carry(ui, 0, 'bird', 'bird', { x: 672, y: 196 }, (x, y) => birdArt(x, y, null),
        'Carry the freed bird across the spine to the egg’s cage', true, birdHit);
      if (!(ui.drag?.id === 'bird' && ui.drag.moved)) {
        art += path('M640 168Q450 92 262 168', 'none', '#ffe6ad', 1.6, 'stroke-dasharray="2 9" opacity=".55"');
      }
    }
    art += handle(ui, 'nest', 'nest', nx, 453, nestArt(nx, 472, d.eggSafe ? 1 : 0),
      { label: 'Slide the egg nest', value: s.nest, span: 128, r: 43, blocked: s.door > .35,
        hit: ellipse(nx, 420, 26, 34, 'transparent') + ellipse(nx, 470, 51, 26, 'transparent') });
    art += handle(ui, 'egg-door', 'door', left.hx, left.hy, left.art,
      { label: 'Swing the egg cage door closed', value: s.door, span: 100, sign: -1, r: 29, blocked: !s.unlocked, hit: left.hit });
    art += handle(ui, 'bird-door', 'door', right.hx, right.hy, right.art,
      { label: 'Swing the bird cage door open', value: s.door, span: 100, sign: -1, r: 29, blocked: !s.unlocked, hit: right.hit });
    art += handle(ui, 'perch', 'nest', perch + 18, perchY, fitting(perch + 18, perchY, .77, d.catchVisible),
      { label: 'Slide the linked perch', value: s.nest, span: 63, r: 24, blocked: s.door > .35 });
    if (!s.unlocked) {
      const latch = path('M-10-17h20l3 15-6 13H-7l-6-13Z', 'url(#brass)', '#5a3c27', 1.45) +
        path('M-5-7h10v6H-5Z', '#46352b') + line(0, 5, 0, 9, '#f7d8a3', 1.1);
      const cy = d.catchVisible ? 481 + 17 * (ui.transient.catch || 0) : 451;
      if (d.catchVisible) {
        art += line(752, 449, 752, cy, '#d7aa69', 3);
        art += handle(ui, 'catch', 'catch', 752, cy, group(latch, 752, cy),
          { label: 'Pull the exposed brass catch down', value: 0, axis: 'y', span: 39, r: 27 });
      } else {
        art += group(latch, 752, cy, 'scale(.5)');
      }
    }
    return art;
  }

  function appleArt(x, y, shade) {
    return group(ellipse(2, 44, 44, 7, '#221f1a', 'opacity=".14"') +
      `<image href="art/apple.webp" x="-76" y="-85" width="152" height="152"/>` +
      (shade ? circle(0, 0, 57, '#ffd07d', 'none', 0).replace('/>', ' opacity=".055"/>') : ''), x, y);
  }

  function fork(x, y, angle, scale, open, hot = false) {
    return group(
      path('M-7 14v-19h-11v-10h8v4h20v-4h8v10H7v19Z',
        'url(#brass)', hot ? '#ffe0a6' : '#65482e', 1.65) +
      line(-12, -8, 12, -8, '#f4d38c', 1.4) +
      fitting(0, 12, .51, open), x, y, `rotate(${angle}) scale(${scale})`);
  }

  function reflection(s, d, ui) {
    const ay = 279;
    const ax = 239 - 148 * s.apple;
    const bx = 809 - 146 * s.apple;
    const mirrorEdge = 518 + 75 * s.mirror;
    const atStop = !s.stop && s.apple >= .32;
    const latchPull = ui.transient.latch || 0;
    const gateAngle = s.stop ? -88 * ui.latch : 0;
    const reveal = clamp((s.mirror - .33) / .55);
    const top = 151 - 28 * s.mirror;
    const pane = `M${mirrorEdge} ${top}L607 159V273L${mirrorEdge} ${top + 115}Z`;
    let art = path('M500 440V159Q500 142 516 139L662 90L837 139Q849 142 849 159V439Q849 456 835 461L660 512L515 460Q500 455 500 440Z',
      '#4f667a', '#2d2826', 8, 'fill-opacity=".12" opacity=".8"') +
      path('M500 440V159Q500 142 516 139L662 90L837 139Q849 142 849 159V439Q849 456 835 461L660 512L515 460Q500 455 500 440Z',
        'none', 'url(#brass)', 5.2, 'opacity=".94"') +
      path('M507 439V159q0-12 13-15L662 98l172 47q8 3 8 15v279q0 11-10 15L660 503l-140-49q-13-3-13-15Z',
        'none', '#e3c28d', 1, 'opacity=".73"') +
      path('M75 328H270M621 328H840', 'none', '#2c2d26', 3.2, 'opacity=".46"') +
      path('M75 327H270M621 327H840', 'none', '#d2bd8e', 1.1, 'opacity=".66"');
    art += fitting(75, 328, .54) + fitting(270, 328, .52) + fitting(621, 328, .51) + fitting(840, 328, .55);

    art += path('M514 151h92v122h-92Z', '#3b4651', '#9c754e', 1.5, `opacity="${.78 * reveal}"`);
    art += path('M522 162h59v99h-59Z', '#a8afb1', '#f3d9aa', .9, `opacity="${.27 * reveal}"`);
    if (reveal > 0) {
      art += path('M533 229v-43h39m-39 63h39', 'none', '#d1b288', .8, `opacity="${.75 * reveal}"`);
      if (!d.latchVisible || s.stop) {
        art += `<g opacity="${.79 * reveal}">${fork(551, 215 + 15 * ui.latch, s.stop ? 90 : 0, .9, s.stop)}</g>`;
      }
    }
    const flap = path(pane, 'url(#iron)', '#584438', 4, 'filter="url(#object-shadow)"') +
      path(pane, 'none', 'url(#brass)', 2.5) +
      path(`M${mirrorEdge + 4} ${top + 9}L603 168V263L${mirrorEdge + 4} ${top + 106}Z`, '#a4b9bf', '#ead1a0', .65, 'fill-opacity=".48"') +
      path(`M${mirrorEdge + 4} ${top + 89}L604 185`, 'none', '#f1ded6', 3, 'opacity=".32"') +
      fitting(mirrorEdge + 7, top + 8, .88, s.mirror >= .78) +
      (atStop && reveal < .58 ? path(`M${mirrorEdge + 18} ${top + 45}h20m-10 0v15`, 'none', '#ffedca', 2,
        `opacity="${.62 - reveal}"`) : '');
    art += handle(ui, 'mirror', 'mirror', mirrorEdge + 7, top + 8, flap,
      { label: 'Swing the hinged mirror to the right', value: s.mirror, span: 76, r: 32, hit: path(pane, 'transparent') });
    art += fitting(607, 161, .5) + fitting(607, 273, .52);
    if (d.latchVisible && !s.stop) {
      // The reflected stop can be touched but not moved: the hand meets glass.
      const cy = 215 + Math.min(latchPull, .15) * 25;
      const pressing = ui.drag?.id === 'latch' ? 1 : 0;
      art += handle(ui, 'latch', 'latch', 551, cy, fork(551, cy, 0, 1.17, true, true) +
        path('M520 168l18 22m10-30 8 40m24-32-10 30', 'none', '#ffffff', 1.4, `opacity="${.25 + .55 * pressing}"`),
        { label: 'Reach for the reflected brass stop', axis: 'y', span: 39, r: 29, blocked: true });
    }
    // The bird from the first spread: the only thing here that can enter a reflection.
    if (s.bird === 'gutter') {
      // The bird lives in reflections: it flies into the glass when the mirror finds the spine.
      const near = d.aim === 'gutter' ? 0 : clamp((s.mirror - .5) / .42);
      art += ellipse(450, 508, 44, 40, 'url(#aureole)', `opacity="${(.25 + .6 * near).toFixed(2)}"`) + birdArt(450, 508, null);
    } else if (!d.solved || ui.celebrate < 1) {
      const out = d.solved ? ui.celebrate : 0;
      const bx = 551 + (450 - 551) * out, by = 190 + (508 - 190) * out;
      const inMirror = `<g clip-path="url(#mirror-window)">${group(birdArt(0, 0, null), 551, 190 + 15 * ui.latch, 'scale(-.48 .48)')}</g>`;
      art += out > 0 ? birdArt(bx, by, out, -8) + shardArt(bx - 20, by + 26, -24, .8, .7) : inMirror;
    }
    if (d.solved && ui.celebrate >= 1) art += shardArt(450, 540, -24, 1, .6) + birdArt(450, 508, null);
    art += handle(ui, 'left-apple', 'apple', ax, ay, appleArt(ax, ay, atStop),
      { label: 'Slide the left apple', sign: -1, value: s.apple, span: 148, r: 55, hit: ellipse(ax, ay + 8, 70, 53, 'transparent') });
    art += handle(ui, 'right-apple', 'apple', bx, ay, appleArt(bx, ay, false),
      { label: 'Slide the right apple', sign: -1, value: s.apple, span: 146, r: 55, hit: ellipse(bx, ay + 8, 70, 53, 'transparent') });
    art += `<g pointer-events="none">${fork(133 + (!s.stop ? ui.nudge : 0), 306, gateAngle, 1, s.stop, atStop)}
      ${atStop ? ellipse(139, 299, 31, 26, 'url(#aureole)', 'opacity=".58"') : ''}</g>`;
    const strength = s.stop ? .85 * (1 - ui.latch) : atStop ? d.latchVisible ? .62 : .34 : 0;
    art += signal('M551 244C540 293 486 326 404 335C287 349 171 372 133 327', strength, true);
    return art;
  }

  const frostCasing = 'M-42-10Q-36-27-24-36L13-42Q29-36 41-21L49 9Q38 25 23 37L-18 40Q-35 33-48 18Z';
  function crack(d, progress, width) {
    const visible = clamp(progress);
    if (!visible) return '';
    const pattern = `pathLength="1" stroke-dasharray="1" stroke-dashoffset="${1 - visible}"`;
    return path(d, 'none', '#244761', width + 1.5, pattern) +
      path(d, 'none', '#f4faf0', width, pattern);
  }

  function casing(x, y, fractures, loose) {
    return group(path(frostCasing, 'url(#ice)', '#648193', 1.5, 'filter="url(#object-shadow)"') +
      path('M-42-10L-24-36 13-42 5-12-48 18ZM5-12L41-21 49 9 23 37Z', '#e2efe5', '#cadbd3', .85, 'fill-opacity=".13" stroke-opacity=".57"') +
      path('M-18 40L5-12 23 37Z', '#4b7f9b', 'none', 0, 'fill-opacity=".26"') +
      path('M-34-12L-17-31l22-7M38 4l5 8-20 21', 'none', '#dde8dc', 1.25, 'opacity=".69"') +
      crack('M13-42L0-27 4-13-14 3-8 17-18 40', fractures, 2.4) +
      crack('M4-13L23-3 40 14', fractures * 1.53 - .35, 1.5) +
      crack('M-14 3L-32 4-42-10', fractures * 1.67 - .61, 1.35) +
      crack('M-8 17L10 22 17 38', fractures * 2 - .83, 1.4) +
      (loose ? path('M-62-5h-31m0 0 9-7m-9 7 9 7', 'none', '#fff2d6', 2.4) : ''), x, y);
  }

  function collar(x, y, hot, engage) {
    return group(
      path('M-38-11Q-19-20 26-14l12 9v14Q-5 24-38 12Z', hot ? 'url(#brass)' : 'url(#ice)', hot ? '#604229' : '#4a6879', 1.7) +
      path('M-38-11Q-13 3 38-5M-36 8Q0 22 36 7', 'none', hot ? '#f6d79d' : '#e8f4eb', 2) +
      fitting(-5, 6, .76, engage), x, y);
  }

  function fireCurtain(strength) {
    if (strength <= 0) return '';
    const tongues = [[622, 81, -31, 43], [647, 118, 26, 22], [692, 91, -39, 38],
      [730, 169, -55, 39], [765, 125, 44, 58], [817, 187, -61, 43], [870, 214, -26, 39]];
    return tongues.map(([x, h, curl, width], i) => {
      const length = h * strength;
      const originY = 16 + (i % 3) * 5;
      const tongue = `M${x-width} ${originY}
        C${x-width/3} ${originY+length*.21} ${x+curl-width*.56} ${originY+length*.62} ${x+curl} ${originY+length}
        C${x+curl+width*.78} ${originY+length*.65} ${x+width*.26} ${originY+length*.54} ${x+width*.93} ${originY}Z`;
      const vein = `M${x-width*.49} ${originY}Q${x+curl*.56} ${originY+length*.58} ${x+curl} ${originY+length*.94}`;
      return path(tongue, 'url(#fire)', '#a95b48', .7, `opacity="${.58 + (i % 3) * .12}"`) +
        path(vein, 'none', '#f4c593', 1.25, `opacity="${.49 * strength}"`);
    }).join('');
  }

  function frostGrowth(strength) {
    if (strength <= 0) return '';
    const stems = [[11, 45, 205, 18], [32, 63, 154, 23], [69, 33, 155, 12], [87, 67, 117, 19],
      [126, 28, 166, 14], [143, 69, 109, 20], [195, 32, 120, 11], [210, 62, 92, 12],
      [260, 22, 107, 12], [284, 54, 68, 11]];
    return stems.map(([x, sweep, length, width], i) => {
      const top = 570 - length * strength;
      const tx = x + sweep * (.72 + .28 * strength);
      const h = 570 - top;
      const arc = `M${x} 571Q${x+sweep*.54} ${top+h*.39} ${tx} ${top}`;
      let needles = '';
      for (let j = 0; j < 5; j++) {
        const f = .24 + j * .13;
        const bx = x + sweep * f;
        const by = 570 - h * f;
        const spread = width * (1 - f) * (1.25 + .16 * (i % 4));
        needles += path(`M${bx-spread} ${by-spread*.71}Q${bx-spread*.48} ${by-spread*.69} ${bx} ${by}
          Q${bx+spread*.63} ${by-spread*.48} ${bx+spread} ${by-spread*.89}`,
          'none', '#d2e8ec', .6 + .6 * strength, `opacity="${strength * (.33 + j*.07)}"`);
      }
      return path(`M${x-width*.58} 571Q${x+sweep*.48} ${top+h*.49} ${tx} ${top}
        Q${tx+sweep*.31} ${top+h*.37} ${x+width*.6} 571Z`, 'url(#ice)', 'none', 0,
        `opacity="${.2 + .22 * strength}"`) +
        path(arc, 'none', '#7BA7D2', .7 + strength, `opacity="${strength * .72}"`) + needles;
    }).join('');
  }

  function flameFrost(s, d, ui) {
    const cx = 394, cy = 515 - s.collar * 115;
    const rx = 511, ry = 245 + 87 * s.collar;
    const vx = 541, vy = 409;
    const controlAngle = (s.valve * 200 - 90) * Math.PI / 180;
    const tx = vx + 25 * Math.cos(controlAngle);
    const ty = vy + 25 * Math.sin(controlAngle);
    const iceX = 404 - 94 * s.icePull + (ui.drag?.id === 'ice' && !d.loose ? ui.nudge : 0);
    const iceY = 346 - 12 * s.icePull;
    const thaw = s.ice ? 1 - ui.celebrate : 1;
    const frost = s.ice ? .27 * thaw : d.frost;
    const fire = s.ice ? .27 * thaw : d.fire;
    let art = `<g clip-path="url(#left-page)">${path(leftPage, 'url(#cold)', 'none', 0, `opacity="${frost * .8}"`)}
      ${frostGrowth(frost)}</g>` +
      `<g clip-path="url(#right-page)">${fireCurtain(fire)}</g>`;
    art += rail(cx + 13, 410, cx + 13, 524) + rail(rx - 14, 238, rx - 14, 336);
    art += `<g opacity="${s.ice ? .55 + .45 * thaw : 1}">
      ${path('M407 469Q429 424 457 390T498 296', 'none', '#96734a', 1.5, 'opacity=".75"')}
      ${signal('M407 469Q429 424 457 390T498 296', ui.drag?.id === 'collar' ? .85 : .29 * s.collar)}
      </g>`;
    if (d.exposed || s.ice) {
      art += path('M505 335Q522 359 530 384M522 422Q474 456 435 384L407 351', 'none', '#69482b', 8, 'opacity=".53"') +
        path('M506 335Q522 359 530 384M522 422Q474 456 435 384L407 351', 'none', '#edcc91', 1.65, 'opacity=".86"');
      const flow = d.pipe || 0;
      if (flow > 0 && !s.ice) {
        art += path('M528 415Q479 457 437 382L407 348', 'none', '#e49050', 5 + flow * 9, `opacity="${.22 + flow * .36}"`) +
          signal('M528 415Q479 457 437 382L407 348', Math.min(1, .32 + flow), false, '#ffe7ad');
        // Heat rises: once the ice page sits above the flame, a second, brighter current climbs the baluster.
        if (d.uphill) art += signal('M531 425Q482 470 440 392L404 345', Math.min(1, .2 + d.rise), false, '#fff2c8');
      }
      art += meltwater(s, d);
      if (d.heat > 0 && !s.ice) art += ellipse(411, 348, 78 * d.heat, 66 * d.heat, 'url(#aureole)');
      const dial = group(circle(0, 0, 29, 'url(#brass)', '#604631', 2.2) +
        circle(0, 0, 22, '#704b35', '#f5d399', 1.3) +
        path('M-17 16A23 23 0 1 1 18 15', 'none', '#f8d7a1', 1.1, 'stroke-dasharray="1 5"') +
        group(path('M-24-3h48v6h-48Z M-3-25h6v50h-6Z', 'url(#brass)', '#dfb87b', 1.4),
          0, 0, `rotate(${s.valve * 200})`) +
        fitting(0, 0, .67, d.loose), vx, vy);
      const pointer = fitting(tx, ty, .74, true);
      art += handle(ui, 'valve', 'valve', vx, vy, dial + pointer,
        { label: 'Turn the valve clockwise to send heat across', axis: 'rotate', pivot: [vx, vy], span: 200, value: s.valve, r: 36 });
    } else {
      art += group(path('M-29 3q28-28 58 0v12h-58Z', 'url(#brass)', '#5b3e31', 1.5) +
        line(-18, 8, 18, 8, '#e8c987', 1.15), vx, vy);
    }
    art += handle(ui, 'frost-collar', 'collar', cx - 5, cy + 6, collar(cx, cy, false, d.exposed),
      { label: 'Slide the frost collar up', value: s.collar, axis: 'y', sign: -1, span: 115, r: 30 });
    art += handle(ui, 'flame-collar', 'collar', rx - 5, ry + 6, collar(rx, ry, true, d.exposed),
      { label: 'Slide the flame collar down', value: s.collar, axis: 'y', span: 87, r: 30 });
    art += shardStage(s, d, ui);
    art += tiltLevel(s, d, ui);
    if (!s.ice) {
      art += handle(ui, 'ice', 'ice', iceX, iceY, casing(iceX, iceY, d.crack, d.loose),
        { label: d.loose ? 'Pull the cracked ice to the left' : 'Ice casing, still frozen to the hand',
          r: 33, sign: -1, span: 94, value: s.icePull, blocked: !d.loose,
          hit: ellipse(iceX - 2, iceY - 4, 50, 30, 'transparent') });
    } else if (thaw > 0) {
      let chips = '';
      for (let i = 0; i < 11; i++) {
        const x = 346 + i % 4 * 13 - ui.celebrate * (20 + i * 7);
        const y = 322 + i * 5 + ui.celebrate * (i - 4) * 9;
        chips += group(path('M-8 5L-2-9 9 4 2 11Z', 'url(#ice)', '#e6ebdf', .9),
          x, y, `rotate(${i * 41 + ui.celebrate * 115})`);
      }
      art += `<g opacity="${thaw}">${chips}</g>`;
      art += ellipse(450, 354, 150 * ui.celebrate + 25, 100 * ui.celebrate, 'url(#aureole)', `opacity="${thaw}"`);
    }
    return art;
  }

  // Meltwater runs from the ice back down the baluster's other side to the flame; a strong stream freezes it.
  const waterPath = 'M418 330Q466 300 494 296T560 214L598 150';
  const waterPoints = [[418, 330], [452, 312], [494, 296], [527, 262], [560, 214], [579, 182], [598, 150]];
  function waterAt(f) {
    const at = Math.max(0, Math.min(1, f)) * (waterPoints.length - 1);
    const i = Math.min(waterPoints.length - 2, Math.floor(at));
    const k = at - i;
    const [ax, ay] = waterPoints[i], [bx, by] = waterPoints[i + 1];
    return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k };
  }
  function meltwater(s, d) {
    if (s.ice || !(d.melt > .02)) return '';
    const reach = 1 - .75 * d.refreeze;
    let art = signal(waterPath, Math.min(1, .25 + d.water), false, '#7BA7D2');
    for (let k = 0; k < 4; k++) {
      const p = waterAt(reach * (k + .5) / 4);
      art += ellipse(p.x, p.y, 2.6 + 2 * d.melt, 3.4 + 2.4 * d.melt, '#F3EDE1',
        `stroke="#4d86a3" stroke-width=".8" opacity="${.45 + .5 * d.melt}"`);
    }
    if (d.icicles > .05) {
      const stall = waterAt(reach);
      for (let k = 0; k < 3; k++) {
        const x = stall.x - 9 + k * 9, y = stall.y + 3;
        const length = (8 + 6 * (k % 2)) * d.icicles;
        art += path(`M${x - 3} ${y}L${x + 3} ${y}L${x} ${y + length}Z`, 'url(#ice)', '#6a8fa3', .8);
      }
    }
    if (d.water > .05) art += ellipse(598, 150, 34 * d.water, 22 * d.water, '#7BA7D2', `opacity="${.35 * d.water}"`);
    return art;
  }

  // The book's own tilt, as a spirit level on the spine. Drag it (or tip the real book) to raise the ice page.
  function tiltLevel(s, d, ui) {
    const t = Math.max(-1, Math.min(1, Number(ui.tilt) || 0));
    const x = 450, y = 40;
    const angle = 18 * t;
    const vial = group(path('M-26-5h52a5 5 0 0 1 0 10h-52a5 5 0 0 1 0-10Z', 'url(#ice)', '#4a6879', 1.3) +
      circle(-18 * t, 0, 3.6, '#fff6dc', '#7f6a4a', .8) +
      line(-6, -5, -6, 5, '#4a6879', .8) + line(6, -5, 6, 5, '#4a6879', .8), x, y, `rotate(${angle})`);
    if (s.ice) return vial;
    return handle(ui, 'tilt', 'tilt', x, y, vial,
      { label: 'Tip the book: drag right to lower the flame page so heat climbs to the ice', axis: 'x', span: 150,
        value: t, r: 15, mark: false });
  }

  // Mirror-shard optics for Flame and Frost: the shard sits on the baluster and throws the fire.
  const beamAngle = aim => -13.8 + aim * 146;
  function shardStage(s, d, ui) {
    if (!d.placed) {
      // II -> III keepsake: the carried shard glints at the gutter and reflects a faint warm beam at the ice ridge.
      const sun = s.ice || !d.shardBonus ? '' : path(`M${fold.x} ${fold.y}L${iceTarget.x} ${iceTarget.y}`, 'none', '#ffcf8a', 5, 'opacity=".14"') +
        signal(`M${fold.x} ${fold.y}L${iceTarget.x} ${iceTarget.y}`, .3, false, '#fff0c8') +
        circle(fold.x + 6, fold.y - 8, 4, '#fff1c8', '#ffcf7a', 1);
      return sun + carry(ui, 2, 'shard', 'shard', fold, (x, y) => shardArt(x, y, -24, 1.15, .7),
        'Carry the mirror shard to the top of the baluster');
    }
    const { x, y } = aimPivot;
    const out = beamAngle(s.aim) * Math.PI / 180;
    const inbound = Math.atan2(fireSource.y - y, fireSource.x - x);
    const tilt = ((out + inbound) / 2) * 180 / Math.PI + 90;
    const hit = d.beam;
    const reach = hit >= .5 ? Math.hypot(iceTarget.x - x, iceTarget.y - y) : 300;
    const ex = x + reach * Math.cos(out), ey = y + reach * Math.sin(out);
    const lit = s.ice ? 0 : Math.max(.75, d.fire);
    let art = '';
    if (lit > 0) {
      art += path(`M${fireSource.x} ${fireSource.y}L${x} ${y}`, 'none', '#ffd7a0', 6, `opacity="${.18 * lit}"`) +
        signal(`M${fireSource.x} ${fireSource.y}L${x} ${y}`, .55 * lit, false, '#ffe0a8');
      art += path(`M${x} ${y}L${ex} ${ey}`, 'none', '#ffcf8a', 4 + 10 * hit, `opacity="${(.16 + .3 * hit) * lit}"`) +
        signal(`M${x} ${y}L${ex} ${ey}`, (.35 + .6 * hit) * lit, false, '#fff0c8');
      if (hit >= .5) art += ellipse(ex, ey, 46 * hit, 40 * hit, 'url(#aureole)');
    }
    const glow = s.ice ? .5 + .5 * ui.celebrate : .4 + .4 * hit;
    const shard = shardArt(x, y, tilt, 1.25, glow);
    if (s.ice) return art + shard + (ui.celebrate > .2 ? circle(x + 4, y - 3, 6 * ui.celebrate, '#ffb35c', '#fff0c4', 1.2) : '');
    return art + handle(ui, 'shard-aim', 'aim', x, y, shard,
      { label: 'Turn the mirror shard to throw the fire across the spine', axis: 'rotate', pivot: [x, y], span: 146, value: s.aim, r: 34 });
  }

  const wedgeHome = {
    hidden: { x: 649, y: 481 },
    held: { x: 839, y: 514 },
    placed: { x: 755, y: 502 }
  };

  function wedgeSeat(point) {
    return Math.hypot((point.x - wedgeHome.placed.x) / 42, (point.y - wedgeHome.placed.y) / 34) <= 1;
  }

  function wedgeArt(x, y, outline = false) {
    return group(outline
      ? path('M-25 9L22-16 29 8Z', '#f9d5a5', '#ffe6ad', 1.7, 'fill-opacity=".13" stroke-dasharray="4 4"')
      : ellipse(1, 10, 31, 8, '#211d20', 'opacity=".32"') +
        path('M-27 4L20-22l13 6 3 23-58 5Z', '#705139', '#433729', 1.4) +
        path('M-27 4L20-22l13 6-55 28Z', 'url(#brass)', '#6a4c31', 1.6) +
        path('M-18 4L22-17M-9 5L25-13', 'none', '#edd39b', 1, 'opacity=".74"') +
        path('M-22 12L33-16l3 23Z', '#ad7a4b', '#57402d', 1.1) +
        path('M-8 9L27-5M4 10l26-9', 'none', '#d2a165', .9, 'opacity=".84"'), x, y);
  }

  function gate(x, open, night) {
    const y = 486, width = 89;
    const t = open * 1.38;
    const doorWidth = width * Math.cos(t);
    const depth = 46 * Math.sin(t);
    const steel = night ? '#222d3b' : '#343c35';
    const gleam = night ? '#aab4ae' : '#cbb68d';
    const post = (px) => group(
      path('M-13 5v-161l6-8h14l6 8V5Z', 'url(#iron)', '#273137', 1.4) +
      path('M-18 3h36v12h-36Z', 'url(#iron)', '#252d30', 1.4) +
      line(-5, -158, -5, 0, gleam, 2, 'opacity=".78"') +
      fitting(0, -166, .55), px, y);
    let doors = '';
    for (const side of [-1, 1]) {
      const px = x + side * width;
      const dx = -side * doorWidth;
      const shape = `M0 0V-116Q${dx * .5} ${-125 - depth * .45} ${dx} ${-158 - depth}V${-depth}Z`;
      let door = path(shape, '#687472', '#1d262c', 5, 'fill-opacity=".28"') +
        path(shape, 'none', gleam, 1.25, 'opacity=".74"') +
        line(1, -28, dx, -28 - depth, steel, 4) + line(1, -29, dx, -29 - depth, gleam, 1.1);
      for (let i = 1; i < 7; i++) {
        const f = i / 7;
        const cy = -116 - (depth + 42) * (f * .57 + .43 * f * f);
        door += line(dx * f, cy, dx * f, -depth * f, steel, (1.7 + 2.7 * Math.cos(t)));
        door += line(dx * f + 1, cy + 2, dx * f + 1, -depth * f - 2, gleam, 1, 'opacity=".56"');
        if (i % 2 === 0) door += circle(dx * f, cy + 16, 2.4, gleam);
      }
      door += path(`M0-57q${dx*.35} ${-depth *.18 - 34} ${dx*.55} ${-depth *.55 - 26}q${dx*.27} 9 ${dx*.45} ${-depth *.45 + 27}`,
        'none', gleam, 1.5, 'opacity=".7"');
      doors += group(door, px, y);
    }
    const arch = `M${x-width} ${y-155}Q${x} ${y-271} ${x+width} ${y-155}`;
    return ellipse(x, y + 7, 119, 18, '#1d2426', 'opacity=".27"') +
      path(arch, 'none', steel, 6) + path(arch, 'none', gleam, 1.8) +
      doors + post(x - width) + post(x + width) + fitting(x, y - 214, .77, open > .8);
  }

  // The Empire of Light: a lamp on the day page. Lit by the ember under a daylight sky, night pools below the horizon.
  function lampStage(s, d, ui) {
    const lx = 395, base = 494, head = 300;
    const dusk = s.lamp ? clamp((.62 - s.time) / .42) : 0;
    let art = '';
    if (s.lamp) {
      art += `<g clip-path="url(#left-page)">
        <rect x="24" y="338" width="426" height="250" fill="url(#empire-night)" opacity="${(.86 * dusk).toFixed(3)}"/></g>`;
      art += ellipse(lx, head, 70 + 30 * dusk, 64 + 26 * dusk, 'url(#aureole)', `opacity="${.65 + .35 * dusk}"`) +
        ellipse(300, 510, 150, 34, 'url(#aureole)', `opacity="${.25 + .6 * dusk}"`);
    }
    art += line(lx, base, lx, head + 16, '#2d2a26', 6) + line(lx - 1, base, lx - 1, head + 16, '#8e8a7d', 1.4) +
      path(`M${lx - 15} ${base}h30l-5-12h-20Z`, '#2d2a26', '#6d675c', 1) +
      path(`M${lx - 17} ${head + 16}h34l-6-30h-22Z`, s.lamp ? '#ffe2a2' : '#dfe3dc', '#2d2a26', 2.2, `fill-opacity="${s.lamp ? .95 : .35}"`) +
      path(`M${lx - 20} ${head - 14}h40l-20-12Z`, '#2d2a26', '#6d675c', 1);
    if (s.lamp) art += circle(lx, head + 2, 7, '#fff4d0', '#ffc977', 1.5);
    else {
      art += carry(ui, 4, 'ember', 'ember', fold, (x, y) => emberArt(x, y, 1.1),
        'Carry the ember to the lamp on the day page');
    }
    return art;
  }

  function celestial(x, y, sun) {
    const color = sun ? '#f6d69a' : '#f5edce';
    let disk = ellipse(x, y, 65, 60, 'url(#aureole)', `opacity="${sun ? '.86' : '.31'}"`);
    if (sun) {
      disk += circle(x, y, 28, 'url(#sun)', '#fbe5ad', 1.3);
      disk += circle(x, y, 33, 'none', '#f5dda4', .75);
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6;
        disk += line(x + 38 * Math.cos(angle), y + 38 * Math.sin(angle), x + 44 * Math.cos(angle),
          y + 44 * Math.sin(angle), color, i % 3 === 0 ? 1.8 : 1, 'opacity=".88"');
      }
    } else {
      disk += group(path('M5-29C-13-31-30-18-29 1C-28 24-7 35 13 27C-6 23-16 10-13-5C-11-15-5-23 5-29Z',
        '#f3e8cd', '#fff1cc', 1.4, 'filter="url(#object-shadow)"') +
        path('M-18-17Q-30 9-10 23', 'none', '#ae9f8c', 1.7) +
        circle(13, -2, 1.3, '#eee3b0') + circle(25, -12, 1.65, '#eee3b0'), x, y);
    }
    return disk;
  }

  function empire(s, d, ui) {
    const day = 1 - s.time;
    const phase = Math.sin(Math.PI * s.time);
    const sx = 98 + 287 * s.time;
    const mx = 803 - 287 * s.time;
    const y = 230 - 100 * phase;
    const dayIntent = clamp((.45 - s.time) / .25);
    const dayOpen = d.dayOpen ? 1 : s.wedge === 'placed' ? .92 * dayIntent : dayIntent * (.14 + ui.nudge * .013);
    const nightOpen = d.nightOpen ? 1 : .9 * clamp((s.time - .47) / .33);
    const held = s.wedge === 'held', placed = s.wedge === 'placed';
    const origin = wedgeHome[s.wedge];
    const ready = d.nightOpen && !placed && (held || d.wedgeVisible);
    const carrying = ui.drag?.id === 'wedge' && ui.drag.moved;
    const nearSeat = carrying && ready && wedgeSeat(ui.drag.point);
    const wedge = nearSeat ? wedgeHome.placed : carrying ? ui.drag.point : origin;
    const pulse = placed ? ui.latch : 0;
    let art = path(leftPage, '#3e535b', 'none', 0, `opacity="${.22 * s.time}"`) +
      path(rightPage, '#201a39', 'none', 0, `opacity="${.18 * day}"`) +
      ellipse(648, 384, 140 * s.time + 35, 44 + 48 * s.time, 'url(#aureole)', `opacity="${s.time * .41}"`) +
      path('M98 230Q241.5 31 385 230M516 230Q659.5 31 803 230', 'none', '#f8e1ae', 1.3,
        'stroke-dasharray="1 8" opacity=".8"') +
      fitting(98, 230, .45, d.dayOpen) + fitting(385, 230, .38) +
      fitting(516, 230, .42, d.nightOpen) + fitting(803, 230, .38);
    art += gate(249, dayOpen, false) + gate(658, nightOpen, true);
    const boltX = 266 + pulse * 69 + (placed ? 0 : ui.nudge * dayIntent * .55);
    if (!placed || pulse < .96) {
      art += line(245 + pulse * 76, 414, 327, 414, '#392c23', 8) +
        line(245 + pulse * 76, 412, 327, 412, '#bca06e', 2);
    }
    const bolt = group(path('M-26-6h44l8 6-8 6h-44Z', 'url(#brass)', '#645038', 1.55) +
      fitting(-11, 0, .54, placed), boltX, 414);
    art += `<g clip-path="url(#bolt-rail)">${bolt}</g>` + fitting(338, 414, .66, placed);
    if (ready || placed) {
      art += path('M309 415C408 431 522 543 755 512', 'none', '#ecd4a0', 2.05,
        `stroke-dasharray="2 7" opacity="${placed ? .57 : .27}"`) +
        signal('M755 512C522 543 408 431 309 415', placed ? 1 - pulse * .83 : nearSeat ? .86 : 0, false);
    }
    if (ready) art += wedgeArt(wedgeHome.placed.x, wedgeHome.placed.y, true);
    if (carrying && ready && !nearSeat) {
      art += signal(`M${wedge.x} ${wedge.y}Q${wedge.x} ${wedgeHome.placed.y} ${wedgeHome.placed.x} ${wedgeHome.placed.y}`, .72);
    }
    if (nearSeat) art += ellipse(wedgeHome.placed.x, wedgeHome.placed.y, 52, 33, 'url(#aureole)');
    if (d.wedgeVisible || held) {
      const wedgeVisual = wedgeArt(wedge.x, wedge.y);
      if (ui.drag?.id === 'wedge' && ui.drag.moved) art += wedgeVisual;
      else art += handle(ui, 'wedge', 'wedge', wedge.x, wedge.y, wedgeVisual,
        { label: 'Carry the brass wedge to the foot of the night gate', axis: 'free', r: 34 });
    }
    if (placed) art += wedgeArt(wedgeHome.placed.x, wedgeHome.placed.y);
    art += lampStage(s, d, ui);
    // The live arc that ties the sun to the crescent (the lens's BtpSkyArc): it bows toward the
    // top of the page by 0.18 of their span, so the control point sits twice that high.
    const arcTop = y - 2 * .18 * Math.abs(mx - sx);
    art += path(`M${sx} ${y}Q${(sx + mx) / 2} ${arcTop} ${mx} ${y}`, 'none', '#f8e1ae', 1.6,
      `stroke-dasharray="2 7" opacity="${d.gatesOpen && s.lamp ? .95 : .6}"`);
    art += handle(ui, 'sun', 'time', sx, y, celestial(sx, y, true),
      { label: 'Drag the sun along its arc', span: 287, value: s.time, r: 41 }) +
      handle(ui, 'moon', 'time', mx, y, celestial(mx, y, false),
        { label: 'Drag the moon along its arc', span: 287, sign: -1, value: s.time, r: 41 });
    return art;
  }


  // IV. The Weight of Smoke: a mantelpiece, a floating train, a gilded gravity mirror and a clock stuck at 12:43.
  const clockAt = { x: 450, y: 308 };
  const pipeX = 540;
  const trainX0 = t => 100 + 635 * t;
  const gravityY = g => (g < .25 ? { y: 372, flip: 1 } : g < .75 ? { y: 262, flip: 1 } : { y: 52, flip: -1 });
  function clockFace(lit, ui) {
    const { x, y } = clockAt;
    let ticks = '';
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ticks += line(Math.sin(a) * 38, -Math.cos(a) * 38, Math.sin(a) * 44, -Math.cos(a) * 44, '#1F2A33', i % 3 ? 1.2 : 2.4);
    }
    const hour = 12 * 30 + 43 * .5, minute = 43 * 6;
    const second = lit ? group(line(0, 6, 0, -38, '#C84630', 1.2), 0, 0, `rotate(${(Math.floor((ui.now || 0) / 1000) % 60) * 6})`) : '';
    return group(circle(0, 0, 47, '#F3EDE1', '#D8B165', 3) + ticks +
      group(line(0, 0, 0, -22, '#1F2A33', 3.4), 0, 0, `rotate(${hour})`) +
      group(line(0, 0, 0, -36, '#1F2A33', 2.2), 0, 0, `rotate(${minute})`) +
      second + circle(0, 0, 3, '#1F2A33') +
      (lit ? ellipse(0, 0, 70, 66, 'url(#aureole)', 'opacity=".5"') : ''), x, y);
  }

  function trainArt(lit) {
    // Local origin: the rails under the wheels. Locomotive left, coal wagon right (lid on top at x=130).
    let art = ellipse(85, 3, 92, 7, '#1F2A33', 'opacity=".25"');
    art += path('M0-10h70v-34h-48l-16 14Z', '#1B2550', '#D8B165', 1.8) +
      path('M44-44v-14h12v14', '#1F2A33', '#D8B165', 1.2) +
      path('M70-10h12v-22h-12Z', '#C84630', '#1F2A33', 1.2);
    art += path('M92-10h86v-30h-86Z', '#1F2A33', '#D8B165', 1.8) +
      path('M96-40q20-16 38-8q22-8 40 8Z', '#1F2A33', 'none', 0, 'opacity=".9"');
    for (const wx of [18, 52, 108, 160]) art += circle(wx, -5, 7.5, '#F3EDE1', '#1F2A33', 2.2) + circle(wx, -5, 2, '#1F2A33');
    art += line(0, -1, 180, -1, '#D8B165', 1.2);
    return art;
  }

  function smoke(s, d, ui) {
    const g = s.gravity;
    const { y: ty, flip } = gravityY(g);
    const x0 = trainX0(s.trainX);
    const hatchX = x0 + 130;
    // Hatch point in book space: 40px above the rails (below them when upside down).
    const hatchY = ty - flip * 40;
    let art = '';
    // Mantelpiece: a brass lip along the ledge, and the hearth grate in the dark opening.
    art += path('M42 372H858', 'none', '#D8B165', 3, 'opacity=".7"');
    art += path('M326 372V330h60v42Z', '#1F2A33', '#D8B165', 1.6, 'fill-opacity=".8"') +
      line(332, 366, 380, 366, '#1B2550', 3) + line(336, 352, 336, 366, '#D8B165', 1.8) + line(350, 352, 350, 366, '#D8B165', 1.8) +
      line(364, 352, 364, 366, '#D8B165', 1.8) + line(376, 352, 376, 366, '#D8B165', 1.8);
    // Stovepipe mouth, and the dashed line it throws to the wagon's hatch.
    art += path(`M${pipeX - 14} 36V110l-8 10h44l-8-10V36Z`, '#1B2550', '#D8B165', 2, 'fill-opacity=".92"') +
      path(`M${pipeX - 22} 120h44`, 'none', '#D8B165', 3);
    const aligned = d.aligned;
    art += path(`M${pipeX} 126V${Math.max(150, Math.min(hatchY, 360))}`, 'none', aligned ? '#D8B165' : '#F3EDE1', aligned ? 2.4 : 1.4,
      `stroke-dasharray="3 7" opacity="${aligned ? .95 : .5}"`);
    // The clock, stuck at 12:43 until the ember lights the coal.
    art += clockFace(s.lit, ui);
    // Gravity arrows: the left room's pull, and the opposite across the wall.
    const pull = gg => gg === 0 ? 1 : gg === 1 ? -1 : 0;
    const arrow = (x, y, dir) => dir === 0
      ? group(circle(0, 0, 3, '#D8B165') + circle(-9, -5, 2, '#D8B165') + circle(8, 6, 2, '#D8B165'), x, y)
      : group(path('M0-16V14m0 0-7-9m7 9 7-9', 'none', '#D8B165', 2.4), x, y, `scale(1 ${dir})`);
    art += arrow(86, 300, pull(g)) + arrow(814, 300, pull(otherSide(g)));
    // Coal cloud: loose in the open wagon; rising up the stovepipe and the chimney once it falls upward.
    if (s.hatch && s.coal === 'wagon') {
      for (let i = 0; i < 9; i++) {
        const cx = hatchX - 18 + (i * 13) % 40, cy = hatchY - flip * (g === .5 ? 8 + (i % 4) * 7 : 3 + (i % 3) * 2);
        art += circle(cx, cy, 3 + (i % 3), '#1F2A33', '#D8B165', .6);
      }
    }
    if (s.coal === 'grate') {
      let cloud = '';
      for (let i = 0; i < 8; i++) cloud += `<circle class="coal-puff" style="animation-delay:${(-i * .45).toFixed(2)}s" cx="${340 + (i % 4) * 9}" cy="338" r="${3 + (i % 3)}" fill="#1F2A33" stroke="#D8B165" stroke-width=".6"/>`;
      art += cloud + `<g class="coal-puff-up">${path('M346 330Q340 250 372 200T352 100', 'none', '#1F2A33', 10, 'opacity=".16"')}</g>`;
      art += circle(352, 346, 9, s.lit ? '#FFE3B0' : '#1F2A33', '#C84630', 2) + (s.lit ? ellipse(352, 346, 38, 30, 'url(#aureole)') : '');
    }
    // Train: rests on the hearth, floats, or hangs from the ceiling. Draggable only while weightless.
    const train = group(trainArt(s.lit), x0, ty, `scale(1 ${flip})`);
    const pushing = ui.drag?.id === 'train';
    if (d.weightless && d.trainFree) {
      art += handle(ui, 'train', 'train', x0 + 90, ty - flip * 24, train,
        { label: 'Push the floating train sideways', axis: 'x', span: 635, value: s.trainX, r: 52, blocked: false,
          hit: `<rect x="${x0 - 6}" y="${ty - 62}" width="192" height="64" fill="transparent"/>` });
    } else art += `<g>${train}</g>`;
    // Hatch lid on the wagon: lift it, once the train floats under the pipe.
    if (!s.hatch) {
      const lid = path('M-20 0h40v6h-40Z', '#D8B165', '#1F2A33', 1.4);
      art += handle(ui, 'hatch', 'hatch', hatchX, hatchY - flip * 4, group(lid, hatchX, hatchY - flip * 4, `scale(1 ${flip})`),
        { label: 'Lift the wagon lid', axis: 'y', sign: -flip, span: 46, value: 0, r: 30, blocked: !(d.weightless && d.aligned) });
    } else {
      art += group(path('M0 0l-18-14', 'none', '#D8B165', 4), hatchX + 20, hatchY, `scale(1 ${flip})`);
    }
    // The gilded mirror: a diamond frame that turns the room's weight. Tap, or twist at the corner.
    const mx = 150, my = 150;
    const frame = group(path('M0-52L36 0 0 52-36 0Z', '#1B2550', 'url(#brass)', 5, 'fill-opacity=".45"') +
      path('M0-38L26 0 0 38-26 0Z', '#7BA7D2', '#F3EDE1', 1, 'fill-opacity=".4"') +
      path('M-9-8L2-22', 'none', '#F3EDE1', 2, 'opacity=".8"') + fitting(0, -52, .6, g !== 0) + circle(0, 52, 5, '#D8B165'),
      mx, my, `rotate(${(g * 180).toFixed(1)})`);
    if (d.mirrorLocked || s.lit) art += frame;
    else art += handle(ui, 'mirror', 'twist', mx, my, frame,
      { label: 'Gilded mirror: tap or twist to turn gravity', axis: 'rotate', pivot: [mx, my], span: -180, value: g, r: 50 });
    // The dove (with the ember it carried in) sets it on the coal.
    if (s.lit) art += birdArt(clockAt.x + 70, clockAt.y - 60, null, 0, true) + emberArt(352, 346, .7);
    else art += carry(ui, 3, 'bird', 'bird', { x: 450, y: 495 }, (x, y) => birdArt(x, y, null) + emberArt(x + 36, y - 10, .55),
      'Carry the dove with its ember to the grate', s.coal === 'grate', birdHit);
    return art;
  }

  function resolution(ui) {
    const strength = Math.sin(ui.celebrate * Math.PI) * .68;
    if (!strength) return '';
    return line(450, 49, 450, 557, '#ffe4a0', 2.2, `opacity="${strength}"`) +
      ellipse(450, 300, 112 + ui.celebrate * 111, 143 + ui.celebrate * 136, 'url(#aureole)', `opacity="${strength * .65}"`);
  }

  // The page turn: the right leaf lifts with the old painting on its face and lands with the new left page
  // on its back. The keepsake rides above it from one fold to the next.
  function pageTurn({ from, to, p, keepsake }) {
    if (p >= 1) return '';
    const fold = Math.cos(Math.PI * p);
    const lift = Math.sin(Math.PI * p);
    const art = paintingImg;
    const oldLeft = `<g clip-path="url(#left-page)">${art(paintings[from])}</g>`;
    // Front of the leaf: the old right half. Back of the leaf: the new spread's left half, landing on the left.
    const face = fold >= 0
      ? `<g clip-path="url(#right-page)">${art(paintings[from])}</g>`
      : `<g transform="translate(900 0) scale(-1 1)"><g clip-path="url(#left-page)">${art(paintings[to])}</g></g>`;
    const shade = path(rightPage, '#1B2550', 'none', 0, `opacity="${.34 * lift}"`);
    const sheen = path(rightPage, '#F3EDE1', 'none', 0, `opacity="${.16 * lift * (fold < 0 ? 1 : 0)}"`);
    const castX = 450 + 70 * lift * Math.sign(fold || 1);
    const cast = `<ellipse cx="${castX.toFixed(1)}" cy="560" rx="${(60 + 150 * Math.abs(fold)).toFixed(1)}" ry="10" fill="#1F2A33" opacity="${(.3 * lift).toFixed(3)}"/>`;
    const leaf = `<g transform="translate(450 0) scale(${fold.toFixed(4)} ${(1 + .025 * lift).toFixed(4)}) translate(-450 0)">${face}${shade}${sheen}
      ${path(rightPage, 'none', '#F3EDE1', 1.4)}</g>`;
    // The keepsake rides the apex arc from the right half over the spine to the left half's fold.
    const kx = 450 + 210 * fold * lift;
    const carried = keepsake ? keepsakeArt(keepsake, kx, 540 - 330 * lift, 1 + .5 * lift) : '';
    return `<g pointer-events="none">${oldLeft}${cast}${leaf}${carried}</g>`;
  }

  // The last page: the bird leaves the book and keeps going into the room.
  function finale(ui) {
    if (ui.finale === undefined || ui.finale <= 0 || ui.finale >= 1) return '';
    const t = ui.finale;
    const ease = t * t;
    const x = 395 + (460 - 395) * t, y = 280 - 260 * t;
    return `<g pointer-events="none" opacity="${(1 - ease).toFixed(3)}">${birdArt(x, y, t, -12, false).replace('scale(', `scale(${(.6 + 3.2 * ease).toFixed(3)}) scale(`)}</g>`;
  }

  const colophon = `<g pointer-events="none">${path('M250 506H650V548H250Z', '#F3EDE1', '#D8B165', 2, 'fill-opacity=".94"')}
    <text x="450" y="534" text-anchor="middle" font-family="Baskerville, Georgia, serif" font-style="italic" font-size="22" fill="#1F2A33">Ceci n'est pas une Lens.</text></g>`;

  function render(level, state, derived, ui) {
    const pass = { ...ui, solved: derived.solved };
    const base = level === 2 ? state : state;
    const art = [affinities, reflection, flameFrost, smoke, empire][level](base, derived, pass);
    const finish = derived.solved ? resolution(ui) : '';
    const turning = ui.turn ? pageTurn(ui.turn) : '';
    const done = level === 4 && derived.solved ? colophon : '';
    return `<g clip-path="url(#spread-clip)">${art}${finish}${beatStuds(derived.beats)}${ghostHand(ui)}</g>${done}${turning}${finale(ui)}`;
  }

  window.BTPScene = { surface, render, wedgeSeat, wedgeHome, roman, inSeat };
})();
