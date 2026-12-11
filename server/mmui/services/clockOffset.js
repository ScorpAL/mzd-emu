const settings = require('./settings');

// The head unit's clock when the user sets the time by hand (Settings > Clock > Adjust Time, possible
// only while GPS sync is Off): the emulator keeps the difference from the host's clock, in seconds, as
// the emulator state key clockOffsetSeconds. The real unit keeps a clock set by hand in its RTC, so the
// difference survives a restart; GPS sync On and the factory reset bring the clock back to the real
// time (the clock then comes from GPS, 31b section 3). EC 88, EC 92.

function get() {
    return settings.currentSettings.clockOffsetSeconds;
}

// Keeps the difference and saves it.
function set(seconds) {
    settings.currentSettings.clockOffsetSeconds = seconds;
    settings.saveUserSettings();
}

// The clock is the real time again. In memory only: the caller saves.
function reset() {
    settings.currentSettings.clockOffsetSeconds = 0;
}

module.exports = { get, set, reset };
