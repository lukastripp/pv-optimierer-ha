# PV Optimierer for Home Assistant

Estimate solar production, household demand and battery reserves. Compare forecasts with measurements, explore up to 14 days of solar forecasts and identify one-, two- or three-hour windows for flexible loads. The integration supports multiple roof orientations, inverter types, AC and DC storage, configurable conversion losses and local SQLite diagnostics. It does not control devices.

![Dashboard with simulated readings](dashboard.png)

## Setup assistant

Open **Diagnostics → Setup assistant**. Check readings, PV and batteries, grid balance and forecast coverage. Use the How-to links for guidance. Recheck warnings under steady load with an independent home meter. Balance tolerance is the greater of 150 W or 10% of peak absolute power across PV, load and grid in the current sample. The assistant makes no changes. For YAML resources use `?v=4.7.3b1`.

## Install

1. Use Home Assistant 2026.3 or later. [Open in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=lukastripp&repository=pv-optimierer-ha&category=integration) to open the Marketplace (2026.11 or later) or HACS (older versions). Alternatively:
   - **2026.11 or later:** Go to Settings → Marketplace → **Add from link** and add `lukastripp/pv-optimierer-ha`. Connect GitHub in the Marketplace when prompted; a connection is required to add custom repositories. Open PV Optimierer and install it.
   - **2026.3–2026.10:** In HACS, add `https://github.com/lukastripp/pv-optimierer-ha` as a custom **Integration** repository and download PV Optimierer.
   - **Manual:** Copy the release folder `custom_components/pv_optimizer` into `/config/custom_components/`.
2. Restart Home Assistant and add **PV Optimierer** under Settings → Devices & services. Keep any existing entry.
3. **Version 4.7.0** automatically copies the JS to `/config/www/community/pv-optimierer/pv-optimierer.js`, registers a module in storage mode and adds a sidebar dashboard unless the title or path is taken. Reload the frontend. With YAML resources configure `/local/community/pv-optimierer/pv-optimierer.js?v=4.7.3b1` as a module yourself and restart HA. If www was newly created, restart once more to enable /local. Keep only one version of the card.
4. **Version 4.6.1** only. Register `/pv_optimizer/pv-optimierer.js?v=4.6.1` once as a JavaScript module under Settings → Dashboards → Resources. Replace any previous local resource. Reload the frontend.
5. To use your own dashboard add a `custom:pv-optimierer` card. Set `pv_language: en` for English. As administrator select **Start setup**, **Import configuration** for a JSON draft, or **Edit PV system** for an existing profile. Configure site, arrays, inverters and meters. **Save & sync** applies the central settings and returns to the dashboard. Reload the frontend if the card is missing after an update.

Use PV-only power and home load in W or kW. A hybrid inverter's net AC output may include battery power. Configure it separately for home balance. Positive grid import and negative export are the default. Separate grid meters are supported. Add battery power, SOC and usable capacity for storage projections. Forecasts depend on history and weather coverage.

Back up Home Assistant and preserve `/config/pv_optimizer.sqlite3` across updates. All cards use the same site profile. The local database contains sensitive measurement history. The weather service receives coordinates and panel geometry. Weather by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Maintained by [@lukastripp](https://github.com/lukastripp) · [MIT](../LICENSE)


## 4.7.3b1

Enable pre-releases and select 4.7.3b1. The stable version remains 4.7.2. Valid configured daily counters take precedence. When a counter is missing or invalid, the dashboard displays recorded energy from completed minutes since local midnight in SQLite (≈). Gaps are marked; no extrapolation or forecast data. Diagnostics → Daily totals · source identifies the selected sensors and coverage. Recording, database schema and forecast training remain unchanged.

## 4.7.2

Select Start setup for the eight-step guided editor or retain the draft in the advanced editor. Review DC inputs, hybrid inclusion, optional storage and grid polarity before applying suggestions. Live checks run on the unsaved draft, followed by a final review. Only Save & sync commits the profile. The How-to includes selectable text and copyable neutral Jinja examples for power, daily yield, home load, and grid directions. Mixed DC and AC raw energy must not be assigned as a whole-site AC counter. Back up your installation, update to 4.7.2, restart Home Assistant and fully reload the dashboard. Beta 3 profiles can be reused.


## 4.7.2b2

PV generation sources → PV idle mode → Treat unavailable as 0 W at night. Optional for PV power only. At solar elevation ≤ 0°, unavailable counts as an inferred zero in live views and minute history. This can hide nighttime outages. Missing entities, unknown and daytime readings are unaffected. External HA templates need separate handling.

### Hybrid inverter with a shared AC meter

Prefer PV-only sensors when available (e.g. DC1 + DC2 or total PV DC inputs). A combined reading may include battery power. If PV-only measurements are unavailable, select **Hybrid AC · battery correction**.

1. Select one signed net AC meter per source and link exactly one active inverter. Positive is AC output, negative is AC input. Reverse the sign if appropriate.
2. Assign net hybrid AC under Meters too; the same entity may be used. A site-wide AC balance must cover all included hybrid devices.
3. Link every battery within this meter boundary to the same inverter, select its actual AC/DC power meter and coupling, and confirm Included in hybrid AC. Independent AC storage must remain separate unless the raw measurement actually includes it.
4. For DC batteries, enter the inverter conversion loss (e.g. 3%). Battery power is positive on discharge after sign correction. Do not apply battery efficiency again in the estimate; AC-coupled battery power is already AC.
5. Disable idle mode for shared AC. The optional daily counter must measure PV-only energy in AC-equivalent kWh.

Inputs must be at most 180 seconds old and within 60 seconds of each other. Negative net AC uses the conversion efficiency in the charging direction. Direct DC charging from PV is included in estimated PV. Residuals within 50–150 W while batteries are active can count as zero; larger negative residuals and missing data remain gaps. Partial-load losses, auxiliary consumption and timing affect precision.

Estimates are separately identified in SQLite as `pv_estimate.*`, sampled per minute and used for history, forecast comparisons and training. Changed meter boundaries, coupling, signs or loss create a new series. Existing raw measurements, revisions and archives are retained; old values are not retroactively estimated. The battery power tile displays signed flow as AC-equivalent with charge/discharge direction, alongside a separate state-of-charge tile.
