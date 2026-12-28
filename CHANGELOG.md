## 4.7.1b2

- Beta 2 auf Basis von Stable 4.7.0. Inbetriebnahmeassistent unter Diagnose mit vier Schritten und direkten How-to-Verweisen.
- Automatische Prüfung von Messwerten, Einheiten, Mehrfachzuordnungen, Netzrichtung, möglicher Doppelzählung bei Speicherladung und Prognosegrundlagen.
- Keine Änderung am Datenbankschema oder an der Anlagenkonfiguration.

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
