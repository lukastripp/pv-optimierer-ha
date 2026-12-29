# PV Optimierer

[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2026.3%2B-03a9f4)](https://www.home-assistant.io/)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-Custom%20repository-41bdf5)](https://my.home-assistant.io/redirect/hacs_repository/?owner=lukastripp&repository=pv-optimierer-ha&category=integration)
[![MIT](https://img.shields.io/badge/License-MIT-28a78a)](LICENSE)

**Wann reicht der Solarstrom für die Waschmaschine, und wie lange hält der Speicher?** PV Optimierer verbindet Messwerte aus Home Assistant mit Wetterdaten und dem Verbrauchsprofil des Haushalts. Die Karte zeigt die erwartete Erzeugung, den verbleibenden Bedarf und geeignete Zeitfenster für flexible Verbraucher.

[English guide](docs/EN.md) · [Änderungen](CHANGELOG.md) · [Veröffentlichung](docs/PUBLISH.md) · [Mitwirken](CONTRIBUTING.md)

[Aktuelle stabile Version](https://github.com/lukastripp/pv-optimierer-ha/releases/latest) · [Entwicklungszweig dev](https://github.com/lukastripp/pv-optimierer-ha/tree/dev) · [Testpakete](https://github.com/lukastripp/pv-optimierer-ha/actions/workflows/check.yml)

![Dashboard mit Erzeugung, Hausverbrauch, Wetter, Speicher und PV-Zeitfenstern](docs/dashboard.png)

*Beispielansicht mit simulierten Werten. Wetterdaten im Betrieb von [Open-Meteo](https://open-meteo.com/) unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).*

## Inbetriebnahmeassistent

Unter **Diagnose → Inbetriebnahmeassistent** die vier Schritte öffnen. Prüfe Messwerte und Einheiten, Erzeuger und Speicher, Haus- und Netzbilanz sowie Wetter und Verbrauchsprofil. Mit **Weiter** wechselst du den Schritt. **How-to** führt direkt zur passenden Erklärung. Für YAML-Ressourcen die Versionsangabe auf `?v=4.7.3b1` aktualisieren.

Grün bedeutet plausibel, Blau steht für fehlende Prüfvoraussetzungen, Gelb für einen Prüfhinweis und Rot für einen konkreten Konfigurations- oder Messfehler. Für die Hausbilanz gilt der größere Wert aus 150 W und 10 % der höchsten Leistung von PV, Haus und Netz. Vergleiche bei ruhiger Last und zeitgleichen Sensorwerten. Ein aus denselben Messwerten gebildeter Haus-Helfer ist keine unabhängige Kontrolle. Auch unterschiedliche Entitäten können denselben Zähler abbilden. Hinweise auf Doppelzählung, Ladung im Hausverbrauch oder vertauschte Vorzeichen sind deshalb als Gegenprobe gedacht. Es wird nichts geschaltet, gespeichert oder automatisch umkonfiguriert.

## Funktionen

- Erzeugung, Verbrauch, Einspeisung und Bezug mit Tageswerten und Stundenverlauf
- PV-Fenster für eine, zwei oder drei Stunden und Ertragsprognose für bis zu 14 Tage
- Dachflächen mit Neigung, Ausrichtung, Verschattung und Wechselrichterzuordnung
- Mikro-, String- und Hybridwechselrichter, kombinierbare AC- und DC-Messungen und einstellbare Umwandlungsverluste
- Speicherprognose für bis zu 48 Stunden, AC- und DC-Speicher, Reserven und Hinweise auf mögliche Netzladungen
- Wetterkorrektur, Schnee, Prognosearchiv, Lernverlauf über Anlagenrevisionen und lokale SQLite-Diagnose

Die Integration dient der Beobachtung und Planung. Sie sendet keine Schalt- oder Ladebefehle. Zeitfenster und Speicherverlauf sind Schätzungen. Ein gelber Zeitraum kennzeichnet bei fehlendem Überschuss den geringsten prognostizierten Restbedarf.

## Installation

Ab Home Assistant 2026.3. Backend und Dashboard-Karte sind gemeinsam in der Integration enthalten. Eine manuelle Installation ist ebenfalls möglich.

### Über Marketplace oder HACS

1. [Repository in Home Assistant öffnen](https://my.home-assistant.io/redirect/hacs_repository/?owner=lukastripp&repository=pv-optimierer-ha&category=integration). Der Link öffnet ab 2026.11 den Marketplace, bei älteren Versionen HACS. Alternativ:
   - **Ab 2026.11:** Einstellungen → Marketplace → **Per Link hinzufügen** (Add from link). `lukastripp/pv-optimierer-ha` eingeben und hinzufügen. Für benutzerdefinierte Repositories ist eine GitHub-Verbindung im Marketplace erforderlich; Home Assistant führt bei Bedarf durch die Einrichtung.
   - **2026.3–2026.10:** In HACS unter ⋮ → Benutzerdefinierte Repositories die URL `https://github.com/lukastripp/pv-optimierer-ha` hinzufügen. Typ **Integration**.
2. **PV Optimierer** im Marketplace installieren bzw. in HACS herunterladen und Home Assistant neu starten.
3. Unter Einstellungen → Geräte & Dienste → Integration hinzufügen **PV Optimierer** auswählen. Bei einer vorhandenen Einrichtung diesen Schritt überspringen.
4. Ab 4.7.0 die Oberfläche neu laden und **PV Optimierer** in der Seitenleiste öffnen. Für 4.6.1 gilt der manuelle Weg unten.

### Manuell

Das Installations-ZIP aus den [Releases](https://github.com/lukastripp/pv-optimierer-ha/releases) entpacken. Den Ordner `custom_components/pv_optimizer` nach `/config/custom_components/pv_optimizer` kopieren. Die Datei manifest.json muss direkt darin liegen. Home Assistant neu starten und ab Schritt 3 fortfahren.

### Dashboard ab 4.7.0

Das Backend kopiert beim Einrichten die mitgelieferte Karte nach `/config/www/community/pv-optimierer/pv-optimierer.js`. In diesem öffentlichen Ordner liegt nur JavaScript. Keine Konfigurationen oder Sicherungen dort ablegen. Die Integration verwaltet diese Kopie selbst. Änderungen direkt an der Kopie können beim Update verloren gehen.

Im üblichen Speichermodus wird das JavaScript-Modul automatisch registriert. Die Integration richtet eine bearbeitbare Ansicht **PV Optimierer** unter `/pv-optimierer` ein. Ein vorhandenes Dashboard mit demselben Namen oder Pfad hat Vorrang. Bei einem eigenen Dashboard mit anderem Namen kann ein zweiter Eintrag erscheinen. Im Seitenleisten-Editor lässt er sich ausblenden. Bei der Deaktivierung verschwindet das automatisch angelegte Panel. Die gespeicherte Ansicht bleibt beim Neuladen erhalten.

### Erster Start (4.7.2)

1. Im Dashboard als Administrator **Einrichtung starten** wählen oder über **Konfiguration importieren** ein Anlagenprofil als JSON laden. Der Import öffnet einen Entwurf.
2. Acht Schritte führen durch Standort, Wechselrichter und Dachflächen, reine PV-Quellen, optionalen Speicher, Netzanschluss, Hausleistung, Live-Prüfung und Zusammenfassung. Der vorhandene Wechselrichter-Assistent unterstützt auch gruppierte DC-Eingänge. Hybrid- und Speichervorschläge vor dem Übernehmen bestätigen. Der erweiterte Editor bleibt jederzeit zugänglich und behält den Entwurf.
3. **Speichern & synchronisieren** übernimmt die Anlage zentral für alle Karten und öffnet die Übersicht. Kein zweites Speichern in Home Assistant nötig. Unter **Diagnose → Inbetriebnahmeassistent** die Bilanz prüfen.

Später oben **⚙ Anlage bearbeiten** wählen. Der Home-Assistant-Stift bleibt für die Anordnung der Karten und die Kartensprache zuständig. Bei einem Konfigurationsfehler direkt nach Installation oder Update zuerst die Oberfläche vollständig neu laden (am PC Strg + F5).

### Update und Fehlersuche

Home Assistant und `/config/pv_optimizer.sqlite3` vor dem Update sichern. Integration und bestehende Dashboards behalten. Den Programmordner aktualisieren, Home Assistant neu starten und Browser oder App vollständig neu laden. Unter Diagnose die Version und Revision prüfen.

- Wenn `www` beim Start gefehlt hat, wird die mitgelieferte Ressource zunächst direkt über `/pv_optimizer/pv-optimierer.js` geladen. Nach einem weiteren Neustart kommt der Community-Pfad zum Einsatz.
- Bekannte Ressourcen für diese Karte unter `/pv_optimizer/`, `/local/`, `/local/community/pv-optimierer/` und `/hacsfiles/pv-optimierer/` werden im Speichermodus zusammengeführt. Alte JS-Dateien bleiben liegen. Bei eigenen Dateinamen unter Einstellungen → Dashboards → ⋮ → Ressourcen prüfen, dass die Karte nur einmal geladen wird.
- Im YAML-Ressourcenmodus die Ressource selbst als `type: module` eintragen und Home Assistant neu starten. Bei Bedarf denselben Pfad im Speichermodus als JavaScript-Modul ergänzen.

```text
/local/community/pv-optimierer/pv-optimierer.js?v=4.7.3b1
```

Für **Version 4.6.1** unter Ressourcen einmalig `/pv_optimizer/pv-optimierer.js?v=4.6.1` als JavaScript-Modul eintragen. Im eigenen Dashboard die Karte manuell hinzufügen. Das geht auch ab 4.7.0.

```yaml
type: custom:pv-optimierer
pv_language: auto
```

## Beta 4.7.3b1 testen

Aktiviere Pre-Releases in HACS bzw. im Marketplace und wähle 4.7.3b1. Stable bleibt 4.7.2.

Bei fehlenden gültigen Tageszählern zeigt der Optimierer die aufgezeichnete Energie bis zur letzten abgeschlossenen Minute aus SQLite an (≈). Datenlücken sind gekennzeichnet; fehlende Minuten werden nicht hochgerechnet. Gültige Tageszähler haben Vorrang. Unter **Diagnose → Tageswerte · Quelle** werden die ausgewählten Entitäten sowie die Abdeckung angezeigt. Die Datenbank und Prognosen bleiben unverändert.

## Update auf 4.7.2

Vor dem Update eine Sicherung erstellen. In HACS oder im Marketplace **4.7.2** installieren, Home Assistant neu starten und das Dashboard vollständig neu laden. Wer bereits Beta 3 verwendet, kann die vorhandene Konfiguration weiterverwenden.

Unter How-to → Template-Beispiele gibt es kopierbare neutrale Jinja-Vorlagen. Einheiten, Geräteklasse, Zustandsklasse und Zuordnung im PV Optimierer stehen bei jedem Beispiel. DC-Rohwerte und AC-Äquivalent sauber trennen. Hausenergie aus AC-Tageszählern nur bei passenden Messgrenzen und bestätigtem Verhalten während Netzladung berechnen. Bei Unsicherheit Hausleistung integrieren und täglich zählen. Bestehende Profile werden nicht automatisch geändert.

## Sensoren und Datenqualität

| Messung | Einheit | Hinweise |
| --- | --- | --- |
| PV-Erzeugung | W oder kW | Reinen PV-Wert verwenden. Den gemischten AC-Ausgang eines Hybridgeräts separat für die Hausbilanz erfassen. |
| Hausleistung | W oder kW | Möglichst direkt messen, ohne Akkuladung. Alternativ aus vollständiger Leistungsbilanz bestimmen. |
| Netz | W oder kW | Standardmäßig Bezug positiv und Einspeisung negativ. Getrennte Sensoren und andere Vorzeichen sind einstellbar. |
| Speicher | %, W oder kW | SOC und Leistung je Speicher. Kapazität in kWh. Ein AC-Speicher kann unabhängig betrieben werden. |
| Tageszähler | Wh oder kWh | Optional für Bezug, Einspeisung, PV-Ertrag und Hausverbrauch. |

Die Karte enthält Beispiele für Template-Sensoren und Verbrauchszähler. Eine auswertbare Stunde benötigt 45 Messminuten. Fehlende Historie kann die Prognose anfangs verkürzen. Eine geplante Netzladung und ein BMS-Lauf können ähnlich aussehen.

## Sprachen

Die HA-Einrichtung und Optionen sind auf Deutsch, Englisch, Französisch, Spanisch, Italienisch, Niederländisch, Polnisch, Portugiesisch, brasilianischem Portugiesisch, Schwedisch, Dänisch und Tschechisch verfügbar.

Die Karte bietet Deutsch und Englisch sowie übersetzte Navigation, zentrale Anzeigen und wichtige Editorfelder für FR, ES, IT, NL, PL und PT. Weitere Texte und die ausführliche Hilfe stehen für diese Sprachen überwiegend auf Englisch bereit. Meldungen des Backends können deutsch bleiben. `pv_language: auto` folgt der Sprache des HA-Profils. Verfügbare manuelle Werte sind `de`, `en`, `fr`, `es`, `it`, `nl`, `pl`, `pt`.

## Datenschutz

Die eigene Datenbank enthält unter anderem Anlagenprofil, Sensorbezeichnungen, Zeitreihen und Prognosen. Alle Benutzer mit Zugriff auf die Karte können Anlagendaten sehen. Verwaltungsaktionen verlangen Administratorrechte. Bei aktivierten Wetterabfragen erhält Open-Meteo Standortkoordinaten und gegebenenfalls Ausrichtungswinkel über eine Verbindung des HA-Servers. Für den Wetterdienst gelten dessen [Nutzungsbedingungen](https://open-meteo.com/en/terms). Keine Datenbank, Sicherungen, Zugangsdaten oder unbereinigten Diagnoseexporte in GitHub hochladen.

## Projekt

Entwicklung und Pflege durch [@lukastripp](https://github.com/lukastripp). Freie Software unter der [MIT-Lizenz](LICENSE). Unabhängiges Community-Projekt.


## 4.7.2b2

PV-Erzeugungsquellen → PV-Ruhemodus → Nachts „nicht verfügbar“ als 0 W werten. Optional für reine PV-Leistung. Bei Sonnenhöhe ≤ 0° zählt der Optimierer unavailable als angenommenen Nullwert in Anzeige und Minutenaufzeichnung. Ein Ausfall ist dann nachts nicht erkennbar. Fehlende Entitäten, unknown und Tageswerte bleiben unverändert. Home-Assistant-Templates benötigen eine eigene Behandlung.

### Hybrid-Wechselrichter mit gemeinsamem AC-Sensor

Wenn reine PV-Sensoren verfügbar sind, nutze sie (z. B. DC1 + DC2 oder Summe der PV-DC-Eingänge). Ein kombinierter Wert wie Solar Power kann je nach Gerät auch Batterieenergie enthalten. Nur bei fehlender reiner PV-Messung die Messart **Hybrid AC · Batteriekorrektur** wählen.

1. Einen vorzeichenbehafteten AC-Saldo des Wechselrichters je Quelle auswählen. Plus bedeutet AC-Abgabe, Minus AC-Aufnahme. Bei umgekehrtem Vorzeichen die entsprechende Option setzen.
2. Unter Messwerte den Hybrid-AC-Saldo für die Hausbilanz angeben; der gleiche Sensor darf hierfür verwendet werden. Bei mehreren Hybridgeräten muss der Hausbilanz-Saldo alle darin eingeschlossenen Geräte erfassen.
3. Genau einen aktiven Wechselrichter verknüpfen. Unter Speicher alle in diesem Saldo enthaltenen Akkus demselben Wechselrichter zuordnen, Leistungsentität(en) und Kopplung angeben und „Bereits im AC-Saldo enthalten“ bestätigen. Einen unabhängigen AC-Speicher nur zuordnen, wenn sein Fluss tatsächlich im gewählten AC-Messpunkt enthalten ist.
4. Bei DC-Kopplung den Wechselrichter-Wandlungsverlust einstellen (z. B. 3 %). Die Batterieleistung muss an der jeweiligen AC- oder DC-Seite gemessen sein; positive Werte bedeuten Entladung. Der Wirkungsgrad des Speichers wird hier nicht nochmals abgezogen. Bei AC-Speichern wird der gemessene AC-Fluss berücksichtigt.
5. Keine Ruhemodus-Option für einen gemischten Sensor. Ein optionaler Tageszähler muss reine PV-Energie als AC-Äquivalent liefern.

Die Schätzung verwendet zusammengehörige zeitnahe Rohwerte (höchstens 180 s alt, maximal 60 s Zeitversatz). Bei negativer AC-Leistung wird der AC/DC-Wirkungsgrad in Laderichtung berücksichtigt. Bei DC-Ladung direkt aus PV zählt die gespeicherte Energie zum geschätzten PV-Ertrag. Kleine Abweichungen bis 50–150 W bei aktivem Speicher werden als Null toleriert; größere negative Residuen oder fehlende Werte bleiben Datenlücken. Teillast, Eigenverbrauch und Sensorzeitversatz begrenzen die Genauigkeit.

Die Schätzung erscheint als solche in der Anzeige und wird je Minute unter einer separaten internen Kennung `pv_estimate.*` in SQLite geführt. Änderungen von Messpunkt, Kopplung, Vorzeichen oder Verlust erzeugen eine neue Kennung. Rohmessungen, bestehende Revisionen und Prognosearchive bleiben bestehen. Frühere Rohwerte werden nicht nachträglich als geschätzte PV umgedeutet; vor der Umstellung kann die neue PV-Reihe Lücken haben. Training, Vergleich und Archiv verwenden die separat erfasste Schätzung. Die neue Kachel Speicherleistung zeigt den saldierten Speicherfluss als AC-Äquivalent; der Ladezustand ist getrennt sichtbar.
