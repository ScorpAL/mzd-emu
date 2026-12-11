const logger = require('../../logger');
const vehicleState = require('../services/vehicleState');

// What the FM and the AM application (libjciuiafmradio.so, libjciuiaamradio.so) build the same way:
// the messages to the GUI. The keys are the ones the GUI reads (server/testing/guiContract.js).

function sendMsg(ws, uiaId, msgId, payload) {
    ws.send(JSON.stringify({ msgType: 'msg', uiaId: uiaId, msgId: msgId, params: { payload } }));
    logger.debug(uiaId, 'Sent message msgId=%s', msgId);
}

// RadioTunerStatus (Tuner_status signal): the frequency is in MHz for FM and kHz for AM. The GUI
// reads no band key (design 17, F2).
// The FM application reads the PI code too (picode), the AM application does not (amradioApp.js).
function buildTunerStatus(state, { picode = true } = {}) {
    const status = {
        freq: state.freq,
        stationName: state.stationName,
        relayName: state.relayName,
        nickName: state.nickName,
        operationMode: state.operationMode
    };
    if (picode) {
        status.picode = state.picode;
    }
    return { radioTunerStatus: status };
}

// The names of RADIO_region_e in libjciuiafmradio.so, in the order of its enum, which is the order of
// the Region registry value (docs: fw 13, 2.3). They are not the strings of the Settings screen
// (derived.region.guiString is Region_Europe).
const RADIO_REGIONS = [
    'REGION_OTHER',
    'REGION_EU',
    'REGION_USA',
    'REGION_4A',
    'REGION_CHINATAIWAN',
    'REGION_JPN'
];

// RegionInformation: the region of the firmware image, as the name the radio GUI knows.
function buildRegionInformation() {
    return { region: RADIO_REGIONS[vehicleState.current().derived.region.value] };
}

// SettingStatus (Setting_status signal) of one setting.
function buildSettingStatus(type, mode) {
    return { setting_type: type, setting_mode: mode };
}

module.exports = { sendMsg, buildTunerStatus, buildRegionInformation, buildSettingStatus };
