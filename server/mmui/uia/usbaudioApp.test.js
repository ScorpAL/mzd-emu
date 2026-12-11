const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const usbaudioApp = require('./usbaudioApp');
const cdApp = require('./cdApp');
const fmradioApp = require('./fmradioApp');
const dispatcher = require('../dispatcher');
const audioSourceManager = require('../services/audioSourceManager');
const discDrive = require('../services/discDrive');
const mediaLibrary = require('../services/mediaLibrary');
const settings = require('../services/settings');
const statusMenu = require('../services/statusMenu');
const tuner = require('../services/tuner');
const usbPorts = require('../services/usbPorts');
const { assertSendMatches } = require('../../testing/guiContract');
const { createMockWs, contextPaths, msgIds, payloadOf } = require('../../testing/mockWs');
const { useCleanState, setBackStack, backStackPaths } = require('../../testing/state');
const { useMockTimers } = require('../../testing/timers');

const { config } = usbPorts;

// A GUI event through the dispatcher, as the GUI sends it (uiaId usbaudio unless it says another).
function send(ws, eventId, payload, uiaId = 'usbaudio') {
    dispatcher(ws, uiaId, eventId, payload === undefined ? {} : { payload });
}

function messagesOf(ws, msgId) {
    return ws.messages.filter((m) => m.msgId === msgId).map((m) => m.params.payload);
}

function ticks(t, seconds) {
    for (let i = 0; i < seconds; i++) {
        t.mock.timers.tick(config.tickMs);
    }
}

const usbBrowse = require('../services/usbBrowse');

const INVALID = usbBrowse.OBJECT_ID_INVALID;

// A filter as the GUI sends it for a list.
function filterOf(filterEnum, ids = [], sortOrder = 1) {
    return {
        filterEnum,
        idLevel1: ids[0] === undefined ? INVALID : ids[0],
        idLevel2: ids[1] === undefined ? INVALID : ids[1],
        idLevel3: ids[2] === undefined ? INVALID : ids[2],
        sortOrder
    };
}

const idOf = (entity, name) => usbBrowse.idOfName('usbStickA', entity, name);

// The list screen that the last context change of the connection opened: its context and payload.
function lastScreen(ws) {
    const frame = ws.messages.filter((m) => m.msgType === 'ctxtChg').at(-1);
    return frame && { ctxtId: frame.ctxtId, payload: frame.params && frame.params.payload };
}

