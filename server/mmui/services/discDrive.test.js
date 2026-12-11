const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const discDrive = require('./discDrive');
const settings = require('./settings');
const { loadFixture } = require('../../fixtures');
const { withProfile } = require('../../testing/vehicle');
const { useCleanState } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

const { config } = discDrive;

function startFromDefaults() {
    settings.currentSettings.cdDisc = settings.DEFAULT_SETTINGS.cdDisc;
    discDrive.reset();
}

// What the drive tells its listeners, with the state at that moment.
function listen(t) {
    const events = [];
    t.after(
        discDrive.onChange((event) => {
            if (event.type === 'wish') {
                return;
            }
            const { operationStatus, discType, track } = discDrive.getState();
            events.push([event.type, operationStatus, discType, track]);
        })
    );
    return events;
}

// Lets the drive finish loading a disc: each step is a timer that the one before sets, and mock
// timers run only the ones that were due when tick() was called.
function finishLoading(t) {
    for (const ms of [config.loadingMs, config.readingMs, config.typeAfterStandbyMs]) {
        t.mock.timers.tick(ms);
    }
}

// The clock of the track is one timer after another, so it is ticked one second at a time.
function ticks(t, seconds) {
    for (let i = 0; i < seconds; i++) {
        t.mock.timers.tick(config.tickMs);
    }
}

// Inserts the disc and lets the drive finish.
function insert(t) {
    discDrive.setDisc('audioCd');
    finishLoading(t);
}

