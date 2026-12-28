# Versionen veröffentlichen

Das Repository [lukastripp/pv-optimierer-ha](https://github.com/lukastripp/pv-optimierer-ha) enthält die vollständige Integration und die Karte. Eine Installation über ein benutzerdefiniertes HACS-Repository funktioniert auch über den Hauptzweig. Eine Aufnahme in den HACS-Standardkatalog ist ein eigener Vorgang.

## Lokale Prüfung

Im Projektordner mit Python 3.12 und Node 22 die Tests und anschließend den Paketbau ausführen.

```bash
bash scripts/check.sh
python3 scripts/publish.py
```

Der zweite Befehl erzeugt ausschließlich die installierbaren Dateien unter custom_components. Unter Windows funktioniert auch `py -3 scripts/publish.py`. Private Konfiguration, Datenbanken, Sicherungen und API-Schlüssel gehören weder ins ZIP noch ins Repository.

## Dev und Stable

| Zweck | Branch | Aktion | Beispiel | Ergebnis |
| --- | --- | --- | --- | --- |
| Testen | dev oder main | check | aktueller Stand | ZIP unter Actions → Artifacts für 14 Tage |
| Öffentliche Testversion | dev | dev | 4.7.0b1 | GitHub-Pre-Release v4.7.0b1 |
| Stabile Version | main | stable | 4.7.0 | GitHub-Release v4.7.0 mit Latest |

Ein Push auf dev oder main startet die Prüfungen und erzeugt bei erfolgreichen Programmtests ein Paket. Der Download des Actions-Artefakts enthält das Installations-ZIP. Beide Zweige sind öffentlich. Ein Push allein veröffentlicht kein Release.

## Eine Testversion bereitstellen

1. Im GitHub-Dateibrowser von main auf [dev](https://github.com/lukastripp/pv-optimierer-ha/tree/dev) wechseln. Unter Add file → Upload files die geänderten Dateien mit ihrer Ordnerstruktur hochladen oder lokal auf dev committen und mit `git push origin dev` übertragen.
2. Für ein öffentliches Pre-Release die nächste freie Version wie `4.7.0b1` in manifest.json, Backend, Karte, Tests und Ressourcen-URL eintragen. CHANGELOG.md mit der Überschrift `## 4.7.0b1` und den Änderungen beginnen. Neue Dateien in RELEASE_FILES.txt aufnehmen.
3. [Actions → Check integration](https://github.com/lukastripp/pv-optimierer-ha/actions/workflows/check.yml) öffnen, **Run workflow** wählen, Branch **dev** und Aktion **dev** einstellen. Noch einmal **Run workflow** drücken. Für weitere Betas die Nummer erhöhen, etwa auf `4.7.0b2`.
4. Unter Releases das Pre-Release und das Installations-ZIP prüfen. Vor Tests Home Assistant und die SQLite-Datenbank sichern. Möglichst eine separate Testinstallation verwenden.

## Stable veröffentlichen

1. Den getesteten Stand für die Freigabe vorbereiten. Den Beta-Zusatz in den Versionsangaben entfernen. Die Änderungen aller Betas oben in CHANGELOG.md unter der endgültigen Versionsnummer zusammenfassen.
2. Den Stand per Pull Request von dev nach main übernehmen. Bei direktem Upload auf main die gleichen Prüfungen abwarten.
3. Unter **Actions → Check integration → Run workflow** den Branch **main** und die Aktion **stable** auswählen und starten. Nach den Programmtests und der HACS-Prüfung wird das Release mit ZIP veröffentlicht. Anschließend den Stand von main mit dev abgleichen.
4. Unter [Releases](https://github.com/lukastripp/pv-optimierer-ha/releases) das neue Latest-Release und in HACS das Update prüfen.

Die Voreinstellung **check** führt nur die Prüfungen und den Paketbau aus. Eine falsche Kombination aus Branch, Aktion und Versionsformat stoppt die Veröffentlichung. Die Zielversion muss über dem letzten Stable-Release liegen. Bereits vergebene Releases bleiben erhalten.
