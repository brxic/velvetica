# Velvetia – Kartenbasierter Planer und Bearbeitung

**18. Dezember 2026 · Konzept zur gemeinsamen Designabnahme**

Velvetia soll mich von der ersten Touridee zu einer Strecke bringen, die ich verstehe, anpassen und mit gutem Gefühl fahren kann. Die App soll besonders auf kleinen Displays schnell und präzise zu bedienen sein. Gute Informationen und die Möglichkeit, selbst über die Strecke zu entscheiden, sind der Kern des Produkts. Die mobile Oberfläche, der Desktop und der spätere native Ausbau folgen denselben fachlichen Regeln.

Dieses Konzept konkretisiert die Produktvision und den Mobile-first-Plan. Der separate interaktive Entwurf auf Port 3010 verwendet die lokale Routenberechnung, die Ortssuche, Schweizer Kartendaten und die vorhandene Steigungs- und Versorgungslogik. Die erste Umsetzung für den praktischen Test läuft auf Port 3000. Ihr Umfang und die noch ausstehenden Designentscheidungen sind in [FIGMA_DESIGNABNAHME.md](FIGMA_DESIGNABNAHME.md) dokumentiert.

## 1. Erkenntnisse aus anderen Routenplanern

Untersucht wurden öffentliche Desktop-Oberflächen im Browser und die offiziellen Anleitungen der Hersteller für mobile Workflows. Native Android-/iOS-Apps und kostenpflichtige Konten wurden nicht auf physischer Hardware bedient. Die Screenshots liegen lokal in `.data/ux-research/`.

| Produkt | Beobachtung | Konsequenz für Velvetia |
|---|---|---|
| Komoot | Im Web stehen Start, Ziel, Sportart und Orte gemeinsam neben der Karte. Die App lässt Orte suchen, auf der Karte wählen, als Wegpunkte einfügen und in der Liste umsortieren. Routeninformationen und Höhenprofil gehören zum gleichen Planungsfluss. | Eine geordnete Wegpunktliste, durchgängige Suche und ein gemeinsam aktualisierter Karten-/Analysebereich. |
| Ride with GPS | Im Web besitzt der Router eine Werkzeugleiste, Wegpunktliste und einen grossen, kartengekoppelten Analysebereich. Die mobile Anleitung unterscheidet Zwischenziele und Kontrollpunkte und zeigt bewusstes Verschieben, Undo und Redo. | Zwischenstopp und Formpunkt haben unterscheidbare Bedeutung, dieselbe Änderungsvorschau und dieselbe Verlaufshistorie. Präzision auch auf Touchgeräten. |
| Bikemap | Die Hilfe dokumentiert Suche und Wahl direkt auf der Karte sowie einen eigenen Rundtour-Einstieg mit Distanz. | Rundtour und A–B am Anfang wählen. Nur die jeweils relevanten Felder erscheinen. |
| Cyclers | Die Dokumentation zeigt Vorschläge früh nach Eingabe der Eckdaten und erlaubt die Anpassung an Wünsche. | Schneller Übergang zum Routenergebnis; später echte, vergleichbare Alternativen, sobald die Routinglogik sie verlässlich liefert. |
| Strava | Mobile Hilfe beschreibt Hinzufügen, Verschieben und Rückgängigmachen von Streckenpunkten sowie freies Zeichnen mit Strassenzuordnung. | Direkte Kartenbearbeitung mit Rückgängig-Funktion; Zeichnen kann später zusätzlich untersucht werden. |
| SchweizMobil | Die öffentlich zugängliche Karte ist grossflächig und visuell zurückhaltend. Die Hilfe zeigt das an die Karte gekoppelte Höhenprofil mit Restdistanz und Höhenmetern. | Schweizer Geografie ist die Bühne. Die Karte, das Höhenprofil und positionsbezogene Informationen bleiben gleichzeitig nutzbar. |

Quellen je Produkt:

