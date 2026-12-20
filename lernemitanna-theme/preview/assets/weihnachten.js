// =============================================================================
// Weihnachts-Schmuck für lernemitanna.de – schlichte, fotorealistische Ausführung
//
// Aktiv vom 1. Dezember bis einschließlich 3. Januar, danach von selbst
// wieder normal. Kein weiterer Eingriff nötig.
//
// Gestaltung:
//   * leiser Schneefall aus weichen Flocken in drei Tiefen-Ebenen
//     (aus bei "Bewegung reduzieren")
//   * eine echte rote Christbaumkugel (Foto) hängt rechts am Band und
//     pendelt ganz leicht
//   * darunter der handschriftliche Gruß "Frohe Weihnachten – wünscht
//     eure Kleana"
//   * eine echte Weihnachtsmannmütze (Foto) auf dem Logo
// =============================================================================
(function () {
  var jetzt = new Date();
  var monat = jetzt.getMonth() + 1;
  var tag = jetzt.getDate();
  var aktiv = monat === 12 || (monat === 1 && tag <= 3);
  if (!aktiv && !/(\?|&)weihnachten=an(&|$)/.test(location.search)) return;

  var ruhig = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Caveat für den Gruß, falls die Seite die Schrift nicht ohnehin lädt
  if (!document.querySelector('link[href*="Caveat"]')) {
    var schrift = document.createElement('link');
    schrift.rel = 'stylesheet';
    schrift.href = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&display=swap';
    document.head.appendChild(schrift);
  }

  var css = ''
    // Kugel samt Gruß, rechts oben an der Seite
    + '.wx-deko{position:absolute;top:0;right:26px;width:190px;z-index:50;'
    + 'pointer-events:none;text-align:center}'
    + '.wx-kugel{display:block;width:170px;margin:0 auto;'
    + 'filter:drop-shadow(0 16px 22px rgba(20,20,20,.25));transform-origin:50% 0}'
    + (ruhig ? '' : '.wx-kugel{animation:wx-pendeln 6.5s ease-in-out infinite}'
      + '@keyframes wx-pendeln{0%,100%{transform:rotate(1.4deg)}50%{transform:rotate(-1.4deg)}}')
    + '.wx-gruss{margin-top:10px;font-family:Caveat,cursive;line-height:1.05}'
    + '.wx-gruss b{display:block;font-size:30px;font-weight:700}'
    + '.wx-gruss span{display:block;font-size:20px;font-weight:600;margin-top:3px}'
    + '.wx-hell{color:#fff;text-shadow:0 2px 12px rgba(10,14,18,.6)}'
    + '.wx-dunkel{color:#9f2f3c;text-shadow:0 1px 0 rgba(255,255,255,.6)}'
    + '@media (max-width:760px){'
    + '.wx-deko{right:8px;width:120px}'
    + '.wx-kugel{width:100px}'
    + '.wx-gruss b{font-size:22px}.wx-gruss span{font-size:15px}}'
    // Auf schmalen Unterseiten (weißes Menü) läuft der Schmuck im Textfluss
    // mit, damit die Kugel keine Überschrift verdeckt.
    + '.wx-deko.wx-fluss{position:static;width:124px;margin:0 14px 2px auto}'
    + '.wx-fluss .wx-kugel{width:92px}'
    // Mütze auf dem Logo
    + '.logo{position:relative}'
    + '.wx-muetze{position:absolute;top:-15px;left:-12px;width:48px;'
    + 'transform:rotate(-12deg);pointer-events:none;z-index:2;'
    + 'filter:drop-shadow(0 2px 3px rgba(0,0,0,.18))}'
    // Schnee in drei Ebenen
    + '.wx-schnee{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}'
    + '.wx-flocke{position:absolute;top:-6vh;border-radius:50%;'
    + 'background:radial-gradient(circle at 35% 35%,rgba(255,255,255,.95),'
    + 'rgba(255,255,255,.3) 55%,rgba(255,255,255,0) 72%);animation:wx-fall linear infinite}'
    + '.wx-fern{filter:blur(1.4px)}.wx-mittel{filter:blur(.6px)}.wx-nah{filter:blur(2.4px)}'
    + '@keyframes wx-fall{0%{transform:translateY(-8vh) translateX(0)}'
    + '45%{transform:translateY(40vh) translateX(18px)}'
    + '100%{transform:translateY(108vh) translateX(-10px)}}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  function einbauen() {
    var header = document.querySelector('.header');
    // Auf der Startseite (festes, durchsichtiges Menü über dem Foto) ist der
    // Gruß weiß, auf den hellen Unterseiten dunkelrot.
    var aufFoto = header && getComputedStyle(header).position === 'fixed';

    // Kugel mit Gruß rechts oben
    if (!document.querySelector('.wx-deko')) {
      var schmal = window.matchMedia('(max-width:760px)').matches;
      var imFluss = schmal && !aufFoto;
      var deko = document.createElement('div');
      deko.className = 'wx-deko' + (imFluss ? ' wx-fluss' : '');
      deko.setAttribute('aria-hidden', 'true');
      deko.innerHTML =
        '<img class="wx-kugel" src="/assets/weihnachten/kugel.png" alt="" onerror="this.parentNode.removeChild(this)">'
        + '<div class="wx-gruss ' + (aufFoto ? 'wx-hell' : 'wx-dunkel') + '">'
        + '<b>Frohe Weihnachten</b>'
        + '<span>w\u00fcnscht eure Kleana</span>'
        + '</div>';
      if (imFluss && header && header.parentNode === document.body) {
        document.body.insertBefore(deko, header.nextSibling);
      } else {
        document.body.appendChild(deko);
      }
    }

    // Mütze auf dem Logo
    var logo = document.querySelector('.logo');
    if (logo && !logo.querySelector('.wx-muetze')) {
      var muetze = document.createElement('img');
      muetze.className = 'wx-muetze';
      muetze.src = '/assets/weihnachten/muetze.png';
      muetze.alt = '';
      muetze.onerror = function () { if (muetze.parentNode) muetze.parentNode.removeChild(muetze); };
      logo.appendChild(muetze);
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
        feld.appendChild(f);
      }
      for (var a = 0; a < 16; a++) flocke('wx-fern', 2.5 + Math.random() * 2, 20 + Math.random() * 10, 0.4 + Math.random() * 0.25);
      for (var b = 0; b < 11; b++) flocke('wx-mittel', 4.5 + Math.random() * 3, 13 + Math.random() * 6, 0.5 + Math.random() * 0.25);
      for (var c = 0; c < 8; c++) flocke('wx-nah', 7 + Math.random() * 5, 9 + Math.random() * 5, 0.3 + Math.random() * 0.15);
      document.body.appendChild(feld);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', einbauen);
  } else {
    einbauen();
  }
})();
