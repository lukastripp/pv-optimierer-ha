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
