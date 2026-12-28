from homeassistant.core import callback
from homeassistant import config_entries
import voluptuous as vol

class PVOptimizerConfigFlow(config_entries.ConfigFlow, domain="pv_optimizer"):
    VERSION = 1
    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id("pv_optimizer")
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title="PV Optimierer", data={})
        return self.async_show_form(step_id="user", data_schema=vol.Schema({}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return Options()

class Options(config_entries.OptionsFlow):
    async def async_step_init(self,user_input=None):
        if user_input is not None:
            return self.async_create_entry(title="",data=user_input)
        return self.async_show_form(step_id="init",data_schema=vol.Schema({
            vol.Required("interval",default=self.config_entry.options.get("interval",0)):vol.In([0,30,60,90,120,180])
        }))
