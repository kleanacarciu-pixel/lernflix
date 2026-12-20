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

  var css = ''
    // Kugel samt Gruß, rechts oben an der Seite
    + '.wx-deko{position:absolute;top:0;right:34px;width:210px;z-index:50;'
    + 'pointer-events:none;text-align:center}'
    + '.wx-kugel{display:block;width:170px;margin:0 auto;'
    + 'filter:drop-shadow(0 16px 22px rgba(20,20,20,.25));transform-origin:50% 0}'
    + (ruhig ? '' : '.wx-kugel{animation:wx-pendeln 3.6s ease-in-out infinite}'
      + '@keyframes wx-pendeln{0%,100%{transform:rotate(5deg)}50%{transform:rotate(-5deg)}}')
    + '.wx-gruss{display:inline-block;box-sizing:border-box;max-width:100%;'
    + 'margin-top:12px;padding:13px 18px 14px;'
    + 'font-family:"Playfair Display",Georgia,serif;line-height:1.3;color:#8f2b37;'
    + 'background:rgba(255,253,248,.92);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);'
    + 'border:1px solid rgba(159,47,60,.16);border-radius:14px;'
    + 'box-shadow:0 10px 30px rgba(15,17,20,.14)}'
    + '.wx-gruss i{display:block;font-size:12px;font-style:normal;'
    + 'letter-spacing:.16em;text-transform:uppercase;opacity:.8}'
    + '.wx-gruss b{display:block;font-size:19px;font-weight:700;margin-top:4px}'
    + '.wx-gruss span{display:block;font-size:15px;font-style:italic;margin-top:2px}'
    + '.wx-band{margin:18px auto 4px;text-align:center}'
    + '@media (max-width:760px){'
    + '.wx-deko{right:8px;width:120px}'
    + '.wx-kugel{width:94px}'
    + '.wx-gruss i{font-size:10px}.wx-gruss b{font-size:15px}.wx-gruss span{font-size:12px}}'
    // Auf schmalen Unterseiten (weißes Menü) läuft der Schmuck im Textfluss
    // mit, damit die Kugel keine Überschrift verdeckt.
    + '.wx-deko.wx-fluss{position:static;width:124px;margin:0 14px 2px auto}'
    + '.wx-fluss .wx-kugel{width:92px}'
    // Kleine Kugeln an den Abschnitten weiter unten
    + '.wx-mini{position:absolute;top:0;width:62px;z-index:3;pointer-events:none;'
    + 'transform-origin:50% 0;filter:drop-shadow(0 8px 12px rgba(20,20,20,.18))}'
    + (ruhig ? '' : '.wx-mini{animation:wx-pendeln 5.2s ease-in-out infinite}')
    + '@media (max-width:760px){.wx-mini{width:44px}}'
    // Mütze auf dem Logo
    + '.logo{position:relative}'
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
      var hero = document.querySelector('.hero');
      // Auf dem Handy auf der Startseite: Gruß als eigener Block unter dem
      // Foto, sonst wäre weiße Schrift auf der weißen Karte unlesbar.
      var grussExtern = schmal && aufFoto && hero && hero.parentNode;
      var grussHtml =
        '<i>Lerne mit Anna</i>'
        + '<b>w\u00fcnscht euch frohe Weihnachten</b>'
        + '<span>und ein gutes neues Jahr</span>';
      var deko = document.createElement('div');
      deko.className = 'wx-deko' + (imFluss ? ' wx-fluss' : '');
      deko.setAttribute('aria-hidden', 'true');
      deko.innerHTML =
        '<img class="wx-kugel" src="/assets/weihnachten/kugel.png" alt="" onerror="this.parentNode.removeChild(this)">'
        + (grussExtern ? '' : '<div class="wx-gruss ' + (aufFoto ? 'wx-hell' : 'wx-dunkel') + '">' + grussHtml + '</div>');
      if (imFluss && header && header.parentNode === document.body) {
        document.body.insertBefore(deko, header.nextSibling);
      } else {
        document.body.appendChild(deko);
      }
      if (grussExtern) {
        var band = document.createElement('div');
        band.className = 'wx-gruss wx-dunkel wx-band';
        band.setAttribute('aria-hidden', 'true');
        band.innerHTML = grussHtml;
        hero.parentNode.insertBefore(band, hero.nextSibling);
      }
    }

    // Festtags-Logo: die Mütze ist direkt in die Logo-Bilder montiert.
    // Auf der Startseite wechselt das Logo mit der Menüfarbe (durchsichtig =
    // weiße Fassung, weiß/"solid" = dunkle Fassung); Unterseiten sind dunkel.
    var logoBild = document.querySelector('.logo img');
    if (logoBild && logoBild.src.indexOf('/assets/weihnachten/') === -1) {
      var logoAlt = { src: logoBild.src, filter: logoBild.style.filter };
      logoBild.onerror = function () {
        logoBild.onerror = null;
        logoBild.src = logoAlt.src;
        logoBild.style.filter = logoAlt.filter;
      };
      if (aufFoto) {
        var logoSetzen = function () {
          if (header.classList.contains('solid')) {
            logoBild.src = '/assets/weihnachten/logo-dunkel.png';
            logoBild.style.filter = 'none';
          } else {
            logoBild.src = '/assets/weihnachten/logo-hell.png';
            logoBild.style.filter = 'drop-shadow(0 1px 3px rgba(0,0,0,.5))';
          }
        };
        logoSetzen();
        if (window.MutationObserver) {
          new MutationObserver(logoSetzen).observe(header, { attributes: true, attributeFilter: ['class'] });
        }
      } else {
        logoBild.src = '/assets/weihnachten/logo-dunkel.png';
      }
    }

    // Kleine Kugeln an den weiteren Abschnitten, abwechselnd links und rechts,
    // damit jede Seite bis unten weihnachtlich wirkt
    if (!document.querySelector('.wx-mini')) {
      var abschnitte = document.querySelectorAll('section');
      var eng = window.matchMedia('(max-width:760px)').matches;
      var platz = 0;
      for (var s = 1; s < abschnitte.length; s++) {
        var teil = abschnitte[s];
        if (teil.offsetHeight < 260) continue;
        if (getComputedStyle(teil).position === 'static') teil.style.position = 'relative';
        var mini = document.createElement('img');
        mini.className = 'wx-mini';
        mini.src = '/assets/weihnachten/kugel.png';
        mini.alt = '';
        mini.setAttribute('aria-hidden', 'true');
        mini.onerror = (function (el) { return function () { if (el.parentNode) el.parentNode.removeChild(el); }; })(mini);
        if (platz % 2 === 0) { mini.style.left = '6%'; } else { mini.style.right = '6%'; }
        mini.style.width = ((eng ? 28 : 54) + (platz % 3) * (eng ? 3 : 9)) + 'px';
        if (eng) {
          // Auf dem Handy etwas Luft schaffen, damit die Kugel keine
          // Überschrift berührt
          var polster = parseFloat(getComputedStyle(teil).paddingTop) || 0;
          if (polster < 92) teil.style.paddingTop = (polster + 48) + 'px';
        }
        mini.style.animationDelay = (-platz * 1.3) + 's';
        teil.appendChild(mini);
        platz++;
      }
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
      for (var a = 0; a < 26; a++) flocke('wx-fern', 2.5 + Math.random() * 2.5, 18 + Math.random() * 10, 0.5 + Math.random() * 0.3);
      for (var b = 0; b < 18; b++) flocke('wx-mittel', 4.5 + Math.random() * 3.5, 12 + Math.random() * 6, 0.6 + Math.random() * 0.3);
      for (var c = 0; c < 12; c++) flocke('wx-nah', 7 + Math.random() * 5, 8 + Math.random() * 5, 0.38 + Math.random() * 0.18);
      document.body.appendChild(feld);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', einbauen);
  } else {
    einbauen();
  }
})();
