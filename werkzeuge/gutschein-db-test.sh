#!/usr/bin/env bash
# =============================================================================
# 2Count-Gutscheine: supabase/gutscheine_v1.sql gegen ein ECHTES Postgres prüfen
#
# Startet ein leeres Wegwerf-Postgres (braucht postgresql-16 lokal, z. B. im
# Cloud-Container vorhanden), spielt die Migration zweimal ein und prüft:
#   - alle Zustände (unbekannt, frei, verkauft, eingelöst, Termin voll/vorbei)
#   - voller Termin lässt den Gutschein gültig
#   - zwei gleichzeitige Einlösungen desselben Codes: genau eine gelingt
#   - viele gleichzeitige Einlösungen auf einen Termin: keine Überbuchung
#   - anon/authenticated haben keinerlei Zugriff
#   - Rate-Limit
#   - Zurücksetzen ohne Löschen der Kinderdaten ist unmöglich
#
# Aufruf (als root):  bash werkzeuge/gutschein-db-test.sh
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
SQL="$PWD/supabase/gutscheine_v1.sql"
BIN=/usr/lib/postgresql/16/bin
D=$(mktemp -d /var/lib/postgresql/gtest.XXXX)
chown postgres "$D"
trap 'su postgres -c "$BIN/pg_ctl -D $D/data stop -m fast" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
su postgres -c "$BIN/initdb -D $D/data -A trust >/dev/null && $BIN/pg_ctl -D $D/data -o '-k $D -p 54331 -c listen_addresses=' -l $D/log -w start >/dev/null"

P="psql -h $D -p 54331 -U postgres -v ON_ERROR_STOP=1 -qAt"
FEHLER=0
pruefe() { # pruefe "Beschreibung" "erwartet" "tatsächlich"
  if [ "$2" = "$3" ]; then echo "  ok    $1"; else echo "  FEHLER $1: erwartet '$2', bekommen '$3'"; FEHLER=1; fi
}

# Supabase-Umgebung nachbilden: Rollen und is_admin()
$P -c "create role anon; create role authenticated; create role service_role;"
$P -c "create function public.is_admin() returns boolean language sql as \$\$ select false \$\$;"

echo "Migration zweimal einspielen"
$P -f "$SQL" >/dev/null 2>&1
$P -f "$SQL" >/dev/null 2>&1
pruefe "5 Termine" 5 "$($P -c 'select count(*) from workshop_termine')"
pruefe "20 Codes, alle frei" "20|20" "$($P -c "select count(*), count(*) filter (where status='frei') from gutscheine")"

id() { $P -c "select id from workshop_termine where titel='$1'"; }
K1=$(id 'Stufe 1 Entdecker'); K2=$(id 'Stufe 2 Sammler'); K3=$(id 'Stufe 3 Schnellrechner'); T1=$(id 'Teil 1'); T2=$(id 'Teil 2')
E="'Mia','Muster',9,'Eva Muster','eva@example.org','0176 1234567'"
los() { $P -c "select gutschein_einloesen('$1','$2',$E)"; }

echo "Zustände"
pruefe "unbekannter Code" unbekannt "$(los 2C-AAAA-AAA "$K1")"
pruefe "freier Code ist nicht einlösbar" nicht_aktiviert "$(los 2C-EBFK-JKC "$K1")"
$P -c "update gutscheine set status='verkauft', kaeufer_name='Test', bezahlt_am=current_date where status='frei'"
pruefe "verkaufter Code: ok" ok "$(los 2C-EBFK-JKC "$K1")"
pruefe "zweites Mal: schon eingelöst" schon_eingeloest "$(los 2C-EBFK-JKC "$K1")"
pruefe "unbekannter Termin" termin_unbekannt "$($P -c "select gutschein_einloesen('2C-UME9-CXU',gen_random_uuid(),$E)")"
$P -c "insert into workshop_termine(gruppe,titel,datum) values('kids','Alt',current_date - 1)"
pruefe "vergangener Termin" termin_vorbei "$(los 2C-UME9-CXU "$(id Alt)")"

