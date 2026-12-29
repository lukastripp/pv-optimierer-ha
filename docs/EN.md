# PV Optimierer for Home Assistant

Estimate solar production, household demand and battery reserves. Compare forecasts with measurements, explore up to 14 days of solar forecasts and identify one-, two- or three-hour windows for flexible loads. The integration supports multiple roof orientations, inverter types, AC and DC storage, configurable conversion losses and local SQLite diagnostics. It does not control devices.

![Dashboard with simulated readings](dashboard.png)

## Setup assistant

Open **Diagnostics → Setup assistant**. Check readings, PV and batteries, grid balance and forecast coverage. Use the How-to links for guidance. Recheck warnings under steady load with an independent home meter. Balance tolerance is the greater of 150 W or 10% of peak absolute power across PV, load and grid in the current sample. The assistant makes no changes. For YAML resources use `?v=4.7.2b2`.

## Install

1. Use Home Assistant 2026.3 or later. [Open in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=lukastripp&repository=pv-optimierer-ha&category=integration) to open the Marketplace (2026.11 or later) or HACS (older versions). Alternatively:
   - **2026.11 or later:** Go to Settings → Marketplace → **Add from link** and add `lukastripp/pv-optimierer-ha`. Connect GitHub in the Marketplace when prompted; a connection is required to add custom repositories. Open PV Optimierer and install it.
   - **2026.3–2026.10:** In HACS, add `https://github.com/lukastripp/pv-optimierer-ha` as a custom **Integration** repository and download PV Optimierer.
   - **Manual:** Copy the release folder `custom_components/pv_optimizer` into `/config/custom_components/`.
2. Restart Home Assistant and add **PV Optimierer** under Settings → Devices & services. Keep any existing entry.
3. **Version 4.7.0** automatically copies the JS to `/config/www/community/pv-optimierer/pv-optimierer.js`, registers a module in storage mode and adds a sidebar dashboard unless the title or path is taken. Reload the frontend. With YAML resources configure `/local/community/pv-optimierer/pv-optimierer.js?v=4.7.2b2` as a module yourself and restart HA. If www was newly created, restart once more to enable /local. Keep only one version of the card.
4. **Version 4.6.1** only. Register `/pv_optimizer/pv-optimierer.js?v=4.6.1` once as a JavaScript module under Settings → Dashboards → Resources. Replace any previous local resource. Reload the frontend.
5. To use your own dashboard add a `custom:pv-optimierer` card. Set `pv_language: en` for English. As administrator select **Start setup**, **Import configuration** for a JSON draft, or **Edit PV system** for an existing profile. Configure site, arrays, inverters and meters. **Save & sync** applies the central settings and returns to the dashboard. Reload the frontend if the card is missing after an update.

Use PV-only power and home load in W or kW. A hybrid inverter's net AC output may include battery power. Configure it separately for home balance. Positive grid import and negative export are the default. Separate grid meters are supported. Add battery power, SOC and usable capacity for storage projections. Forecasts depend on history and weather coverage.

Back up Home Assistant and preserve `/config/pv_optimizer.sqlite3` across updates. All cards use the same site profile. The local database contains sensitive measurement history. The weather service receives coordinates and panel geometry. Weather by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Maintained by [@lukastripp](https://github.com/lukastripp) · [MIT](../LICENSE)


## 4.7.2 beta

Select Start setup for the eight-step guided editor or retain the draft in the advanced editor. Review DC inputs, hybrid inclusion, optional storage and grid polarity before applying suggestions. Live checks run on the unsaved draft, followed by a final review. Only Save & sync commits the profile. The How-to includes selectable text and copyable neutral Jinja examples for power, daily yield, home load, and grid directions. Mixed DC and AC raw energy must not be assigned as a whole-site AC counter. No changes to recording, SQLite, forecasting or training. In the Marketplace, open the PV Optimierer device page under Settings → Devices & services → Marketplace, enable the Pre-release entity, then turn on its switch. In HACS, show pre-releases if necessary. Select v4.7.2b2, back up first, restart HA and reload the frontend.


## 4.7.2b2

PV generation sources → PV idle mode → Treat unavailable as 0 W at night. Optional for PV power only. At solar elevation ≤ 0°, unavailable counts as an inferred zero in live views and minute history. This can hide nighttime outages. Missing entities, unknown and daytime readings are unaffected. External HA templates need separate handling.
