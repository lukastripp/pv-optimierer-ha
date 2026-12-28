# PV Optimierer for Home Assistant

Estimate solar production, household demand and battery reserves. Compare forecasts with measurements, explore up to 14 days of solar forecasts and identify one-, two- or three-hour windows for flexible loads. The integration supports multiple roof orientations, inverter types, AC and DC storage, configurable conversion losses and local SQLite diagnostics. It does not control devices.

![Dashboard with simulated readings](dashboard.png)

## Install

1. Use Home Assistant 2026.3 or later. [Open in HACS](https://my.home-assistant.io/redirect/hacs_repository/?owner=lukastripp&repository=pv-optimierer-ha&category=integration) or add `https://github.com/lukastripp/pv-optimierer-ha` as a custom **Integration** repository. Download PV Optimierer. For manual installation, copy the release folder `custom_components/pv_optimizer` into `/config/custom_components/`.
2. Restart Home Assistant and add **PV Optimierer** under Settings → Devices & services. Keep any existing entry.
3. Register `/pv_optimizer/pv-optimierer.js?v=4.6.1` once as a JavaScript module under Settings → Dashboards → Resources. Replace any previous local resource. Reload the frontend.
4. Add a `custom:pv-optimierer` card. Set `pv_language: en` for English. Configure site, arrays, inverters and sensors in the editor. Save and sync, then save the card.

Use PV-only power and home load in W or kW. A hybrid inverter's net AC output may include battery power. Configure it separately for home balance. Positive grid import and negative export are the default. Separate grid meters are supported. Add battery power, SOC and usable capacity for storage projections. Forecasts depend on history and weather coverage.

Back up Home Assistant and preserve `/config/pv_optimizer.sqlite3` across updates. All cards use the same site profile. The local database contains sensitive measurement history. The weather service receives coordinates and panel geometry. Weather by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Maintained by [@lukastripp](https://github.com/lukastripp) · [MIT](../LICENSE)
