// =============================================================================
// Weihnachts-Schmuck für lernemitanna.de – edle Ausführung
//
// Schaltet sich von selbst ein und aus: aktiv vom 1. Dezember bis
// einschließlich 3. Januar. Ab dem 4. Januar sieht die Seite wieder ganz
// normal aus, ohne dass jemand etwas ändern muss.
//
// Gestaltung (dezent, wie bei hochwertigen Seiten):
//   * eine Lichterkette, die unter dem Menü hängt und sanft glimmt
//   * weicher Schneefall aus leuchtenden Punkten (aus bei
//     "Bewegung reduzieren")
//   * eine kleine Weihnachtsmütze auf dem Logo
//   * auf der Startseite ein handschriftlicher Weihnachtsgruß in der
//     Caveat-Schrift der Seite
// =============================================================================
(function () {
  var jetzt = new Date();
  var monat = jetzt.getMonth() + 1;
  var tag = jetzt.getDate();
  var aktiv = monat === 12 || (monat === 1 && tag <= 3);
  if (!aktiv && !/(\?|&)weihnachten=an(&|$)/.test(location.search)) return;

  var ruhig = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var css = ''
    // Lichterkette
    + '.wx-lichter{position:absolute;top:100%;left:0;right:0;height:64px;'
    + 'pointer-events:none;overflow:visible;z-index:5}'
    + '.wx-lichter.wx-fix{position:fixed;z-index:59}'
    + '.wx-lichter svg{display:block;width:100%;height:64px}'
    + (ruhig ? '' : '.wx-birne{animation:wx-glimmen 3.2s ease-in-out infinite}')
    + '@keyframes wx-glimmen{0%,100%{opacity:1}50%{opacity:.45}}'
    // Schneefall
    + '.wx-schnee{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}'
    + '.wx-flocke{position:absolute;top:-4vh;border-radius:50%;'
    + 'background:radial-gradient(circle at 35% 35%,rgba(255,255,255,.95),rgba(255,255,255,.35) 55%,rgba(255,255,255,0) 72%);'
    + 'animation:wx-fall linear infinite}'
    + '.wx-flocke.fern{filter:blur(1px)}'
    + '@keyframes wx-fall{0%{transform:translateY(-6vh) translateX(0)}'
    + '45%{transform:translateY(42vh) translateX(18px)}'
    + '100%{transform:translateY(106vh) translateX(-8px)}}'
    // Mütze und Gruß
    + '.wx-muetze{position:absolute;top:-8px;left:-8px;width:26px;height:26px;'
    + 'transform:rotate(-18deg);pointer-events:none}'
    + '.logo{position:relative}'
    + '.wx-gruss{font-family:Caveat,cursive;font-size:clamp(1.45rem,2.6vw,1.9rem);'
    + 'line-height:1.25;color:#c9a24b;margin:0 0 6px;text-shadow:0 1px 8px rgba(0,0,0,.08)}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // Die Lichterkette als SVG: durchhängendes Kabel, daran kleine Birnen in
  // Warmgold, zartem Rot und Tannengrün, jede mit weichem Lichtschein.
  var FARBEN = ['#ffd98c', '#f08a8a', '#fff3d6', '#9fd6b0'];
  function lichterSvg(breite) {
    var seg = 112, h = 64, oben = 4, durchhang = 20;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + breite + '" height="' + h + '" viewBox="0 0 ' + breite + ' ' + h + '">';
    var kabel = 'M0 ' + oben;
    var mitten = [];
    for (var x = 0; x < breite + seg; x += seg) {
      var mx = x + seg / 2;
      kabel += ' Q' + mx + ' ' + (oben + durchhang) + ',' + Math.min(x + seg, breite + seg) + ' ' + oben;
      if (mx < breite + 30) mitten.push(mx);
    }
    s += '<path d="' + kabel + '" fill="none" stroke="rgba(52,64,72,.55)" stroke-width="1.6"/>';
    for (var i = 0; i < mitten.length; i++) {
      var bx = mitten[i];
      var by = oben + durchhang / 2 + 7;
      var farbe = FARBEN[i % FARBEN.length];
      var verz = ((i * 0.6) % 3.2).toFixed(2);
      s += '<line x1="' + bx + '" y1="' + (by - 12) + '" x2="' + bx + '" y2="' + (by - 5) + '" stroke="rgba(52,64,72,.55)" stroke-width="1.3"/>'
        + '<rect x="' + (bx - 2.4) + '" y="' + (by - 7) + '" width="4.8" height="4.6" rx="1.4" fill="#45535c"/>'
        + '<g class="wx-birne" style="animation-delay:' + verz + 's">'
        + '<circle cx="' + bx + '" cy="' + (by + 4) + '" r="11" fill="' + farbe + '" opacity=".28"/>'
        + '<circle cx="' + bx + '" cy="' + (by + 4) + '" r="4.6" fill="' + farbe + '"/>'
        + '<circle cx="' + (bx - 1.4) + '" cy="' + (by + 2.4) + '" r="1.3" fill="rgba(255,255,255,.9)"/>'
        + '</g>';
    }
    return s + '</svg>';
  }

  function einbauen() {
    var header = document.querySelector('.header');

    // Lichterkette unters Menü hängen
    if (header && !document.querySelector('.wx-lichter')) {
      var lichter = document.createElement('div');
      lichter.className = 'wx-lichter';
      lichter.setAttribute('aria-hidden', 'true');
      var fest = getComputedStyle(header).position === 'fixed';
      if (fest) {
        lichter.className += ' wx-fix';
        lichter.style.top = header.offsetHeight + 'px';
        document.body.appendChild(lichter);
      } else {
        header.appendChild(lichter);
      }
      var malen = function () { lichter.innerHTML = lichterSvg(Math.max(window.innerWidth, 360)); };
      malen();
      var warte;
      window.addEventListener('resize', function () { clearTimeout(warte); warte = setTimeout(malen, 180); });
    }

    // Kleine Weihnachtsmütze auf dem Logo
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

    // Handschriftlicher Gruß in der Startseiten-Karte
    var heroText = document.querySelector('.hero__text');
    if (heroText && !document.querySelector('.wx-gruss')) {
      var gruss = document.createElement('p');
      gruss.className = 'wx-gruss';
      gruss.textContent = 'Frohe Weihnachten & einen guten Rutsch! \u2728';
      heroText.insertBefore(gruss, heroText.firstChild);
    }

    // Weicher Schneefall
    if (!ruhig && !document.querySelector('.wx-schnee')) {
      var feld = document.createElement('div');
      feld.className = 'wx-schnee';
      feld.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 28; i++) {
        var f = document.createElement('span');
        f.className = 'wx-flocke' + (i % 3 === 0 ? ' fern' : '');
        var gr = 3 + Math.random() * 6;
        f.style.width = gr + 'px';
        f.style.height = gr + 'px';
        f.style.left = (Math.random() * 100) + 'vw';
        f.style.opacity = String(0.35 + Math.random() * 0.5);
        f.style.animationDuration = (11 + Math.random() * 14) + 's';
        f.style.animationDelay = (-Math.random() * 25) + 's';
        feld.appendChild(f);
      }
      document.body.appendChild(feld);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', einbauen);
  } else {
    einbauen();
  }
})();
