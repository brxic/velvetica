# Velvetia · Routing und Geodaten

Stand 20. Dezember 2026. Arbeitsplan für die nächste Entwicklungsphase. Die Schweiz bleibt das primäre Testgebiet. Die vier bestehenden Fahrradprofile und die vorhandenen Planungs-, Analyse-, Speicher- und Exportfunktionen bilden den Produktumfang.

## 1. Gemessener Ausgangspunkt

- Die reguläre Vercel-App verwendet FOSSGIS/OSRM mit allgemeinem Fahrradprofil. Lokal läuft Valhalla 3.9.1-0df096ed8 (Graph erstellt am 13. November 2026) mit PostGIS und Redis.
- Der erneut ausgeführte Schweizer Referenzkorpus ergibt 20 technisch gültige Ergebnisse aus 24 Anfragen. Bei 12 Rundtouren liegen 6 innerhalb von ±10 %, 8 innerhalb von ±18 % der Wunschdistanz. Zürich liefert 99,1 statt 70 km, Tessin 41,5 statt 30 km. Zwei alpine Rundtouren scheitern an der Qualitätsprüfung, zwei A–B-Verbindungen an der Endpunktprüfung. Die gewählten Fälle bleiben erhalten.
- `/locate` liefert beim alpinen Testziel den nächsten Kandidaten rund 543 m entfernt. Beim Genfer Testziel existiert dagegen ein Kandidat rund 4 m entfernt. Hier ist die konkrete Profil-/Kantenwahl des Routers genauer zu untersuchen. Qualitätsgrenzen bleiben bis zur Diagnose bestehen.
- Die aktuelle Valhalla-Analyse reduziert Geometrien auf rund 120 Punkte. Ein Vergleich mit vollständigem `walk_or_snap` (mit passendem Fahrradtyp) zeigt Unterschiede:

| Referenzroute | Routendistanz | Analysierte Kantenlänge bisher | Vollständige Analyse |
| --- | ---: | ---: | ---: |
| Jura Gravel A–B | 27,8 km | 27,767 km | 27,795 km (edge_walk, erfolgreich) |
| Zürich Rennrad Runde | 99,1 km | 97,708 km | 99,068 km |
| Tessin Gravel Runde | 41,5 km | 39,828 km | 41,420 km |

Die Messung überprüft die Abdeckung der Kantenanalyse. Ein genaueres Matching und eine längere abgedeckte Strecke beweisen noch keine korrekte Belagsklassifikation. Auf komplexen Rundtouren scheiterte die exakte `edge_walk`-Variante; der vollständige `walk_or_snap`-Versuch war erfolgreich. Die Abfragen wurden ausschliesslich am lokalen Dienst ausgeführt.

## 2. Architektur und Datenverantwortung

| Aufgabe | Primäre Quelle | Ergänzung/Prüfung |
| --- | --- | --- |
| Interaktive Karte | swisstopo-Vektorkarte und MapLibre | Steigungs-, Belags-, Veloland-, Sperrungs- und Versorgungs-Layer |
| Routennetz und Kostenmodell | OSM-PBF von Geofabrik, eigener Routinggraph | Radzugang, Einbahnregeln, Oberfläche, Wegtyp, Radnetz, Geschwindigkeitslimit, Barrieren, Treppen, Brücken, Tunnel, `smoothness`, `tracktype` und bedingte Einschränkungen je nach Daten-/Routerfähigkeit prüfen |
| Belagsdaten | OSM-Originalattribute und Routingkanten | swissTLM3D als unabhängige ergänzende Quelle (Belag, Breite, Verkehrsbeschränkungen), mit geometrisch/topologisch geprüftem Matching |
| Höhen und Steigungen | swissALTI3D bzw. swisstopo-Höhenservice | lokales Höhenmodell für Routingkosten; Profile distanzbasiert filtern, Brücken und Tunnel gesondert behandeln |
| Empfohlene Velorouten | offizielles Veloland-Netz SchweizMobil | OSM-Veloroutenrelationen; als Gewichtung und Kartenlayer |
| Sperrungen und Umleitungen | gemeldete SchweizMobil-SpU-Daten | weitere amtliche Quellen je nach Abdeckung; Angaben mit Zeitstempel, kein Vollständigkeitsversprechen |
| Versorgung | vorhandener eigener OSM-POI-Index in PostGIS | Fahrdistanz/Umweg, Lage am Tourverlauf, Quellen, erfasste Öffnungszeiten, Zugang; spätere zusätzliche Kategorien nach Bedarf |
| Verkehr und Komfort | OSM Strassenklasse, Tempolimit und Radinfrastruktur | spätere Untersuchung von ASTRA-/kantonalen Zählungs- und Unfall-Daten; räumliche und zeitliche Abdeckung messbar machen |

