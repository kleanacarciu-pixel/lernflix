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
    + '.wx-muetze{position:absolute;top:-8px;left:-8px;width:26px;height:26px;'
    + 'transform:rotate(-18deg);pointer-events:none}'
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
      var gold = g % 2 === 0;
      var kf = gold ? '#d9a94e' : '#b23a48', kh = gold ? '#f3d492' : '#d4707c';
      s += '<line x1="' + tp.x + '" y1="' + (tp.y + 2) + '" x2="' + tp.x + '" y2="' + (tp.y + 10) + '" stroke="#8a7340" stroke-width="1.2"/>'
        + '<rect x="' + (tp.x - 2.6) + '" y="' + (tp.y + 9) + '" width="5.2" height="4.4" rx="1.4" fill="#8a7340"/>'
        + '<circle cx="' + tp.x + '" cy="' + (tp.y + 21) + '" r="8.4" fill="' + kf + '"/>'
        + '<path d="M' + (tp.x - 6) + ' ' + (tp.y + 18) + ' Q' + tp.x + ' ' + (tp.y + 14) + ',' + (tp.x + 6) + ' ' + (tp.y + 18) + '" fill="none" stroke="' + kh + '" stroke-width="1.6" opacity=".9"/>'
        + '<circle cx="' + (tp.x - 2.8) + '" cy="' + (tp.y + 18) + '" r="2" fill="rgba(255,255,255,.85)"/>';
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
      + '<rect x="70" y="38" width="10" height="7" rx="2" fill="#8a7340"/>'
      + '<circle cx="75" cy="88" r="46" fill="#fffdf7" stroke="#d9a94e" stroke-width="3"/>'
      + '<circle cx="75" cy="88" r="40" fill="none" stroke="rgba(217,169,78,.35)" stroke-width="1.2"/>'
      + '<text x="75" y="82" text-anchor="middle" font-family="Caveat,cursive" font-size="21" fill="#b23a48" font-weight="700">Frohe</text>'
      + '<text x="75" y="103" text-anchor="middle" font-family="Caveat,cursive" font-size="21" fill="#b23a48" font-weight="700">Weihnachten!</text>'
      + '<path d="M60 112 Q75 120 90 112" fill="none" stroke="#d9a94e" stroke-width="1.4" opacity=".7"/>'
      + '<path d="M70 64 l2.2 4.6 5 .6-3.7 3.4.9 4.9-4.4-2.4-4.4 2.4.9-4.9-3.7-3.4 5-.6z" fill="#d9a94e" opacity=".9"/>'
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
          + anhaengerSvg() + '</div>';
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
      muetze.innerHTML = '<svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true">'
        + '<path d="M13 42 C14 26 24 14 38 12 C47 11 53 16 54 22 C46 18 40 22 37 28 C33 34 31 38 30 42 Z" fill="#b23a48"/>'
        + '<rect x="9" y="40" width="26" height="8" rx="4" fill="#fff"/>'
        + '<circle cx="54" cy="21" r="5" fill="#fff"/></svg>';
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
