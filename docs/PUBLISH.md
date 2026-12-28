# Versionen veröffentlichen

Das Repository [lukastripp/pv-optimierer-ha](https://github.com/lukastripp/pv-optimierer-ha) enthält die vollständige Integration und die Karte. Eine Installation über ein benutzerdefiniertes HACS-Repository funktioniert auch über den Hauptzweig. Eine Aufnahme in den HACS-Standardkatalog ist ein eigener Vorgang.

## Lokale Prüfung

Im Projektordner mit Python 3.12 und Node 22 die Tests und anschließend den Paketbau ausführen.

```bash
bash scripts/check.sh
python3 scripts/publish.py
```

Der zweite Befehl erzeugt ausschließlich die installierbaren Dateien unter custom_components. Unter Windows funktioniert auch `py -3 scripts/publish.py`. Private Konfiguration, Datenbanken, Sicherungen und API-Schlüssel gehören weder ins ZIP noch ins Repository.

## Release anlegen

1. Versionsnummer in manifest.json, Backend, Karte, Tests und Ressourcen-URL angleichen. CHANGELOG.md aktualisieren und neue Dateien in RELEASE_FILES.txt aufnehmen.
2. Geprüfte Änderungen auf main übernehmen. Für die Erstveröffentlichung mit der Commit-Nachricht „Release PV Optimierer 4.6.1“ startet der Release-Job nach den Tests automatisch.
3. Für spätere Releases unter GitHub → Actions → Check integration → Run workflow den Zweig main auswählen. Der manuelle Start veröffentlicht die im Manifest genannte Version nach erfolgreichen Tests. Bereits bestehende Releases werden nicht überschrieben.
4. Unter Releases das angehängte ZIP und in HACS das Update prüfen. Als Social Preview unter Settings → General kann docs/dashboard.png verwendet werden.

Alternativ auf einem sauberen Klon des aktuellen main mit angemeldeter GitHub CLI `python3 scripts/publish.py --publish` ausführen. Dazu ist Schreibzugriff auf das Repository erforderlich. Die Anmeldung über GitHub CLI erfolgt lokal per `gh auth login`.
