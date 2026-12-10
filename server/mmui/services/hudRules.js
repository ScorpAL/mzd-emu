// Which HUD-related Settings screen the head unit opens.
//
// These are the decisions of the firmware's own vehsettings context machine
// (libjciuiavehsettings.so, UIA_VEHSETTINGS_ContextMachine), written as plain functions of the
// vehicle's inputs. The names of the firmware predicates they correspond to are given on each
// function. The firmware decides by what the vehicle reports (is a HUD fitted, which HUD type,
// the TSR state), NOT by the vehicle model - despite the "J78" in some context and function
// names. The model matters only in speedLimitContext(), as in the firmware.
//
// Inputs, with their firmware source (all from services/vehicleState.js):
//   installed   VBS control type 13 (HUD equipped)  -> vehicle.hud.installed (true or false)
//   hudType     VBS control type 26                 -> vehicle.hud.type; null is the firmware's type 3, "not
//                                                      received": no HudType message reaches the GUI, and
//                                                      neither HUD predicate accepts it, so it behaves
//                                                      as CHUD_mono
//   vehicleType SETTINGS_Client_ExtGet_VehicleModelType -> vehicle.vehicleType
//   tsrStatus / tsrMode                             -> vehicle.tsr.status / vehicle.tsr.mode

const TSR_MODES_NEW = ['TSR_New', 'TSR_Euro_NCAP'];
const J78A = 'SETTINGS_VehicleModelType_J78A';

// IsHudTab / IsHudTabJ36 / IsHudTabJ78 (IntentSettingsTab, tab HUD): the vehsettings context of
// the HUD tab, or null when the firmware opens none. A HUD that is not fitted is the firmware's
// IsHudTabAndUnavailable case: the HUD tab is not available and Display opens instead.
function hudTabContext({ installed, hudType }) {
    if (!installed) {
        return null;
    }
    switch (hudType) {
        case null:
        case 'CHUD_mono':
            return 'HUDTab';
        case 'CHUD_color':
            return 'HUDTabJ36';
        case 'WHUD_color':
            return 'HUDTabJ78';
        default:
            return null;
    }
}

// IsOtherHUD (CheckJ78_WHUD_NoTSR): a windshield HUD in a J78A with TSR off and no new-style
// TSR mode keeps the plain Speed Limit Information screen.
function isOtherHud({ hudType, vehicleType, tsrStatus, tsrMode }) {
    return (
        hudType === 'WHUD_color' &&
        vehicleType === J78A &&
        tsrStatus === 'TSR_Disabled' &&
        !TSR_MODES_NEW.includes(tsrMode)
    );
}

// IsWHUD (CheckNonJ78_ColorHUD_TSR): any colour HUD, or a new-style TSR mode. It does not look at
// the vehicle model, whatever its name suggests.
function isColorHudOrNewTsr({ hudType, tsrMode }) {
    return hudType === 'CHUD_color' || hudType === 'WHUD_color' || TSR_MODES_NEW.includes(tsrMode);
}

// SelectSpeedLimitInfo (SafetyTab): 'SLI', 'SLI_WHUD', or null when neither rule matches (the
// firmware then opens nothing).
function speedLimitContext(inputs) {
    if (isOtherHud(inputs)) {
        return 'SLI';
    }
    if (isColorHudOrNewTsr(inputs)) {
        return 'SLI_WHUD';
    }
    return null;
}

module.exports = { hudTabContext, speedLimitContext };
