# Vercel-Testdeployment

Velvetia kann ohne zusätzliche Infrastruktur als öffentliches Testdeployment auf Vercel laufen. Die Anwendung verwendet dafür den öffentlichen FOSSGIS-OSM-Fahrradrouter und das Höhenprofil des Schweizer Geoportals. Die Geometrie folgt damit dem realen Wegenetz; der synthetische Preview-Router wird im Vercel-Deployment nicht verwendet.

Der öffentliche Router ist ein fair-use Testdienst: maximal eine Anfrage pro Sekunde, kein Scraping und keine starke Nutzung. Velvetia drosselt seine Anfragen innerhalb einer Serverinstanz. Für einen grösseren öffentlichen Betrieb bleibt eine eigene Valhalla-Instanz erforderlich.

## Deployment über GitHub

1. Im Vercel-Dashboard **Add New → Project** wählen.
2. Das GitHub-Repository `brxic/velvetica` importieren.
3. Als Framework wird automatisch **Next.js** erkannt.
4. Root Directory auf `.` belassen.
5. Für das erste Testdeployment sind keine Environment Variables erforderlich.
6. **Deploy** wählen.

Vercel verwendet Node.js 24 und baut das Projekt mit `npm run build`. Neue Commits auf `main` erzeugen anschliessend automatisch neue Production Deployments; andere Branches und Pull Requests erhalten Preview Deployments.

Velvetia verwendet auf Vercel bewusst die native Next.js-Ausgabe. `output: "standalone"` darf nicht aktiviert werden: Diese Ausgabe ist für selbst gehostete Docker-Images gedacht und kollidiert mit Vercels eigener Next.js-Trace- und Function-Erzeugung.

## Kontrolle nach dem Deployment

Folgende Seiten beziehungsweise Abläufe prüfen:

- `/` lädt Karte und Velvetia-Oberfläche.
- `/api/health` antwortet mit HTTP 200 und `status: "healthy"`.
- Im Health-Ergebnis steht Routing auf `up`; Datenbank und Cache bleiben ohne externe Konfiguration `disabled`.
- Ein Startpunkt kann gesucht oder auf der Karte gesetzt werden.
- Eine strassengenaue OSM-Fahrradroute kann geplant, verändert, gespeichert und als GPX exportiert werden.
- Das Favicon erscheint im Browser-Tab.

## Eigene Valhalla-Instanz verwenden

Sobald eine öffentlich und geschützt erreichbare Valhalla-Instanz existiert, in **Project Settings → Environment Variables** für Preview und Production setzen:

```dotenv
ROUTING_PROVIDER=valhalla
VALHALLA_URL=https://routing.example.ch
ROUTING_FALLBACK=none
```

Danach neu deployen. `VALHALLA_URL` ist serverseitig und wird nicht an den Browser ausgeliefert. Die Routinginstanz sollte HTTPS, Zugriffsschutz, Rate Limits und Monitoring besitzen. Der Vercel-Standard ist `ROUTING_PROVIDER=ors` und `ROUTING_FALLBACK=none` aus `.env.production`; mindestens `ORS_API_KEY` muss konfiguriert sein.

Für das Testdeployment nicht die lokalen Adressen `localhost:8002`, `localhost:5432` oder `localhost:6379` eintragen: Auf Vercel bezeichnet `localhost` immer die jeweilige isolierte Function und nicht den Entwicklungsrechner.

## Datenbank und Redis

Ohne `DATABASE_URL` speichert Velvetia Routen nur im `localStorage` dieses Browsers. Wird dieser Speicher gelöscht oder blockiert, sind diese Kopien nicht mehr verfügbar. Wichtige Routen zusätzlich als GPX exportieren. Mit einer TLS-gesicherten, PostGIS-fähigen `DATABASE_URL` stehen serverseitige Synchronisierung und Versionshistorie zur Verfügung. Das Schema wird beim ersten Zugriff eingerichtet; erneute Aufrufe legen vorhandene Tabellen nicht neu an. Die Routenbibliothek zeigt den verwendeten Speicherstatus.

Ohne Supabase verwendet die Besitztrennung eine anonyme HttpOnly-Browser-ID. Mit Supabase Auth werden bestehende anonyme Routen beim ersten Login automatisch übernommen und danach geräteübergreifend dem verifizierten Benutzerkonto zugeordnet. Auch der persönliche Home-Punkt wird über die verifizierte Supabase-Benutzer-ID gespeichert. Für den Transaction Pooler muss die `DATABASE_URL` mit `?uselibpqcompat=true&sslmode=require` enden. Die vollständige Einrichtung inklusive PostGIS-Migration, RLS, E-Mail-/Passwort-Templates und Vercel-Variablen steht in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md). `REDIS_URL` bleibt für das Testdeployment optional.

## CLI-Alternative

Wenn die Vercel CLI installiert ist:

```powershell
npx vercel@latest link
npx vercel@latest deploy
```

Für ein Production Deployment:

```powershell
npx vercel@latest deploy --prod
```

Lokale Secrets und die Docker-/Valhalla-Daten sind über `.vercelignore` vom CLI-Upload ausgeschlossen.

## Spezialisiertes Routing mit MTB und Schweizer Zusatzdaten

