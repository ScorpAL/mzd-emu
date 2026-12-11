const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const usbPorts = require('./usbPorts');
const mediaLibrary = require('./mediaLibrary');
const settings = require('./settings');
const { useCleanState } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

const { config } = usbPorts;

// What the sockets tell their listeners.
function listen(t, { browsing = false } = {}) {
    const events = [];
    t.after(
        usbPorts.onChange((event) => {
            // The lists becoming usable are a timer of their own (tested apart).
            if (browsing || event.type !== 'browsing') {
                events.push(event);
            }
        })
    );
    return events;
}

const types = (events) => events.map((event) => event.type);

// The clock of the track is one timer after another, so it is ticked one second at a time.
function ticks(t, seconds) {
    for (let i = 0; i < seconds; i++) {
        t.mock.timers.tick(config.tickMs);
    }
}

// A stick in socket A, selected and playing.
function play(t, socket = 'A') {
    useMockTimers(t);
    usbPorts.setPlugged(socket, true);
    usbPorts.selectSource(socket);
}

const titles = () => mediaLibrary.playlistOf('usbStickA').map((file) => file.tags.title);

describe('usbPorts', () => {
    const fixture = useCleanState();
    beforeEach(() => usbPorts.reset());

    describe('the sockets', () => {
        it('start empty and know the two sockets', () => {
            assert.deepEqual(usbPorts.SOCKETS, ['A', 'B']);
            for (const socket of usbPorts.SOCKETS) {
                assert.equal(usbPorts.isPlugged(socket), false);
                assert.equal(usbPorts.deviceOf(socket), null);
            }
            assert.throws(() => usbPorts.isPlugged('C'), /Not a USB socket: C/);
        });

        it('describe the plugged stick as the GUI needs it', () => {
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            assert.deepEqual(usbPorts.deviceOf('A'), {
                deviceId: 1,
                name: 'STICK A',
                type: 'UMASS'
            });
            assert.deepEqual(usbPorts.deviceOf('B'), {
                deviceId: 2,
                name: 'STICK B',
                type: 'UMASS'
            });
        });

        it('tell the listeners about a plug and a pull, with the device before and after', (t) => {
            const events = listen(t);
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('A', false);
            assert.deepEqual(events, [
                {
                    type: 'plug',
                    socket: 'A',
                    previous: null,
                    lost: false,
                    device: { deviceId: 1, name: 'STICK A', type: 'UMASS' }
                },
                {
                    type: 'plug',
                    socket: 'A',
                    previous: { deviceId: 1, name: 'STICK A', type: 'UMASS' },
                    lost: false,
                    device: null
                }
            ]);
        });

        it('hold a fixed stick each: the big one in A, the small one in B (EC 64)', () => {
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            assert.equal(usbPorts.getState().sockets.A.volume, 'usbStickA');
            assert.equal(usbPorts.getState().sockets.B.volume, 'usbStickB');
            assert.ok(usbPorts.playlist('A').length > 40);
            assert.ok(usbPorts.playlist('B').length < 5);
        });

        it('refuse a socket that does not exist', () => {
            assert.throws(() => usbPorts.setPlugged('C', true), /Not a USB socket/);
        });

        it('are kept in the user settings and read again at the start', () => {
            usbPorts.setPlugged('B', true);
            assert.deepEqual(settings.currentSettings.usbSockets, { A: false, B: true });
            assert.equal(fixture.saves, 1);
            usbPorts.setPlugged('B', true);
            assert.equal(fixture.saves, 1, 'no change, no save');

            usbPorts.reset();
            assert.equal(usbPorts.isPlugged('B'), true);
            assert.equal(usbPorts.isPlugged('A'), false);
        });

        it('read the older saved shape (the name of the stick) as plugged, and a damaged one as empty', () => {
            settings.currentSettings.usbSockets = { A: 'usbStickB', B: null };
            usbPorts.reset();
            assert.equal(usbPorts.isPlugged('A'), true);
            assert.equal(usbPorts.getState().sockets.A.volume, 'usbStickA');
            assert.equal(usbPorts.isPlugged('B'), false);
            settings.currentSettings.usbSockets = null;
            usbPorts.reset();
            assert.equal(usbPorts.isPlugged('A'), false);
        });
    });

    describe('the source', () => {
        it('cannot be an empty socket', () => {
            assert.equal(usbPorts.selectSource('A'), false);
            assert.equal(usbPorts.getState().selected, null);
        });

        it('plays the first track of the stick as soon as it is selected', (t) => {
            useMockTimers(t);
            usbPorts.setPlugged('A', true);
            const events = listen(t);
            assert.equal(usbPorts.selectSource('A'), true);
            assert.deepEqual(types(events), ['source', 'state']);
            assert.equal(usbPorts.getState().playing, true);
            assert.equal(usbPorts.metadata().title, 'Fake Opening');
            assert.equal(usbPorts.metadata().index, 0);
            assert.equal(usbPorts.metadata().count, 62);
        });

        it('makes the folder and the metadata lists usable one after the other (EC 66)', (t) => {
            useMockTimers(t);
            usbPorts.setPlugged('A', true);
            usbPorts.selectSource('A');
            const events = listen(t, { browsing: true });
            t.mock.timers.tick(config.folderBrowsingMs - 1);
            assert.deepEqual(events, []);
            t.mock.timers.tick(1);
            assert.deepEqual(events, [{ type: 'browsing', what: 'folder' }]);
            t.mock.timers.tick(config.metadataBrowsingMs);
            assert.deepEqual(
                events.filter((event) => event.type === 'browsing'),
                [
                    { type: 'browsing', what: 'folder' },
                    { type: 'browsing', what: 'metadata' }
                ]
            );
        });

        it('stops the lists when the source is left before they are usable', (t) => {
            play(t);
            const events = listen(t);
            usbPorts.releaseSource();
            t.mock.timers.tick(10000);
            assert.deepEqual(types(events), ['source']);
        });

        it('pauses and keeps its place when another source takes over, and resumes there', (t) => {
            play(t);
            ticks(t, 5);
            usbPorts.next();
            ticks(t, 3);
            usbPorts.releaseSource();
            assert.equal(usbPorts.getState().playing, false);
            ticks(t, 20);
            usbPorts.selectSource('A');
            assert.equal(usbPorts.metadata().index, 1);
            assert.equal(usbPorts.getState().elapsedSec, 3);
            assert.equal(usbPorts.getState().playing, true);
        });

        it('switches from one socket to the other, each keeping its own place', (t) => {
            useMockTimers(t);
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            usbPorts.selectSource('A');
            usbPorts.next();
            usbPorts.selectSource('B');
            assert.equal(usbPorts.getState().selected, 'B');
            assert.equal(usbPorts.metadata().title, 'Fake Blues');
            usbPorts.selectSource('A');
            assert.equal(usbPorts.metadata().index, 1);
        });

        it('is lost with the stick: the pull says so, the player stops and the place is forgotten', (t) => {
            play(t);
            const events = listen(t);
            usbPorts.setPlugged('A', false);
            assert.equal(events[0].lost, true);
            assert.equal(usbPorts.getState().selected, null);
            assert.equal(usbPorts.getState().playing, false);
            ticks(t, 5);
            assert.equal(events.length, 1, 'the clock stopped');
            usbPorts.setPlugged('A', true);
            usbPorts.selectSource('A');
            assert.equal(usbPorts.metadata().index, 0);
        });

        it('a pull of the other socket does not touch the playing one', (t) => {
            play(t);
            usbPorts.setPlugged('B', true);
            const events = listen(t);
            usbPorts.setPlugged('B', false);
            assert.equal(events[0].lost, false);
            assert.equal(usbPorts.getState().selected, 'A');
            assert.equal(usbPorts.getState().playing, true);
        });

        it('plays nothing from a stick without a playable file, and says so', (t) => {
            useMockTimers(t);
            const library = require('../../fixtures').loadFixture('media-library');
            assert.ok(library.volumes.usbStickB);
            t.mock.method(mediaLibrary, 'playlistOf', () => []);
            usbPorts.setPlugged('B', true);
            usbPorts.selectSource('B');
            assert.equal(usbPorts.getState().playing, false);
            assert.equal(usbPorts.metadata(), null);
            usbPorts.play();
            usbPorts.next();
            usbPorts.previous();
            usbPorts.jump(50);
            assert.equal(usbPorts.getState().playing, false);
        });
    });

    describe('the player', () => {
        it('counts the seconds of the track once a second', (t) => {
            play(t);
            const events = listen(t);
            ticks(t, 3);
            assert.deepEqual(types(events), ['time', 'time', 'time']);
            assert.equal(usbPorts.getState().elapsedSec, 3);
        });

        it('pauses and plays again on the same second', (t) => {
            play(t);
            ticks(t, 2);
            usbPorts.pause();
            ticks(t, 10);
            assert.equal(usbPorts.getState().elapsedSec, 2);
            assert.equal(usbPorts.getState().playing, false);
            usbPorts.play();
            ticks(t, 1);
            assert.equal(usbPorts.getState().elapsedSec, 3);
        });

        it('a track ends into the next one in the order of the files', (t) => {
            play(t);
            ticks(t, mediaLibrary.playlistOf('usbStickA')[0].durationSec);
            assert.equal(usbPorts.metadata().title, titles()[1]);
            assert.equal(usbPorts.getState().elapsedSec, 0);
        });

        it('next and previous go through the list and wrap round the ends', (t) => {
            play(t);
            usbPorts.previous();
            assert.equal(usbPorts.metadata().index, 61);
            usbPorts.next();
            assert.equal(usbPorts.metadata().index, 0);
            usbPorts.next();
            assert.equal(usbPorts.metadata().index, 1);
        });

        it('previous restarts a track that has played more than 3 s', (t) => {
            play(t);
            usbPorts.next();
            ticks(t, 3);
            usbPorts.previous();
            assert.equal(usbPorts.metadata().index, 0, 'at 3 s it still goes back');
            usbPorts.next();
            ticks(t, 4);
            usbPorts.previous();
            assert.equal(usbPorts.metadata().index, 1);
            assert.equal(usbPorts.getState().elapsedSec, 0);
        });

        it('jumps to a percent of the track and keeps it inside the track', (t) => {
            play(t);
            const events = listen(t);
            usbPorts.jump(50);
            assert.equal(usbPorts.getState().elapsedSec, 93);
            assert.deepEqual(types(events), ['time']);
            usbPorts.jump(100);
            assert.equal(usbPorts.getState().elapsedSec, 186);
            usbPorts.jump(-5);
            assert.equal(usbPorts.getState().elapsedSec, 0);
            usbPorts.jump(NaN);
            assert.equal(usbPorts.getState().elapsedSec, 0);
        });

        it('ignores the buttons while no socket is the source', () => {
            usbPorts.setPlugged('A', true);
            usbPorts.play();
            usbPorts.pause();
            usbPorts.next();
            usbPorts.previous();
            usbPorts.jump(10);
            usbPorts.cycleRepeat();
            usbPorts.toggleShuffle();
            assert.deepEqual(
                [
                    usbPorts.getState().playing,
                    usbPorts.getState().repeat,
                    usbPorts.getState().shuffle
                ],
                [false, 'NONE', 'NONE']
            );
        });

        it('gives the tags and the cover of the track, and no cover where there is none (EC 63)', (t) => {
            play(t);
            const first = usbPorts.metadata();
            assert.deepEqual(
                [first.title, first.artist, first.album, first.genre, first.art],
                [
                    'Fake Opening',
                    'Fake Band',
                    'Fake Album One',
                    'Rock',
                    '/emulator/art/art-sunset.png'
                ]
            );
            usbPorts.jump(0);
            for (let i = 0; i < 9; i++) {
                usbPorts.next();
            }
            assert.equal(usbPorts.metadata().art, null);
            usbPorts.next();
            usbPorts.next();
            assert.equal(usbPorts.metadata().title, '', 'a file without tags has an empty title');
        });
    });

    describe('repeat and shuffle', () => {
        it('repeat goes none, all, one, none, and is told to the listeners', (t) => {
            play(t);
            const events = listen(t);
            const seen = [];
            for (let i = 0; i < 4; i++) {
                usbPorts.cycleRepeat();
                seen.push(usbPorts.getState().repeat);
            }
            assert.deepEqual(seen, ['ALL', 'ONE', 'NONE', 'ALL']);
            assert.equal(
                types(events).every((type) => type === 'setting'),
                true
            );
        });

        it('repeat one plays the same track again', (t) => {
            play(t);
            usbPorts.cycleRepeat();
            usbPorts.cycleRepeat();
            const events = listen(t);
            ticks(t, mediaLibrary.playlistOf('usbStickA')[0].durationSec);
            assert.equal(usbPorts.metadata().index, 0);
            assert.equal(usbPorts.getState().elapsedSec, 0);
            assert.ok(types(events).includes('track'));
        });

        it('shuffle plays a fixed order: every second track going up, then the others', (t) => {
            play(t, 'B');
            usbPorts.toggleShuffle();
            const indexes = [usbPorts.metadata().index];
            for (let i = 0; i < 3; i++) {
                usbPorts.next();
                indexes.push(usbPorts.metadata().index);
            }
            assert.deepEqual(indexes, [0, 2, 1, 3]);
            usbPorts.toggleShuffle();
            usbPorts.next();
            assert.equal(usbPorts.getState().shuffle, 'NONE');
            assert.equal(
                usbPorts.metadata().index,
                0,
                'the plain order goes on from the track that plays'
            );
        });

        it('keep their values for each socket', (t) => {
            useMockTimers(t);
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            usbPorts.selectSource('A');
            usbPorts.toggleShuffle();
            usbPorts.selectSource('B');
            assert.equal(usbPorts.getState().shuffle, 'NONE');
            usbPorts.selectSource('A');
            assert.equal(usbPorts.getState().shuffle, 'TRACKS');
        });
    });

    describe('the end of the list (EC 67)', () => {
        function playToLast(t) {
            play(t, 'B');
            for (let i = 0; i < 3; i++) {
                usbPorts.next();
            }
            usbPorts.jump(99);
        }

        it('stops the player on the first track and tells the listeners', (t) => {
            playToLast(t);
            const events = listen(t);
            ticks(t, 200);
            assert.deepEqual(types(events), ['time', 'end']);
            assert.equal(usbPorts.getState().playing, false);
            assert.equal(usbPorts.getState().ended, true);
            assert.equal(usbPorts.getState().selected, 'B');
            assert.equal(usbPorts.metadata(), null);
        });

        it('play starts the list again from the first track', (t) => {
            playToLast(t);
            ticks(t, 200);
            const events = listen(t);
            usbPorts.play();
            assert.deepEqual(types(events), ['track', 'state']);
            assert.equal(usbPorts.metadata().index, 0);
            assert.equal(usbPorts.getState().playing, true);
        });

        it('repeat all starts the list again by itself', (t) => {
            playToLast(t);
            usbPorts.cycleRepeat();
            ticks(t, 200);
            assert.equal(usbPorts.getState().playing, true);
            assert.equal(usbPorts.metadata().index, 0);
        });

        it('selecting the source again after the end shows the first track and plays', (t) => {
            playToLast(t);
            ticks(t, 200);
            usbPorts.releaseSource();
            usbPorts.selectSource('B');
            assert.equal(usbPorts.getState().ended, false);
            assert.equal(usbPorts.metadata().index, 0);
        });
    });

    describe('the playing list of a list (EC 75)', () => {
        const filter = { filterEnum: 3, idLevel1: 4, idLevel2: 2147483647, idLevel3: 2147483647 };
        const listOf = (count) => ({
            filter,
            path: 'AlbumSongs',
            playListName: '',
            files: mediaLibrary.playlistOf('usbStickA').slice(5, 5 + count)
        });

        it('is all the songs of the stick until a song of a list is played', (t) => {
            play(t);
            assert.deepEqual(usbPorts.queueInfo('A'), {
                filter: {
                    filterEnum: 6,
                    idLevel1: 2147483647,
                    idLevel2: 2147483647,
                    idLevel3: 2147483647
                },
                path: 'AllSongs',
                playListName: ''
            });
        });

        it('becomes the list that a song was played from, and the song plays from its start', (t) => {
            play(t);
            ticks(t, 5);
            const events = listen(t);
            assert.equal(usbPorts.playFrom(listOf(4), 2), true);
            assert.deepEqual(types(events), ['queue', 'track']);
            assert.equal(usbPorts.metadata().index, 2);
            assert.equal(usbPorts.metadata().count, 4);
            assert.equal(usbPorts.getState().elapsedSec, 0);
            assert.equal(usbPorts.queueInfo('A').path, 'AlbumSongs');
            usbPorts.next();
            usbPorts.next();
            assert.equal(usbPorts.metadata().index, 0, 'the list wraps at its own end');
        });

        it('plays again when it was paused, and refuses what is not a song of the list', (t) => {
            play(t);
            usbPorts.pause();
            assert.equal(usbPorts.playFrom(listOf(4), 1), true);
            assert.equal(usbPorts.getState().playing, true);
            assert.equal(usbPorts.playFrom(listOf(4), 4), false);
            assert.equal(usbPorts.playFrom(listOf(0), 0), false);
            usbPorts.releaseSource();
            assert.equal(usbPorts.playFrom(listOf(4), 0), false, 'it is not the source');
        });

        it('stays with the socket when the source is left and taken again', (t) => {
            play(t);
            usbPorts.playFrom(listOf(4), 3);
            usbPorts.releaseSource();
            usbPorts.selectSource('A');
            assert.equal(usbPorts.metadata().index, 3);
            assert.equal(usbPorts.playlist('A').length, 4);
        });
    });
});
