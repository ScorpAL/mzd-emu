// What the Aha application on the phone answers when the head unit connects to it. The emulator has no
// phone application and no Aha service (the real one is gone), so the answer is an input of the emulator
// panel. The head unit decides nothing here: libjciuiaaharadio.so asks blm_ira_aha to connect
// (BLMAHA_Connect, aharadio_dbus_Connect 0x124c0) and gets a status back (aharadio_dbus_Connect_cb
// 0x188f0). A status that is not "connected" is an error number of the BLM or of the Aha service
// (AhaBLMErrorToString 0x736c), which AhaInternalErrorToErrorReason (0x792c) turns into the reason of the
// ErrorCondition dialog (analysis 29, section 4). The real answer of a phone without the Aha application
// is not logged: the default is an emulator choice (EC 85).

// The reasons of ErrorCondition (UIA_AHARADIO_ErrorReasonToStr 0x25e10) that the head unit sends.
// AhaInternalErrorToErrorReason, the part of its jump table that the panel states reach; every number it
// does not list gives MobileDeviceError.
const REASON_OF_ERROR = {
    106: 'UserRequested',
    108: 'ConnectionLost',
    112: 'AhaNotFound',
    115: 'UserRequested',
    118: 'NoNetworkAvailable',
    119: 'AhaMaintenance'
};

function errorReasonOf(errorNumber) {
    return REASON_OF_ERROR[errorNumber] || 'MobileDeviceError';
}

// The panel's choices: what the phone side is like when the head unit connects. `error` is the number
// that the connect callback would get in that state.
const STATES = {
    notInstalled: { label: 'Aha app not installed on the phone', error: 112 },
    notLoggedIn: { label: 'Aha app not logged in', error: 8 },
    mobileDeviceError: { label: 'Phone app does not answer', error: 116 },
    noNetwork: { label: 'No data connection on the phone', error: 118 },
    maintenance: { label: 'Aha servers down', error: 119 }
};

const DEFAULT_STATE = 'notInstalled';
let state = DEFAULT_STATE;
const listeners = new Set();

function getState() {
    return {
        state: state,
        choices: Object.entries(STATES).map(([id, entry]) => ({ id, label: entry.label }))
    };
}

function setState(value) {
    if (!Object.hasOwn(STATES, value)) {
        return;
    }
    state = value;
    listeners.forEach((listener) => listener(getState()));
}

// The error number the connect attempt ends with in the current state.
function connectError() {
    return STATES[state].error;
}

// The ErrorCondition reason of the current state.
function connectReason() {
    return errorReasonOf(connectError());
}

module.exports = {
    STATES,
    getState,
    setState,
    connectError,
    connectReason,
    errorReasonOf,
    onChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    },
    // Back to the start value (tests).
    reset: () => {
        state = DEFAULT_STATE;
    }
};