echo "Voller Termin"
$P -c "update workshop_termine set belegt_manuell=5 where id='$K1'"
pruefe "Termin voll (6 − 5 manuell − 1 Gutschein)" termin_voll "$(los 2C-UME9-CXU "$K1")"
pruefe "Gutschein bleibt gültig und ohne Daten" "verkauft||" "$($P -c "select status||'|'||coalesce(termin_id::text,'')||'|'||coalesce(kind_vorname,'') from gutscheine where code='2C-UME9-CXU'")"
pruefe "anderer Termin klappt" ok "$(los 2C-UME9-CXU "$K2")"

echo "Datenregeln"
if $P -c "update gutscheine set status='verkauft' where code='2C-EBFK-JKC'" >/dev/null 2>&1; then
  pruefe "Zurücksetzen ohne Datenlöschung wird abgelehnt" abgelehnt erlaubt
else pruefe "Zurücksetzen ohne Datenlöschung wird abgelehnt" x x; fi
$P -c "update gutscheine set status='verkauft', eingeloest_am=null, termin_id=null, kind_vorname=null, kind_nachname=null, kind_alter=null, eltern_name=null, eltern_email=null, eltern_telefon=null where code='2C-EBFK-JKC'"
pruefe "richtiges Zurücksetzen gibt den Platz frei" ok "$(los 2C-EBFK-JKC "$K2")"

echo "Gleichzeitigkeit"
A=$(mktemp); B=$(mktemp)
$P -c "begin; select gutschein_einloesen('2C-PQ34-YE4','$T1',$E); select pg_sleep(1.5); commit;" > "$A" &
$P -c "select pg_sleep(0.4); select gutschein_einloesen('2C-PQ34-YE4','$T2',$E)" > "$B" &
wait
pruefe "A (hält die Sperre) gewinnt" ok "$(grep -v '^$' "$A" | head -1)"
pruefe "B wartet und bekommt schon_eingeloest" schon_eingeloest "$(grep -v '^$' "$B" | tail -1)"
rm -f "$A" "$B"

R=$(for i in $(seq 30); do ( los 2C-PKFU-JUQ "$K3" ) & done; wait)
pruefe "30 gleichzeitige Einlösungen eines Codes: genau 1 ok" 1 "$(echo "$R" | grep -c '^ok$')"

VORHER=$($P -c "select count(*) from gutscheine where termin_id='$T2' and status='eingeloest'")
CODES=$($P -c "select code from gutscheine where status='verkauft' order by code limit 15")
R=$(for c in $CODES; do ( los "$c" "$T2" ) & done; wait)
pruefe "15 Codes gleichzeitig auf 6 Plätze: genau $((6 - VORHER)) ok" "$((6 - VORHER))" "$(echo "$R" | grep -c '^ok$')"
pruefe "Termin genau voll, nicht überbucht" 6 "$($P -c "select count(*) from gutscheine where termin_id='$T2' and status='eingeloest'")"

echo "Rechte"
for r in anon authenticated; do
  for q in "select count(*) from gutscheine" "select count(*) from workshop_termine" "select count(*) from gutschein_versuche" \
           "select gutschein_einloesen('2C-TEXN-BN6','$K3',$E)" "select gutschein_versuch_erlaubt('x','y',1,60)"; do
    if $P -c "set role $r; $q" >/dev/null 2>&1; then pruefe "$r: $q" verweigert erlaubt; else pruefe "$r verweigert: ${q:0:45}" x x; fi
  done
done

echo "Rate-Limit"
R=$(for i in 1 2 3 4 5; do $P -c "select gutschein_versuch_erlaubt('ip1','pruefen',3,60)"; done | tr -d '\n')
pruefe "3 erlaubt, dann gesperrt" tttff "$R"
pruefe "andere IP unabhängig" t "$($P -c "select gutschein_versuch_erlaubt('ip2','pruefen',3,60)")"

echo
if [ $FEHLER = 0 ]; then echo "Alles in Ordnung."; else echo "Es gab Fehler."; exit 1; fi