Routinggraph, Hintergrundkarte und Routenanalyse sind eigenständige Bestandteile. Daten werden auf Ebene der befahrenen Abschnitte mit Quellkennung, Datenversion, Abdeckung und Unsicherheit zusammengeführt. OSM- und amtliche Daten werden quellenspezifisch gehalten; vor der Veröffentlichung kombinierter Datensätze sind Nutzungsbedingungen und ODbL-Pflichten zu prüfen.

Quellen: [Geofabrik Schweiz](https://download.geofabrik.de/europe/switzerland.html), [OSM Fahrradattribute](https://wiki.openstreetmap.org/wiki/Bicycle), [swissTLM3D](https://www.swisstopo.admin.ch/de/landschaftsmodell-swisstlm3d), [swissALTI3D](https://www.swisstopo.admin.ch/de/hoehenmodell-swissalti3d), [Veloland Schweiz](https://opendata.swiss/de/dataset/langsamverkehr-veloland-schweiz), [SchweizMobil Datenbezug](https://images.schweizmobil.ch/files/Datenbezug%20SchweizMobil-Routen.pdf), [Verkehrsnetz CH](https://www.swisstopo.admin.ch/de/wie-funktioniert-verkehrsnetz-ch), [OSM Lizenz](https://www.openstreetmap.org/copyright).

## 3. Router-Entscheidung anhand derselben Referenzrouten

Valhalla ist der Ausgangspunkt. Der bestehende Adapter unterstützt Fahrradtypen, Oberflächenpräferenzen, Steigung, Strassenwahl, Map-Matching und Höhenabfragen. GraphHopper (eigene Custom Models, native Rundtouren, Path Details) und BRouter (fahrradspezifische Profile, Höhenbewertung, Offline-Potenzial) werden lokal mit vergleichbaren Daten geprüft. Die Engine-Auswahl erfolgt anhand der Testresultate und des Betriebsaufwands. Ein einziger Hauptprovider für Produktion; FOSSGIS bleibt der Übergangsprovider bis zur Abnahme.

- [Valhalla](https://valhalla.github.io/valhalla/api/route/api-reference/)
- [GraphHopper](https://github.com/graphhopper/graphhopper), [Routing API](https://github.com/graphhopper/graphhopper/blob/master/docs/web/api-doc.md)
- [BRouter](https://github.com/abrensch/brouter)

## 4. Umsetzung in Reihenfolge

1. **Qualitätsmessung und Dateninventar.** Bestehende 24 Fälle und reale problematische Touren sichern. Korpus um Seen, Talachsen, Bergpässe, Grenze, steile/lose Wege, gesperrte Verbindungen, POI-Umwege und lange Touren ergänzen. Datenabdeckung und Datenstand tatsächlich messen. Ergebnisse/Scores/Zeiten/Graphversion exportieren. Die zwei Endpunktfehler einzeln untersuchen.
2. **Engine und Profile.** Vergleichbare lokale Router mit einheitlicher Anfragestruktur betreiben. Rennrad (glatte/befestigte Wege, Untergrundqualität), Gravel (gut befahrbare Naturwege), Touring (Komfort, moderate Steigung), City (Radwege und ruhige Verbindungen) mit konkreten Kostenprofilen validieren. Strassen- und Zugangsregeln als harte Bedingungen, übrige Vorlieben abgestuft. Profile mit kontrollierten A–B-Fällen und echten Strecken testen.
3. **Rundtouren.** Erreichbare Anker aus dem Wegenetz wählen, mehrere Richtungen und Distanzen testen. Kandidaten nach Distanz, Rückweganteil, längsten Stichwegen, Profilkonflikten, Steigung und Komfort bewerten. Reale Graphkanten statt Geometrienähe verwenden, wo verfügbar. Kandidaten mit unterschiedlichen Verläufen anbieten; automatisch gesetzte Anker dürfen keine vermeidbaren Stichwege erzwingen. Die zuletzt akzeptierte Route bei Fehler oder Abbruch erhalten.
4. **Abschnittsdaten und Höhen.** Pro Abschnitt Länge und Start-/Endposition, Weg-ID und Graphversion, Oberfläche und deren Herkunft, Wegtyp, Radnetzinformation, Steigung und bekannte Einschränkungen speichern. Vollständigen Verlauf analysieren, Matching-Abdeckung und Abweichungen prüfen. Alte Routen weiterhin lesbar halten und opt-in neu analysieren. Für Umwege die tatsächlich entfernten/hinzugefügten Abschnitte auswerten; die bisherige Gewichtung anhand globaler Routenwerte ablösen. Höhen in festen Distanzintervallen statt nach Vertexanzahl ermitteln und gegen swisstopo vergleichen.
5. **Schweizer Zusatzdaten.** Jeweils zuerst einen Pilotausschnitt (Jura und städtische Region) auf Stichproben validieren. Veloland und gemeldete Sperrungen priorisieren sowie swissTLM3D-Beläge als zweite Quelle erproben. Vollständige Abdeckung und Zuordnungsfehler quantifizieren. Datenimporte versionieren und mit Zeitstempel getrennt vom Analysezeitpunkt versehen. Bei widersprüchlichen Werten Unsicherheit bewahren.
6. **Routing und POIs in Produktion.** Eigenen ausgewählten Router als langlebigen Dienst mit persistentem Graph, HTTPS, serverseitiger Authentifizierung, Cache und Healthcheck betreiben. Datenupdates zunächst in einer parallelen Graphversion bauen, Korpus dagegen prüfen und erst dann umschalten. Vercel bleibt das Frontend-/API-Deployment, Supabase Konten/Cloud-Routen und PostGIS-Fachdaten; Routing-Infrastruktur separat. Keine Bestellung ohne abgestimmtes Budget.
7. **Produktintegration und Feldtest.** Bisherige Kennzahlen, GPX, Fahrtmodus, Wegpunkte und Undo erhalten. Kartenlinien nach Wunsch nach Untergrund/Steigung, anklickbare Problemabschnitte, echte Alternativen und lokale Umwegvorschauen anbieten. Referenzrouten durch Sichtprüfung und Fahrten beurteilen, Nutzerfeedback als reproduzierbare Regression aufnehmen.

## 5. Vorgeschlagene Abnahmekriterien

Diese Ziele sind Arbeitswerte, keine bereits erreichten Garantien.

- Keine synthetischen Verbindungen in öffentlich nutzbaren Routen. Harte Netzzugangs- und Geometrieprüfungen getrennt von Vorlieben bewerten. Off-network-Fälle mit real erreichbarem Vorschlag und Abstand erklären.
- Mindestens 90 % der validen Test-Rundtouren in ±10 % der Distanz, keine akzeptierte Tour mit extremem Umweg. Für unvermeidbare An-/Abfahrten eigene Kennzahl und Begründung. Ziel für den bestätigten Rückweganteil unter 5 % bei geeigneten Rundtouren, inklusive absoluter Länge der längsten Wiederholung.
- Profilvergleich mit überprüfbarer Wirkung. Fehlende oder inferred Belagsangaben separat in Metern/% ausweisen. Gematchte Streckenlänge und bekannte Datenabdeckung getrennt erfassen, Ziel mindestens 98 % geometrische Kantenabdeckung bei sauber gerouteten Strecken.
- Messbare Antwortzeiten für A–B, Rundtouren, Umweg und Bearbeitung auf dem Zielhost; Startziele p95 unter 2/5/3 Sekunden für A–B/Runde/Umweg nach Warm-up, vor Hardwareauswahl anhand des Korpus überprüfen.
- Keine Regression bestehender gespeicherter Routen, Warnungen, Höhenprofile, Auth-/Sync-, Bearbeitungs-, Fahr- und GPX-Abläufe. Daten aus der lokalen und produktiven Engine als separate Testzustände kennzeichnen.

Die nächste Programmiereinheit ist Schritt 1 plus die präzisere Kantenanalyse aus Schritt 4. Sie liefert ein reproduzierbares Fundament für den Routervergleich, bevor neue Hostingkosten entstehen.

## 6. Umsetzung und Messergebnisse am 20. Dezember 2026

Der neue Valhalla-Adapter ist lokal aktiv. Automatische Runden werden über mehrere Dreiecks-, seitliche Schleifen- und Korridoransätze gesucht, mit richtungsspezifischen Skalierungen verfeinert und auf lange Wiederholungen, Distanz, Oberflächenqualität, Treppen und Fähren geprüft. Die Anker der gewählten Route liegen auf ihrer Geometrie. Das Rennradprofil verwendet strenge Belagskosten, City und Touring berücksichtigen moderatere Geschwindigkeit und Steigung, Gravel bleibt für Naturwege geeignet. Die exakten Profile können weiterhin optimiert werden.

### Reproduzierbarer Vergleich

| Messgrösse | Valhalla 3.9.1 | GraphHopper 11.1 | BRouter 1.7.11 |
| --- | ---: | ---: | ---: |
| Erfolgreiche Geometrieprüfung (34 Anfragen) | 31 | 31 | 31 |
| Rundtouren berechnet (17 Anfragen) | 16 | 15 | 15 |
| Distanz innerhalb ±10 % der berechneten Runden | 14/16 | 12/15 | 4/15 |
| Wiederholung höchstens 5 % | 14/16 | 15/15 | 11/15 |
| Median Runde, lokal | 673 ms | 75 ms | 3424 ms |
| Längste erfolgreiche Rundenanfrage | 2369 ms | 241 ms | 12093 ms |

Die GraphHopper-Messung nutzt dessen native Rundtouren mit bis zu sechs Seeds, dieselbe OSM-Datei, einfache Standardprofile (Rennrad und Fahrrad) und einen 2D-Graphen ohne Höhenkosten. BRouter nutzt für Rennrad fastbike-verylowtraffic, Gravel das gravel-Profil, City und Touring trekking; die Segmentdateien haben einen anderen Datenstand. BRouter testet bis zu zwölf feste Schleifen. Valhalla nutzt eine adaptive Kandidatensuche plus Kantenanalyse und Höhenabfrage. Zeiten und Ergebnisse sind daher ein erster Funktionsvergleich, keine einheitliche Leistungsprüfung. GraphHoppers Kandidatenqualität bei geringer Wiederholung ist besonders interessant. Valhalla bleibt zunächst die lokale Hauptengine.

| Beispiel | Wunschdistanz | Vorher | Jetzt |
| --- | ---: | ---: | ---: |
| Zürich Rennrad | 70 km | 99,1 km | 71,1 km |
| Tessin Gravel | 30 km | 41,5 km | 35,8 km |
| Basel City | 15 km | 12,8 km | 15,4 km |
| Jura Rennrad | 45 km | 48,4 km | 46,4 km |
| Bern Touring | 35 km | 34,3 km | 34,6 km |
| Luzern Gravel (neuer Test) | 40 km | – | 41,6 km |
| Biel Rennrad (neuer Test) | 100 km | – | 105,4 km |

Im ursprünglichen Korpus aktuell 21/24 erfolgreiche Anfragen, 9/12 Rundtouren innerhalb ±10 % (vorher 6/12). Im erweiterten Korpus gibt es 14/17 erfolgreiche Runden innerhalb des Distanzziels; zwei schlechtere Ergebnisse und eine Ablehnung bleiben. Bern City erreicht mit zusätzlicher Korridorsuche 10,3 km bei 10 km Wunschdistanz und rund 1 % Wiederholung. Im Tessin wird eine 35,8-km-Runde bei 30 km Wunschdistanz mit rund 1 % Wiederholung gewählt. Die alpine Touringrunde ist mit 33,3 statt 25 km, ca. 25 % Wiederholung und viel Naturbelag ein weiterhin offener Qualitätsfall. Alle drei Engines scheitern an der alpinen Rennrad-Destination (nächster Weg rund 542 m entfernt) und an mindestens einer alpinen Rundenanfrage. Der Genfer Endpunkt liegt an einer Fähr-/Hafenverbindung, die Valhalla als isolierte Kanten korreliert. Die Alternativrouter erreichen den genauen Endpunkt; eine Fahrradverbindung zum angefragten Punkt muss vor Ort bzw. im Originalgraph geprüft werden.

### Datenintegration

- 31/31 erfolgreich geroutete Referenzstrecken besitzen eine vollständige Kantenanalyse und ein Höhenprofil mit höchstens ungefähr 40 m Stichprobenabstand bei den untersuchten Längen. Die Zuordnung prüft Geometrie und Länge der geordneten Strecke; ein erster Abgleich mit dem swisstopo-Höhenprofilservice (240 angefragte Punkte, kombinierte Höhendaten) ergibt für den Jura 229 vs. 137 m Anstieg, Bern 50 vs. 59 m und die alpine Touringverbindung 468 vs. 396 m. Diese Unterschiede zeigen, dass die absoluten Höhenmeter trotz besserer Stationsauflösung noch kalibriert werden müssen; die Dienste verwenden unterschiedliche Höhenmodelle und Abtastung.
- Aus exakt derselben PBF-Datei wurde ein optionaler, schreibgeschützter SQLite-Index von 2.045.487 OSM-Wegen erstellt. Der erste Audit fand alle 5700 angefragten IDs. Auf 662,45 von 899,06 gefahrenen Kilometern (73,7 %) war ein originales surface-Tag erfasst, daneben 236,61 km mit abgeleiteter Belagsklasse. Der letzte Korpus hat 640 von 903 km mit Originaltag (70,9 %). Die Routendetails zeigen diese Abdeckung. Über einen optionalen Kartenmodus kann die Route abschnittsweise nach Belagsklassen eingefärbt werden. Der Index wird nur bei passender Graphversion genutzt.
- Umwegvorschauen berechnen die Abschnittskennzahlen aus den erhaltenen und ersetzten Streckenabschnitten, wenn beide Datensätze aus derselben Graphversion stammen. Ältere Routen bleiben lesbar. Die lokale Bibliothek komprimiert neue Daten verlustfrei und kann bestehende JSON-Daten lesen. Bei den beiden langen Teststrecken sank die Zeichenzahl um 87–88 %.
- Schweizer Datenpilot: offizielles Veloland liefert für den ausgewählten Jura-Ausschnitt vier Routenfeatures, in Bern zehn. Die beiden Teststrecken verlaufen ca. 15,0 bzw. 1,2 km in unmittelbarer Nähe dieser Linien. Im Jura-Ausschnitt wurden zwei Sperrungs-/Umleitungsfeatures geliefert; in Bern keine. swissTLM3D liefert an den beiden Startgebieten 34 bzw. 45 Features mit Belagsart, Objektart und Verkehrsbeschränkung. Diese Ergebnisse bestätigen die Schnittstellen. Die Nähe ist eine geometrische Stichprobe, eine produktionsreife topologische Zuordnung und zeitliche Sperrungsvalidierung stehen noch aus.
- Keine Änderungen an der Produktionsengine oder am Cloudkonto. Der lokale Routingdienst und die Vergleichsdienste laufen in OrbStack. Eine dauerhaft bereitgestellte Engine mit Graphupdate, Gesundheitsprüfung, Datenimport und gemessenem Budget bleibt die nächste Infrastrukturaufgabe.

### Wiederholung

- `npm run test:routing:live -- --all --output=.data/routing-qa-complete` mit lokal gestarteter Valhalla-App. Vorheriger Baseline-Korpus unter `.data/routing-baseline-2026-12-20`.
- `node scripts/compare-routing-engines.mjs --engine=graphhopper` bzw. `--engine=brouter`. Die GraphHopper-Konfiguration liegt in `infrastructure/routing-benchmark/graphhopper.yml`. Release-Archiv 11.1 aus GitHub, Java 21, PBF-Mount unter /data/switzerland.osm.pbf; Konfiguration und Graph-Cache unter /work. Lokaler Dienst 18989. BRouter 1.7.11 verwendet E5_N45.rd5 und E10_N45.rd5 aus segments4, Port 17777. Die Ergebnisse liegen unter `.data/routing-benchmark/results`.
- `infrastructure/poi/audit-route-ways.py` und `build-routing-way-index.py` per bestehendem pyosmium-Container. Letzteres erhält PBF, Ziel-SQLite und Graphversion als Argumente. Nach Graphupdate neu aufbauen; optionaler Pfad `ROUTING_OSM_WAY_INDEX`.
- `node scripts/swiss-routing-data-pilot.mjs` führt eine begrenzte Abfrage der amtlichen API für die beiden Testregionen aus.
- Weiter: echte alpine Ankerknoten aus erreichbarem Netz, sichere Alternativen, richtungsabhängiges Graphkantenmatching für Wiederholungen, Datenabgleich und Hindernis-/Sperrungsintegration. Profilunterschiede sind für Rennrad gegenüber Gravel in zwei Jura-A–B-Tests bestätigt; City/Touring benötigen weitere gezielte Referenzen.

Abschlussprüfung: Produktionsbuild, Lint und TypeScript erfolgreich. 41 Playwright-Tests bestanden (ein plattformspezifischer Test übersprungen). Zusätzlich echte Rennradplanung ab Luzern auf Desktop und iPhone-Viewport, Untergrundkarte, lokale Komprimierung und Versorgungssuche (60 POIs auf einer Jura-Verbindung) geprüft.

## 7. Mountainbike und erweiterte Schweizer Daten

Das fünfte Fahrradprofil unterstützt drei Trail-Niveaus (S0–S1, S2, S3 einschliesslich gekennzeichneter Zwischenstufen). Originale OSM-Tags zu MTB-Schwierigkeit, SAC-Wanderklassifikation und Zugangsrechten werden abschnittsweise ausgewertet. Bekannte unzulässige oder zu schwere Abschnitte werden ausgeschlossen; unbekannte Schwierigkeit und Datenkonflikte erscheinen als Hinweise. Gespeicherte Routen behalten Profil und Einstellungen für die Bearbeitung.

Die vollständigen amtlichen Netzdaten (Mountainbikeland und Veloland, Datenstand 30.09.2026) liegen lokal vor. Die 53'450 MTB-Wegobjekte enthalten 5'698 Singletrail-Markierungen; Veloland umfasst 87'990 Wegobjekte. Die geometrische Zuordnung erfolgt über mehrere ausgerichtete Stichproben pro Graphkante. Die Netzdaten liefern zusätzlich Belagsinformationen aus dem TLM im Bereich der amtlichen Netze. Eine flächendeckende TLM-Strassenanalyse ausserhalb dieser Netze bleibt offen. Beide amtlichen Sperrungsfeeds werden berücksichtigt; aktive gesperrte Abschnitte werden vermieden und erneut geprüft. Ab 48 Stunden gelten die Meldungen als veraltet. Der dedizierte Produktionsdienst benötigt frische Meldungen, lesbare Netzdaten und einen zur Graphversion passenden OSM-Index. Bei fehlenden Daten meldet er einen Ausfall. Der Höhenservice swisstopo COMB ist lokal bevorzugt, mit Valhalla als Rückfall. Höhenmeter werden aus distanzbasierter Abtastung, Filterung und Korrektur bei Tunneln/Brücken abgeleitet.

| Resultat, 44 Referenzanfragen | Anzahl |
| --- | ---: |
| Technisch erfolgreiche Routen | 41/44 |
| Mountainbike | 10/10 |
| Berechnete Rundtouren innerhalb ±10 % der Wunschdistanz | 19/21 |
| Berechnete Rundtouren mit maximal 5 % Wiederholung | 19/21 |
| Erfolgreiche Routen mit Kantenanalyse und swisstopo-Höhenprofil | 41/41 |

| MTB-Runde | Gewünscht | Berechnet | Naturbelag laut Graph (gerundet) | Amtliches MTB-Netz |
| --- | ---: | ---: | ---: | ---: |
| Jura | 35 km | 32,8 km | 29 % | 5,0 km |
| Zürich | 30 km | 29,4 km | 8 % | 0 km |
| Davos | 30 km | 30,3 km | 71 % | 11,7 km |
| Lenzerheide | 25 km | 28 km | 62 % | 18,9 km |
| Interlaken | 35 km | 35,3 km | 34 % | 2,1 km |

Die drei abgelehnten Anfragen betreffen zwei alpine Rennradfälle und eine isolierte Genfer Hafen-/Fährverbindung. Die alpine Touringrunde erreicht neu 24,6 km bei 25 km Wunschdistanz, hat aber ca. 23 % Wiederholung und viel Naturbelag. Die Zürcher MTB-Runde nutzt wenig Naturwege. Beide sind technisch plausibel, benötigen eine gezielte qualitative Prüfung. Nicht erfasste Schwierigkeiten und lokale Befahrbarkeit sind weiterhin vor Ort zu prüfen. Für den Alpenraum sind saisonale Testfälle erforderlich. Die technische Auswertung liegt lokal unter `.data/routing-mtb-final-qa/report.json`; sie enthält den Status der noch offenen manuellen Streckenprüfung.

Die Browserprüfung ergab 45 bestandene Tests und einen plattformspezifisch übersprungenen Test. Eine zusätzliche echte MTB-Planung in Davos wurde im Desktop- und iPhone-Viewport mit Trail-Daten, Detailansicht und lokaler Routenspeicherung geprüft. Der dedizierte Routingserver wurde als Docker-Image gebaut; der Healthcheck, die Tokenprüfung und eine echte MTB-Anfrage wurden lokal überprüft.

Vor Produktion: dauerhaften Routinghost mit Budget und TLS provisionieren, Graph und Daten bereitstellen, automatische Sperrungsaktualisierung aktivieren, Netzwerk-/Datenbereitschaft und Korpus auf diesem Host prüfen, Antwortzeiten unter Last messen und mit Produktionskonten Routensynchronisation und GPX verifizieren. Siehe [Deployment](./VERCEL_DEPLOYMENT.md). Valhalla und die Schweizer Zusatzdaten sind lokal aktiv. Die bestehende Produktion wurde noch nicht umgestellt.

Weitere Quellen: [Mountainbikeland Schweiz](https://opendata.swiss/en/dataset/langsamverkehr-mountainbikeland-schweiz/resource/3771081c-c35c-4c3e-9337-1035b37fac91), [Sperrungen Mountainbikeland](https://opendata.swiss/de/dataset/sperrungen-umleitungen-mountainbikeland/resource/13065044-a6c3-4017-a50f-c6594b07521c), [swisstopo Höhenprofil](https://docs.geo.admin.ch/access-data/get-elevation-profile.html), [OSM MTB-Skala](https://wiki.openstreetmap.org/wiki/Key%3Amtb_scale).

Finale lokale Betriebsprüfung: 186 Unit-Tests, Lint, TypeScript und Docker-Produktionsbuild erfolgreich. Die acht isolierten PostGIS-Integrationstests sowie die Wiederherstellung aller sechs geprüften Tabellen via Backup/Restore waren erfolgreich. Der vollständige Remote-API-Pfad (zwei Container) lieferte HTTP 201 mit 30,0 km MTB-Runde in Davos und 173 ausgewerteten Abschnitten; ohne Token HTTP 401, bei fehlenden Geodaten HTTP 503 für Health und Planung. Die 41 erfolgreichen Korpus-Anfragen benötigten lokal p95 2,715 s und maximal 3,250 s (sequenzieller Test, keine Lastmessung).

## 8. Hosted openrouteservice als kostenfreie Betriebsoption

Die Anbindung erfolgt über den von HeiGIT betriebenen Routingdienst mit `ROUTING_PROVIDER=ors`. Das bisherige Vercel-/Supabase-Modell reicht für die Anwendung. Der Standard-Key bleibt serverseitig. Die native ORS-API liefert drei Fahrradprofile; Mountainbike und Rennrad werden direkt abgebildet, Gravel nutzt eine konservative Variante des MTB-Profils und City/Touring das allgemeine Fahrradprofil. Die auf die Routengeometrie bezogenen Extras werden in das vorhandene Abschnittsschema übernommen. Aktuelle Sperrungsfeeds werden direkt abgefragt und erkannte Konflikte mit einem begrenzten Umwegversuch erneut geprüft. Bei der Rundtourenplanung kommen native Schleifen, Distanzkorrektur und explizite Anker zum Einsatz. Die vollständigen amtlichen Wegindizes werden beim Build auf rund 60 MiB kompaktiert und über Next.js File Tracing in die Routingfunktion integriert. Der lokale Produktionsbuild bestätigt beide Datenquellen und eine echte MTB-A–B-Verbindung in Davos (6,2 km). Das Modell benötigt keinen persistenten Routingserver.

Die erste vollständige, quotengerecht gedrosselte Live-Prüfung ergab 34/44 erfolgreiche Anfragen, 10/18 Rundtouren innerhalb ±10 % und 15/18 mit höchstens 5 % Wiederholung. Nach gezielten Korrekturen konnten zusätzlich die vier zuvor fehlgeschlagenen Fälle Aargau A–B (29,6 km, 21 m Schiebe-/Treppenabschnitt), Jura Gravel A–B (30,1 km, 8 m Schiebe-/Treppenabschnitt), Wallis A–B (20,2 km, Sperrungsumweg) und Interlaken MTB-Runde (28,7 km bei 35 km Wunschdistanz) berechnet werden. Damit liegen für 38 der 44 Referenzfälle erfolgreiche Einzelresultate vor, darunter alle zehn MTB-Anfragen. Ein erneuter vollständiger Korpus mit dem letzten Codestand bleibt für die Abnahme erforderlich. Die noch offenen sechs Fälle betreffen vor allem schwierige alpine Endpunkte, eine Genfer Verbindung und eine anspruchsvolle Gravelrunde im Tessin. Bei der Wunschdistanz bleibt Valhalla im Vergleich besser. Bei den ORS-Daten fehlt teilweise der Oberflächen-/Trail-Tag; vorhandene amtliche Beläge ergänzen fehlende Graphklassen, widersprüchliche Angaben bleiben sichtbar. Die aus ORS gelieferten Wegtypen erlauben keine vollständige Originaltag-Prüfung aller Zugangsattribute.

193 Unit-Tests, TypeScript und Lint waren erfolgreich. Playwright verifizierte echte MTB-Runden mit dem ORS-Provider auf Desktop und im iPhone-Viewport inklusive abschnittsweiser Details und lokalem Speichern. Die ursprünglichen Valhalla-/FOSSGIS-Adapter bleiben verfügbar. Der neue Provider ist lokal aktiv. Das Cloud-Projekt hat bereits eine serverseitige Produktionsvariable `ORS_API_KEY`; die Umschaltung der Produktion steht noch aus. Siehe [Vercel-Deployment](./VERCEL_DEPLOYMENT.md) für die Preview-Konfiguration. Quellen: [HeiGIT API](https://api.heigit.org/), [ORS Abschnittsdaten](https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/extra-info/), [Trail-Schwierigkeit](https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/extra-info/trail-difficulty).
