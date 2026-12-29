## 4.7.3b1

- PV, Hausverbrauch, Netzbezug und Einspeisung: Gültige zugeordnete Tageszähler haben Vorrang. Fehlen sie, wird ausschließlich die bisher aufgezeichnete Energie aus SQLite angezeigt.
- Die Summe verwendet vollständige Messminuten seit lokaler Mitternacht einschließlich der bereits abgeschlossenen Minuten der laufenden Stunde. Lücken werden gekennzeichnet; keine Hochrechnung, keine Prognosewerte. Vorzeichen, DC-Verluste und bereits aufgezeichnete Hybrid-Schätzwerte werden berücksichtigt.
- Neue Diagnose „Tageswerte · Quelle“ zeigt die verwendeten Entitäten, die Datenquelle und Messabdeckung. Tageswerte werden mit zwei Nachkommastellen angezeigt.
- Das bestehende Datenbankschema, die Aufzeichnung und das Prognosetraining bleiben unverändert.

## 4.7.2

Diese stabile Version übernimmt den Funktionsstand von 4.7.2 Beta 3.

- Geführte Ersteinrichtung in acht Schritten mit Live-Prüfung, Zusammenfassung und kopierbaren Template-Beispielen.
- Reine PV-Quellen können im Ruhemodus nachts „nicht verfügbar“ als 0 W behandeln. Diese Option kann nächtliche Sensorausfälle verdecken.
- „Hybrid AC mit Batteriekorrektur“ schätzt die PV-Leistung aus dem gemeinsamen AC-Ausgang und den zugeordneten Speicherleistungen. Bei fehlenden oder widersprüchlichen Messungen bleiben Lücken.
- Ladezustand und Speicherleistung erscheinen in getrennten Kacheln. Bei Dunkelheit weist das Dashboard auf mögliche Verwechslungen von PV und Batterieentladung hin.
- Die Hybrid-Schätzwerte werden separat für Verlauf und Training aufgezeichnet. Rohdaten und frühere Revisionen bleiben erhalten. Alte Messwerte werden nicht rückwirkend korrigiert.

Nach dem Update Home Assistant neu starten und das Dashboard vollständig neu laden.

## 4.7.2b3

- Neue Messart Hybrid AC mit Batteriekorrektur für saldierte AC-Ausgänge. Verknüpfte AC- und DC-Speicher, beide Energieflussrichtungen, direkte DC-Ladung sowie getrennte Lade- und Entladeentitäten berücksichtigt.
- Hybrid-Schätzung ausdrücklich als angenäherte PV-Leistung gekennzeichnet. Bei fehlenden, veralteten oder stark widersprüchlichen Werten bleibt eine Datenlücke. Reine PV-Sensoren unverändert.
- Pro Messdefinition getrennte PV-Schätzreihe in der vorhandenen SQLite-Leistungstabelle. Rohwerte und frühere Revisionen bleiben erhalten; keine nachträgliche Umdeutung gemischter Messwerte. Prognosevergleich und Lernen nutzen die neue Reihe.
- Separate Kacheln für Ladezustand und saldierte Speicherleistung als AC-Äquivalent.
- Plausibilitätswarnung bei positiver reiner PV-Messung während Dunkelheit und Entladung eines zugeordneten Speichers. DE/EN How-to und Einrichtungsdialog ergänzt.

## 4.7.2b2

- PV-Erzeugungsquellen → PV-Ruhemodus → Nachts „nicht verfügbar“ als 0 W werten. Optional für reine PV-Leistung. Bei Sonnenhöhe ≤ 0° zählt der Optimierer unavailable als angenommenen Nullwert in Anzeige und Minutenaufzeichnung. Ein Ausfall ist dann nachts nicht erkennbar. Fehlende Entitäten, unknown und Tageswerte bleiben unverändert. Home-Assistant-Templates benötigen eine eigene Behandlung.

## 4.7.2b1

- Geführte Ersteinrichtung in acht Schritten auf Basis des bestehenden Anlageneditors. Import, erweiterter Editor und Entwurf bleiben verfügbar.
- Reine DC-Eingänge im Wechselrichter-Assistenten, bestätigbare Vorschläge für Hybrid-Zuordnung und Speicher sowie deutlichere Sensorhinweise.
- Live-Plausibilitätsprüfung und Zusammenfassung vor dem zentralen Speichern. Keine automatische Korrektur von Messwerten oder bestehenden Profilen.
- Kopierbarer How-to-Text und kopierbare Jinja-Beispiele für AC-/DC-PV, Hausleistung, Tagesbilanz, Netzrichtungen und Helper. Deutsch und Englisch.
- Keine Änderung an Aufzeichnung, SQLite, Prognoseberechnung oder Trainingslogik. Öffentliche Testversion auf dev, Stable bleibt 4.7.1.

## 4.7.1

- Direkter Admin-Zugang über **Anlage bearbeiten** und Startseite mit Einrichtung, JSON-Import und How-to.
- Nach dem zentralen Speichern öffnet sich die Übersicht. Sie zeigt den Aufbau des Verbrauchsprofils und blendet Speicherdiagramme bei Anlagen ohne aktiven Akku aus.
- Inbetriebnahmeassistent mit vier Prüfschritten, Bilanzhinweisen und direkter Hilfe. Keine automatische Änderung der Messwerte.
- Bestehende Anlagenprofile und Datenbanken bleiben erhalten. Nach dem Update die Oberfläche vollständig neu laden.

## 4.7.0

- Automatische Installation der Karte unter www/community/pv-optimierer, Registrierung der Ressource im Speichermodus und eigenes Dashboard in der Seitenleiste.
- Bestehende Dashboards behalten Vorrang bei gleichem Titel oder Pfad. YAML-Ressourcen bleiben manuell verwaltet.
- Herstellerneutrale Sensorhilfe in Deutsch und Englisch, Beispiele für unterschiedliche Speicheranschlüsse und Schnellcheck der Leistungsbilanz.
- Vor dem Update sichern. Nach dem Update die Oberfläche vollständig neu laden. Hinweise in der README beachten.

## 4.6.1

- Gemeinsame Installation von Integration und Dashboard-Karte über ein HACS-Repository.
- Lokale PV-Grafiken für die Integration und eine Vorschau mit Demodaten.
- Zwölf Sprachen für Einrichtung und Optionen. Zusätzliche Kartenbeschriftungen in sechs Sprachen.
- Der auf iOS bestätigte Scrolltest 1 ist enthalten. Aktualisierungen während der Bewegung werden gebündelt.
- Enthält die Wetterüberwachung, Sensortoleranz und Erkennung möglicher BMS-Läufe aus 4.6.0.

Beim Update die alte Dashboard-Ressource durch `/pv_optimizer/pv-optimierer.js?v=4.6.1` ersetzen. Bestehendes Profil und SQLite-Datei behalten. Die [Installationsanleitung](https://github.com/lukastripp/pv-optimierer-ha#installation) enthält die einzelnen Schritte.
