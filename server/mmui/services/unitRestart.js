const logger = require('../../logger');

// The restart of the head unit. On the car the board reset (SYSTEM_HSRM_BoardReset, reached from the
// system service's FactoryReset call) kills the GUI process with everything else, and the unit boots
// again: boot video, Disclaimer, Home. The emulator server cannot restart the browser's GUI, which
// is a page, so it announces the restart and the host page (client/host.js) reloads its GUI frame
// (see docs/NATIVE_MAP.md, "Restart after a factory reset"). Whoever listens is the host page's
// control socket (controlPanel.js); with nobody listening, the GUI stays as the last screen left it
// until the page is reloaded by hand.
const listeners = new Set();

// Returns the function that removes the listener again.
function onRestart(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function restart(reason) {
    logger.info('system', 'restarting the head unit (%s), %d listener(s)', reason, listeners.size);
    listeners.forEach((listener) => listener(reason));
}

module.exports = { onRestart: onRestart, restart: restart };