Der vollständige Routingbetrieb benötigt einen langlebigen Dienst für Valhalla und die rund 300 MB umfassenden Weg-/Netz-/Sperrungsdaten. Das Image kann mit `docker build -f infrastructure/routing-service/Dockerfile -t velvetia-routing-service .` gebaut werden. Das Compose-Beispiel unter `infrastructure/routing-service/compose.yaml` hält Valhalla im internen Netzwerk und veröffentlicht den Anwendungsdienst ausschliesslich auf Loopback-Port 8300. Ein TLS-Reverse-Proxy mit Rate-Limits stellt die beiden Routing-Endpunkte `/api/routes/plan` und `/api/health` bereit. Die Planungsanfrage benötigt einen serverseitigen Bearer-Token. Die produktive Anwendung erhält keine Routing-Datendateien und keinen direkten Zugang zum Rohrouter.

Vor der ersten Umschaltung sind folgende Dateien aus derselben getesteten Graphversion bereitzustellen:

- Valhalla-Graph, Admin-/Zeitzonendaten und lokales Höhenmodell (Graph-Verzeichnis unter `VALHALLA_DATA_DIR`).
- `osm-ways.sqlite` aus `infrastructure/poi/build-routing-way-index.py`, erzeugt mit der tatsächlichen `tileset_last_modified`-Graphversion.
- `mountainbikeland.gpkg`, `veloland.gpkg` und beide `*-closures.json` im Verzeichnis `ROUTING_DATA_DIR`. Mit `ROUTING_SWISS_DATA_DIR=/pfad/zu/daten node scripts/refresh-swiss-routing-data.mjs --networks` initial beziehen. Sperrungsdateien regelmässig erneuern (z. B. stündlich per systemd-Timer), Netzdateien nach Quellenaktualisierung. Aktualisiert werden geprüfte Dateien über atomare Umbenennung. Der Router verwendet höchstens 48 Stunden alte Sperrungsdaten.

Für Vercel nach erfolgreicher Abnahme der dedizierten Instanz:

```dotenv
ROUTING_PROVIDER=remote
ROUTING_REMOTE_URL=https://routing.example.ch
ROUTING_REMOTE_TOKEN=<gleicher Server-Token>
ROUTING_FALLBACK=none
```

Routing über den dedizierten Dienst erlaubt den vollständigen neuen Funktionsumfang. Vor der Produktion den Referenzkorpus gegen einen lokalen oder privaten Testendpunkt des künftigen Hosts prüfen, Graph- und Datenversionen vergleichen und insbesondere Authentifizierung, Antwortzeiten, Ausfälle und MTB-Schwierigkeiten kontrollieren.

## Kostenlose Hosted-Alternative mit openrouteservice (HeiGIT)

Velvetia unterstützt alternativ den gehosteten Routingdienst unter `https://api.heigit.org/openrouteservice`. Vercel und Supabase bleiben die einzigen selbst konfigurierten Plattformen. Der kostenlose API-Key wird unter [HeiGIT Account](https://account.heigit.org/signup) nach der Registrierung erstellt. Die App verwendet den Key ausschliesslich im serverseitigen Routingadapter. Keine `NEXT_PUBLIC_`-Variable verwenden.

Lokal in `.env.local`, für die Cloud als Vercel-Projektvariablen (zunächst Preview):

```dotenv
ROUTING_PROVIDER=ors
ORS_API_KEY=<Standard-API-Key>
ROUTING_FALLBACK=none
```

Der Build erstellt bei `ROUTING_PROVIDER=ors` zwei kompakte, schreibgeschützte SQLite-Datensätze aus den offiziellen GeoPackages. Die Wegtabellen mit Raumindex und Datenstand werden nach `routing-assets/` generiert und in die Routingfunktion aufgenommen (keine grossen Dateien in Git). Die amtlichen Sperrungsfeeds werden zur Laufzeit geladen und maximal 15 Minuten pro Prozess zwischengespeichert. Eine fehlende Datenquelle wird angezeigt. Für den lokalen Live-Test können die vorhandenen vollständigen GeoPackages über `ROUTING_SWISS_DATA_DIR` weiterverwendet werden. Für Vercel diese Variable nicht setzen, damit die Build-Datensätze verwendet werden.

Die kostenlose Standard-API stellt aktuell 2'000 Directions-Anfragen pro Tag und 40 pro Minute bereit. Eine automatische Runde benötigt maximal sechs Anfragen; A–B-Planungen üblicherweise eine, bei Sperrungen oder kurzen Schiebeabschnitten bis zu drei. Bei erschöpftem Kontingent wird eine verständliche Meldung angezeigt. Längere Rundtouren (>100 km) werden mit expliziten Ankern berechnet. Der lokale Abnahmekorpus berücksichtigt den Minutenrahmen:

```sh
npm run test:routing:live -- --all --hosted-ors --output=.data/routing-ors-qa
```

Die Quelle und tatsächliche ORS-Graph-/OSM-Version werden in den Routendetails gespeichert. MTB-Schwierigkeiten werden aus den gelieferten Trail-Daten geprüft. ROAD, MTB und Regular sind native ORS-Profile, Gravel verwendet das MTB-Profil mit konservativer Trail-Auswertung, City/Touring das Regular-Profil. Nicht alle Valhalla-Kostenparameter und OSM-Originalattribute stehen über die öffentliche API zur Verfügung. Die Umstellung erfolgt erst nach Abnahme, inklusive Vergleich der Routenqualität, API-Kontingent und Vercel-Build.
