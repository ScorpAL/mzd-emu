const vehicleState = require('./vehicleState');
const phoneLink = require('./phoneLink');

// The four Entertainment items that live on a phone: Aha, Pandora, Stitcher and Bluetooth audio.
// The firmware calls them the "BT audio apps": the audio sources 1, 4, 8 and 11 of the table
// UIA_SYSTEM_AppTable (libjciuiasystem.so 0x8a984), the mask 0x912 of UIA_SYSTEM_Application_isBTAudioApp.
// Every rule here is decoded from the libraries (analysis 27-entertainment-menu-flags.md):
//   - the destination and the vehicle model decide whether the item is shown and whether it can ever be
//     available (libjciuiaaharadio.so aharadio_dbus_InformAboutOurVisibility 0x12b64 and
//     ...OurAvailability 0x12e24, libjciuiastitcher.so stitcher_dbus_InformAboutOurVisibility 0xff8c and
//     ...OurAvailability 0x10088, libjciuiapandora.so pandora_dbus_is_pandora_available_for_this_destination
//     0x8214, pandora_dbus_inject_visibility 0x9d50 and uiaPandora_inject_availability 0xa974);
//   - the item is available only while the audio profile of a phone is connected (the system sends every
//     application the event StatusUpdateAudioConnection; the libraries keep its status, and the system keeps
//     it in uiaSystem_phoneAudioProfileConnStatus), which the emulator has as services/phoneLink.js;
//   - each library also needs its back-end services (blm_ira_*, offboard_service, ...) up; the emulator has
//     no such services and treats them as up (emulator choice, EC 81).
// The destination and the model are the raw registry numbers (derived.destination.value,
// derived.model.value), not the GUI strings: the libraries compare numbers.

const AHA = 'aharadio';
const PANDORA = 'pandora';
const STITCHER = 'stitcher';
const BT_AUDIO = 'btaudio';
const APPS = [AHA, BT_AUDIO, PANDORA, STITCHER];

const DESTINATION_NA = 2;
const DESTINATION_CT = 8;
const DESTINATION_CA = 12;
const MODEL_J03G = 7;
// UIA_SYSTEM_IsRegionTo4A (libjciuiasystem.so 0x24238) compares the region with 3.
const REGION_4A = 3;

// The alert that the system shows when the item is clicked while it is unavailable and the phone's audio
// is connected (UIA_SYSTEM_PopulateAlert, libjciuiasystem.so 0x15894: the alert is chosen by the event).
const ALERTS = {
    [AHA]: 'System_NoAhaRadio_Alert',
    [PANDORA]: 'System_NoPandora_Alert',
    [STITCHER]: 'System_NoStitcher_Alert'
};

function vehicle() {
    const { derived } = vehicleState.current();
    return { destination: derived.destination.value, model: derived.model.value, derived };
}

function isCanadaJ03G() {
    const { destination, model } = vehicle();
    return destination === DESTINATION_CA && model === MODEL_J03G;
}

// Aha: hidden for ChinaTaiwan (8) and for Canada with J03G, visible for every other destination.
function ahaAllowed() {
    return vehicle().destination !== DESTINATION_CT && !isCanadaJ03G();
}

// Pandora: North America (2), or Canada (12) unless J03G. Every other destination hides it.
function pandoraAllowed() {
    const { destination, model } = vehicle();
    return (
        destination === DESTINATION_NA || (destination === DESTINATION_CA && model !== MODEL_J03G)
    );
}

// Stitcher: every destination except Canada with J03G.
function stitcherAllowed() {
    return !isCanadaJ03G();
}

// Whether the destination and model let the item exist. Bluetooth audio has no such rule.
function allowed(appName) {
    switch (appName) {
        case AHA:
            return ahaAllowed();
        case PANDORA:
            return pandoraAllowed();
        case STITCHER:
            return stitcherAllowed();
        default:
            return true;
    }
}

// The StatusMenuVisible state that the library sends at start-up: 'Visible', 'Hidden' or null for nothing.
// Aha and Pandora always send one; Stitcher sends only Hidden (otherwise the GUI default, visible, stays);
// Bluetooth audio never sends one.
function visibility(appName) {
    switch (appName) {
        case AHA:
            return ahaAllowed() ? 'Visible' : 'Hidden';
        case PANDORA:
            return pandoraAllowed() ? 'Visible' : 'Hidden';
        case STITCHER:
            return stitcherAllowed() ? null : 'Hidden';
        default:
            return null;
    }
}

// What the application's own library reports as availability: the audio profile of the phone is
// connected and the destination and model allow the item. Bluetooth audio follows the profile only.
function libraryAvailable(appName) {
    return APPS.includes(appName) && phoneLink.isConnected() && allowed(appName);
}

function isBtAudioApp(appName) {
    return APPS.includes(appName);
}

// Pandora cannot be opened in region 4A whatever the phone does (the SelectPandora row tests IsRegionTo4A first).
function isRegion4A() {
    return vehicle().derived.region.value === REGION_4A;
}

// The alert for a click that the system answers with PopulateAlert, or null for an application with none.
function alertFor(appName) {
    return ALERTS[appName] || null;
}

// What the system's table row of SelectAhaRadio, SelectPandora, SelectStitcher and SelectBTAudio does with a
// click (libjciuiasystem.so, the rows of the Entertainment context):
//   IsBtAudioEqualAndroidAuto?     nothing   (an Android Auto session on the very phone of the Bluetooth
//                                            audio; the emulator has no such session, EC 82)
//   IsAppAvailable?                activate  (the system's stored status, services/statusMenu.js)
//   IsAudioConnectingSameSource?   reconnect (the source is being reconnected; not emulated, EC 82)
//   IsAudioNotConnected?           noDevice  (UIA_SYSTEM_JumpToNoDevice: the window "No Device Connected")
//   otherwise                      alert     (PopulateAlert; Bluetooth audio has no such row: nothing)
// SelectPandora tests IsRegionTo4A first and answers with the alert whatever else is true.
// Returns 'activate', 'noDevice', 'alert' or 'nothing'.
function selectOutcome(appName) {
    if (appName === PANDORA && isRegion4A()) {
        return 'alert';
    }
    // Required here: services/statusMenu.js requires this module.
    if (require('./statusMenu').isAvailable(appName)) {
        return 'activate';
    }
    if (!phoneLink.isConnected()) {
        return 'noDevice';
    }
    return alertFor(appName) ? 'alert' : 'nothing';
}

// The alert message of the system application (uiaId system, no parameters), as the firmware's
// UIA_SYSTEM_SendAlertToUI writes it. The GUI has no text of its own for these alerts: it shows the default
// wink with the alert id as text key (jci/gui/common/js/Common.js, handleAlert).
function sendAlert(ws, alertId) {
    ws.send(JSON.stringify({ msgType: 'alert', uiaId: 'system', alertId, params: {} }));
}

module.exports = {
    APPS,
    ALERTS,
    isBtAudioApp,
    allowed,
    visibility,
    libraryAvailable,
    isRegion4A,
    alertFor,
    selectOutcome,
    sendAlert
};
