"""Install the public card bundle and provide a per-entry Lovelace panel."""
import logging
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

_LOG = logging.getLogger(__name__)
SLUG = "pv-optimierer"
TITLE = "PV Optimierer"
FILE = SLUG + ".js"
LOCAL = "/local/community/" + SLUG + "/" + FILE
BUNDLE = "/pv_optimizer/" + FILE
KNOWN = {LOCAL, BUNDLE, "/local/" + FILE, "/hacsfiles/" + SLUG + "/" + FILE}


def copy_card(www):
    """Update only a recognized card. Never put configuration in www."""
    existed = www.is_dir()
    folder = www / "community" / SLUG
    target = folder / FILE
    if any(p.is_symlink() for p in (folder.parent, folder, target)):
        raise OSError("Symlink in community card path")
    folder.mkdir(exist_ok=True, parents=True)
    data = (Path(__file__).parent / "frontend" / FILE).read_bytes()
    if target.exists():
        previous = target.read_bytes()
        if previous == data:
            return existed
        if not previous.startswith(b"/* PV Optimierer | Home Assistant Lovelace | "):
            raise OSError("Unrecognized file in PV Optimierer directory")
    with NamedTemporaryFile(dir=folder, delete=False) as tmp:
        try:
            tmp.write(data)
            tmp.close()
            os.replace(tmp.name, target)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    return existed


async def register_resource(resources, url):
    await resources.async_get_info()
    matches = [item for item in resources.async_items()
               if item["url"].split("?", 1)[0] in KNOWN]
    if not hasattr(resources, "async_create_item"):
        if not any(item["url"] == url for item in matches):
            _LOG.warning("YAML resources: configure one module at %s", url)
        return bool(matches)
    fields = {"url": url, "res_type": "module"}
    if not matches:
        await resources.async_create_item(fields)
    else:
        first, *duplicates = sorted(matches, key=lambda x: x["url"] != url)
        if first["url"] != url or first.get("type") != "module":
            await resources.async_update_item(first["id"], fields)
        for item in duplicates:
            await resources.async_delete_item(item["id"])
    return True


async def install(hass, entry, version):
    from homeassistant.components import frontend
    from homeassistant.components.lovelace.const import LOVELACE_DATA, ConfigNotFound
    from homeassistant.components.lovelace.dashboard import LovelaceStorage
    from homeassistant.core import callback

    ll = hass.data[LOVELACE_DATA]
    try:
        use_local = await hass.async_add_executor_job(copy_card, Path(hass.config.path("www")))
    except OSError:
        _LOG.exception("Cannot install %s, using bundled module", LOCAL)
        use_local = False
    # Frontend registers /local only if www exists when HA starts.
    key = "pv_optimizer_first_www"
    if not use_local:
        hass.data[key] = True
    path = BUNDLE if hass.data.get(key) else LOCAL
    if not await register_resource(ll.resources, f"{path}?v={version}"):
        return
    if SLUG in ll.dashboards or SLUG in hass.data.get(frontend.DATA_PANELS, {}):
        return
    if any(str((getattr(d, "config", None) or {}).get("title", "")).casefold() == TITLE.casefold()
           for d in ll.dashboards.values()):
        return
    config = dict(id="pv_optimizer_" + entry.entry_id, url_path=SLUG, title=TITLE,
                  icon="mdi:solar-power", show_in_sidebar=True, require_admin=False, mode="storage")
    dashboard = LovelaceStorage(hass, config)
    try:
        await dashboard.async_load(False)
    except ConfigNotFound:
        await dashboard.async_save({"title": TITLE, "views": [
            {"type": "panel", "title": TITLE, "path": "uebersicht",
             "cards": [{"type": "custom:" + SLUG, "pv_language": "auto"}]}]})
    if SLUG in ll.dashboards or SLUG in hass.data.get(frontend.DATA_PANELS, {}):
        return
    frontend.async_register_built_in_panel(
        hass, "lovelace", frontend_url_path=SLUG, sidebar_title=TITLE,
        sidebar_icon=config["icon"], config={"mode": "storage"}, require_admin=False,
        show_in_sidebar=True)
    ll.dashboards[SLUG] = dashboard

    @callback
    def remove_panel():
        if ll.dashboards.get(SLUG) is dashboard:
            del ll.dashboards[SLUG]
            frontend.async_remove_panel(hass, SLUG)

    entry.async_on_unload(remove_panel)