describe('discDrive', () => {
    const fixture = useCleanState();
    beforeEach(startFromDefaults);

    describe('the fake disc (fixtures/cd-disc.json)', () => {
        const { disc } = loadFixture('cd-disc');

        it('is marked fake, numbers its tracks from 1, and has one short track', () => {
            assert.equal(loadFixture('cd-disc')._fake, true);
            assert.deepEqual(
                disc.tracks.map((track) => track.number),
                disc.tracks.map((_, index) => index + 1)
            );
            assert.ok(disc.tracks.some((track) => track.durationSec < 30));
            assert.ok(disc.tracks.length > 5);
        });

        it('has no CD-Text, like a typical audio disc: a track is only a number and a length', () => {
            assert.deepEqual(Object.keys(disc.tracks[0]).sort(), ['durationSec', 'number']);
        });
    });

    describe('the start', () => {
        it('has no disc, is ready, and the CD item is greyed (no status of the available ones)', () => {
            assert.deepEqual(discDrive.getState(), {
                fitted: true,
                ready: true,
                operationStatus: 'NoStatus',
                operationError: 'ErrorNone',
                discType: 'Unknown',
                disc: 'none',
                target: 'none',
                moving: false,
                selected: false,
                track: 1,
                trackCount: 0,
                elapsedSec: 0,
                lengthSec: 0,
                repeat: 'RepeatOff',
                shuffle: 'ShuffleOff',
                scanOn: false
            });
            assert.equal(discDrive.isAvailable(), false);
            assert.equal(discDrive.isReady(), true);
        });

        it('starts with the saved disc in Standby, with no cycle', () => {
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
            const state = discDrive.getState();
            assert.deepEqual(
                [state.disc, state.operationStatus, state.discType, state.trackCount],
                ['audioCd', 'Standby', 'AudioCD', 8]
            );
            assert.equal(discDrive.isAvailable(), true);
        });

        it('forgets a saved disc it does not know', () => {
            settings.currentSettings.cdDisc = 'dvd';
            discDrive.reset();
            assert.equal(discDrive.getState().target, 'none');
        });

        it('is not fitted, ready or available when the profile has no CD unit', () => {
            withProfile({ signals: { cdDvdUnit: { dvdConfigStatus: 'DEVICE_NOT_CONNECTED' } } });
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
            assert.equal(discDrive.isFitted(), false);
            assert.equal(discDrive.isReady(), false);
            assert.equal(discDrive.isAvailable(), false);
            assert.equal(discDrive.getState().disc, 'none');
        });
    });

    describe('inserting a disc', () => {
        it('goes through Loading, Reading and Standby, and the type arrives last (logs captured from a real car)', (t) => {
            useMockTimers(t);
            const events = listen(t);
            assert.equal(discDrive.setDisc('audioCd'), true);
            assert.deepEqual(events, [['status', 'LoadingDisc', 'Unknown', 1]]);
            t.mock.timers.tick(config.loadingMs);
            t.mock.timers.tick(config.readingMs);
            assert.deepEqual(events.at(-1), ['status', 'Standby', 'Unknown', 1]);
            assert.equal(discDrive.isAvailable(), true);
            t.mock.timers.tick(config.typeAfterStandbyMs);
            assert.deepEqual(
                events.map((e) => e[1]),
                ['LoadingDisc', 'ReadingDisc', 'Standby', 'Standby', 'Standby']
            );
            assert.deepEqual(
                [discDrive.getState().discType, discDrive.getState().moving],
                ['AudioCD', false]
            );
        });

        it('keeps the item greyed while the disc loads and is read, and not at Standby', (t) => {
            useMockTimers(t);
            discDrive.setDisc('audioCd');
            assert.equal(discDrive.isAvailable(), false);
            t.mock.timers.tick(config.loadingMs);
            assert.equal(discDrive.getState().operationStatus, 'ReadingDisc');
            assert.equal(discDrive.isAvailable(), false);
            t.mock.timers.tick(config.readingMs);
            assert.equal(discDrive.isAvailable(), true);
        });

        it('is refused by a car without a CD unit, and an unknown disc is refused', () => {
            assert.equal(discDrive.setDisc('dvd'), false);
            withProfile({ signals: { cdDvdUnit: { dvdConfigStatus: 'DEVICE_NOT_CONNECTED' } } });
            assert.equal(discDrive.setDisc('audioCd'), false);
            assert.equal(settings.currentSettings.cdDisc, 'none');
        });

        it('saves the wish, once', (t) => {
            useMockTimers(t);
            discDrive.setDisc('audioCd');
            discDrive.setDisc('audioCd');
            assert.equal(settings.currentSettings.cdDisc, 'audioCd');
            assert.equal(fixture.saves, 1);
        });
    });

    describe('ejecting the disc', () => {
        it('goes through Ejecting to DiscEjected and rests there, greyed', (t) => {
            useMockTimers(t);
            insert(t);
            const events = listen(t);
            discDrive.setDisc('none');
            assert.equal(discDrive.getState().operationStatus, 'EjectingDisc');
            assert.equal(discDrive.isAvailable(), false);
            t.mock.timers.tick(config.ejectingMs);
            const state = discDrive.getState();
            assert.deepEqual(
                [state.operationStatus, state.disc, state.discType, state.moving],
                ['DiscEjected', 'none', 'Unknown', false]
            );
            assert.deepEqual(
                events.map((e) => e[1]),
                ['EjectingDisc', 'DiscEjected']
            );
            assert.equal(settings.currentSettings.cdDisc, 'none');
        });

        it('stops the track clock and the scan', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.play();
            discDrive.setDisc('none');
            ticks(t, 10);
            assert.equal(discDrive.getState().elapsedSec, 0);
        });
    });

    describe('a wish made while the drive moves', () => {
        it('waits, and the last wish wins (EC 48)', (t) => {
            useMockTimers(t);
            const events = listen(t);
            discDrive.setDisc('audioCd');
            discDrive.setDisc('none');
            discDrive.setDisc('audioCd');
            discDrive.setDisc('none');
            finishLoading(t);
            assert.equal(discDrive.getState().operationStatus, 'EjectingDisc');
            t.mock.timers.tick(config.ejectingMs);
            assert.deepEqual(
                [discDrive.getState().disc, discDrive.getState().target],
                ['none', 'none']
            );
            assert.deepEqual(
                events.filter((e) => e[0] === 'status').map((e) => e[1]),
                ['LoadingDisc', 'ReadingDisc', 'Standby', 'Standby', 'EjectingDisc', 'DiscEjected']
            );
        });

        it('a wish for a disc during the eject loads it after the Ejected', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.setDisc('none');
            discDrive.setDisc('audioCd');
            t.mock.timers.tick(config.ejectingMs);
            assert.equal(discDrive.getState().operationStatus, 'DiscEjected');
            t.mock.timers.tick(config.ejectedToLoadingMs);
            assert.equal(discDrive.getState().operationStatus, 'LoadingDisc');
            finishLoading(t);
            assert.equal(discDrive.getState().disc, 'audioCd');
            assert.equal(discDrive.getState().discType, 'AudioCD');
        });
    });

    describe('playing', () => {
        it('the source change makes the unit play after a short time', (t) => {
            useMockTimers(t);
            insert(t);
            const events = listen(t);
            discDrive.selectSource();
            assert.equal(discDrive.getState().selected, true);
            assert.equal(discDrive.getState().operationStatus, 'Standby');
            t.mock.timers.tick(config.sourceChangeMs);
            assert.equal(discDrive.getState().operationStatus, 'Playing');
            assert.deepEqual(
                events.map((e) => e[0]),
                ['source', 'status']
            );
        });

        it('does not play with no disc', (t) => {
            useMockTimers(t);
            discDrive.selectSource();
            t.mock.timers.tick(10 * config.sourceChangeMs);
            assert.equal(discDrive.getState().operationStatus, 'NoStatus');
            assert.equal(discDrive.play(), false);
        });

        it('the clock ticks once a second, and a lost source pauses the unit', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.selectSource();
            t.mock.timers.tick(config.sourceChangeMs);
            ticks(t, 3);
            assert.equal(discDrive.getState().elapsedSec, 3);
            discDrive.releaseSource();
            assert.deepEqual(
                [discDrive.getState().operationStatus, discDrive.getState().selected],
                ['Paused', false]
            );
            ticks(t, 5);
            assert.equal(discDrive.getState().elapsedSec, 3);
            discDrive.selectSource();
            t.mock.timers.tick(config.sourceChangeMs);
            assert.equal(discDrive.getState().operationStatus, 'Playing');
        });

        it('pause and play by hand', (t) => {
            useMockTimers(t);
            insert(t);
            assert.equal(discDrive.pause(), false);
            discDrive.play();
            ticks(t, 2);
            assert.equal(discDrive.pause(), true);
            ticks(t, 2);
            assert.equal(discDrive.getState().elapsedSec, 2);
            discDrive.play();
            t.mock.timers.tick(config.tickMs);
            assert.equal(discDrive.getState().elapsedSec, 3);
        });
    });

    describe('the tracks', () => {
        const SHORT = 3; // the 25 s track of the fixture

        it('a track ends into the next one', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.playTrack(SHORT);
            ticks(t, 25);
            const state = discDrive.getState();
            assert.deepEqual(
                [state.track, state.elapsedSec, state.operationStatus],
                [4, 0, 'Playing']
            );
        });

        it('the end of the disc stops the unit on the first track', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.playTrack(8);
            ticks(t, 221);
            const state = discDrive.getState();
            assert.deepEqual([state.track, state.operationStatus], [1, 'Standby']);
            ticks(t, 10);
            assert.equal(discDrive.getState().elapsedSec, 0);
        });

        it('repeat track plays the same track again', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.playTrack(SHORT);
            discDrive.setRepeat('RepeatTrack');
            ticks(t, 25);
            assert.deepEqual(
                [discDrive.getState().track, discDrive.getState().operationStatus],
                [SHORT, 'Playing']
            );
        });

        it('next goes on and wraps, previous restarts after 3 s and goes back before', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.playTrack(8);
            discDrive.next();
            assert.equal(discDrive.getState().track, 1);
            ticks(t, 4);
            discDrive.previous();
            assert.deepEqual([discDrive.getState().track, discDrive.getState().elapsedSec], [1, 0]);
            discDrive.previous();
            assert.equal(discDrive.getState().track, 8);
        });

        it('a track that does not exist is refused', (t) => {
            useMockTimers(t);
            insert(t);
            for (const track of [0, 9, 1.5, '2', undefined]) {
                assert.equal(discDrive.playTrack(track), false, String(track));
            }
        });

        it('shuffle plays a fixed order that includes every track once', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.setShuffle('ShuffleDisk');
            discDrive.play();
            const seen = [discDrive.getState().track];
            for (let i = 0; i < 7; i++) {
                discDrive.next();
                seen.push(discDrive.getState().track);
            }
            assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5, 6, 7, 8].sort());
            assert.equal(new Set(seen).size, 8);
            assert.notDeepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 8]);
        });

        it('refuses a repeat or shuffle setting it does not know', () => {
            assert.equal(discDrive.setRepeat('RepeatFolder'), false);
            assert.equal(discDrive.setShuffle('ShuffleFolder'), false);
        });
    });

    describe('winding and scanning', () => {
        it('holding forward winds 10 s a tick, rewind goes back, and not below 0', (t) => {
            useMockTimers(t);
            insert(t);
            discDrive.play();
            discDrive.startFastForward();
            ticks(t, 2);
            assert.equal(discDrive.getState().elapsedSec, 20);
            assert.equal(discDrive.getState().operationStatus, 'FastForward');
            discDrive.startRewind();
            ticks(t, 5);
            assert.equal(discDrive.getState().elapsedSec, 0);
            discDrive.play();
            assert.equal(discDrive.getState().operationStatus, 'Playing');
        });

        it('scan plays 10 s of each track until it is stopped', (t) => {
            useMockTimers(t);
            insert(t);
            assert.equal(discDrive.startScan(), true);
            assert.equal(discDrive.getState().operationStatus, 'Scanning');
            ticks(t, 10);
            assert.deepEqual(
                [discDrive.getState().track, discDrive.getState().operationStatus],
                [2, 'Scanning']
            );
            assert.equal(discDrive.stopScan(), true);
            assert.deepEqual(
                [discDrive.getState().scanOn, discDrive.getState().operationStatus],
                [false, 'Playing']
            );
            assert.equal(discDrive.stopScan(), false);
        });
    });

    describe('a data disc (MP3 files in folders)', () => {
        // Inserts the data disc and lets the drive finish.
        function insertData(t) {
            useMockTimers(t);
            discDrive.setDisc('dataCd');
            finishLoading(t);
        }

        it('has the type DataCD after the cycle, and the files of the root are the tracks', (t) => {
            insertData(t);
            const state = discDrive.getState();
            assert.deepEqual(
                [state.discType, state.operationStatus, state.trackCount],
                ['DataCD', 'Standby', 2]
            );
        });

        it('is remembered across a restart like the audio disc', () => {
            settings.currentSettings.cdDisc = 'dataCd';
            discDrive.reset();
            assert.deepEqual(
                [discDrive.getState().discType, discDrive.getState().operationStatus],
                ['DataCD', 'Standby']
            );
        });

        it('lists the root: folders first, then files, with the item types of the GUI (70, 84)', (t) => {
            insertData(t);
            discDrive.browseRoot();
            assert.deepEqual(discDrive.browseInfo(), {
                name: 'Disc',
                isRoot: true,
                isAudio: false
            });
            const list = discDrive.browseList(0, 30);
            assert.equal(list.total, 4);
            assert.deepEqual(
                list.items.map((i) => [i.item_Index, i.item_Type, i.item_Name]),
                [
                    [0, 70, 'Rock'],
                    [1, 70, 'Jazz'],
                    [2, 84, 'fake-unicode.mp3'],
                    [3, 84, 'no tags.mp3']
                ]
            );
            assert.deepEqual(
                discDrive.browseList(3, 30).items.map((i) => i.item_Index),
                [3]
            );
        });

        it('enters a folder by the index of the list, and goes up; at the root up is EXIT_BROWSING', (t) => {
            insertData(t);
            discDrive.browseRoot();
            assert.equal(discDrive.browseInto(0), true);
            assert.deepEqual(discDrive.browseInfo(), {
                name: 'Rock',
                isRoot: false,
                isAudio: false
            });
            assert.equal(discDrive.browseInto(0), true);
            assert.equal(discDrive.browseInfo().name, 'Live');
            assert.equal(discDrive.browseUp(), 'up');
            assert.equal(discDrive.browseUp(), 'up');
            assert.equal(discDrive.browseUp(), 'exit');
            assert.equal(discDrive.browseInto(2), false, 'a file is not a folder');
            assert.equal(discDrive.browseInto(9), false);
        });

        it('plays a file of the list: the list folder plays, numbers count inside it', (t) => {
            insertData(t);
            discDrive.browseRoot();
            discDrive.browseInto(0);
            const events = [];
            t.after(discDrive.onChange((event) => events.push(event.type)));
            assert.equal(discDrive.playFile(2), true, 'index 2 = the second file after one folder');
            const state = discDrive.getState();
            assert.deepEqual(
                [state.track, state.trackCount, state.operationStatus, state.lengthSec],
                [2, 3, 'Playing', 243]
            );
            assert.ok(events.includes('content'));
            assert.deepEqual(discDrive.metadata(), {
                songName: 'Fake Ballad',
                artistName: 'Fake Band',
                albumName: 'Fake Album One',
                genreName: 'Rock',
                folderName: 'Rock'
            });
            assert.equal(discDrive.playFile(0), false, 'a folder is not a file');
        });

        it('the folder that plays can be shown again (SelectCurrentFolder)', (t) => {
            insertData(t);
            discDrive.browseRoot();
            discDrive.browseInto(1);
            discDrive.playFile(0);
            discDrive.browseRoot();
            discDrive.browsePlaying();
            assert.equal(discDrive.browseInfo().name, 'Jazz');
        });

        it('has no CD-Text-like tags for an audio CD', (t) => {
            useMockTimers(t);
            insert(t);
            assert.equal(discDrive.metadata(), null);
            assert.equal(discDrive.browseList(0, 30), null);
        });

        it('repeat and shuffle take the folder values only on a data disc', (t) => {
            insertData(t);
            assert.equal(discDrive.setRepeat('RepeatFolder'), true);
            assert.equal(discDrive.setShuffle('ShuffleFolder'), true);
        });

        it('an audio CD refuses the folder values', (t) => {
            useMockTimers(t);
            insert(t);
            assert.equal(discDrive.setRepeat('RepeatFolder'), false);
            assert.equal(discDrive.setShuffle('ShuffleFolder'), false);
        });

        it('stops at the end of the playing folder, and RepeatFolder starts it again (EC 60)', (t) => {
            insertData(t);
            discDrive.browseRoot();
            discDrive.browseInto(0);
            discDrive.browseInto(0);
            discDrive.playFile(1);
            assert.equal(discDrive.getState().trackCount, 2);
            ticks(t, 198);
            assert.deepEqual(
                [discDrive.getState().operationStatus, discDrive.getState().track],
                ['Standby', 1],
                'the last file of Live ended the folder'
            );
            discDrive.playFile(1);
            assert.equal(discDrive.setRepeat('RepeatFolder'), true);
            ticks(t, 198);
            assert.deepEqual(
                [discDrive.getState().operationStatus, discDrive.getState().track],
                ['Playing', 1]
            );
        });

        it('a new disc starts from the root with the settings off', (t) => {
            insertData(t);
            discDrive.setRepeat('RepeatFolder');
            discDrive.browseRoot();
            discDrive.browseInto(0);
            discDrive.setDisc('none');
            t.mock.timers.tick(config.ejectingMs);
            discDrive.setDisc('dataCd');
            t.mock.timers.tick(config.ejectedToLoadingMs);
            assert.equal(discDrive.getState().repeat, 'RepeatOff');
            discDrive.browseRoot();
            assert.equal(discDrive.browseInfo().isRoot, true);
        });
    });

    it('reset stops the clocks and reads the settings again', (t) => {
        useMockTimers(t);
        insert(t);
        discDrive.play();
        discDrive.reset();
        ticks(t, 10);
        assert.equal(discDrive.getState().elapsedSec, 0);
    });
});
