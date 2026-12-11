// The head unit's clock when the user sets the time by hand (Settings > Clock > Adjust Time, possible
// only while GPS sync is Off): the emulator keeps the difference from the host's clock, in memory only.
// A real unit's clock comes from its RTC or GPS, not from a file of settings, so the difference is
// neither saved nor kept over a restart or a factory reset (GPS sync is On again then). EC 88.
let offsetSeconds = 0;

function get() {
    return offsetSeconds;
}

function set(seconds) {
    offsetSeconds = seconds;
}

function reset() {
    offsetSeconds = 0;
}

module.exports = { get, set, reset };
