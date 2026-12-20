// =============================================================================
// Weihnachts-Schmuck für lernemitanna.de
//
// Schaltet sich von selbst ein und aus: aktiv vom 1. Dezember bis
// einschließlich 3. Januar. Ab dem 4. Januar sieht die Seite wieder ganz
// normal aus, ohne dass jemand etwas ändern muss.
//
// Was er zeigt (dezent, im Stil der Seite):
//   * leiser Schneefall über der ganzen Seite (aus, wenn das Gerät
//     "Bewegung reduzieren" wünscht)
//   * eine schmale festliche Grußzeile unter dem Menü
//   * eine kleine Weihnachtsmütze auf dem Logo
//   * eine feine Gold-Girlande als Unterkante des Menüs
// =============================================================================
(function () {
  var jetzt = new Date();
  var monat = jetzt.getMonth() + 1;
  var tag = jetzt.getDate();
  var aktiv = monat === 12 || (monat === 1 && tag <= 3);
  if (!aktiv && !/(\?|&)weihnachten=an(&|$)/.test(location.search)) return;

  var ROT = '#b23a48', GOLD = '#c9a24b';

  var css = ''
    + '.wx-banner{background:linear-gradient(135deg,' + ROT + ',#8e2f3c);color:#fff;text-align:center;'
    + 'padding:9px 16px;font-size:.92rem;font-weight:600;letter-spacing:.01em;position:relative;z-index:55}'
    + '.wx-banner b{color:#f6d9a0}'
    + '.wx-banner.wx-fix{position:fixed;top:0;left:0;right:0;z-index:70}'
    + '.wx-girlande{border-bottom:3px solid transparent;'
    + 'border-image:repeating-linear-gradient(90deg,' + GOLD + ' 0 14px,' + ROT + ' 14px 28px,#3e7a5e 28px 42px) 1}'
    + '.wx-muetze{position:absolute;top:-7px;left:-9px;width:30px;height:30px;transform:rotate(-24deg);pointer-events:none}'
    + '.logo{position:relative}'
    + '.wx-schnee{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}'
    + '.wx-flocke{position:absolute;top:-4vh;color:rgba(255,255,255,.9);'
    + 'text-shadow:0 0 6px rgba(120,170,195,.45);user-select:none;'
    + 'animation:wx-fall linear infinite}'
    + '@keyframes wx-fall{0%{transform:translateY(-6vh) translateX(0)}'
    + '50%{transform:translateY(50vh) translateX(16px)}'
    + '100%{transform:translateY(106vh) translateX(-10px)}}'
    + '@media(max-width:700px){.wx-banner{font-size:.82rem;padding:8px 12px}}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  function einbauen() {
    var header = document.querySelector('.header');
    // Grußzeile: bei festem, durchsichtigem Menü (Startseite) als schmale
    // Leiste GANZ oben, das Menü rutscht darunter; sonst direkt unter dem
    // Menü, mit feiner Girlande als Menü-Unterkante.
    if (header && !document.querySelector('.wx-banner')) {
      var banner = document.createElement('div');
      banner.className = 'wx-banner';
      banner.innerHTML = '🎄 <b>Frohe Weihnachten</b> und einen guten Rutsch ins neue Jahr wünscht Lerne mit Anna! ✨';
      if (getComputedStyle(header).position === 'fixed') {
        banner.className += ' wx-fix';
        document.body.insertBefore(banner, document.body.firstChild);
        header.style.top = banner.offsetHeight + 'px';
        var burger = document.querySelector('.mnav-burger');
        if (burger) burger.style.top = (banner.offsetHeight + 10) + 'px';
      } else {
        header.classList.add('wx-girlande');
        header.insertAdjacentElement('afterend', banner);
      }
    }
    // Weihnachtsmütze auf dem Logo
    var logo = document.querySelector('.logo');
    if (logo && !logo.querySelector('.wx-muetze')) {
      var huete = document.createElement('span');
      huete.className = 'wx-muetze';
      huete.innerHTML = '<svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">'
        + '<path d="M14 44 C16 22 34 10 50 16 C40 18 32 26 30 44 Z" fill="' + ROT + '"/>'
        + '<rect x="10" y="42" width="26" height="9" rx="4.5" fill="#fff"/>'
        + '<circle cx="51" cy="15" r="6" fill="#fff"/></svg>';
      logo.appendChild(huete);
    }
    // Schneefall – nur, wenn Bewegung erwünscht ist
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches
        && !document.querySelector('.wx-schnee')) {
      var feld = document.createElement('div');
      feld.className = 'wx-schnee';
      feld.setAttribute('aria-hidden', 'true');
      var zeichen = ['\u2744', '\u2745', '\u2746', '\u2022'];
      for (var i = 0; i < 34; i++) {
        var f = document.createElement('span');
        f.className = 'wx-flocke';
        f.textContent = zeichen[i % zeichen.length];
        f.style.left = (Math.random() * 100) + 'vw';
        f.style.fontSize = (8 + Math.random() * 10) + 'px';
        f.style.opacity = String(0.35 + Math.random() * 0.5);
        f.style.animationDuration = (9 + Math.random() * 12) + 's';
        f.style.animationDelay = (-Math.random() * 20) + 's';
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