describe('usbaudioApp', () => {
    useCleanState();
    beforeEach(() => {
        settings.currentSettings.usbSockets = { ...settings.DEFAULT_SETTINGS.usbSockets };
        usbPorts.reset();
        tuner.reset();
        fmradioApp.register();
        usbaudioApp.register();
    });

    // A GUI connection that the status menu knows (so it gets the application messages). Every test
    // checks what the server sent against what the GUI reads.
    function connect(t, { screens = [['system', 'HomeScreen']], sticks = {} } = {}) {
        useMockTimers(t);
        for (const [socket, stick] of Object.entries(sticks)) {
            usbPorts.setPlugged(socket, Boolean(stick));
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

    // Socket A is the source, opened from the Entertainment list.
    function openA(t, options = {}) {
        const ws = connect(t, {
            screens: [
                ['system', 'HomeScreen'],
                ['system', 'Entertainment']
            ],
            sticks: { A: 'usbStickA' },
            ...options
        });
        send(ws, 'SelectUSBA', undefined, 'system');
        return ws;
    }

    describe('the Entertainment items', () => {
        it('are sent for both sockets at the start, greyed while the sockets are empty', (t) => {
            useMockTimers(t);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(messagesOf(ws, 'StatusMenuUSBAudio'), [
                {
                    statusMenuUSBAudio: {
                        usbAB: 'USB_A',
                        statusMenu: { appStatus: 'Unavailable' },
                        displayName: ''
                    }
                },
                {
                    statusMenuUSBAudio: {
                        usbAB: 'USB_B',
                        statusMenu: { appStatus: 'Unavailable' },
                        displayName: ''
                    }
                }
            ]);
            assertSendMatches(ws.messages);
            ws.close();
        });

        it('become available with the name of the stick, and a source that exists', (t) => {
            const ws = connect(t);
            statusMenu.implemented.usbaudio = false;
            assert.equal(statusMenu.isAvailable('usba'), false);
            statusMenu.implemented.usbaudio = true;
            usbPorts.setPlugged('B', true);
            assert.equal(statusMenu.isAvailable('usbb'), true);
            assert.equal(statusMenu.isAvailable('usba'), false);
            assert.deepEqual(messagesOf(ws, 'StatusMenuUSBAudio'), [
                {
                    statusMenuUSBAudio: {
                        usbAB: 'USB_B',
                        statusMenu: { appStatus: 'Available' },
                        displayName: 'STICK B'
                    }
                }
            ]);
        });

        it('cannot be opened while the socket is empty: the not-available notification', (t) => {
            const ws = connect(t, { screens: [['system', 'Entertainment']] });
            send(ws, 'SelectUSBA', undefined, 'system');
            assert.deepEqual(msgIds(ws), ['TimedSBN_SourceNotAvailable']);
            assert.deepEqual(payloadOf(ws, 'TimedSBN_SourceNotAvailable'), {
                audioSource: 'USB_A'
            });
            assert.deepEqual(contextPaths(ws), []);
        });
    });

    describe('the connection of a stick', () => {
        it('a new GUI connection hears about the sticks that are plugged in (it loads the application)', (t) => {
            useMockTimers(t);
            usbPorts.setPlugged('A', true);
            usbPorts.setPlugged('B', true);
            const ws = createMockWs();
            statusMenu.sendAll(ws);
            assert.deepEqual(messagesOf(ws, 'TimedSbn_ConnectionStatus'), [
                { status: 'Connected', usb: 'A', name: 'STICK A', deviceId: 1, type: 'UMASS' },
                { status: 'Connected', usb: 'B', name: 'STICK B', deviceId: 2, type: 'UMASS' }
            ]);
            assertSendMatches(ws.messages);
            ws.close();
        });

        it('plugging says Connected after the item became available', (t) => {
            const ws = connect(t);
            usbPorts.setPlugged('A', true);
            assert.deepEqual(
                ws.messages.map((m) => `${m.uiaId}/${m.msgId}`),
                ['system/StatusMenuUSBAudio', 'usbaudio/TimedSbn_ConnectionStatus']
            );
            assert.deepEqual(payloadOf(ws, 'TimedSbn_ConnectionStatus'), {
                status: 'Connected',
                usb: 'A',
                name: 'STICK A',
                deviceId: 1,
                type: 'UMASS'
            });
        });

        it('pulling says Disconnected with the reason User, and greys the item', (t) => {
            const ws = connect(t, { sticks: { A: 'usbStickA' } });
            usbPorts.setPlugged('A', false);
            assert.deepEqual(messagesOf(ws, 'TimedSbn_ConnectionStatus'), [
                {
                    status: 'Disconnected',
                    usb: 'A',
                    name: 'STICK A',
                    deviceId: 1,
                    type: 'UMASS',
                    reason: 'User'
                }
            ]);
            assert.equal(
                payloadOf(ws, 'StatusMenuUSBAudio').statusMenuUSBAudio.statusMenu.appStatus,
                'Unavailable'
            );
        });

        it('a pulled and plugged stick is a disconnect and a connect', (t) => {
            const ws = connect(t, { sticks: { A: 'usbStickA' } });
            usbPorts.setPlugged('A', false);
            usbPorts.setPlugged('A', true);
            assert.deepEqual(
                messagesOf(ws, 'TimedSbn_ConnectionStatus').map((p) => [p.status, p.name]),
                [
                    ['Disconnected', 'STICK A'],
                    ['Connected', 'STICK A']
                ]
            );
        });
    });

    describe('becoming the source', () => {
        it('sends the device, the playing list and track, the time and the state, then the screen', (t) => {
            const ws = openA(t);
            assert.deepEqual(
                ws.messages
                    .filter((m) => m.msgType === 'msg' || m.msgType === 'ctxtChg')
                    .map((m) => `${m.uiaId}/${m.msgId || m.ctxtId}`),
                [
                    'fmradio/Idle',
                    'usbaudio/DeviceSelected',
                    'usbaudio/NowPlayingData',
                    'usbaudio/ObjectInfo',
                    'usbaudio/PlaybackStatus',
                    'usbaudio/CoverArt',
                    'usbaudio/PlayerState',
                    'system/StatusUpdateAudioSource',
                    'usbaudio/NowPlaying'
                ]
            );
            assert.deepEqual(payloadOf(ws, 'DeviceSelected'), { deviceId: 1 });
            assert.deepEqual(payloadOf(ws, 'NowPlayingData'), {
                filters: {
                    filterEnum: 6,
                    idLevel1: 2147483647,
                    idLevel2: 2147483647,
                    idLevel3: 2147483647
                },
                trackId: 0,
                trackIdOffSetInList: 0,
                playListName: '',
                repeatMode: 'USBM_REPEAT_MODE_NONE',
                shuffleMode: 'USBM_SHUFFLE_MODE_NONE'
            });
            assert.deepEqual(payloadOf(ws, 'ObjectInfo'), {
                trackIndex: 0,
                trackIdOffSetInList: 0,
                title: 'Fake Opening',
                artist: 'Fake Band',
                album: 'Fake Album One',
                genre: 'Rock'
            });
            assert.deepEqual(payloadOf(ws, 'PlaybackStatus'), {
                deviceId: 1,
                trackDuration: 187,
                elapsedTime: 0
            });
            assert.deepEqual(payloadOf(ws, 'CoverArt'), { path: '/emulator/art/art-sunset.png' });
            assert.deepEqual(payloadOf(ws, 'PlayerState'), { playerState: 'PLAY' });
            assert.deepEqual(payloadOf(ws, 'StatusUpdateAudioSource'), {
                statusAudio: { audioSource: 'USB_A', audioActive: 'Play' }
            });
            assert.deepEqual(backStackPaths(), ['usbaudio/NowPlaying']);
            assert.deepEqual(audioSourceManager.slots().active, 'usba');
        });

        it('makes the lists usable a moment later: folders, then metadata, one after the other', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            t.mock.timers.tick(config.folderBrowsingMs);
            assert.deepEqual(msgIds(ws), ['FolderBrowsingPossible']);
            assert.deepEqual(payloadOf(ws, 'FolderBrowsingPossible'), { deviceId: 1 });
            ws.messages.length = 0;
            t.mock.timers.tick(config.metadataBrowsingMs);
            assert.deepEqual(
                msgIds(ws).filter((id) => id !== 'PlaybackStatus'),
                ['MetadataBrowsingPossible']
            );
            assert.deepEqual(payloadOf(ws, 'MetadataBrowsingPossible'), {
                deviceId: 1,
                isEmpty: false,
                isEmptyRadio: false
            });
        });

        it('a track without a cover says None, and an untagged file has empty text', (t) => {
            const ws = openA(t);
            for (let i = 0; i < 8; i++) {
                send(ws, 'Global.Next', undefined, 'Common');
            }
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'Common');
            assert.deepEqual(payloadOf(ws, 'CoverArt'), { path: 'None' });
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'Common');
            send(ws, 'Global.Next', undefined, 'Common');
            assert.deepEqual(messagesOf(ws, 'ObjectInfo').pop(), {
                trackIndex: 11,
                trackIdOffSetInList: 11,
                title: '',
                artist: '',
                album: '',
                genre: ''
            });
        });

        it('socket B is the source USB_B', (t) => {
            const ws = connect(t, { sticks: { B: 'usbStickB' } });
            send(ws, 'SelectUSBB', undefined, 'system');
            assert.deepEqual(payloadOf(ws, 'DeviceSelected'), { deviceId: 2 });
            assert.deepEqual(
                payloadOf(ws, 'StatusUpdateAudioSource').statusAudio.audioSource,
                'USB_B'
            );
            assert.deepEqual(payloadOf(ws, 'ObjectInfo').title, 'Fake Blues');
            assert.deepEqual(contextPaths(ws).slice(-1), ['usbaudio/NowPlaying']);
        });

        it('another socket takes over without parking the application', (t) => {
            const ws = openA(t, { sticks: { A: 'usbStickA', B: 'usbStickB' } });
            ws.messages.length = 0;
            send(ws, 'SelectUSBB', undefined, 'system');
            assert.equal(contextPaths(ws).includes('usbaudio/Idle'), false);
            assert.deepEqual(payloadOf(ws, 'DeviceSelected'), { deviceId: 2 });
            assert.equal(usbPorts.getState().selected, 'B');
            assert.deepEqual(contextPaths(ws).slice(-1), ['usbaudio/NowPlaying']);
        });

        it('another source takes over: the application is parked and the player pauses', (t) => {
            const ws = openA(t);
            ticks(t, 4);
            audioSourceManager.activate(ws, 'fmradio');
            assert.ok(contextPaths(ws).includes('usbaudio/Idle'));
            assert.equal(usbPorts.getState().playing, false);
            const elapsed = usbPorts.getState().elapsedSec;
            ticks(t, 5);
            assert.equal(usbPorts.getState().elapsedSec, elapsed);
        });

        it('the Idle at boot is sent once for the two sockets', () => {
            const ws = createMockWs();
            audioSourceManager.preloadIdle(ws);
            assert.equal(contextPaths(ws).filter((path) => path === 'usbaudio/Idle').length, 1);
            assert.equal(contextPaths(ws).includes('usba/Idle'), false);
        });
    });

    describe('the player', () => {
        it('sends the time every second', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            ticks(t, 2);
            assert.deepEqual(
                messagesOf(ws, 'PlaybackStatus').map((p) => p.elapsedTime),
                [1, 2]
            );
        });

        it('pause and resume are the shared Global events, and answer with the player state', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'Global.Pause', undefined, 'Common');
            assert.deepEqual(messagesOf(ws, 'PlayerState'), [{ playerState: 'PAUSE' }]);
            ticks(t, 3);
            assert.deepEqual(messagesOf(ws, 'PlaybackStatus'), []);
            send(ws, 'Global.Resume', undefined, 'Common');
            assert.deepEqual(messagesOf(ws, 'PlayerState').pop(), { playerState: 'PLAY' });
        });

        it('next and previous send the new track with its cover and time', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'Common');
            assert.deepEqual(msgIds(ws), ['ObjectInfo', 'PlaybackStatus', 'CoverArt']);
            assert.equal(payloadOf(ws, 'ObjectInfo').title, 'Fake Ballad');
            assert.equal(payloadOf(ws, 'ObjectInfo').trackIndex, 1);
            ws.messages.length = 0;
            send(ws, 'Global.Previous', undefined, 'Common');
            assert.equal(payloadOf(ws, 'ObjectInfo').title, 'Fake Opening');
        });

        it('repeat and shuffle answer with RepeatShuffleStatus', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'Repeat');
            assert.deepEqual(messagesOf(ws, 'RepeatShuffleStatus'), [
                { repeat: 'USBM_REPEAT_MODE_ALL', shuffle: 'USBM_SHUFFLE_MODE_NONE' }
            ]);
            send(ws, 'Repeat');
            send(ws, 'Shuffle');
            assert.deepEqual(messagesOf(ws, 'RepeatShuffleStatus').pop(), {
                repeat: 'USBM_REPEAT_MODE_ONE',
                shuffle: 'USBM_SHUFFLE_MODE_TRACKS'
            });
        });

        it('the scrubber jumps to a percent of the track', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'PlaybackJumpToPosition', { percent: 50 });
            assert.deepEqual(payloadOf(ws, 'PlaybackStatus'), {
                deviceId: 1,
                trackDuration: 187,
                elapsedTime: 93
            });
            send(ws, 'PlaybackJumpToPosition', {});
            assert.equal(usbPorts.getState().elapsedSec, 93, 'no percent, no jump');
        });

        it('the end of the list clears the track and shows the stopped player', (t) => {
            const ws = connect(t, {
                screens: [['system', 'Entertainment']],
                sticks: { B: 'usbStickB' }
            });
            send(ws, 'SelectUSBB', undefined, 'system');
            for (let i = 0; i < 3; i++) {
                send(ws, 'Global.Next', undefined, 'Common');
            }
            send(ws, 'PlaybackJumpToPosition', { percent: 99 });
            ws.messages.length = 0;
            ticks(t, 5);
            assert.deepEqual(
                msgIds(ws).filter((id) => !id.endsWith('BrowsingPossible')),
                ['PlaybackStatus', 'ClearTrackMetadata', 'PlayerState']
            );
            assert.deepEqual(payloadOf(ws, 'PlayerState'), { playerState: 'STOPED' });
            ws.messages.length = 0;
            send(ws, 'Global.Resume', undefined, 'Common');
            assert.deepEqual(msgIds(ws), [
                'ObjectInfo',
                'PlaybackStatus',
                'CoverArt',
                'PlayerState'
            ]);
            assert.equal(payloadOf(ws, 'ObjectInfo').title, 'Fake Blues');
        });

        it('the buttons do nothing while the stick is not the source', (t) => {
            const ws = connect(t, { sticks: { A: 'usbStickA' } });
            for (const eventId of ['Repeat', 'Shuffle', 'PlaybackJumpToPosition']) {
                send(ws, eventId, { percent: 10 });
            }
            for (const eventId of [
                'Global.Pause',
                'Global.Resume',
                'Global.Play',
                'Global.Next',
                'Global.Previous'
            ]) {
                send(ws, eventId, undefined, 'Common');
            }
            assert.deepEqual(ws.messages, []);
        });

        it('the source button opens the Entertainment list and the settings button the Sound tab', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'SelectSourceMenu');
            send(ws, 'SelectSettings');
            assert.deepEqual(contextPaths(ws), ['system/Entertainment', 'audiosettings/SoundTab']);
            assert.equal(usbPorts.getState().playing, true, 'the source keeps playing');
        });

        it('the voice requests are logged as not emulated and change nothing', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            for (const eventId of [
                'PlayGenre',
                'PlayAnyArtist',
                'ChooseAlbumArtist',
                'PlaySongs'
            ]) {
                send(ws, eventId, {});
            }
            assert.deepEqual(ws.messages, []);
        });

        it('a list event without a stick as the source changes nothing', () => {
            const ws = createMockWs();
            send(ws, 'BrowseSongs');
            send(ws, 'PlaySongIndex', { filter: filterOf(6), objectId: 0 });
            send(ws, 'SongList');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.deepEqual(ws.messages, []);
        });
    });

    describe('the lists', () => {
        // The root menu of the application, as after the source button's neighbour (SelectRootFolder).
        function openRoot(t, options) {
            const ws = openA(t, options);
            send(ws, 'SelectRootFolder');
            ws.messages.length = 0;
            return ws;
        }

        it('the root menu rows open the list screens with the path that the GUI names', (t) => {
            const ws = openRoot(t);
            for (const [eventId, ctxtId, path] of [
                ['BrowseSongs', 'Songs', 'AllSongs'],
                ['BrowseAlbums', 'Albums', 'AllAlbums'],
                ['BrowseArtists', 'Artists', 'AllArtists'],
                ['BrowseGenres', 'Genres', 'AllGenres'],
                ['BrowsePlaylists', 'Playlists', 'AllPlaylists']
            ]) {
                send(ws, eventId);
                assert.deepEqual(lastScreen(ws), { ctxtId, payload: { path, metadata: {} } });
            }
            send(ws, 'BrowseFolders');
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Folders',
                payload: { path: 'FolderSongs', folderId: 1, folderName: '/' }
            });
            assert.deepEqual(backStackPaths().slice(-3), [
                'usbaudio/Genres',
                'usbaudio/Playlists',
                'usbaudio/Folders'
            ]);
        });

        it('walk down by genre, artist and album, and up again with the left button', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseGenres');
            const rock = idOf('genre', 'Rock');
            send(ws, 'BrowseGenre', { genreName: 'Rock', genreId: rock });
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Artists',
                payload: {
                    path: 'GenreArtists',
                    metadata: { genreName: 'Rock', genreId: rock }
                }
            });
            const band = idOf('artist', 'Fake Band');
            send(ws, 'BrowseArtistGUI', { artistName: 'Fake Band', artistId: band });
            assert.deepEqual(lastScreen(ws).payload, {
                path: 'Genre_ArtistAlbums',
                metadata: {
                    genreName: 'Rock',
                    genreId: rock,
                    artistName: 'Fake Band',
                    artistId: band
                }
            });
            const live = idOf('album', 'Fake Live');
            send(ws, 'BrowseAlbumArtist', { albumName: 'Fake Live', albumId: live });
            assert.equal(lastScreen(ws).ctxtId, 'Songs');
            assert.equal(lastScreen(ws).payload.path, 'Genre_Artist_AlbumSongs');
            assert.deepEqual(lastScreen(ws).payload.metadata, {
                genreName: 'Rock',
                genreId: rock,
                artistName: 'Fake Band',
                artistId: band,
                albumName: 'Fake Live',
                albumId: live
            });

            // Up from the songs: the GUI counts the albums of the artist first.
            ws.messages.length = 0;
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.deepEqual(messagesOf(ws, 'BrowseArtistAlbumsInfo'), [
                { path: 'Genre_Artist_AlbumSongs', genreId: rock, artistId: band }
            ]);
            assert.deepEqual(contextPaths(ws), []);
            send(ws, 'BrowseArtistAlbumCount', { albumCount: 3 });
            assert.equal(lastScreen(ws).payload.path, 'Genre_ArtistAlbums');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'GenreArtists');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'AllGenres');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).ctxtId, 'USBAudio');
        });

        it('an artist with one album goes up to the artists, with more to the albums', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseArtists');
            const trio = idOf('artist', 'Fake Trio');
            send(ws, 'BrowseArtistAlbum', {
                artistName: 'Fake Trio',
                artistId: trio,
                albumName: 'Fake Jazz Club',
                albumId: idOf('album', 'Fake Jazz Club')
            });
            assert.equal(lastScreen(ws).payload.path, 'Artist_OneAlbumSongs');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'AllArtists');

            send(ws, 'BrowseArtistGUI', { artistName: 'Fake Trio', artistId: trio });
            send(ws, 'BrowseAlbumArtist', {
                albumName: 'Fake Jazz Club',
                albumId: idOf('album', 'Fake Jazz Club')
            });
            assert.equal(lastScreen(ws).payload.path, 'Artist_AlbumSongs');
            send(ws, 'Global.MenuUp', undefined, 'common');
            send(ws, 'BrowseArtistAlbumCount', { albumCount: 1 });
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Artists',
                payload: { path: 'AllArtists', metadata: {} }
            });
        });

        it('the "All ..." rows go one list on: genres to artists to albums to songs', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseGenres');
            send(ws, 'BrowseAll');
            assert.equal(lastScreen(ws).payload.path, 'GenresAllArtists');
            send(ws, 'BrowseAll');
            assert.equal(lastScreen(ws).payload.path, 'GenresAllArtists_AllAlbums');
            send(ws, 'BrowseAll');
            assert.equal(lastScreen(ws).payload.path, 'GenresAllArtists_AllAlbums_AllSongs');
            assert.equal(lastScreen(ws).ctxtId, 'Songs');
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'GenresAllArtists_AllAlbums');
        });

        it('a playlist opens its songs, and the left button goes back to the playlists', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowsePlaylists');
            const favorites = usbBrowse.browse('usbStickA', filterOf(5), 0, 5).itemList[0];
            send(ws, 'BrowsePlaylist', {
                playlistName: favorites.itemName,
                playlistId: favorites.itemId
            });
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Songs',
                payload: {
                    path: 'PlaylistSongs',
                    metadata: { playlistName: 'Fake Favorites.m3u', playlistId: favorites.itemId }
                }
            });
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'AllPlaylists');
        });

        it('walks the folders: into a folder, up to its parent, up to the root menu', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseFolders');
            const rock = 2;
            send(ws, 'BrowseFolder', { folderId: rock, folderName: 'Rock' });
            assert.deepEqual(lastScreen(ws).payload, {
                path: 'FolderSongs',
                folderId: rock,
                folderName: 'Rock'
            });
            send(ws, 'BrowseParentId', {
                parentId: 1,
                parentName: '/',
                folderId: rock,
                folderName: 'Rock'
            });
            const live = usbBrowse
                .browse('usbStickA', filterOf(4, [rock]), 0, 10)
                .itemList.find((item) => item.itemName === 'Live');
            send(ws, 'BrowseFolder', { folderId: live.itemId, folderName: 'Live' });
            // The parent of Live was not told by the GUI: the service knows it.
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.folderId, rock);
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.folderId, 1);
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).ctxtId, 'USBAudio');
        });

        it('the all songs row of a folder lists every file under it, and goes back to the folder', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseFolders');
            send(ws, 'BrowseAll');
            assert.deepEqual(lastScreen(ws).payload, {
                path: 'FolderAllSongs',
                folderId: 1,
                folderName: '/'
            });
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.equal(lastScreen(ws).payload.path, 'FolderSongs');
        });

        it('the root of the lists clears the list screens and shows the root menu', (t) => {
            const ws = openRoot(t);
            send(ws, 'BrowseGenres');
            send(ws, 'BrowseAll');
            send(ws, 'SelectRootFolder');
            assert.equal(lastScreen(ws).ctxtId, 'USBAudio');
            assert.deepEqual(backStackPaths(), ['usbaudio/USBAudio']);
        });

        it('the left button of the root menu jumps to Now Playing', (t) => {
            const ws = openRoot(t);
            send(ws, 'Global.MenuUp', undefined, 'common');
            assert.deepEqual(contextPaths(ws), ['usbaudio/NowPlaying']);
        });
    });

    describe('playing from a list', () => {
        function songsOfAlbum(t, album) {
            const ws = openA(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'BrowseAlbums');
            const albumId = idOf('album', album);
            send(ws, 'BrowseAlbumArtist', { albumName: album, albumId });
            ws.messages.length = 0;
            return { ws, albumId, filter: filterOf(3, [albumId], 2) };
        }

        it('a song of an album list plays, and the album is the playing list in order', (t) => {
            const { ws, albumId, filter } = songsOfAlbum(t, 'Fake Quartet Sessions');
            send(ws, 'PlaySongIndex', { filter, objectId: 2 });
            assert.deepEqual(msgIds(ws).slice(0, 2), ['NowPlayingData', 'ObjectInfo']);
            assert.deepEqual(messagesOf(ws, 'NowPlayingData')[0].filters, {
                filterEnum: 3,
                idLevel1: albumId,
                idLevel2: INVALID,
                idLevel3: INVALID
            });
            assert.equal(messagesOf(ws, 'NowPlayingData')[0].trackId, 2);
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].title, 'Smoke Rings');
            assert.equal(contextPaths(ws).at(-1), 'usbaudio/NowPlaying');
            assert.equal(usbPorts.getState().playing, true);
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'Common');
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].title, 'Late Train');
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].trackIndex, 3);
            send(ws, 'Global.Next', undefined, 'Common');
            send(ws, 'Global.Next', undefined, 'Common');
            assert.equal(
                messagesOf(ws, 'ObjectInfo').at(-1).title,
                'Blue Corner',
                'wraps in the album'
            );
        });

        it('the cover of the song shows in Now Playing', (t) => {
            const { ws, filter } = songsOfAlbum(t, 'Fake Quartet Sessions');
            send(ws, 'PlaySongIndex', { filter, objectId: 0 });
            assert.match(messagesOf(ws, 'CoverArt')[0].path, /^\/emulator\/art\/.+\.png$/);
        });

        it('the song list button opens the playing list on the row of the track', (t) => {
            const { ws, filter } = songsOfAlbum(t, 'Fake Quartet Sessions');
            send(ws, 'PlaySongIndex', { filter, objectId: 3 });
            ws.messages.length = 0;
            send(ws, 'SongList');
            assert.deepEqual(messagesOf(ws, 'SetSongsListIndex'), [
                { path: 'AlbumSongs', index: 3 }
            ]);
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Songs',
                payload: {
                    path: 'AlbumSongs',
                    metadata: {
                        albumName: 'Fake Quartet Sessions',
                        albumId: filter.idLevel1
                    }
                }
            });
            assert.ok(msgIds(ws).indexOf('SetSongsListIndex') < msgIds(ws).length);
        });

        it('a list that nothing was played from is all songs, found by title in the sorted list', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'SongList');
            const { index, path } = messagesOf(ws, 'SetSongsListIndex')[0];
            assert.equal(path, 'AllSongs');
            const row = usbBrowse.browse('usbStickA', filterOf(6), index, 1).itemList[0];
            assert.equal(row.itemName, 'Fake Opening');
            assert.deepEqual(lastScreen(ws).payload, { path: 'AllSongs', metadata: {} });
        });

        it('a song of the all songs list plays the whole sorted list', (t) => {
            const ws = openA(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'BrowseSongs');
            ws.messages.length = 0;
            send(ws, 'PlaySongIndex', { filter: filterOf(6), objectId: 25 });
            const title = usbBrowse.browse('usbStickA', filterOf(6), 25, 1).itemList[0].itemName;
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].title, title);
            assert.equal(messagesOf(ws, 'NowPlayingData')[0].filters.filterEnum, 6);
            assert.equal(usbPorts.playlist('A').length, 62);
        });

        it('a playlist song plays the playlist and the title is the playlist', (t) => {
            const ws = openA(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'BrowsePlaylists');
            const favorites = usbBrowse.browse('usbStickA', filterOf(5), 0, 5).itemList[0];
            send(ws, 'BrowsePlaylist', {
                playlistName: favorites.itemName,
                playlistId: favorites.itemId
            });
            ws.messages.length = 0;
            send(ws, 'PlaySongIndex', {
                filter: filterOf(22, [favorites.itemId], 0),
                objectId: 1
            });
            assert.equal(messagesOf(ws, 'NowPlayingData')[0].playListName, 'Fake Favorites.m3u');
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].title, 'Fake Blues');
            assert.deepEqual(messagesOf(ws, 'SendScreenTitle'), [
                { category: 22, screenTitle: 'Fake Favorites.m3u' }
            ]);
            assert.equal(usbPorts.playlist('A').length, 5);
        });

        it('a file of a folder plays the playable files of that folder, and a FLAC cannot be chosen', (t) => {
            const ws = openA(t);
            send(ws, 'SelectRootFolder');
            send(ws, 'BrowseFolders');
            const formats = usbBrowse
                .browse('usbStickA', filterOf(4, [1]), 0, 10)
                .itemList.find((item) => item.itemName === 'Formats').itemId;
            send(ws, 'BrowseFolder', { folderId: formats, folderName: 'Formats' });
            ws.messages.length = 0;
            send(ws, 'PlaySongIndex', { filter: filterOf(4, [formats]), objectId: 3 });
            assert.deepEqual(ws.messages, [], 'the FLAC names no song');
            send(ws, 'PlaySongIndex', { filter: filterOf(4, [formats]), objectId: 1 });
            assert.equal(messagesOf(ws, 'ObjectInfo')[0].title, 'Fake Vorbis');
            assert.deepEqual(messagesOf(ws, 'SendScreenTitle'), [
                { category: 4, screenTitle: 'Formats' }
            ]);
            assert.equal(usbPorts.playlist('A').length, 3);
            ws.messages.length = 0;
            send(ws, 'SongList');
            assert.deepEqual(messagesOf(ws, 'SetSongsListIndex'), [
                { path: 'FolderSongs', index: 2 }
            ]);
            assert.deepEqual(lastScreen(ws), {
                ctxtId: 'Folders',
                payload: { path: 'FolderSongs', folderId: formats, folderName: 'Formats' }
            });
        });

        it('the playing list is forgotten with the stick', (t) => {
            const { ws, filter } = songsOfAlbum(t, 'Fake Quartet Sessions');
            send(ws, 'PlaySongIndex', { filter, objectId: 0 });
            assert.equal(usbPorts.playlist('A').length, 5);
            usbPorts.setPlugged('A', false);
            usbPorts.setPlugged('A', true);
            assert.equal(usbPorts.playlist('A').length, 62);
            assert.equal(usbPorts.queueInfo('A').filter.filterEnum, 6);
        });

        it('an empty list after an update opens Now Playing when it is the playing list', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            send(ws, 'EmptyPlayingList', { filter: filterOf(3, [1]) });
            assert.deepEqual(contextPaths(ws), []);
            send(ws, 'EmptyPlayingList', { filter: filterOf(6) });
            assert.deepEqual(contextPaths(ws), ['usbaudio/NowPlaying']);
        });
    });

    describe('the shared player buttons', () => {
        it('go to the CD while the CD plays, and to the stick while the stick plays', (t) => {
            cdApp.register();
            settings.currentSettings.cdDisc = 'audioCd';
            discDrive.reset();
            const ws = connect(t, { sticks: { A: 'usbStickA' } });
            send(ws, 'SelectUSBA', undefined, 'system');
            ws.messages.length = 0;
            send(ws, 'Global.Next', undefined, 'Common');
            assert.equal(usbPorts.metadata().index, 1);
            assert.equal(discDrive.getState().track, 1);
            audioSourceManager.activate(ws, 'cd');
            assert.equal(usbPorts.getState().selected, null);
            send(ws, 'Global.Next', undefined, 'Common');
            assert.equal(usbPorts.metadata(), null);
            assert.equal(discDrive.getState().track, 2);
        });
    });

    describe('losing the stick', () => {
        it('pulled while it plays on screen: Disconnected, the screen is parked, the source before takes over', (t) => {
            const ws = openA(t);
            ws.messages.length = 0;
            usbPorts.setPlugged('A', false);
            assert.deepEqual(
                ws.messages
                    .filter((m) => m.msgType === 'msg' || m.msgType === 'ctxtChg')
                    .map((m) => `${m.uiaId}/${m.msgId || m.ctxtId}`)
                    .slice(0, 3),
                ['system/StatusMenuUSBAudio', 'usbaudio/TimedSbn_ConnectionStatus', 'usbaudio/Idle']
            );
            assert.equal(usbPorts.getState().selected, null);
            // FM was the source before (the default), and it takes over.
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
        });

        it('pulled while it plays in the background: the audio changes, the screen stays, the radio is behind it', (t) => {
            const ws = openA(t);
            setBackStack(['usbaudio', 'NowPlaying'], ['audiosettings', 'SoundTab']);
            ws.messages.length = 0;
            usbPorts.setPlugged('A', false);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(
                contextPaths(ws).filter((path) => path !== 'usbaudio/Idle'),
                []
            );
            // Going back from Settings shows the radio that plays, not the stick that is gone (EC 80).
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying', 'audiosettings/SoundTab']);
        });

        it('pulled while a list of the stick is on the screen: the screen is the one of the source before', (t) => {
            const ws = openA(t);
            setBackStack(['usbaudio', 'NowPlaying'], ['usbaudio', 'Songs']);
            ws.messages.length = 0;
            usbPorts.setPlugged('A', false);
            assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
            assert.deepEqual(backStackPaths(), ['fmradio/NowPlaying']);
        });

        it('pulled on the Home screen: the audio changes, the screen stays', (t) => {
            const ws = openA(t);
            setBackStack(['system', 'HomeScreen']);
            ws.messages.length = 0;
            usbPorts.setPlugged('A', false);
            assert.equal(audioSourceManager.slots().active, 'fmradio');
            assert.deepEqual(backStackPaths(), ['system/HomeScreen']);
        });

        it('every GUI connection gets the screen of the source that took over (the first one must not decide for the others)', (t) => {
            const first = openA(t);
            const second = createMockWs();
            t.after(() => second.close());
            statusMenu.sendAll(second);
            first.messages.length = 0;
            second.messages.length = 0;
            usbPorts.setPlugged('A', false);
            for (const ws of [first, second]) {
                assert.deepEqual(contextPaths(ws).slice(-1), ['fmradio/NowPlaying']);
            }
        });

        it('pulled with no source to take over: the Entertainment list', (t) => {
            audioSourceManager.reset();
            usbaudioApp.register();
            const ws = openA(t);
            ws.messages.length = 0;
            usbPorts.setPlugged('A', false);
            assert.deepEqual(contextPaths(ws).slice(-2), ['usbaudio/Idle', 'system/Entertainment']);
        });

        it('the other socket pulled: nothing happens to the player', (t) => {
            const ws = openA(t, { sticks: { A: 'usbStickA', B: 'usbStickB' } });
            ws.messages.length = 0;
            usbPorts.setPlugged('B', false);
            assert.deepEqual(contextPaths(ws), []);
            assert.equal(usbPorts.getState().selected, 'A');
        });
    });

    it('the fixture has the tracks that these tests name', () => {
        assert.equal(mediaLibrary.playlistOf('usbStickB')[0].tags.title, 'Fake Blues');
    });
});
