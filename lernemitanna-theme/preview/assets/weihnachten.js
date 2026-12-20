// =============================================================================
// Weihnachts-Schmuck für lernemitanna.de – handgezeichnete Ausführung
//
// Aktiv vom 1. Dezember bis einschließlich 3. Januar, danach von selbst
// wieder normal. Kein weiterer Eingriff nötig.
//
// Gestaltung:
//   * echte Tannengirlande unter dem Menü: gezeichnete Nadeln in drei
//     Grüntönen, Kugeln in Gold und Rot, Beeren und warm glimmende Lichter
//   * daran hängt eine sanft pendelnde Kugel mit dem Weihnachtsgruß
//   * Schneefall in drei Tiefen-Ebenen, mittlere Ebene als drehende
//     Eiskristalle (aus bei "Bewegung reduzieren")
//   * Schneehaube auf der weißen Startseiten-Karte
//   * kleine Weihnachtsmütze auf dem Logo
// =============================================================================
(function () {
  var jetzt = new Date();
  var monat = jetzt.getMonth() + 1;
  var tag = jetzt.getDate();
  var aktiv = monat === 12 || (monat === 1 && tag <= 3);
  if (!aktiv && !/(\?|&)weihnachten=an(&|$)/.test(location.search)) return;

  var ruhig = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // feste Zufallsfolge, damit die Girlande bei jedem Neuzeichnen gleich aussieht
  function rnd(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  var css = ''
    + '.wx-girlande{position:absolute;top:100%;left:0;right:0;height:150px;'
    + 'pointer-events:none;overflow:visible;z-index:5}'
    + '.wx-girlande.wx-fix{position:fixed;z-index:59}'
    + '.wx-girlande svg{display:block;width:100%;height:150px;overflow:visible}'
    + (ruhig ? '' : ''
      + '.wx-licht{animation:wx-glimmen 2.8s ease-in-out infinite}'
      + '@keyframes wx-glimmen{0%,100%{opacity:1}50%{opacity:.35}}'
      + '.wx-pendel{animation:wx-pendeln 5.2s ease-in-out infinite;transform-origin:50% 0}'
      + '@keyframes wx-pendeln{0%,100%{transform:rotate(3.2deg)}50%{transform:rotate(-3.2deg)}}')
    // Schnee in drei Ebenen
    + '.wx-schnee{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}'
    + '.wx-flocke{position:absolute;top:-6vh;animation:wx-fall linear infinite}'
    + '.wx-punkt{border-radius:50%;background:radial-gradient(circle at 35% 35%,'
    + 'rgba(255,255,255,.95),rgba(255,255,255,.3) 55%,rgba(255,255,255,0) 72%)}'
    + '.wx-fern{filter:blur(1.4px)}.wx-nah{filter:blur(2.2px)}'
    + '.wx-kristall svg{display:block;animation:wx-drehen 10s linear infinite}'
    + '@keyframes wx-fall{0%{transform:translateY(-8vh) translateX(0)}'
    + '45%{transform:translateY(40vh) translateX(20px)}'
    + '100%{transform:translateY(108vh) translateX(-10px)}}'
    + '@keyframes wx-drehen{to{transform:rotate(360deg)}}'
    // Mütze und Schneehaube
    // Schlittenflug und Elfen
    + '.wx-schlitten{position:fixed;top:15vh;left:0;width:min(350px,62vw);z-index:9998;'
    + 'pointer-events:none;filter:drop-shadow(0 0 10px rgba(255,228,160,.4)) drop-shadow(0 2px 3px rgba(0,0,0,.25));'
    + 'transform:translateX(-60vw);animation:wx-flug 58s linear infinite;animation-delay:2s}'
    + '@keyframes wx-flug{0%{transform:translateX(-60vw) translateY(0) rotate(-2deg)}'
    + '7%{transform:translateX(-10vw) translateY(-2.5vh) rotate(-3deg)}'
    + '15%{transform:translateX(45vw) translateY(1.5vh) rotate(-1deg)}'
    + '24%{transform:translateX(118vw) translateY(-3vh) rotate(-3deg)}'
    + '24.01%,100%{transform:translateX(130vw) translateY(-3vh)}}'
    + '.wx-elf-haeng{position:absolute;width:54px;pointer-events:none;'
    + 'filter:drop-shadow(0 4px 6px rgba(26,26,26,.25))}'
    + (ruhig ? '' : '.wx-elf-haeng svg{animation:wx-pendeln 4.4s ease-in-out infinite;transform-origin:56% 0}')
    + '.wx-elf-sitz{position:absolute;top:-52px;right:34px;width:64px;pointer-events:none;'
    + 'filter:drop-shadow(0 4px 6px rgba(26,26,26,.22))}'
    + (ruhig ? '' : '.wx-hammer{animation:wx-haemmern 1.1s ease-in-out infinite;transform-origin:8px 26px}'
      + '@keyframes wx-haemmern{0%,100%{transform:rotate(0)}45%{transform:rotate(-38deg)}60%{transform:rotate(6deg)}}')
    + '.wx-muetze{position:absolute;top:-17px;left:-13px;width:46px;height:46px;'
    + 'transform:rotate(-14deg);pointer-events:none;z-index:2}'
    + '.logo{position:relative}'
    + '.wx-haube{position:absolute;top:-11px;left:0;right:0;height:26px;'
    + 'pointer-events:none;overflow:visible}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ---- Tannengirlande -------------------------------------------------------
  var GRUEN = ['#24523c', '#2f6a4c', '#3f8560', '#56996f'];
  function punktAufBogen(x0, x1, tiefe, oben, t) {
    // quadratische Kurve: P = (1-t)^2 A + 2(1-t)t C + t^2 B
    var cx = (x0 + x1) / 2, cy = oben + tiefe * 2;
    var u = 1 - t;
    return {
      x: u * u * x0 + 2 * u * t * cx + t * t * x1,
      y: u * u * oben + 2 * u * t * cy + t * t * oben,
      // Tangente für die Nadel-Richtung
      tx: 2 * u * (cx - x0) + 2 * t * (x1 - cx),
      ty: 2 * u * (cy - oben) + 2 * t * (oben - cy)
    };
  }
  function girlandeSvg(breite) {
    var seg = 232, oben = 5, tiefe = 26, H = 150;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + breite + '" height="' + H + '" viewBox="0 0 ' + breite + ' ' + H + '">';
    var nSeg = Math.ceil(breite / seg), k = 0;
    for (var g = 0; g < nSeg; g++) {
      var x0 = g * seg, x1 = Math.min(x0 + seg, x0 + seg);
      // Seil
      var cx = (x0 + x1) / 2, cy = oben + tiefe * 2;
      s += '<path d="M' + x0 + ' ' + oben + ' Q' + cx + ' ' + cy + ',' + x1 + ' ' + oben + '" fill="none" stroke="#1f3d2d" stroke-width="3.4" stroke-linecap="round"/>';
      // Nadeln: dichte kleine Zweige beidseits des Bogens
      for (var i = 0; i < 46; i++) {
        var t = (i + 0.5) / 46;
        var p = punktAufBogen(x0, x1, tiefe, oben, t);
        var nl = Math.sqrt(p.tx * p.tx + p.ty * p.ty) || 1;
        var nx = -p.ty / nl, ny = p.tx / nl;
        for (var seite = -1; seite <= 1; seite += 2) {
          var len = 7 + rnd(k) * 8; k++;
          var wob = (rnd(k) - 0.5) * 6; k++;
          var ex = p.x + nx * len * seite + wob;
          var ey = p.y + ny * len * seite + rnd(k) * 3; k++;
          s += '<line x1="' + p.x.toFixed(1) + '" y1="' + p.y.toFixed(1) + '" x2="' + ex.toFixed(1) + '" y2="' + ey.toFixed(1)
            + '" stroke="' + GRUEN[Math.floor(rnd(k) * GRUEN.length)] + '" stroke-width="' + (1.1 + rnd(k + 1) * 0.9).toFixed(2) + '" stroke-linecap="round" opacity="0.92"/>';
          k += 2;
        }
      }
      // Kugel am tiefsten Punkt, abwechselnd Gold und Rot
      var tp = punktAufBogen(x0, x1, tiefe, oben, 0.5);
      var hell = g % 2 === 0;
      var kf = hell ? '#c9414f' : '#9f2f3c', kh = hell ? '#e2848e' : '#c96a74';
      s += '<line x1="' + tp.x + '" y1="' + (tp.y + 2) + '" x2="' + tp.x + '" y2="' + (tp.y + 12) + '" stroke="#6e2730" stroke-width="1.6"/>'
        + '<rect x="' + (tp.x - 3.6) + '" y="' + (tp.y + 11) + '" width="7.2" height="6" rx="1.8" fill="#6e2730"/>'
        + '<circle cx="' + tp.x + '" cy="' + (tp.y + 31) + '" r="15" fill="' + kf + '"/>'
        + '<path d="M' + (tp.x - 10.5) + ' ' + (tp.y + 25.5) + ' Q' + tp.x + ' ' + (tp.y + 18.5) + ',' + (tp.x + 10.5) + ' ' + (tp.y + 25.5) + '" fill="none" stroke="' + kh + '" stroke-width="2.4" opacity=".9"/>'
        + '<path d="M' + (tp.x - 11) + ' ' + (tp.y + 35) + ' Q' + tp.x + ' ' + (tp.y + 41) + ',' + (tp.x + 11) + ' ' + (tp.y + 35) + '" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6"/>'
        + '<circle cx="' + (tp.x - 5) + '" cy="' + (tp.y + 25) + '" r="3.4" fill="rgba(255,255,255,.85)"/>';
      // Beeren und warme Lichter links und rechts der Kugel
      [0.22, 0.78].forEach(function (tt, idx) {
        var q = punktAufBogen(x0, x1, tiefe, oben, tt);
        if ((g + idx) % 2 === 0) {
          s += '<g>'
            + '<circle cx="' + q.x + '" cy="' + (q.y + 8) + '" r="2.3" fill="#a92f3d"/>'
            + '<circle cx="' + (q.x - 3.4) + '" cy="' + (q.y + 10.6) + '" r="2.3" fill="#c0404e"/>'
            + '<circle cx="' + (q.x + 3.4) + '" cy="' + (q.y + 10.8) + '" r="2.3" fill="#8f2733"/></g>';
        } else {
          var verz = (rnd(g * 7 + idx) * 2.8).toFixed(2);
          s += '<g class="wx-licht" style="animation-delay:' + verz + 's">'
            + '<circle cx="' + q.x + '" cy="' + (q.y + 9) + '" r="7.5" fill="#ffd98c" opacity=".3"/>'
            + '<circle cx="' + q.x + '" cy="' + (q.y + 9) + '" r="2.7" fill="#ffe3a8"/></g>';
        }
      });
    }
    return s + '</svg>';
  }

  // Der pendelnde Gruß-Anhänger: Schleife, Band und eine große Kugel mit
  // handschriftlichem "Frohe Weihnachten!"
  function anhaengerSvg() {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 150 150" style="overflow:visible">'
      + '<g class="wx-pendel">'
      + '<line x1="75" y1="0" x2="75" y2="40" stroke="#b23a48" stroke-width="2.4"/>'
      + '<path d="M75 12 C66 4 56 8 60 16 C63 22 71 20 75 14 C79 20 87 22 90 16 C94 8 84 4 75 12 Z" fill="#b23a48"/>'
      + '<circle cx="75" cy="13" r="2.6" fill="#8e2f3c"/>'
      + '<rect x="70" y="38" width="10" height="7" rx="2" fill="#6e2730"/>'
      + '<circle cx="75" cy="88" r="46" fill="#fffdf7" stroke="#b23a48" stroke-width="3"/>'
      + '<circle cx="75" cy="88" r="40" fill="none" stroke="rgba(178,58,72,.3)" stroke-width="1.2"/>'
      + '<text x="75" y="76" text-anchor="middle" font-family="Caveat,cursive" font-size="20" fill="#b23a48" font-weight="700">Frohe</text>'
      + '<text x="75" y="95" text-anchor="middle" font-family="Caveat,cursive" font-size="20" fill="#b23a48" font-weight="700">Weihnachten!</text>'
      + '<text x="75" y="112" text-anchor="middle" font-family="Caveat,cursive" font-size="14.5" fill="#9f2f3c">w\u00fcnscht eure Kleana</text>'
      
      + '<path d="M75 52 l2.2 4.6 5 .6-3.7 3.4.9 4.9-4.4-2.4-4.4 2.4.9-4.9-3.7-3.4 5-.6z" fill="#b23a48" opacity=".9"/>'
      + '</g></svg>';
  }

  // Schneehaube für die weiße Startseiten-Karte
  function haubeSvg() {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="26" viewBox="0 0 400 26" preserveAspectRatio="none" style="display:block">'
      + '<path d="M0 26 L0 16 Q30 4 70 13 Q95 19 120 11 Q150 2 190 12 Q225 21 260 10 Q295 1 330 12 Q365 20 400 13 L400 26 Z" fill="#fff"/>'
      + '<path d="M40 14 Q60 9 80 13 M200 12 Q225 7 250 11" stroke="rgba(170,200,215,.5)" stroke-width="1.4" fill="none"/>'
      + '</svg>';
  }

  var KRISTALL = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="rgba(255,255,255,.9)" stroke-width="1.1" stroke-linecap="round">'
    + [0, 60, 120, 180, 240, 300].map(function (w) {
      return '<g transform="rotate(' + w + ' 12 12)"><path d="M12 12 L12 2.6 M12 5.6 L9.8 3.6 M12 5.6 L14.2 3.6 M12 8.6 L10.2 7 M12 8.6 L13.8 7"/></g>';
    }).join('') + '</svg>';

  // ---- Weihnachtsmann mit Schlitten und zwei Rentieren (Silhouette) --------
  var SIL = '#5a2330';
  function rentier(x, y, gr) {
    var g = '<g transform="translate(' + x + ' ' + y + ') scale(' + gr + ')" fill="' + SIL + '" stroke="' + SIL + '" stroke-linecap="round">'
      // Rumpf und Hals
      + '<ellipse cx="0" cy="0" rx="25" ry="10.5" transform="rotate(-7)"/>'
      + '<path d="M16 -4 L31 -24 L39 -21 L26 -1 Z" stroke="none"/>'
      // Kopf, Ohr, Geweih
      + '<ellipse cx="37" cy="-25" rx="8.5" ry="5.4" transform="rotate(-16 37 -25)" stroke="none"/>'
      + '<path d="M33 -30 l-3 -5" stroke-width="2.6"/>'
      + '<path d="M39 -31 l3 -11 M42 -42 l-5 -4 M42 -42 l6 -3 M40 -36 l-5 -2" fill="none" stroke-width="2.2"/>'
      + '<path d="M44 -30 l6 -9 M50 -39 l-4 -4 M50 -39 l5 -1" fill="none" stroke-width="2"/>'
      // Beine im gestreckten Flug-Galopp
      + '<path d="M14 6 L34 15 M18 7 L30 22" fill="none" stroke-width="4.4"/>'
      + '<path d="M-14 6 L-32 14 M-10 8 L-24 22" fill="none" stroke-width="4.4"/>'
      // Schwanz
      + '<path d="M-24 -4 l-6 -6" stroke-width="3.6"/>'
      + '</g>';
    return g;
  }
  function schlittenSvg() {
    var s2 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 405 130" style="display:block;width:100%;overflow:visible">'
      // Funkel-Spur hinter dem Schlitten
      + [[2, 64, 1], [14, 84, .8], [-12, 46, .7], [-26, 72, .55], [-42, 58, .4]].map(function (st, i) {
        return '<path class="wx-licht" style="animation-delay:' + (i * 0.5) + 's" transform="translate(' + st[0] + ' ' + st[1] + ') scale(' + st[2] + ')" '
          + 'd="M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6 Z" fill="#e8bf6e"/>';
      }).join('')
      // Schlitten mit Kufe
      + '<g fill="' + SIL + '" stroke="' + SIL + '">'
      + '<path d="M30 88 Q24 70 42 66 L122 66 Q136 66 139 52 L147 53 Q146 72 128 76 L122 76 L122 88 Q76 98 30 88 Z" stroke="none"/>'
      + '<path d="M22 100 Q18 92 30 92 L138 92 Q152 92 157 80" fill="none" stroke-width="3.4" stroke-linecap="round"/>'
      + '<circle cx="159" cy="78" r="3.4" fill="none" stroke-width="2.6"/>'
      + '<path d="M36 92 l0 -5 M118 92 l0 -5" stroke-width="3"/>'
      // Geschenksack
      + '<circle cx="48" cy="52" r="17" stroke="none"/>'
      + '<path d="M48 36 q4 -6 1 -9" fill="none" stroke-width="3"/>'
      // Weihnachtsmann
      + '<circle cx="90" cy="52" r="14" stroke="none"/>'
      + '<circle cx="99" cy="29" r="9" stroke="none"/>'
      + '<path d="M91 23 L115 9 L109 28 Z" stroke="none"/>'
      + '<path d="M90 25 L107 15" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'
      + '<circle cx="116" cy="8" r="3.4" fill="#fff" stroke="none"/>'
      + '<path d="M102 42 L128 50" stroke-width="4.4" stroke-linecap="round"/>'
      + '</g>'
      // Zügel zu beiden Rentieren
      + '<path d="M128 50 Q175 62 206 70 Q255 52 285 40 M206 70 Q290 66 322 44" fill="none" stroke="' + SIL + '" stroke-width="1.6" opacity=".85"/>'
      + rentier(236, 78, 0.92)
      + rentier(334, 56, 1)
      + '</svg>';
    return s2;
  }

  // ---- Elfen ----------------------------------------------------------------
  function elfHaengendSvg() {
    // hält sich mit einem Arm am Girlanden-Seil und trägt eine goldene Kugel
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 96" style="display:block;width:100%;overflow:visible">'
      + '<path d="M31 2 L26 24" stroke="#f0c69d" stroke-width="4.4" stroke-linecap="round" fill="none"/>'
      + '<circle cx="29" cy="32" r="8.6" fill="#f6cfa6"/>'
      + '<path d="M20.5 30 Q24 12 45 16 Q35 20 37 29 Z" fill="#2f6a4c"/>'
      + '<circle cx="44.5" cy="15" r="3" fill="#fff"/>'
      + '<rect x="19.5" y="27.5" width="19" height="4" rx="2" fill="#fff"/>'
      + '<circle cx="26.5" cy="32.5" r="1.1" fill="#4a3226"/><circle cx="32.5" cy="32.5" r="1.1" fill="#4a3226"/>'
      + '<path d="M27 36.5 q2.4 2 4.8 0" stroke="#c46a5a" stroke-width="1.2" fill="none" stroke-linecap="round"/>'
      + '<path d="M22 42 L37 42 L34.5 66 L24.5 66 Z" fill="#2f6a4c"/>'
      + '<rect x="22.5" y="52" width="14" height="3.4" fill="#b23a48"/>'
      + '<path d="M25 44 L13 55" stroke="#2f6a4c" stroke-width="4.2" stroke-linecap="round" fill="none"/>'
      + '<circle cx="11" cy="60" r="5.4" fill="#c9414f"/>'
      + '<circle cx="9.4" cy="58.4" r="1.5" fill="rgba(255,255,255,.8)"/>'
      + '<path d="M26 66 L24 82 M33 66 L34 82" stroke="#b23a48" stroke-width="4.4" stroke-linecap="round" fill="none"/>'
      + '<path d="M24 82 q-6 1 -7 5 q4 2 8 -1 Z" fill="#2a4435"/>'
      + '<path d="M34 82 q6 1 7 5 q-4 2 -8 -1 Z" fill="#2a4435"/>'
      + '</svg>';
  }
  function elfSitzendSvg() {
    // sitzt auf der Schneehaube der Karte und hämmert an einem Geschenk
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 76" style="display:block;width:100%;overflow:visible">'
      // Geschenk
      + '<rect x="4" y="46" width="19" height="15" rx="2" fill="#b23a48"/>'
      + '<rect x="11.6" y="46" width="3.8" height="15" fill="#fff"/>'
      + '<rect x="4" y="51.5" width="19" height="3.4" fill="#fff"/>'
      + '<path d="M11 44 q2.5 -4 4.5 0 q2 -4 4.5 0" fill="none" stroke="#fff" stroke-width="2"/>'
      // Hammer-Arm (animiert)
      + '<g class="wx-hammer"><path d="M40 44 L26 36" stroke="#2f6a4c" stroke-width="4.2" stroke-linecap="round" fill="none"/>'
      + '<rect x="18" y="28" width="5" height="13" rx="1.6" fill="#8a6a44" transform="rotate(-28 20 34)"/>'
      + '<rect x="12" y="24" width="12" height="7" rx="2" fill="#4a5560" transform="rotate(-28 18 27)"/></g>'
      // Körper sitzend
      + '<path d="M40 36 L58 36 L56 58 L42 58 Z" fill="#2f6a4c"/>'
      + '<rect x="41" y="47" width="16.4" height="3.4" fill="#b23a48"/>'
      + '<circle cx="51" cy="26" r="8.6" fill="#f6cfa6"/>'
      + '<path d="M43 23 Q46 6 66 10 Q57 14 59 23 Z" fill="#b23a48"/>'
      + '<circle cx="65.5" cy="9" r="3" fill="#fff"/>'
      + '<rect x="42" y="21" width="18.5" height="4" rx="2" fill="#fff"/>'
      + '<circle cx="48.5" cy="26.5" r="1.1" fill="#4a3226"/><circle cx="54.5" cy="26.5" r="1.1" fill="#4a3226"/>'
      + '<path d="M49 30.5 q2.4 2 4.8 0" stroke="#c46a5a" stroke-width="1.2" fill="none" stroke-linecap="round"/>'
      // Beine baumeln über die Kartenkante
      + '<path d="M45 58 L42 72 M54 58 L55 72" stroke="#b23a48" stroke-width="4.4" stroke-linecap="round" fill="none"/>'
      + '<path d="M42 72 q-6 1 -7 5 q4 2 8 -1 Z" fill="#2a4435"/>'
      + '<path d="M55 72 q6 1 7 5 q-4 2 -8 -1 Z" fill="#2a4435"/>'
      + '</svg>';
  }

  function einbauen() {
    var header = document.querySelector('.header');

    // Girlande unters Menü hängen
    if (header && !document.querySelector('.wx-girlande')) {
      var girlande = document.createElement('div');
      girlande.className = 'wx-girlande';
      girlande.setAttribute('aria-hidden', 'true');
      var fest = getComputedStyle(header).position === 'fixed';
      if (fest) {
        girlande.className += ' wx-fix';
        girlande.style.top = header.offsetHeight + 'px';
        document.body.appendChild(girlande);
      } else {
        header.appendChild(girlande);
      }
      var zeichnen = function () {
        var b = Math.max(window.innerWidth, 360);
        var klein = b < 760;
        girlande.innerHTML = girlandeSvg(b)
          + '<div style="position:absolute;top:26px;' + (klein ? 'right:4%' : 'right:9%') + ';'
          + 'width:' + (klein ? 116 : 150) + 'px;filter:drop-shadow(0 8px 14px rgba(26,26,26,.18))">'
          + anhaengerSvg() + '</div>'
          + '<div class="wx-elf-haeng" style="top:3px;' + (klein ? 'left:6%' : 'left:17%') + '">'
          + elfHaengendSvg() + '</div>';
      };
      zeichnen();
      var warte;
      window.addEventListener('resize', function () { clearTimeout(warte); warte = setTimeout(zeichnen, 180); });
    }

    // Mütze auf dem Logo
    var logo = document.querySelector('.logo');
    if (logo && !logo.querySelector('.wx-muetze')) {
      var muetze = document.createElement('span');
      muetze.className = 'wx-muetze';
      muetze.innerHTML = '<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true">'
        + '<path d="M10 42 C10 22 24 10 40 10 C52 10 58 18 58 26 C50 20 42 23 38 30 C34 37 32 40 31 44 Z" fill="#c9414f"/>'
        + '<path d="M14 40 C18 28 26 18 40 15 C32 20 26 30 24 42 Z" fill="rgba(255,255,255,.18)"/>'
        + '<rect x="6" y="40" width="30" height="9.5" rx="4.75" fill="#fff"/>'
        + '<rect x="6" y="40" width="30" height="9.5" rx="4.75" fill="none" stroke="rgba(0,0,0,.06)"/>'
        + '<circle cx="58" cy="25" r="6.5" fill="#fff"/>'
        + '<circle cx="56.4" cy="23.4" r="2" fill="rgba(0,0,0,.05)"/></svg>';
      logo.appendChild(muetze);
    }

    // Schneehaube auf der Startseiten-Karte
    var karte = document.querySelector('.hero__text');
    if (karte && !karte.querySelector('.wx-haube')) {
      if (getComputedStyle(karte).position === 'static') karte.style.position = 'relative';
      var haube = document.createElement('span');
      haube.className = 'wx-haube';
      haube.setAttribute('aria-hidden', 'true');
      haube.innerHTML = haubeSvg();
      karte.appendChild(haube);
      var elf = document.createElement('span');
      elf.className = 'wx-elf-sitz';
      elf.setAttribute('aria-hidden', 'true');
      elf.innerHTML = elfSitzendSvg();
      karte.appendChild(elf);
    }

    // Der Weihnachtsmann fliegt alle knapp 60 Sekunden einmal übers Bild
    if (!ruhig && !document.querySelector('.wx-schlitten')) {
      var flug = document.createElement('div');
      flug.className = 'wx-schlitten';
      flug.setAttribute('aria-hidden', 'true');
      flug.innerHTML = schlittenSvg();
      document.body.appendChild(flug);
    }

    // Schneefall in drei Ebenen
    if (!ruhig && !document.querySelector('.wx-schnee')) {
      var feld = document.createElement('div');
      feld.className = 'wx-schnee';
      feld.setAttribute('aria-hidden', 'true');
      function flocke(art, gr, dauer, deckkraft) {
        var f = document.createElement('span');
        f.className = 'wx-flocke ' + art;
        f.style.width = gr + 'px';
        f.style.height = gr + 'px';
        f.style.left = (Math.random() * 100) + 'vw';
        f.style.opacity = String(deckkraft);
        f.style.animationDuration = dauer + 's';
        f.style.animationDelay = (-Math.random() * 30) + 's';
        if (art.indexOf('wx-kristall') >= 0) {
          f.innerHTML = KRISTALL;
          f.querySelector('svg').style.animationDelay = (-Math.random() * 10) + 's';
        }
        feld.appendChild(f);
      }
      for (var a = 0; a < 14; a++) flocke('wx-punkt wx-fern', 2.5 + Math.random() * 2, 20 + Math.random() * 10, 0.4 + Math.random() * 0.25);
      for (var b = 0; b < 10; b++) flocke('wx-kristall', 11 + Math.random() * 7, 14 + Math.random() * 7, 0.45 + Math.random() * 0.25);
      for (var c = 0; c < 8; c++) flocke('wx-punkt wx-nah', 7 + Math.random() * 5, 9 + Math.random() * 5, 0.3 + Math.random() * 0.15);
      document.body.appendChild(feld);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', einbauen);
  } else {
    einbauen();
  }
})();
