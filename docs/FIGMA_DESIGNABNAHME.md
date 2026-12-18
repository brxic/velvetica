# Velvetia · Designabnahme in Figma

**Stand 18. Dezember 2026 — Iteration 2**

Die App soll als Kartenarbeitsbereich mit den durchgängigen Planungs- und Bearbeitungsabläufen aus [UX_KONZEPT_2026-12-18.md](UX_KONZEPT_2026-12-18.md) gestaltet werden. Die bestehende App ist während dieser Designphase die funktionale Referenz. Der Figma-Entwurf ist eine konkrete Grundlage für Feedback und die spätere Umsetzung.

## Implementierte V1 zur lokalen Abnahme

Die erste Produktiteration läuft unter [localhost:3000](http://localhost:3000). Die Entscheidung, bereits vor der vollständigen Figma-Abnahme implementierbare Abläufe zu testen, wurde gemeinsam getroffen.

- Planung mit Rundtour und A–B, den vier Profilkarten, Ortssuche, Kartenauswahl, Distanz, erweiterten Wünschen und GPX-Import.
- Gemeinsamer Kartenarbeitsbereich mit konstanten Kennzahlen, vier Routenbereichen und Aktionen zum Speichern und Folgen der Route. Mobile Panels lassen sich über den Griff minimieren.
- Wegpunktliste, Kartenbearbeitung, Undo/Redo, freie Zwischenstoppvorschau aus Suche und Karte sowie lokale Versorgungsumwege mit Übernehmen und Verwerfen.
- Analyse, Warnungen, Höhenprofil, Oberflächeninformationen und Herkunftsdaten. Bestehende Bibliotheks-, Konto-, Freigabe-, GPX- und Fahrmodusabläufe sind weiterhin angebunden.

Die nächste Produktiteration soll insbesondere einheitliche Vorschauen auch für Verschieben, Entfernen und Formen der Linie, eine explizite Einfügeposition bei mehrdeutigen Rundtouren und die weitere Gestaltung von Bibliothek und Konto konkretisieren. Freie Zwischenstopps verwenden in V1 weiterhin eine vollständige Neuberechnung. Versorgungsstopps behalten den lokalen Umweg mit Erhalt des übrigen Verlaufs.

**Technische V1-Prüfung:** 164 Unit-Tests und 81 Browser-Regressionstests bestanden (neun plattformspezifische Tests planmässig übersprungen). TypeScript, ESLint und der lokale Produktions-Build sind erfolgreich. Zusätzlich wurden auf echten lokalen Routing- und Versorgungsdaten die Bern–Thun-Strecke, die 40-km-Gravel-Rundtour ab Luzern, Zwischenstoppvorschau, Übernahme und exaktes Undo geprüft. Die Browser-Regressionssuite simuliert Konto- und GPS-Zustände. Die Abnahme auf physischer Hardware und die persönliche Kontoanmeldung stehen noch aus.

## Design-Datei

[Velvetia · Product Design](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D)

- [Designsystem](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=6-2), 64 Varianten in sechs Komponentenfamilien (Buttons, Fahrradprofile, Suchfelder, Tabs, Wegpunktreihen, Hinweise).
- [Planung](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=10-2), [Routenübersicht](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=10-373), [Wegpunkte](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=11-112), [Stoppvorschau](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=11-427) und [Versorgung](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=11-547). 23 mobile Frames mit wiederverwendbaren Komponenteninstanzen.
- [Weitere User Flows](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=12-2), 42 mobile Designzustände und eine Desktopansicht, als editierbare Frames importiert. Die aufgeführten Touren, Adressen und Kontozustände dienen als Designbeispiele.
- [Detailentscheidungen und Abnahme](https://www.figma.com/design/O6YYAgfSReSzwYruzzAT4D?node-id=13-2), fünf zusätzliche mobile Detailzustände zu Versorgungskategorien, Quellen, letzten Metern beim Umweg, Home und mehrdeutiger Stopp-Reihenfolge. Enthält eine visuelle Funktionsübersicht.

Die Originalmarke und die realen lokalen Schweizer Karten wurden eingebunden. Der Starterplan unterstützt in diesem Konto einen Variablenmodus pro Sammlung, daher bestehen getrennte Light-/Dark-Sammlungen. Foundry Context ist in der Figma-Umgebung nicht verfügbar; DM Sans ist für die per API angelegten Frames eine vorläufige Ersatzschrift. Vor Umsetzung muss das Schriftbild mit dem vorhandenen Foundry-Font überprüft werden. Die importierten Browserentwürfe verwenden den lokalen Foundry-Font als visuelle Vorlage. Die Figma-Aufrufgrenze wurde während der Arbeit erreicht, daher wurden die ergänzenden Frames mit der offiziellen Web-Capture-Funktion hinzugefügt. Die native Klickverknüpfung und durchgängige Komponenteninstanzen in diesen importierten Frames sind noch ausstehend. Figma hat die Imports erfolgreich bestätigt. Die ersten Hauptansichten wurden als Figma-Screenshots geprüft und die importierten Designboards lokal auf sichtbare Inhalte geprüft, eine vollständige Figma-Endabnahme steht aus. [Figma-Limits](https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/)

## Prüfbare Funktionsabdeckung

| Bestehender Umfang | Designreferenz | Abnahme im zukünftigen Produkt |
|---|---|---|
| Rundtour, A–B, Distanz 5–250 km, alle vier Fahrradtypen und Routerfähigkeiten | P01–P06, X13, X17 | Reale Planung, aktive Profilkarten, grundlegende und erweiterte Eingaben, Berechnungsabbruch und Fehlersicherheit. |
| Suche, Kartenauswahl, Start/Ziel und Home-Punkt | P02–P06, A03 | Suchtext getrennt vom ausgewählten Punkt; Home verwenden, speichern, ändern, entfernen; Kartenwahl ohne Verlust der Eingaben. Standortwahl ist eine zusätzliche Designidee. |
| Routenwünsche, persönliche Defaults, Versorgung vorauswählen | P04, A03, R06 | Alle bisherigen Werte und Grenzen, persönliche Geschwindigkeit samt tatsächlicher Zeitberechnung, Kategorien unabhängig anwählbar. |
| Karte, gespeichert angezeigte Linien, Zoom, Kompass, Kamera, Panelgriff | R01, R04, W04–W05, DT01 | Kartenkontrollen und Attribution erreichbar, Auswahl gespeicherter Linien, Rückkehr zum vorherigen Panel. |
| Direkte Linienbearbeitung, Wegpunktliste, Einfügen/Ersetzen/Verschieben/Umsortieren/Entfernen | W01–W09, X14 | Gemeinsam genutzter Edit-Vertrag, Formpunkt und Via unterscheiden, generierte Anker und Limit 20 schützen, explizite Einfügeposition bei Rundtour. |
| Stoppvorschau, Rückgängig/Wiederholen | W07–W08, S03–S04, S07 | Alter vollständiger Verlauf bleibt bis zur Übernahme sichtbar und wiederherstellbar. 20 Undo-Schritte erhalten. Lokaler Umweg verändert nur betroffene Koordinaten. |
| Kennzahlen, Höhenprofil, Abstieg, Steigungslegende/Marker, erkannte Anstiege | R01–R06, X07 | Reale Daten vollständig, Kartenauswahl synchron, interaktiver Profilcursor und Tastaturnutzung, unbekannte Werte korrekt. |
| Befestigter Untergrund, geschätzter Radweganteil, Warnungen, Router, Quelle, Datenstand/Konfidenz | R02, R05–R06, X07, DT01 | Herkunft, Graphversion und Analysezeit vollständig; keine erfundenen Höhen/Segmente bei fehlender Analyse. |
| Versorgungskategorien, Layer, Trefferliste, 500-m-Korridor, Quellen und Details | S01–S07, X08 | Mehrfachauswahl, Map-Layer separat, Treffercap und leerer Zustand, OSM-Link, Öffnungsstatus, Datenstand, Importzeit, Zugang und Wasserhinweis. Umweg in km/min ohne Pause, letzte Meter. |
| Route benennen/beschreiben, speichern und wieder öffnen | R03, L01–L03, X09, X12 | Namens-/Beschreibungslimits, aktueller Revisionsstatus, lokale / anonyme Cloud- / Konto-Speicherzustände, Fehler/Retry, Race beim Speichern. |
| Bibliothek, Suche, Filter, Favoriten, sortieren, Vorschau, löschen, duplizieren | L01, L03, L07–L08, X10, X16 | Alle Filter und Sortierungen, Favorit, Kopie, Löschbestätigung, gespeicherte Linien auf Karte, leer und keine Treffer. |
| Versionen, Konflikte, Teilen und geteilter Screen | L04–L06, L09–L10, X05 | Versionswiederherstellung, Kopie bei Konflikt, Link erstellen/kopieren/widerrufen, öffentliche Route mit Details und GPX, Datenschutztext. |
| Auth, Konto, Home, Defaults, Datenexport, Löschung | A01–A10, X18 | Gastplanung, bestätigte E-Mail, Passwortreset/-änderung, Login/Logout, korrektes Claiming anonymer Routen, Kontoidentität und RLS, Datenexport und bestätigte Löschung. |
| GPX, Entwurfswiederherstellung, Verwerfen, Fehler/Retries | X01–X09, X11–X12, X15, X17 | Genauigkeit der Trackdaten, Originalgeometrie schützen, Recovery nach Reload, sichere Abbrüche und vollständige Routensnapshots, passende Fehlercodes. |
| Fahrmodus | D01–D04 | GPS-Freigabe, Genauigkeit, Restdistanz/-anstieg/-zeit, Fortschritt, Zentrieren, Pause/Fortsetzen, Abbruch, GPS-Fehler/Offroute, Wake Lock und Abbruch bei Kontowechsel. |
| Sprache, Theme, Hilfe/Onboarding, Lizenz, PWA und Offline | A04–A06, X15 | DE/EN vollständig; Hell/Dunkel; bestehende Anleitung und Skip/Zurück/Weiter, Lizenz/Attribution, installierbare PWA, Updateschutz, Offline-Grenzen. |

Die Tabelle dokumentiert den vorgesehenen Platz und den Prüfauftrag. Ein dargestellter Screen ist noch keine implementierte Funktion oder bestandene Produktprüfung. Das bestehende [Ideenregister](PRODUKTVISION_UND_IDEENREGISTER.md) bewahrt die zukünftigen Ausbaustufen.

## Nächste Designiteration

1. Figma-Frames im Detail visuell abnehmen. Schwerpunkt ist die erste Route, der direkte Wechsel zwischen Karte und Wegpunkten, die Stoppvorschau und die Lesbarkeit von Höhenprofil und Warnungen. Die aktuelle Designrichtung bleibt mit Velvetia-Farben, Marke und vier Fahrradkarten erhalten.
2. Designsystem vervollständigen und importierte Screens mit Komponenteninstanzen verbinden. Kartenhintergrund und Controls trennen; die Karte ist in Figma ein repräsentativer Kartenausschnitt. Im Produkt muss sie interaktiv bleiben. Kompakte, Standard- und erweiterte Panelzustände sowie 320/430 px, Querformat und Desktop präzisieren. Alle Bedienflächen und Fokus-/Fehlerzustände prüfen.
3. Native Figma-Prototypverbindungen für Planung, Suche, Karte, Bearbeitung, Vorschau, Verwerfen/Übernehmen, Undo/Redo, Versorgung, Speichern/Bibliothek und Fahrmodus fertigstellen. Das Design mit echten Nutzungsaufgaben aus dem UX-Konzept testen. Bedingte Zustände, Routing und Kontoauthentifizierung werden später durch Produktlogik und bestehende Tests belegt.
4. Die lokal implementierte V1 anhand der Funktionsübersicht und konkreter Testaufgaben gemeinsam abnehmen. Die nächsten Produktiterationen mit den Erkenntnissen aus der Nutzung präzisieren. Die Tabelle dient bei jedem Schritt als Abnahmegrundlage. Kein Store- oder Beta-Publish im Rahmen dieser Designiteration.

## Lokale Referenzen

- Interaktiver Entwurf: `http://localhost:3010/`
- Ergänzende Screens: `http://localhost:3010/figma-continuation.html`
- Detailübersicht: `http://localhost:3010/figma-detail-review.html`
- Figma-Zwischenstand samt Frame- und Komponenten-IDs: `.data/ux-research/figma/state.json` (lokale Arbeitsdatei, vom Git ausgeschlossen)

