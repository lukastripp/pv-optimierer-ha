# Mitwirken

Projektleitung und Hauptentwickler ist [@lukastripp](https://github.com/lukastripp).

Fehlermeldungen bitte mit Backend- und Kartenversion, HA-Version, Browser oder App, reproduzierbaren Schritten und erwartetem Verhalten einreichen. Standort, Entitätsnamen und private Messdaten vorher entfernen. Sicherheitsprobleme bitte vertraulich melden.

Für Änderungen einen eigenen Branch auf Basis von `dev` verwenden und Pull Requests an `dev` richten. `main` ist für stabile Stände vorgesehen. Siehe [Veröffentlichung](docs/PUBLISH.md). Im Projektstamm mit Python 3.12 und Node 22 oder neuer `bash scripts/check.sh` ausführen. Die Tests verwenden simulierte HA-Schnittstellen. Die optionalen Browserprüfungen in tests erfordern Playwright und Chromium.

Die HA-Sprachdateien unter custom_components/pv_optimizer/translations folgen der Struktur von strings.json. Kartenübersetzungen liegen in der JavaScript-Datei unter frontend. Neue Übersetzungen mit automatischer und manueller Sprachauswahl prüfen. Für neue Dateien RELEASE_FILES.txt ergänzen. Beiträge erfolgen unter MIT.
