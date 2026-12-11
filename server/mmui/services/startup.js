const settings = require('./settings');
const clockOffset = require('./clockOffset');
const vehicleState = require('./vehicleState');
const logger = require('../../logger');

// Plain msg frames are not part of protocol.js's sequence-byte batching.
function sendStartupSettings(ws) {
    const vehicle = vehicleState.current();
    function sendSyssettingsMsg(msgId, payload) {
        const msg = JSON.stringify({
            msgType: 'msg',
            uiaId: 'syssettings',
            msgId: msgId,
            params: { payload: payload }
        });
        ws.send(msg);
        logger.debug('guiifm', 'Sent startup setting msgId=%s', msgId);
    }

    sendSyssettingsMsg('Region', { RegionValue: vehicle.derived.region.guiString });
    sendSyssettingsMsg('KeyboardLanguage', {
        keyboardLanguage: settings.currentSettings.keyboardLanguage
    });
    sendSyssettingsMsg('TimeFormat', { timeFormat: settings.currentSettings.timeFormat });
    sendSyssettingsMsg('Temperature', {
        temperatureUnits: settings.currentSettings.temperatureUnit
    });
    sendSyssettingsMsg('Distance', { distanceUnits: settings.currentSettings.distanceUnit });
    sendSyssettingsMsg('ToolTips', { toolTips: settings.currentSettings.toolTips });
    sendSyssettingsMsg('Get_VR_Example', { evData: settings.currentSettings.vrExamples });
    sendSyssettingsMsg('VehicleType', { vtype: vehicle.derived.model.guiString });
    sendSyssettingsMsg('Destination', { destination: vehicle.derived.destination.guiString });

    sendSyssettingsMsg('LanguageSupported', {
        languageName: { languageID: settings.currentLanguageId, vrSupport: false, ttsSupport: true }
    });
}

const CLOCK_SYNC_INTERVAL_MS = 60000; // Matches the GUI clock refresh interval.

function sendCurrentTimeEpoch(ws) {
    const msg = JSON.stringify({
        msgType: 'msg',
        uiaId: 'syssettings',
        msgId: 'SendCurrentTimeEpoch',
        params: {
            payload: {
                u32TimestampSec: Math.round(Date.now() / 1000) + clockOffset.get()
            }
        }
    });
    ws.send(msg);
    logger.debug('guiifm', 'Sent clock sync');
}

module.exports = {
    sendStartupSettings: sendStartupSettings,
    sendCurrentTimeEpoch: sendCurrentTimeEpoch,
    CLOCK_SYNC_INTERVAL_MS: CLOCK_SYNC_INTERVAL_MS
};