- Komoot [Web-Planung](https://support.komoot.com/hc/en-us/articles/10194270667034-Plan-routes-on-the-website), [mobile Planung](https://support.komoot.com/hc/en-us/articles/10206792140826-Plan-routes-in-the-app).
- Ride with GPS [Mobile Route Planner](https://support.ridewithgps.com/hc/en-us/articles/4415456909339-Mobile-Route-Planner), [Route Planning 101](https://support.ridewithgps.com/hc/en-us/articles/4415462488475-Route-Planning-101).
- Bikemap [Planning routes](https://help.bikemap.net/hc/en-us/articles/360017455379-Planning-routes), [Loop Planner](https://help.bikemap.net/hc/en-us/articles/14336111632796-Loop-Planner).
- Cyclers [A–B](https://support.cyclers.app/en/articles/14717652-how-to-plan-an-a-to-b-route), [Rundtour](https://support.cyclers.app/en/articles/14717590-how-to-plan-a-circular-route), [Bearbeitung](https://support.cyclers.app/en/articles/14718475-how-to-edit-your-route).
- Strava [Mobile Routenerstellung](https://support.strava.com/en-us/articles/15401660-how-do-i-create-a-route-on-the-strava-mobile-app), [Routenvorschläge](https://support.strava.com/en-us/articles/15401756-how-do-community-routes-on-strava-work).
- SchweizMobil [Karte](https://map.schweizmobil.ch/), [Touren zeichnen](https://schweizmobil.ch/de/touren-zeichnen-in-der-app), [Höhenprofil](https://schweizmobil.ch/de/hohenprofil-app).

## 2. Was heute funktioniert und wo die Bedienung bremst

Am 18. Dezember lief die App lokal mit Valhalla, PostGIS und Redis. Der Health-Endpunkt bestätigte alle drei Dienste; der Router meldete profilabhängige Berechnung. Die lokale Gastbibliothek funktioniert unabhängig von Supabase. Cloud-Sync und echte GPS-Hardware waren ausserhalb dieser Sitzung.

Playwright führte die reale Route Bern–Thun auf Chromium und WebKit mit 393 × 852 CSS-Pixeln aus. Der Router lieferte eine rund 35 km lange Strecke, etwa 1 h 27 min und eine Warnung zu einem Schiebe-/Treppenabschnitt. Die Fahrtzeit und Höhenwerte stammen aus der jeweiligen Berechnung. Ortssuche, Stoppvorschau, Übernahme, Undo, POI-Abfrage, Speicherung und erneutes Öffnen der Route waren erfolgreich. Es gab in beiden Abläufen keine JavaScript-Fehler. Die lokale Speicherung wurde erst nach der Bestätigung geöffnet; bei einem früheren schnellen Wechsel erschien während der Speicherung eine Entwurfsbestätigung. Der Übergang verdient eine gezielte Prüfung.

| Gemessener Zustand | Panelhöhe | Anteil der Bildschirmhöhe | Effekt |
|---|---:|---:|---|
| Planung | 613 px | 72 % | Fahrradkarten und weitere Wünsche liegen teilweise hinter dem Scrollbereich. |
| Routenergebnis | 412 px | 48 % | Mehrere Aktionen konkurrieren oberhalb und unterhalb der Kennzahlen. |
| Vollständige Details | 820 px | 96 % | Die kartengekoppelte Profilposition ist kaum gleichzeitig sichtbar. |
| Bearbeiten | 511 px | 60 % | Zusätzliche Werkzeugleiste und Kopfzeile nehmen Kartenfläche ein. |
| Wegpunkte | 613 px | 72 % | Eigener Dialog mit ähnlichen Bedienelementen wie das Planungsfenster. |
| Versorgung | 596 px | 70 % | Wieder eigener Arbeitsbereich mit eigenem Rückweg. |
| Stoppvorschau | 286 px | 34 % | Die Vorschau hat bereits ein gutes Grundprinzip: Karte, Änderung und ausdrückliche Bestätigung. |

Diese Werte messen den jeweiligen Panelrahmen, ohne zusätzlich überlagernde Logos oder Kartencontrols. Die App verfügt bereits über viele gute Einzelkomponenten. Der grosse Hebel liegt im gemeinsamen Zustandsmodell und in der Platzierung der Funktionen. Die Informationen sollen kontextbezogen sichtbar werden, und die Karte soll für räumliche Entscheidungen bedienbar bleiben.

## 3. Informationsarchitektur

Drei dauerhafte Haupteinstiege auf Mobile: **Planen**, **Meine Routen**, **Konto**. Der aktive Routenkontext bleibt beim Wechsel erhalten. Innerhalb der Planung gibt es vier Bereiche, sobald eine Route existiert:

| Bereich | Fragestellung | Inhalt |
|---|---|---|
| Übersicht | Passt die Tour zu mir? | Name, Status, Distanz, Anstieg, Fahrzeit, Höhenprofil, Warnhinweis, Zwischenstopp und Route ändern. |
| Wegpunkte | Wo fahre ich entlang? | A, nummerierte Zwischenstopps, Formpunkte, B bzw. gemeinsamer Start/Ziel, Reihenfolge und Bearbeitungsaktionen. |
| Versorgung | Wo kann ich auftanken? | Wasser, Cafés/Restaurants, Lebensmittel entlang dieser Route, Karte und Trefferliste. |
| Details | Was muss ich über die Route wissen? | Höhenprofil mit Position und Steigung, Anstieg/Abstieg, Anstiege, Untergrund, geschätzter Radweganteil, Warnungen, Fahrzeitberechnung, Datenherkunft. |

Die Kennzahlen und der Routenname sind im selben Arbeitsbereich erreichbar. Änderungen der Geometrie führen immer zu einer zusammenhängenden Aktualisierung von Karte, Liste, Kennzahlen und Analyse. Speichern ist eine dauerhafte, verständlich beschriftete Touraktion. Der Fahrmodus hat einen eigenen klaren Einstieg für eine bereits vollständig berechnete oder importierte Route. GPX, Teilen, Versionen, Favorit, Name/Beschreibung und neue Route stehen im kontextbezogenen Menü bzw. in der Bibliothek.

### Gemeinsame Panelzustände

- **Kompakt:** Titel, Status und wesentliche Kennzahlen sowie sichtbarer Griff. Fast die ganze Karte ist nutzbar. Der Griff ist ein bedienbarer Schalter mit Zustand, auch ohne Wischgeste.
- **Standard:** Karte und Arbeitsbereich teilen sich die Höhe. Ziel sind mindestens rund 30–35 % zusammenhängende Kartenfläche für Ergebnis und räumliche Bearbeitung auf 393 × 852. Messung erfolgt mit Safe Areas und Navbar. Inhalte scrollen in genau einem Körper; Tabs und relevante Aktionen bleiben erreichbar. Falls die Fläche zu klein ist, wird gezielt in den nächsten Zustand gewechselt.
- **Erweitert:** lange Details oder Suche erhalten mehr Platz und sind begrenzt scrollbar; mit einer Bewegung/Schaltfläche wird die Karte wieder grösser. Höhenprofil und Karte können auch im Standardzustand gleichzeitig verwendet werden.
- **Kartenwahl:** eine kompakte, eindeutige Zeile sagt, welcher Punkt gewählt wird. Ein sichtbares «Zurück» führt zum vorherigen Kontext inklusive Text/Scrollposition. Das Auswahlresultat wird vor der Änderung angezeigt.
- **Vorschau:** alter Verlauf und neuer Verlauf, Änderung der Kennzahlen, Warnungen, ‹Verwerfen› und ‹Übernehmen›. Ein Rückweg genügt. Während einer ausstehenden Berechnung bleibt die bisherige vollständige Route gespeichert und sichtbar.

Der Griff übernimmt Minimieren und Wiederöffnen. Ein beschrifteter Zurück-Pfeil gehört zu einem untergeordneten Arbeitsschritt. Die System-Zurück-Taste beendet den obersten Schritt. Das bisherige X auf dem Hauptpanel entfällt im vorgeschlagenen Aufbau. Die Karte wird anhand der tatsächlich verfügbaren Fläche gerahmt. Zoom, Zentrieren, Kartenlegende und Quellenangaben bleiben sichtbar, auch bei Tastatur und im Querformat.

**Desktop:** identisches Aufgabenmodell mit links angeordnetem Planer bzw. Routeneditor und grosser Karte rechts. Im Analysebereich können das Profil und die Details aufgezogen werden, ohne die Karte ganz zu verdecken. Maus, Ziehen, Tastatur und Touch teilen sich fachliche Aktionen. Eine ausgewählte Position bleibt beim Wechsel der Layoutgrösse ausgewählt.

## 4. Die Arbeitsabläufe

### A. Tour erstellen

1. Der Einstieg zeigt sofort Rundtour oder Von A nach B. Bei der Rundtour sind Start und gewünschte Distanz Pflicht. Bei A–B sind Start und Ziel Pflicht.
2. Für Start und Ziel dieselbe Ortswahl: Suche mit Orts-/Adressresultaten, Karte, aktueller Standort (mit Freigabe) und Zuhause (falls gesetzt). Der ausgewählte Ort ist von unverbindlichem Suchtext unterscheidbar.
3. Vier visuelle Fahrradprofil-Karten bleiben erhalten. Rennrad, Gravel, Freizeit/Touring und Alltag/City haben jeweils Icon, Klartext und sichtbaren Auswahlzustand. Profile werden bei erfolgreichem Profilrouting tatsächlich unterschiedlich berechnet. Bei einem Router mit gemeinsamen Fahrradprofil wird die Grenze gut sichtbar erklärt.
4. Routenwünsche werden bei Bedarf geöffnet: Untergrund, Steigungen, Strassenwahl. Aktive Wünsche sind nach dem Einklappen kurz sichtbar. Distanz ist per Slider und direkter Zahleneingabe in sinnvollen 5-km-Schritten (5–250 km wie heute) veränderbar. Optional die Versorgungskategorien schon vor der Planung wählen.
5. ‹Route berechnen› ist die eindeutige Hauptaktion. Bei unvollständigen Angaben erklärt der Buttonbereich, was fehlt. Während der Berechnung bleibt ein Abbruch verfügbar. Fehler führen zum betroffenen Feld und bieten einen erneuten Versuch. GPX-Import ist als Nebenaktion direkt erreichbar.
6. Das Ergebnis wechselt auf Übersicht. Karte zeigt die ganze Route im tatsächlich freien Bereich, Kennzahlen samt Warnhinweis erscheinen unmittelbar. Die Strecke ist ein Entwurf. Ein neuer Vorschlag mit mehreren Alternativen ist eine spätere Routing-Erweiterung.

### B. Wegpunkte und Zwischenstopps

Es gibt einen Editor mit zwei gleichwertigen Eingabewegen. Sowohl die sichtbare Routenzeile ‹Zwischenstopp› als auch ein Tipp auf die Karte führen zum selben Vorgang. Der Tab Wegpunkte listet die Reihenfolge vollständig auf und bietet ‹Ort suchen› oder ‹Auf Karte wählen›.

1. Ort aus der Suche oder auf der Karte wählen. Zur Kontrolle zeigt die Karte den Punkt und die Position entlang der Tour.
2. Bei einer neuen Zwischenstation wird ‹Zwischen A und B› bzw. ‹nach [Punkt]› vorgeschlagen. Bei Rundtour, Kreuzungen oder dicht nebeneinanderliegenden Hin-/Rückwegen kann die Position mehrdeutig sein. Der Nutzer kann auf einen Abschnitt in der Liste oder auf der Karte wechseln. Ein Rundtour-Stopp nahe dem gemeinsamen Start/Ziel muss früh oder spät explizit eingeordnet werden können.
3. Punktart: **Zwischenstopp** (Ort, den ich besuchen will) oder **Formpunkt** (die Route soll hier entlangführen). Visuelle Unterscheidung auf Karte und Liste. Automatisch generierte Routenanker dürfen die normale Liste nicht überladen; sie sind in der erweiterten Bearbeitung einsehbar und bei Neuberechnung geschützt bzw. als betroffen markiert.
4. Die Berechnung zeigt Vergleich mit der bisherigen Strecke. Distanz, Anstieg, Fahrzeit und Warnungen stehen als Vorher/Nachher oder Differenz. Geänderte Abschnitte sind deutlich markiert, alte Strecke kontrastiert gestrichelt. Die Kartenlegende erklärt beide Linien.
5. ‹Übernehmen› erzeugt genau eine Änderung im gemeinsamen Undo-Verlauf. ‹Verwerfen› stellt den letzten vollständigen Zustand wieder her. Keine Metadaten, gespeicherten Versionen oder Route gehen verloren.
6. Jeder Wegpunkt lässt sich auswählen, über die Suche ersetzen, per Karte verschieben, per Griff umsortieren und entfernen, soweit seine Rolle dies erlaubt. Tastatur und alternativ ‹früher/später› ermöglichen Umsortieren ohne Drag. Start/Ziel behalten ihre besondere Rolle. Start/Ziel tauschen nur für A–B mit eigener Aktion.
7. Direkte Kartenbearbeitung bleibt möglich. Im aktivierten Modus ‹Verlauf ändern› kann eine Linie gezogen oder ein Formpunkt gesetzt werden. Ein Eingriff bietet dieselbe Änderungsvorschau. Beenden führt in die Übersicht zurück. Die App erklärt die Geste einmal beim Einstieg und zeigt danach nur einen kurzen kontextbezogenen Hinweis.

**Vertrag mit der Routinglogik:** Für lokale Änderungen soll der Bereich zwischen klar festgelegten Ankern neu berechnet werden. Alle Koordinaten ausserhalb des Fensters werden exakt beibehalten, inklusive importierter GPX-Geometrie. Die bestehende Versorgungssplice-Logik erfüllt diesen Vertrag für Versorgung. Für freie Zwischenstopps und Formpunkte muss die allgemeinere Abschnittsbearbeitung fachlich entwickelt und geprüft werden. Bei einer Änderung von Start, Ziel, Reihenfolge oder Fahrradprofil kann eine umfassende Neuberechnung erforderlich sein. Die Vorschau benennt den Umfang und verlangt Zustimmung. Routerfehler ändern den alten Verlauf nicht. Das Limit von 20 Wegpunkten und 20 Undo-Schritten wird in der Oberfläche erklärt, sobald es relevant wird.

### C. Versorgung unterwegs planen

Der Tab Versorgung zeigt die bereits vorhandenen Kategorien mit individuellen Schaltern und Trefferzahl. Trefferkarte und Liste synchronisieren sich. Jede Zeile zeigt Name, Kategorie, Kilometer auf der Strecke und Abstand zum Verlauf. Der seitliche Abstand ist keine Fahrstrecke für den Umweg.

- Ein Ort kann aus der Liste oder über das Symbol auf der Karte geöffnet werden. Ort, Datenstand, Zugang, Trinkwasserstatus (sofern erfasst) und Öffnungszeiten (sofern erfasst) erscheinen transparent. Unbekannt bleibt unbekannt. Die Liste weist auf eine allfällige gekürzte Treffermenge bzw. den 500-m-Korridor hin.
- ‹Umweg berechnen› nutzt die heutige `prepareSupplyStop`/`spliceSupplyStop`-Logik. Die wiederverwendbare Vorschau zeigt den lokalen Umweg und die Metrikänderung. Sie führt nach Übernehmen oder Verwerfen zum Versorgungstab zurück. Der restliche Streckenverlauf bleibt erhalten.
- Die Versorgung ist optional und unabhängig von der Routenberechnung. Ein fehlender Index oder abgebrochene POI-Abfrage blockiert weder Bearbeitung noch Speichern/GPX. Eine aktive Vorauswahl erscheint nach Berechnung sofort auf der Route.

### D. Route verstehen

Die Kennzahlen sind stabil angeordnet: Distanz, Anstieg, Fahrzeit. Die Zeit ist eine Schätzung. Die bereits vorhandene persönliche Durchschnittsgeschwindigkeit kann in Details bzw. Planungsstandards erläutert und geändert werden. Eine kleine Untergrund-Zusammenfassung in der Übersicht kann helfen, wenn der Platz reicht; vollständige Daten bleiben unter Details.

Profil und Karte verwenden dieselbe Streckendistanz, interpolierte Position und Steigungsanalyse aus `route-analysis.ts`. Beim Antippen, entlang des Profils Wischen und mit Tastatur wird die km-Position samt Höhe und Steigung angezeigt. In der Details-Ansicht existieren die Anstiegsliste mit Länge/Höhenmetern/mittlerer und maximaler Steigung, die Legende und der Abstieg. Eine Auswahl zentriert auf den Abschnitt. Die Werte gelten entsprechend der vorhandenen Datenqualität. Bei fehlendem Profil gibt es einen ausdrücklichen Hinweis. Farben der Steigung werden durch Zahlen und Legendeneinträge ergänzt. Aktive Route muss auch auf hellen/gelben Kartenteilen durch eine kontrastierende Kontur erkennbar bleiben. Warnungen lassen sich aus der Übersicht direkt ansteuern. Nur wenn der Router die betreffenden Segmente liefert, lassen sich Warnungen exakt auf der Karte markieren. Aktuelle aggregierte Warnungen dürfen nicht auf erfundene Positionen gelegt werden.

Datenherkunft enthält Quelle, Router, Graphversion, Datenstand, Analysezeit und Konfidenz. Bei GPX bleibt Herkunft des importierten Tracks erkennbar; bei lokaler Neuberechnung wird diese transparent ergänzt. Befestigt bedeutet befestigte Oberfläche laut Datenanalyse, geschätzter Radweganteil ist als Schätzung beschriftet. Bei unbekanntem Untergrund steht ‹Nicht analysiert› statt 0 %.

### E. Speichern, Wiederfinden, Teilen

- Speichern bleibt direkt möglich. Der Nutzer kann den automatisch vergebenen Namen mit einem Tipp ändern und optional beschreiben. Status sind ‹Entwurf›, ‹Wird gespeichert›, ‹Gespeichert› und ‹Speichern fehlgeschlagen – erneut versuchen›. Der Status bezieht sich auf dieselbe Route und Revision, auch wenn währenddessen weitergearbeitet wird.
- Anonymes lokales Speichern erklärt, dass die Route an den lokalen Speicherbereich gebunden ist. Wenn ein verifiziertes Konto genutzt wird, steht ‹Synchronisiert› erst nach Bestätigung. Ein Login-Angebot erklärt den Nutzen, ohne Gastplanung zu blockieren. Beim Kontowechsel werden keine Gast- oder Kontodaten stillschweigend zusammengeführt.
- Bibliothek ist eine eigene Ansicht mit Suche, Filtern, Favoriten, Vorschau, Sortierung und gespeicherten Linien auf der Karte. Eine Route öffnen führt zurück in die Kartenarbeitsfläche. Existiert ein anderer ungespeicherter Entwurf, werden Speichern, Verwerfen und Abbrechen angeboten. Eine laufende erfolgreiche Speicherung der gleichen Revision wird beim Wechsel abgewartet bzw. eindeutig als ausstehend angezeigt.
- Duplizieren/Speichern als Kopie erzeugt eine getrennte Route. Löschen wird bestätigt. ‹Versionen› zeigt Zeit und Version, Wiederherstellen erzeugt den entsprechend gesicherten neuen Zustand gemäss heutigem Vertrag. Bei einem Konflikt zwischen Geräten bleiben lokale und Serverfassung sichtbar bzw. als Kopie sicherbar. Teilen öffnet den bestehenden Link-Dialog mit Erstellen/Kopieren/Widerrufen und zugänglicher öffentlicher Routenansicht. GPX-Export steht im Routenmenü und der Bibliothek zur Verfügung.
- Lokale Wiederherstellung nach Reload/Offline, Identitätstrennung, Ablaufregeln, Konflikt- und PWA-Updateschutz bleiben erhalten. Auch Fehler-/Busy-Zustände werden entworfen.

### F. Fahrt beginnen

‹Route folgen› öffnet die Vorbereitung, erklärt Standort und die aktuelle Funktionsgrenze. Start, Pause/Fortsetzen, Zentrieren und Beenden sind grosse, leicht erreichbare Controls. Die Karte hat Vorrang, Restdistanz/Restanstieg/geschätzte Restzeit sind sichtbar, die Position zeigt Genauigkeit und Verlassen der Route. Optionaler Wachhaltemodus meldet seinen tatsächlichen Zustand. Der aktive Entwurf bleibt erhalten. In diesem Schritt gelten weiterhin die Grenzen aus [RIDE_MODE.md](RIDE_MODE.md); turn-by-turn, Hintergrundnavigation und Offline-Karten benötigen eine eigene spätere Plattformentscheidung.

## 5. Vollständige Funktionszuordnung für die Migration

Die PRs sollen jeweils an den bestehenden Funktionen und Tests ansetzen. Diese Tabelle ist die funktionale Abnahmeliste, ergänzt um die fachlichen Verträge in den verlinkten Dokumenten. Neue Konzepte sind als solche benannt.

| Bestehende Funktion | Zielort / Abnahme |
|---|---|
| Gastplanung, Rundtour, One-Way | Planen, sofort erreichbar; alle bisherigen Pflichtfelder, Distanzbereich und Routinggrenzen. |
| Vier Fahrradprofile | Sichtbare visuelle Karten; Auswahl, Defaults und Routerhinweis erhalten. |
| Route an Ort, Koordinate, Zuhause/Standort beginnen bzw. Ziel wählen | Einheitlicher Such-/Kartenfluss und gespeicherter Home-Punkt. |
| Routenwünsche und persönliche Geschwindigkeit | Aufklappbar in Planung/Details und Konto; bestehende Defaults wiederherstellen. |
| Karten bedienen, Route anzeigen, gespeicherte Linien, Zoom und Kompass | Freie Kartenfläche; Kartencontrols passen sich an, gespeicherte Linien bleiben wählbar. |
| Zwischenstopp per Suche oder Karte | Übersicht / Wegpunkte / Kartenaktion, gemeinsame Vorschau; Reihenfolge korrigierbar. |
| Wegpunkt ersetzen, ziehen, hinzufügen, entfernen, umsortieren | Wegpunktliste und direkter Karteneditor; Start/Ende/Stopps/Formpunkte unterscheiden. |
| Automatisch erzeugte Anker, Formpunkt auf Liniensegment | Geschützte Routenanker, erweiterte Bearbeitung, vollständige fachliche Weitergabe. |
| Undo/Redo (max. 20) inklusive Stopp | Gemeinsamer Verlauf in Wegpunkten bzw. Karteneditor; auch nach Versorgungsübernahme. |
| Berechnungsfehler, Timeout, Abbruch, alte Antwort | Sichtbare Wiederholung, sichere letzte vollständige Route, kein stilles Überschreiben. |
| Distanz, Auf-/Abstieg, Fahrzeit | Übersicht und Details, unbekannte Werte und Schätzungen eindeutig. |
| Steigungsfarben, Legende, Profil, Profilmarker, Anstiegsliste | Karten-/Details-Kopplung bleibt erhalten; Keyboard-Scrubbing, km und Prozent anzeigen. |
| Befestigter Anteil, geschätzter Radweganteil | Details, auch fehlende Analyse. |
| Warnungen, Datenstand, Graph, Router, Konfidenz | Direktlink aus Übersicht; Herkunft vollständig in Details. |
| Versorgung vorauswählen, 3 Kategorien, Karte, Trefferliste | Planung und Versorgungstab. Erreichbarkeit, Öffnungszeiten, Datenstand, Korridor, Begrenzung. |
| Berechneter lokaler Umweg, Vorschau, Stoppliste, Undo | Gleicher Vorschauablauf, unveränderte Geometrie ausserhalb der Änderung, GPX-Erhalt. |
| GPX importieren / exportieren | Planung und Bibliothek/Routenmenü. Vollständige Geometrie, Metadaten, Fehler und Quelldaten. |
| Route benennen, beschreiben und speichern | Routenkopf/Name & Beschreibung, Hauptaktion, bestätigter Speicherzustand. |
| Bibliothek suchen, filtern, Favoriten, löschen, duplizieren | Meine Routen, Kartenbezug und Kontextmenü. |
| Synchronisation, Konflikte, Versionen, wiederherstellen | Konto und Routenmenü, bestehende Versionen und Sicherheitsverträge. |
| Freigabelink erstellen, kopieren, widerrufen, geteilte Route ansehen | Teilen, öffentliche Ansicht mit Karte und vollständigen Details. |
| Entwurf wiederherstellen, Verwerfen bestätigen | Workspace-Zustände, Identität und Lebensdauer bewahren. |
| Fahrmodus mobil, GPS, Restwerte, Pause, Beenden, Rezentrieren, Wake Lock | Vollständiger eigener Fahrtzustand, bestehende Datenschutz- und Abbruchlogik. |
| Anmeldung/Registrierung/Konto, Home, Defaults, Datenexport/Kontolöschung | Konto; heutige Auth- und Datensicherheit beibehalten. |
| Deutsch/Englisch, hell/dunkel, Hilfe, Credits, Attribution | Konto/Einstellungen, Hilfe erreichbar, Kartenattribution auch in Kompaktansicht. |
| PWA-Installation, Update, Offline-Grenzen | Konto/Installationshinweis und bestehender Offline- und Entwurfsvertrag. |
| Responsive Desktop, kurze Ansichten, Querformat, Touch und Keyboard | Gleicher fachlicher Ablauf, je Layout passende Kartenfläche und Fokusführung. |

Langfristige Ideen bleiben im [Produktvision- und Ideenregister](PRODUKTVISION_UND_IDEENREGISTER.md): MTB/Downhill/Bikeparks, Wetter, segmentbezogene Sicherheitsanalyse, mehrere Routenvorschläge, KI-Assistenz, Route Art, weitere Regionen, native Apps, Entdecken/Community. Sie sind später an diesen Arbeitsbereich anschliessbar, benötigen aber eigene fachliche Voraussetzungen.

## 6. Visuelle Richtung und technische Grundlage

- **Marke:** Original-Logo und Foundry Context, Schweizer Kartenbild, Velvetia-Rot für Hauptaktion/Auswahl, neutrale Flächen für Navigation und Daten. Helles und dunkles Theme mit semantischen Tokens. Gelb für Warnung und Steigungsfarben haben eigene Bedeutung. Die aktuellen Markenassets und Fontattribution gehören dazu.
- **Hierarchie:** grosse, ruhige Kartenfläche; gut unterscheidbarer Routenname und Kennzahlen; eine prominente primäre Aktion je Zustand; Secondary für alternative Arbeitsschritte. Kleine einheitliche Icons mit Klartext, wenn die Bedeutung nicht offensichtlich ist. Keine redundant eingeblendeten Dialogtitel.
- **Bedienung:** mindestens 44 × 44 CSS-Pixel bei wichtigen Touchflächen, ausreichende Abstände; Fokuszustand, Kontrastprüfung, reduzierte Bewegung, sichtbare Fehler. Schrift vergrösserbar. Kein horizontaler Scroll ausser ausdrücklich vorgesehenen Karten-/Diagrammflächen.
- **Komponenten:** vorhanden sind Base UI (Popover/Autocomplete/Dialog u.a.), eigene Buttons/Inputs, Lucide-Icons und CSS-Tokens. Diese Grundlage entspricht dem gewünschten frei gestaltbaren UI-Kit. Ein Wechsel zu einer weiteren Komponentenbibliothek bringt für Karteninteraktion, Routing und Panelzustände wenig. Stattdessen ein wiederverwendbares Workspace-Sheet, Routenmetriken, Tabs, Wegpunktzeilen, Vorschaubereich, Status/Empty/Error und Touch Controls aufbauen. Base UI übernimmt passende zugängliche Primitives, die Karte bleibt fachlich gesteuert. [FRONTEND_SYSTEM.md](FRONTEND_SYSTEM.md).
- **Designabnahme:** zuerst interaktive User Flows und hell/dunkel/320 px/393 px/Tablet/Desktop visuell vergleichen. Eine Figma-Komponentensammlung wäre bei wiederholten Designentscheidungen sinnvoll. Die Umsetzung in Next.js richtet sich nach den lokal installierten Next-Dokumenten und bestehenden Komponenten.

## 7. Umsetzung in abgeschlossenen Paketen

| Paket | Inhalt | Messbare Abnahme |
|---|---|---|
| 1. Visuelle und fachliche Referenz | Dieses Konzept, interaktiver Entwurf, Karte/Screens und Feedback. Korrektur des Entwurfs anhand echter Gerätegrössen. | Ein gemeinsamer Stand für wichtigste mobile Abläufe; Funktionsliste bestätigt; konkrete visuelle Entscheidungen festgehalten. |
| 2. Kartenarbeitsfläche und Planung | Gemeinsame Shell, Navigation, Panelzustände, A–B/Rundtour, Such-/Kartenwahl, vier Profilkarten, zusätzliche Wünsche und Import. | Bestehende Tests plus echte Planung in beiden Formaten; 320, 393, 430 px, Querformat und Desktop; keine überdeckten Kartencontrols. |
| 3. Routine für alle Änderungen | Wegpunktliste und Karteneditor, Einfügeposition, lokaler/geplanter Neuberechnungsumfang, gemeinsame Vorschau und Undo/Redo. | Einfügen über Suche/Karte, Verschieben, Ziehen, Reihenfolge, Entfernen, Übernehmen, Verwerfen, wiederholtes Undo/Redo. Vergleich der Geometrie ausserhalb lokaler Änderung, inkl. GPX. Fehler/Timeout und konkurrierende Antworten. |
| 4. Analyse und Versorgung | Übersicht + Details, Profilkopplung, POI-Kategorien und Vorschau im gleichen Panelmodell. | Vollständige Daten gegen Altansicht vergleichen, Markierung stimmt entlang der Strecke, Warnungen erreichbar, unbekannte Daten ehrlich; lokale Umwege geometrisch unverändert ausserhalb des Fensters. |
| 5. Bibliothek, Konto und Fahrt | Status und Speicherfluss, Versionen/Konflikte/Teilen, PWA, Kontoeinstellungen, Fahrtmodus, beide Sprachen und Themes. | Migrationsliste vollständig; Versions-/Freigabe-/Sync-Tests, Offline-Recovery, GPX-Export/-Import; Auth mit isolierter Testumgebung; reale Geräte für GPS/Tastatur/Wake Lock. |
| 6. Zusammenhängender Nutzungstest | Personen planen ohne Anleitung eine einfache und eine anspruchsvollere Route und korrigieren sie. Screens und Aufgabenprotokolle entscheiden über zusätzliche Optimierung. | Vergleich mit Ausgangsstand auf denselben Aufgaben; Klickzahl, Zeit, Irrwege, erfolgreiches Ergebnis, Auffindbarkeit und subjektive Verständlichkeit messen. |

Es empfiehlt sich, nach Paket 2, 3 und 4 eine kurze visuelle Abnahme vorzunehmen, solange die Änderungen isoliert rückgängig gemacht werden können. Desktop und Mobile gemeinsam veröffentlichungsfähig halten. Die vier noch offenen Live-Routing-Fälle aus [PACKAGE_A.md](PACKAGE_A.md) werden als eigene Qualitätsaufgaben weitergeführt. Die Produktentwicklung bleibt in der Optimierungsphase; die Store-/Beta-Freigabe ist ein späteres Ziel.

### Konkrete Nutzungstests

1. Bern als Start und Thun als Ziel eingeben, Rennrad wählen, planen. Die Person soll aus der Übersicht Distanz/Fahrzeit/Höhenmeter und die Streckenwarnung finden.
2. 40-km-Rundtour bei Luzern für Gravel erstellen, Präferenz zu Untergrund verändern und nachvollziehen, dass der Vorschlag neu berechnet wurde.
3. Belp in Bern–Thun via Suche aufnehmen; direkt auf der Karte einen zweiten Stopp setzen, Reihenfolge ändern, Formpunkt verschieben, Vorschau verwerfen, Undo und Redo auslösen. Immer kontrollieren, welche Abschnitte betroffen sind. Besonders eine Rundtour mit zwei Durchfahrten und GPX testen.
4. Wasserstelle entlang der Route finden; Luftlinienabstand von tatsächlichem Umweg unterscheiden, Vorschau beurteilen, auf Wunsch hinzufügen. Übrigen Verlauf nachweislich schützen.
5. Profil an einer bestimmten Position antippen und den korrespondierenden Kartenpunkt erkennen. Untergrund, Radweganteil, Anstiegsliste und Datenquelle finden, auch bei fehlenden Daten.
6. Route umbenennen, speichern, eine andere öffnen, gespeicherte Route erneut öffnen, Kopie und Versionen benutzen, GPX exportieren/importieren, Gastentwurf nach Reload wiederfinden.
7. Fehler, Abbruch, gleichzeitiges Speichern, langsame Suche, fehlende Netzverbindung, Konflikt, Theme, Texterhöhung, Tastatur, Browser-Zurück und Safe Areas prüfen. Auf echten Zielgeräten mit installierter PWA durchspielen. Erst reale Gerätetests können die Grenzen der Emulation bestätigen.

## 8. Interaktiver Entwurf

Lokal geöffnet unter `http://127.0.0.1:3010/`. Der Entwurf enthält die neue Arbeitsfläche, Planung, Profilkarten, Auswahl/Änderung von Wegpunkten mit Vollrouten-Vorschau, Echtzeit-Kennzahlen, lokale Bibliothek, Profilkarten/Steigungsdarstellung, Versorgung und lokale Umwege auf Basis des vorhandenen Codes. Der Bibliotheksspeicher des Entwurfs liegt separat im Browser auf Port 3010. Er speichert keine Testtouren in Supabase oder in der lokalen Velvetia-Routendatenbank.

Im getesteten Entwurf verbleiben bei 393 × 852 px rund 298 px Kartenhöhe in der Übersicht (35 %), 246 px in Wegpunkten, Versorgung und Details (29 %) sowie 352 px in der freien Stoppvorschau (41 %). Der Setup-Bildschirm zeigt alle vier Profilkarten und die Distanz ohne Scrollen, mit rund 215 px Karte. Diese Messung berücksichtigt die abgetrennte Kopf- und Navigationsleiste. Die Karte und der kompakte Modus können in der nächsten Designiteration weiter optimiert werden.

Die Chromium- und WebKit-Abläufe Bern–Thun mit Belp-Vorschau, Übernahme, Undo, Versorgung, Details und Speichern/Wiederöffnen waren erfolgreich und ohne JavaScript-Fehler. Zusätzlich lief eine Gravel-Rundtour ab Luzern (40 km gewünscht, 42,3 km berechnet), der Dark Mode, ein tatsächlicher Versorgungsumweg mit Übernahme/Undo und die Desktopansicht. Die Ergebnisse stammen aus emulierten Browserprofilen.

Die freie Kartenbearbeitung, Abschnittsplanung freier Wegpunkte, Auswahl des Einfügesegments bei mehrdeutigen Routen, vollständige Konto-, Teilen-, GPX-Import-, Fahrmodus- und Versionsflüsse sowie weitere Details der obenstehenden Abnahmeliste sind Spezifikation für den produktiven Umbau. Der Export im Entwurf ist vereinfacht. Die Entwurfsnavigation enthält markierte Einstiege für weitere Funktionen. Die Prototyp-Oberfläche enthält ausschliesslich die für diesen Vergleich benötigten Elemente, die vollständige Feature-Tabelle gibt den Umfang der Umsetzung vor.

Die Entwurfsdateien und Screenshots liegen lokal unter `.data/ux-research/`. Sollte der Entwurfsserver beendet werden, lässt er sich bei laufender App mit `python3 .data/ux-research/prototype/server.py` erneut starten. Die Prüfskripte `prototype-test.mjs` und `prototype-extra.mjs` im gleichen Research-Verzeichnis verwenden die bereits installierte Playwright-Abhängigkeit.

Vor einem produktiven Umbau müssen insbesondere die Platzaufteilung auf kleinen Displays, Beschriftung der Aktionen, geänderte Abschnitte und die Position der Profilwahl mit dem Nutzer abgestimmt werden. Der Entwurf ist eine überprüfbare Designhypothese.

## 9. Fortführung in Figma

Der nächste Designstand mit Komponentenbibliothek, zusätzlichen Screens und einer detaillierten Funktionsabnahme ist in [FIGMA_DESIGNABNAHME.md](FIGMA_DESIGNABNAHME.md) verlinkt. Die Entwurfsarbeit und die spätere Übernahme in das produktive Frontend folgen dieser gemeinsamen Referenz.
