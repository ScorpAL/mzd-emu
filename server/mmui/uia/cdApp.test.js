const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const cdApp = require('./cdApp');
const fmradioApp = require('./fmradioApp');
const dispatcher = require('../dispatcher');
const discDrive = require('../services/discDrive');
const settings = require('../services/settings');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const { assertSendMatches } = require('../../testing/guiContract');
const { createMockWs, contextPaths, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

const { config } = discDrive;

function startFromDefaults() {
    settings.currentSettings.cdDisc = settings.DEFAULT_SETTINGS.cdDisc;
    discDrive.reset();
    tuner.reset();
}

// A GUI event through the dispatcher, as the GUI sends it (uiaId cd unless it says another).
function send(ws, eventId, payload, uiaId = 'cd') {
    dispatcher(ws, uiaId, eventId, payload === undefined ? {} : { payload });
}

function messagesOf(ws, msgId) {
    return ws.messages.filter((m) => m.msgId === msgId).map((m) => m.params.payload);
}

// The unit finishes loading: each step is a timer that the one before sets.
function finishLoading(t) {
    for (const ms of [config.loadingMs, config.readingMs, config.typeAfterStandbyMs]) {
        t.mock.timers.tick(ms);
    }
}

// The unit starts to play by itself a moment after it became the source (no Play from the MMUI).
function startPlaying(t) {
    t.mock.timers.tick(config.sourceChangeMs);
}

describe('cdApp', () => {
    useCleanState();
    beforeEach(() => {
        startFromDefaults();
        fmradioApp.register();
        cdApp.register();
    });

    // A GUI connection that the status menu knows (so it gets the application messages), with the
    // disc that is already in the drive. Every test checks what the server sent against the GUI.
    function connect(t, { disc = true, screens = [['system', 'HomeScreen']] } = {}) {
        useMockTimers(t);
        if (disc) {
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
        }
        const ws = createMockWs();
        t.after(() => {
            assertSendMatches(ws.messages);
            ws.close();
        });
        setBackStack(...screens);
        statusMenu.sendAll(ws);
        ws.messages.length = 0;
        return ws;
    }

    // The CD is the source, opened from the Entertainment list.
    function openCd(t, options) {
        const ws = connect(t, options);
        setBackStack(['system', 'HomeScreen'], ['system', 'Entertainment']);
        send(ws, 'SelectCD', undefined, 'system');
        return ws;
    }

    describe('the Entertainment item', () => {
        it('is shown (StatusMenuVisible) once per connection when the vehicle has the unit, greyed without a disc', (t) => {
            useMockTimers(t);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            statusMenu.refresh();
            const visible = ws.messages.filter(
                (m) => m.msgId === 'StatusMenuVisible' && m.params.payload.appName === 'cd'
            );
            assert.deepEqual(
                visible.map((m) => m.params.payload),
                [{ appName: 'cd', state: 'Visible' }]
            );
            const status = ws.messages.filter(
                (m) => m.msgId === 'StatusMenu' && m.params.payload.statusMenu.appName === 'cd'
            );
            assert.equal(status[0].params.payload.statusMenu.appStatus, 'Unavailable');
        });
    });

    describe('the first message', () => {
        it('goes to a new connection with the item: the GUI loads the CD application then, not at a source switch', (t) => {
            useMockTimers(t);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            const ids = ws.messages.filter((m) => m.uiaId === 'cd').map((m) => m.msgId);
            assert.deepEqual(ids, ['OperationStatus']);
            assertSendMatches(ws.messages);
            ws.close();
        });
    });

    describe('becoming the source', () => {
        it('makes the Entertainment item available once the application exists, with a disc', () => {
            statusMenu.implemented.cd = false;
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
            assert.equal(statusMenu.isAvailable('cd'), false);
            cdApp.register();
            assert.equal(statusMenu.isAvailable('cd'), true);
        });

        it('keeps the item greyed while the drive is empty', () => {
            assert.equal(statusMenu.isAvailable('cd'), false);
        });

        it('opens the CD: unit asked first, disc type, settings, tracks, time, status, NowPlaying', (t) => {
            const ws = openCd(t);
            assert.deepEqual(msgIds(ws), [
                'DiscType',
                'RepeatSetting',
                'ShuffleSetting',
                'TotalTrackNumber',
                'CurrentTrackPlayStatus',
                'OperationStatus',
                'StatusUpdateAudioSource'
            ]);
            assert.deepEqual(contextPaths(ws), ['fmradio/Idle', 'cd/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['cd/NowPlaying']);
            assert.deepEqual(payloadOf(ws, 'DiscType'), { type: 'AudioCD' });
            assert.equal(payloadOf(ws, 'TotalTrackNumber').number, 8);
            assert.deepEqual(payloadOf(ws, 'CurrentTrackPlayStatus').status, {
                currentTrackNumber: 1,
                length: { hours: 0, minutes: 3, seconds: 7 },
                elapsed: { hours: 0, minutes: 0, seconds: 0 }
            });
            assert.equal(discDrive.getState().selected, true);
            assert.equal(
                ws.messages.find((m) => m.ctxtId === 'NowPlaying').params.payload.diskType,
                'AudioCD'
            );
        });

        it('parks the radio that played before', (t) => {
            const ws = openCd(t);
            assert.equal(tuner.getState().band, 'FM');
            assert.ok(msgIds(ws).includes('StatusUpdateAudioSource'));
        });
    });

    describe('the clock', () => {
        it('sends the elapsed time of the track every second while it is the source', (t) => {
            const ws = openCd(t);
            startPlaying(t);
            ws.messages.length = 0;
            t.mock.timers.tick(config.tickMs);
            t.mock.timers.tick(config.tickMs);
            const times = messagesOf(ws, 'CurrentTrackPlayStatus').map(
                (p) => p.status.elapsed.seconds
            );
            assert.deepEqual(times, [1, 2]);
        });
    });

    describe('the player buttons', () => {
        it('pause and resume, next and previous work on the unit', (t) => {
            const ws = openCd(t);
            startPlaying(t);
            send(ws, 'Global.Pause', undefined, 'common');
            assert.equal(discDrive.getState().operationStatus, 'Paused');
            send(ws, 'Global.Resume', undefined, 'common');
            assert.equal(discDrive.getState().operationStatus, 'Playing');
            send(ws, 'Global.Next', undefined, 'common');
            assert.equal(discDrive.getState().track, 2);
        });

        it('are not answered while the CD is not the source', (t) => {
            const ws = connect(t);
            send(ws, 'Global.Next', undefined, 'common');
            assert.equal(discDrive.getState().track, 1);
        });

        it('repeat and shuffle set the unit, which tells the GUI', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            send(ws, 'SelectRepeatMusic', { repeatMusicSetting: 'RepeatTrack' });
            send(ws, 'SelectShuffleMusic', { shuffleMusicSetting: 'ShuffleDisk' });
            assert.equal(discDrive.getState().repeat, 'RepeatTrack');
            assert.equal(discDrive.getState().shuffle, 'ShuffleDisk');
            assert.deepEqual(messagesOf(ws, 'RepeatSetting').pop(), {
                repeatSetting: 'RepeatTrack'
            });
            assert.deepEqual(messagesOf(ws, 'ShuffleSetting').pop(), {
                shuffleSetting: 'ShuffleDisk'
            });
        });

        it('the scan buttons start and stop the scan', (t) => {
            const ws = openCd(t);
            send(ws, 'HandleStartScan');
            assert.equal(discDrive.getState().scanOn, true);
            send(ws, 'HandleStopScan');
            assert.equal(discDrive.getState().scanOn, false);
        });
    });

    describe('the screens', () => {
        it('the source button goes to Entertainment, the equalizer to the Sound tab', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            send(ws, 'SelectSource');
            send(ws, 'GoSettings', { TabID: 5 });
            assert.deepEqual(contextPaths(ws), ['system/Entertainment', 'audiosettings/SoundTab']);
        });

        it('the track list pushes TrackList and says what the list is', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            send(ws, 'SelectTrackList');
            assert.deepEqual(contextPaths(ws), ['cd/TrackList']);
            assert.deepEqual(payloadOf(ws, 'UserSelection'), {
                content: { Selection_Name: '', DiscIsCDDA: true, FolderIsRoot: true }
            });
            assert.deepEqual(backStackPaths().slice(-2), ['cd/NowPlaying', 'cd/TrackList']);
        });

        it('a track of the list plays that track and goes to NowPlaying', (t) => {
            const ws = openCd(t);
            send(ws, 'SelectTrackList');
            ws.messages.length = 0;
            send(ws, 'SelectTrackNumber', { trackNumber: 3 });
            assert.equal(discDrive.getState().track, 4);
            assert.deepEqual(contextPaths(ws), ['cd/NowPlaying']);
        });

        it('a track that the disc does not have changes nothing', (t) => {
            const ws = openCd(t);
            send(ws, 'SelectTrackList');
            ws.messages.length = 0;
            send(ws, 'SelectTrackNumber', { trackNumber: 99 });
            assert.equal(discDrive.getState().track, 1);
            assert.deepEqual(contextPaths(ws), []);
        });
    });

    describe('inserting and ejecting a disc', () => {
        it('tells the status bar, step by step, and the GUI the status of the unit', (t) => {
            const ws = connect(t, { disc: false });
            discDrive.setDisc('audioCd');
            finishLoading(t);
            const notifications = messagesOf(ws, 'TimedSbn_Notification').map(
                (p) => p.notification
            );
            assert.deepEqual(notifications, ['DiscInserted', 'DiscLoading']);
            assert.ok(msgIds(ws).includes('ClearMetadata'));
            assert.deepEqual(
                messagesOf(ws, 'OperationStatus').map((p) => p.status.operationStatus),
                ['LoadingDisc', 'ReadingDisc', 'Standby', 'Standby']
            );
        });

        it('switches to the CD with the focus when the Home screen is shown', (t) => {
            const ws = connect(t, { disc: false });
            discDrive.setDisc('audioCd');
            finishLoading(t);
            assert.equal(discDrive.getState().selected, true);
            assert.deepEqual(contextPaths(ws).slice(-1), ['cd/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['cd/NowPlaying']);
        });

        it('switches to the CD in the background when another application is on the screen', (t) => {
            const ws = connect(t, {
                disc: false,
                screens: [
                    ['system', 'HomeScreen'],
                    ['fmradio', 'NowPlaying']
                ]
            });
            discDrive.setDisc('audioCd');
            finishLoading(t);
            assert.equal(discDrive.getState().selected, true);
            assert.deepEqual(
                contextPaths(ws).filter((p) => p === 'cd/NowPlaying'),
                []
            );
            assert.deepEqual(backStackPaths(), ['system/HomeScreen', 'fmradio/NowPlaying']);
            assert.ok(msgIds(ws).includes('StatusUpdateAudioSource'));
        });

        it('a disc that was in the drive at the start is not a fresh one: no switch', (t) => {
            const ws = connect(t);
            t.mock.timers.tick(config.loadingMs);
            assert.deepEqual(contextPaths(ws), []);
            assert.equal(discDrive.getState().selected, false);
        });
    });

    // Ejecting the disc of the source (analysis 30 section 1.4): the first status of the eject
    // (EjectingDisc, drive ready) makes the CD send audio status 0 with the User reason, so the
    // source before it takes over at once and no dialog opens.
    describe('ejecting the disc of the source', () => {
        const { audioSourceManager } = {
            audioSourceManager: require('../services/audioSourceManager')
        };

        function eject(t) {
            discDrive.setDisc('none');
            t.mock.timers.tick(config.ejectingMs);
        }

        function dialogs(ws) {
            return contextPaths(ws).filter((p) => p.startsWith('system/SourceReconnect'));
        }

        it('tells the status bar and stops the unit at EjectingDisc; DiscEjected sends nothing more', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            discDrive.setDisc('none');
            assert.deepEqual(
                messagesOf(ws, 'TimedSbn_Notification').map((p) => p.notification),
                ['EjectingDisc']
            );
            assert.ok(contextPaths(ws).includes('cd/Idle'));
            assert.equal(discDrive.getState().selected, false);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            const sent = ws.messages.length;
            t.mock.timers.tick(config.ejectingMs);
            assert.deepEqual(
                messagesOf(ws, 'TimedSbn_Notification').map((p) => p.notification),
                ['EjectingDisc', 'EjectedDisc']
            );
            assert.equal(statusMenu.isAvailable('cd'), false);
            assert.deepEqual(
                ws.messages.slice(sent).map((m) => m.msgId || m.ctxtId),
                ['TimedSbn_Notification', 'OperationStatus']
            );
        });

        it('on the CD screen: the radio takes over at once with its screen and no dialog opens', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            eject(t);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
            assert.deepEqual(dialogs(ws), []);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.equal(audioSourceManager.isReconnecting(), false);
        });

        it('with another screen on top the radio takes over in the background: the screen stays', (t) => {
            const ws = openCd(t);
            setBackStack(['cd', 'NowPlaying'], ['audiosettings', 'SoundTab']);
            ws.messages.length = 0;
            eject(t);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(contextPaths(ws), ['cd/Idle']);
            assert.deepEqual(dialogs(ws), []);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'audiosettings/SoundTab']);
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            assert.deepEqual(contextPaths(ws), ['cd/Idle']);
        });

        it('a disc put in afterwards switches to the CD again', (t) => {
            const ws = openCd(t);
            eject(t);
            discDrive.setDisc('audioCd');
            finishLoading(t);
            // The radio's screen is on top, so the CD takes over in the background (EC 54).
            assert.equal(audioSourceManager.slots().active, 'cd');
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.ok(ws.messages.some((m) => m.msgId === 'StatusUpdateAudioSource'));
        });

        it('every GUI connection gets the same, whatever the first one changed in the back stack', (t) => {
            const first = openCd(t);
            const second = createMockWs();
            t.after(() => second.close());
            statusMenu.sendAll(second);
            first.messages.length = 0;
            second.messages.length = 0;
            eject(t);
            for (const ws of [first, second]) {
                assert.deepEqual([...new Set(contextPaths(ws))], ['cd/Idle', 'fmradio/NowPlaying']);
            }
        });
    });

    // The wait for the CD to come back belongs to the System reason (drive not ready, CD service
    // stopped; analysis 30 sections 1.2 to 1.4). The emulator has no input for those causes, so the
    // tests start it through the manager's API, as the CD application would.
    describe('the CD lost with the System reason (reconnect wait)', () => {
        const { audioSourceManager } = {
            audioSourceManager: require('../services/audioSourceManager')
        };

        function lose() {
            discDrive.releaseSource();
            audioSourceManager.sourceLost('cd', { reason: 'System' });
        }

        it('on the CD screen: the dialog "Verifying CD" opens, and nothing takes over yet', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            lose();
            assert.deepEqual(contextPaths(ws), ['cd/Idle', 'system/SourceReconnect']);
            const dialog = ws.messages.find((m) => m.ctxtId === 'SourceReconnect');
            assert.deepEqual(dialog.params, { payload: { audioSource: 'CD' } });
            assert.deepEqual(backStackPaths(), ['system/SourceReconnect']);
            assert.equal(audioSourceManager.slots().active, 'cd');
            assert.equal(audioSourceManager.isReconnecting(), true);
        });

        it('when the time is over the radio takes over in the background and the failure dialog opens', (t) => {
            const ws = openCd(t);
            lose();
            ws.messages.length = 0;
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.equal(audioSourceManager.isReconnecting(), false);
            assert.deepEqual(
                contextPaths(ws).filter((p) => p !== 'cd/Idle'),
                ['system/SourceReconnectFailed']
            );
            assert.deepEqual(ws.messages.find((m) => m.ctxtId === 'SourceReconnectFailed').params, {
                payload: { audioSource: 'CD' }
            });
            // The radio's screen is where the CD's was, below the dialog (EC 80).
            assert.deepEqual(backStackPaths(), [
                'fmradio/NowPlaying',
                'system/SourceReconnectFailed'
            ]);
        });

        it('OK of the failure dialog shows the Entertainment list over the radio', (t) => {
            const ws = openCd(t);
            lose();
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            ws.messages.length = 0;
            dispatcher(ws, 'common', 'Global.Yes', {});
            assert.deepEqual(contextPaths(ws), ['system/Entertainment']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'system/Entertainment']);
        });

        it('the button of the wait dialog shows the Entertainment list; the failure dialog opens on it later', (t) => {
            const ws = openCd(t);
            lose();
            ws.messages.length = 0;
            dispatcher(ws, 'system', 'SelectEntertainmentMenu', {});
            assert.deepEqual(contextPaths(ws), ['system/Entertainment']);
            assert.deepEqual(backStackPaths(), ['system/Entertainment']);
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            assert.deepEqual(contextPaths(ws).slice(-1), ['system/SourceReconnectFailed']);
            assert.deepEqual(backStackPaths(), [
                'fmradio/NowPlaying',
                'system/Entertainment',
                'system/SourceReconnectFailed'
            ]);
        });

        it('the same source again during the wait: success, the CD opens with its screen, no failure dialog', (t) => {
            const ws = openCd(t);
            lose();
            audioSourceManager.activate(ws, 'cd');
            assert.equal(audioSourceManager.isReconnecting(), false);
            assert.deepEqual(contextPaths(ws).slice(-1), ['cd/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['cd/NowPlaying']);
            ws.messages.length = 0;
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            assert.deepEqual(contextPaths(ws), []);
            assert.equal(audioSourceManager.slots().active, 'cd');
        });

        it('another source chosen during the wait raises the failure: the radio shows its screen, no dialog on it', (t) => {
            const ws = openCd(t);
            lose();
            ws.messages.length = 0;
            audioSourceManager.activate(ws, 'fmradio');
            assert.equal(audioSourceManager.isReconnecting(), false);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
            assert.deepEqual(
                contextPaths(ws).filter((p) => p.includes('Reconnect')),
                []
            );
        });

        it('another source activated in the background during the wait: the failure dialog opens', (t) => {
            const ws = openCd(t);
            lose();
            ws.messages.length = 0;
            audioSourceManager.activate(ws, 'fmradio', { background: true });
            assert.equal(audioSourceManager.isReconnecting(), false);
            assert.deepEqual(contextPaths(ws).slice(-1), ['system/SourceReconnectFailed']);
            assert.deepEqual(backStackPaths(), ['system/SourceReconnectFailed']);
        });

        it('with another screen on top the CD plays out in silence: no dialog, the radio takes over later in the background', (t) => {
            const ws = openCd(t);
            setBackStack(['cd', 'NowPlaying'], ['audiosettings', 'SoundTab']);
            ws.messages.length = 0;
            lose();
            assert.deepEqual(contextPaths(ws), ['cd/Idle']);
            assert.deepEqual(backStackPaths(), ['audiosettings/SoundTab']);
            t.mock.timers.tick(audioSourceManager.config.reconnectMs.cd);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(contextPaths(ws), ['cd/Idle']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'audiosettings/SoundTab']);
        });
    });

    describe('a data disc (MP3 files)', () => {
        // The data disc was in the drive at the start, and the CD is the source.
        function openData(t) {
            settings.currentSettings.cdDisc = 'dataCd';
            const ws = openCd(t, { disc: false });
            return ws;
        }

        it('opens as DataCD: type, tags of the first file of the root, NowPlaying with the type', (t) => {
            const ws = openData(t);
            assert.deepEqual(payloadOf(ws, 'DiscType'), { type: 'DataCD' });
            assert.deepEqual(payloadOf(ws, 'TotalTrackNumber'), { number: 2 });
            assert.deepEqual(payloadOf(ws, 'CurrentMetaData'), {
                status: {
                    trackMetadata: {
                        songName: 'Fake Unicode Tune',
                        artistName: 'Fäke Ärtist',
                        albumName: 'Fäke Älbum',
                        folderName: ''
                    }
                }
            });
            assert.equal(
                ws.messages.find((m) => m.ctxtId === 'NowPlaying').params.payload.diskType,
                'DataCD'
            );
        });

        it('the root folder button opens the list: ContentList, and UserSelection says "Disc" is the root', (t) => {
            const ws = openData(t);
            ws.messages.length = 0;
            send(ws, 'SelectRootFolder');
            assert.deepEqual(contextPaths(ws), ['cd/ContentList']);
            const content = { Selection_Name: 'Disc', DiscIsCDDA: false, FolderIsRoot: true };
            assert.deepEqual(payloadOf(ws, 'UserSelection'), { content });
            assert.deepEqual(ws.messages.find((m) => m.ctxtId === 'ContentList').params.payload, {
                content
            });
        });

        it('a folder of the list is entered by its index: only UserSelection is sent, the list stays', (t) => {
            const ws = openData(t);
            send(ws, 'SelectRootFolder');
            ws.messages.length = 0;
            send(ws, 'SelectFolderName', { folderIndex: 0 });
            assert.deepEqual(contextPaths(ws), []);
            assert.deepEqual(payloadOf(ws, 'UserSelection'), {
                content: { Selection_Name: 'Rock', DiscIsCDDA: false, FolderIsRoot: false }
            });
        });

        it('Back goes up a folder, and from the root it leaves the list', (t) => {
            const ws = openData(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'SelectFolderName', { folderIndex: 0 });
            ws.messages.length = 0;
            send(ws, 'Global.GoBack', undefined, 'common');
            assert.deepEqual(contextPaths(ws), []);
            assert.equal(payloadOf(ws, 'UserSelection').content.FolderIsRoot, true);
            send(ws, 'Global.GoBack', undefined, 'common');
            assert.deepEqual(contextPaths(ws), ['cd/NowPlaying']);
        });

        it('a file of the list plays: the folder is the playing one, the tags and the count follow', (t) => {
            const ws = openData(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'SelectFolderName', { folderIndex: 0 });
            ws.messages.length = 0;
            send(ws, 'SelectAudioFileName', { audioFileIndex: 2 });
            assert.deepEqual(contextPaths(ws), ['cd/NowPlaying']);
            assert.deepEqual(payloadOf(ws, 'TotalTrackNumber'), { number: 3 });
            assert.deepEqual(payloadOf(ws, 'CurrentMetaData').status.trackMetadata, {
                songName: 'Fake Ballad',
                artistName: 'Fake Band',
                albumName: 'Fake Album One',
                folderName: 'Rock'
            });
            assert.equal(payloadOf(ws, 'CurrentTrackPlayStatus').status.currentTrackNumber, 2);
        });

        it('a file with no tags shows its name as the title', (t) => {
            const ws = openData(t);
            send(ws, 'SelectRootFolder');
            ws.messages.length = 0;
            send(ws, 'SelectAudioFileName', { audioFileIndex: 3 });
            assert.deepEqual(payloadOf(ws, 'CurrentMetaData').status.trackMetadata, {
                songName: 'no tags',
                artistName: '',
                albumName: '',
                folderName: ''
            });
        });

        it('the tags change with the track: next sends the new ones', (t) => {
            const ws = openData(t);
            startPlaying(t);
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'common');
            assert.equal(payloadOf(ws, 'CurrentMetaData').status.trackMetadata.songName, 'no tags');
        });

        it('the data repeat and shuffle events set the folder values', (t) => {
            const ws = openData(t);
            ws.messages.length = 0;
            send(ws, 'SelectRepeatData', { repeatDataSetting: 'RepeatFolder' });
            send(ws, 'SelectShuffleData', { shuffleDataSetting: 'ShuffleFolder' });
            assert.deepEqual(messagesOf(ws, 'RepeatSetting').pop(), {
                repeatSetting: 'RepeatFolder'
            });
            assert.deepEqual(messagesOf(ws, 'ShuffleSetting').pop(), {
                shuffleSetting: 'ShuffleFolder'
            });
        });

        it('the folder events of a data disc do nothing for an audio CD', (t) => {
            const ws = openCd(t);
            ws.messages.length = 0;
            send(ws, 'SelectRootFolder');
            send(ws, 'SelectAudioFileName', { audioFileIndex: 0 });
            assert.deepEqual(ws.messages, []);
        });
    });
});
