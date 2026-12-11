const logger = require('../../logger');
const protocol = require('../protocol');
const navigationState = require('../state/navigationState');
const audioSourceManager = require('../services/audioSourceManager');
const statusMenu = require('../services/statusMenu');
const usbPorts = require('../services/usbPorts');
const usbBrowse = require('../services/usbBrowse');
const radioCommon = require('./radioCommon');

const sendContextChange = protocol.sendContextChange;

// Counterpart of libjciuiausbaudio.so (the USB audio application, analysis 23b): the source, the
// connection of the sticks, the Now Playing screen and the lists (the root menu, songs, artists, albums,
// genres, playlists and the folders). The library is a client of the USB manager and the media service
// (services/usbPorts.js, services/usbBrowse.js, the usbms replies of appsdk/services.js): the GUI events
// become requests to the player, and the signals of the player become the messages that the GUI reads
// (server/testing/guiContract.js, the cited lines of usbaudioApp.js). Two entertainment sources use it:
// usba (USB_A) and usbb (USB_B).
//
// The GUI asks the lists itself (BrowseContext) and tells this application what the user chose; the
// application only decides which list screen comes next (the rows of the native decision table of
// libjciuiausbaudio.so: PATHS, NEXT and PARENT below) and what the playing list is.
//
// Not emulated (each with its reason in routing.js): the voice requests (Play*, the disambiguation of an
// album), More Like This (the Gracenote MltPossible is not sent, so the button stays disabled), the
// error conditions, DbUpdate (the files of a fake stick never change) and the Apple devices.

const UIA_ID = 'usbaudio';
const SOURCE_OF_SOCKET = { A: 'usba', B: 'usbb' };

const { FILTER, SORT, OBJECT_ID_INVALID, ROOT_FOLDER_ID } = usbBrowse;

const REPEAT_MODES = {
    NONE: 'USBM_REPEAT_MODE_NONE',
    ONE: 'USBM_REPEAT_MODE_ONE',
    ALL: 'USBM_REPEAT_MODE_ALL'
};
const SHUFFLE_MODES = { NONE: 'USBM_SHUFFLE_MODE_NONE', TRACKS: 'USBM_SHUFFLE_MODE_TRACKS' };

// While a source is being activated the application sends the whole state to one connection itself, so
// the signals of the player that the activation causes are not sent a second time.
let activating = false;

// The wire frames of the application go to every GUI connection: the application's messages load it in
// the GUI at any time.
function connections() {
    return statusMenu.connections();
}

function send(ws, msgId, payload) {
    radioCommon.sendMsg(ws, UIA_ID, msgId, payload);
}

function toAll(msgId, payload) {
    connections().forEach((ws) => send(ws, msgId, payload));
}

function topContext() {
    const stack = navigationState.goBackStack;
    return stack.length > 0 ? stack[stack.length - 1] : undefined;
}

function selectedSocket() {
    return usbPorts.getState().selected;
}

// ---- messages ----

function connectionPayload(socket, device, status, extra = {}) {
    return {
        status,
        usb: socket,
        name: device.name,
        deviceId: device.deviceId,
        type: device.type,
        ...extra
    };
}

function sendConnected(ws, socket) {
    const device = usbPorts.deviceOf(socket);
    if (device) {
        send(ws, 'TimedSbn_ConnectionStatus', connectionPayload(socket, device, 'Connected'));
    }
}

// The player's state of the selected stick: the tags, the cover, the time (every message is for the
// device that DeviceSelected named).
function sendTrack(ws, socket) {
    const track = usbPorts.metadata();
    if (!track) {
        return;
    }
    send(ws, 'ObjectInfo', {
        trackIndex: track.index,
        trackIdOffSetInList: track.index,
        title: track.title,
        artist: track.artist,
        album: track.album,
        genre: track.genre
    });
    sendTime(ws, socket);
    send(ws, 'CoverArt', { path: track.art || 'None' });
}

function sendTime(ws, socket) {
    const track = usbPorts.metadata();
    if (track) {
        send(ws, 'PlaybackStatus', {
            deviceId: usbPorts.deviceOf(socket).deviceId,
            trackDuration: track.durationSec,
            elapsedTime: usbPorts.getState().elapsedSec
        });
    }
}

function sendPlayerState(ws, state = usbPorts.getState()) {
    send(ws, 'PlayerState', { playerState: state.playing ? 'PLAY' : 'PAUSE' });
}

function repeatShuffle(state) {
    return { repeat: REPEAT_MODES[state.repeat], shuffle: SHUFFLE_MODES[state.shuffle] };
}

// The playing list and the track in it: the filter of the list that a song was played from (all songs of
// the stick until one is), the place of the track, the repeat and shuffle modes. A list of a playlist or
// a folder also gets its title (SendScreenTitle; the GUI asks for the name of a folder itself too).
function sendNowPlayingData(ws, socket) {
    const track = usbPorts.metadata();
    const state = usbPorts.getState();
    const queue = usbPorts.queueInfo(socket);
    send(ws, 'NowPlayingData', {
        filters: queue.filter,
        trackId: track.index,
        trackIdOffSetInList: track.index,
        playListName: queue.playListName,
        repeatMode: repeatShuffle(state).repeat,
        shuffleMode: repeatShuffle(state).shuffle
    });
    const title = screenTitleOf(socket, queue.filter);
    if (title) {
        send(ws, 'SendScreenTitle', title);
    }
}

function screenTitleOf(socket, filter) {
    const volume = usbPorts.getState().sockets[socket].volume;
    const { filterEnum } = filter;
    let screenTitle;
    if (filterEnum === FILTER.PLAYLIST_ENTRIES) {
        screenTitle = usbBrowse.nameOf(volume, 'playlist', filter.idLevel1);
    } else if (
        filterEnum === FILTER.ALL_CONTENTS_IN_FOLDER ||
        filterEnum === FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER
    ) {
        screenTitle = usbBrowse.nameOf(volume, 'folder', filter.idLevel1);
    }
    return screenTitle ? { category: filterEnum, screenTitle } : null;
}

// What the application sends when its socket becomes the source (OnActivate, InitializeGui): the
// device that is selected, the playing list with the track that plays, the time, the player state.
// The lists become usable a moment later (the 'browsing' signals below).
function sendState(socket) {
    return (ws) => {
        activating = true;
        try {
            usbPorts.selectSource(socket);
        } finally {
            activating = false;
        }
        const state = usbPorts.getState();
        send(ws, 'DeviceSelected', { deviceId: usbPorts.deviceOf(socket).deviceId });
        if (usbPorts.metadata()) {
            sendNowPlayingData(ws, socket);
            sendTrack(ws, socket);
            sendPlayerState(ws, state);
        }
    };
}

function open(ws) {
    sendContextChange(ws, UIA_ID, 'NowPlaying');
}

// Another source took over: the player pauses and keeps its place.
function deactivate() {
    usbPorts.releaseSource();
}

// A new GUI connection hears which sticks are plugged in (the first message also makes the GUI load
// the application, which takes a moment, EC 56).
function greet(ws) {
    usbPorts.SOCKETS.forEach((socket) => sendConnected(ws, socket));
}

function register() {
    statusMenu.implemented.usbaudio = true;
    statusMenu.onNewConnection(greet);
    for (const [socket, source] of Object.entries(SOURCE_OF_SOCKET)) {
        audioSourceManager.register(source, {
            uiaId: UIA_ID,
            sendState: sendState(socket),
            open,
            deactivate
        });
    }
}

// ---- the signals of the player ----

// The selected stick went with the source playing: the source is lost, the screen is parked and the
// source before it takes over (the audio manager's fallback, EC 55).
function onSourceLost(socket) {
    connections().forEach((ws) => {
        const top = topContext();
        const onScreen = top !== undefined && top.uiaId === UIA_ID;
        protocol.sendIdle(ws, UIA_ID);
        if (
            !audioSourceManager.fallback(ws, SOURCE_OF_SOCKET[socket], { background: !onScreen }) &&
            onScreen
        ) {
            sendContextChange(ws, 'system', 'Entertainment');
        }
    });
}

// A stick came or went: TimedSbn_ConnectionStatus tells the GUI. A pulled stick is a User
// disconnect, which makes the GUI show the "disconnected" notification (EC 64).
function onPlug(event) {
    connections().forEach((ws) => {
        if (event.previous) {
            send(
                ws,
                'TimedSbn_ConnectionStatus',
                connectionPayload(event.socket, event.previous, 'Disconnected', { reason: 'User' })
            );
        }
        sendConnected(ws, event.socket);
    });
    if (event.lost) {
        onSourceLost(event.socket);
    }
}

usbPorts.onChange((event) => {
    if (event.type === 'plug') {
        onPlug(event);
        return;
    }
    const socket = selectedSocket();
    if (socket === null) {
        return;
    }
    if (event.type === 'browsing') {
        const device = usbPorts.deviceOf(socket);
        if (event.what === 'folder') {
            toAll('FolderBrowsingPossible', { deviceId: device.deviceId });
        } else {
            toAll('MetadataBrowsingPossible', {
                deviceId: device.deviceId,
                isEmpty: usbPorts.playlist(socket).length === 0,
                isEmptyRadio: false
            });
        }
    } else if (!activating) {
        const state = usbPorts.getState();
        if (event.type === 'queue') {
            connections().forEach((ws) => sendNowPlayingData(ws, socket));
        } else if (event.type === 'track') {
            connections().forEach((ws) => sendTrack(ws, socket));
        } else if (event.type === 'time') {
            connections().forEach((ws) => sendTime(ws, socket));
        } else if (event.type === 'state') {
            connections().forEach((ws) => sendPlayerState(ws, state));
        } else if (event.type === 'setting') {
            toAll('RepeatShuffleStatus', repeatShuffle(state));
        } else if (event.type === 'end') {
            // The list ran to its end (the player has already stopped on the first track): the GUI
            // clears the track and shows the stopped player (EC 67).
            toAll('ClearTrackMetadata', {});
            toAll('PlayerState', { playerState: 'STOPED' });
        }
    }
});

// ---- the list screens ----

// The list screens of the GUI (its _payloadTable/_browsingTable, usbaudioApp.js:204-1630). Each browse
// path is a context, the filterEnum that the GUI requests it with, the entities that idLevel1..3 name,
// and the sort order. The context payload is { path, metadata } with the names and ids of the entities
// (the GUI compares them with what it showed before), and for the folder lists { path, folderId,
// folderName } (EC 76).
const PATHS = {
    AllGenres: ['Genres', FILTER.GENRES, [], SORT.ALPHABETICAL],
    AllArtists: ['Artists', FILTER.ARTISTS, [], SORT.ALPHABETICAL],
    AllAlbums: ['Albums', FILTER.ALBUMS, [], SORT.ALPHABETICAL],
    AllSongs: ['Songs', FILTER.ALL_SONGS, [], SORT.ALPHABETICAL],
    AllPlaylists: ['Playlists', FILTER.ALL_PLAYLISTS, [], SORT.ALPHABETICAL],
    PlaylistSongs: ['Songs', FILTER.PLAYLIST_ENTRIES, ['playlist'], SORT.NONE],
    GenreArtists: ['Artists', FILTER.GENRE_ARTISTS, ['genre'], SORT.ALPHABETICAL],
    GenresAllArtists: ['Artists', FILTER.ARTISTS, [], SORT.ALPHABETICAL],
    Genre_AllAlbums: ['Albums', FILTER.GENRE_ALBUM, ['genre'], SORT.ALPHABETICAL],
    Genre_ArtistAlbums: [
        'Albums',
        FILTER.GENRE_ARTIST_ALBUM,
        ['genre', 'artist'],
        SORT.ALPHABETICAL
    ],
    GenresAllArtists_ArtistAlbums: ['Albums', FILTER.ARTIST_ALBUMS, ['artist'], SORT.ALPHABETICAL],
    GenresAllArtists_AllAlbums: ['Albums', FILTER.ALBUMS, [], SORT.ALPHABETICAL],
    ArtistAlbums: ['Albums', FILTER.ARTIST_ALBUMS, ['artist'], SORT.ALPHABETICAL],
    AllArtistsAllAlbums: ['Albums', FILTER.ALBUMS, [], SORT.ALPHABETICAL],
    AlbumSongs: ['Songs', FILTER.ALBUM_SONGS, ['album'], SORT.TRACK_INDEX],
    AlbumsAllSongs: ['Songs', FILTER.ALL_SONGS, [], SORT.ALPHABETICAL],
    Artist_AlbumSongs: ['Songs', FILTER.ARTIST_ALBUM_SONGS, ['artist', 'album'], SORT.TRACK_INDEX],
    Artist_AllSongs: ['Songs', FILTER.ARTIST_SONGS, ['artist'], SORT.ALPHABETICAL],
    Artist_OneAlbumSongs: [
        'Songs',
        FILTER.ARTIST_ALBUM_SONGS,
        ['artist', 'album'],
        SORT.TRACK_INDEX
    ],
    ArtistsAllAlbums_AlbumSongs: ['Songs', FILTER.ALBUM_SONGS, ['album'], SORT.TRACK_INDEX],
    ArtistsAllAlbums_AllSongs: ['Songs', FILTER.ALL_SONGS, [], SORT.ALPHABETICAL],
    Genre_Artist_AlbumSongs: [
        'Songs',
        FILTER.GENRE_ARTIST_ALBUM_SONGS,
        ['genre', 'artist', 'album'],
        SORT.TRACK_INDEX
    ],
    Genre_Artist_AllSongs: [
        'Songs',
        FILTER.GENRE_ARTIST_SONGS,
        ['genre', 'artist'],
        SORT.ALPHABETICAL
    ],
    Genre_Artist_OneAlbumSongs: [
        'Songs',
        FILTER.GENRE_ARTIST_ALBUM_SONGS,
        ['genre', 'artist', 'album'],
        SORT.TRACK_INDEX
    ],
    Genre_AllAlbums_AlbumSongs: [
        'Songs',
        FILTER.GENRE_ALBUM_SONGS,
        ['genre', 'album'],
        SORT.TRACK_INDEX
    ],
    Genre_AllAlbums_AllSongs: ['Songs', FILTER.GENRE_SONGS, ['genre'], SORT.ALPHABETICAL],
    GenresAllArtists_Artist_AlbumSongs: [
        'Songs',
        FILTER.ARTIST_ALBUM_SONGS,
        ['artist', 'album'],
        SORT.TRACK_INDEX
    ],
    GenresAllArtists_Artist_AllSongs: ['Songs', FILTER.ARTIST_SONGS, ['artist'], SORT.ALPHABETICAL],
    GenresAllArtists_Artist_OneAlbumSongs: [
        'Songs',
        FILTER.ARTIST_ALBUM_SONGS,
        ['artist', 'album'],
        SORT.TRACK_INDEX
    ],
    GenresAllArtists_AllAlbums_AlbumSongs: [
        'Songs',
        FILTER.ALBUM_SONGS,
        ['album'],
        SORT.TRACK_INDEX
    ],
    GenresAllArtists_AllAlbums_AllSongs: ['Songs', FILTER.ALL_SONGS, [], SORT.ALPHABETICAL],
    FolderSongs: ['Folders', FILTER.ALL_CONTENTS_IN_FOLDER, ['folder'], SORT.ALPHABETICAL],
    FolderAllSongs: [
        'Folders',
        FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER,
        ['folder'],
        SORT.ALPHABETICAL
    ]
};

// The path the GUI names for a playing filter that did not come from a list screen (its _getContextId).
const PATH_OF_FILTER = {
    [FILTER.GENRES]: 'AllGenres',
    [FILTER.ARTISTS]: 'AllArtists',
    [FILTER.ALBUMS]: 'AllAlbums',
    [FILTER.ALL_SONGS]: 'AllSongs',
    [FILTER.ALL_PLAYLISTS]: 'AllPlaylists',
    [FILTER.PLAYLIST_ENTRIES]: 'PlaylistSongs',
    [FILTER.ALBUM_SONGS]: 'AlbumSongs',
    [FILTER.ARTIST_ALBUM_SONGS]: 'Artist_AlbumSongs',
    [FILTER.ARTIST_SONGS]: 'Artist_AllSongs',
    [FILTER.GENRE_ARTIST_ALBUM_SONGS]: 'Genre_Artist_AlbumSongs',
    [FILTER.GENRE_ARTIST_SONGS]: 'Genre_Artist_AllSongs',
    [FILTER.GENRE_ALBUM_SONGS]: 'Genre_AllAlbums_AlbumSongs',
    [FILTER.GENRE_SONGS]: 'Genre_AllAlbums_AllSongs',
    [FILTER.ALL_CONTENTS_IN_FOLDER]: 'FolderSongs',
    [FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER]: 'FolderAllSongs'
};

// Where each event goes from a list: { [from path]: [to path, the entities of the list that stay] }.
// The entity that the event names itself (an artist, an album, a genre, a playlist) is added to them.
// Rows of the native table: BrowseAll (the "All ..." row), BrowseArtistGUI, BrowseArtistAlbum,
// BrowseAlbumArtist (23b section 2.1; the contexts that the table names, the paths are EC 76).
const NEXT = {
    BrowseAll: {
        AllGenres: ['GenresAllArtists', []],
        AllArtists: ['AllArtistsAllAlbums', []],
        GenresAllArtists: ['GenresAllArtists_AllAlbums', []],
        GenreArtists: ['Genre_AllAlbums', ['genre']],
        AllAlbums: ['AlbumsAllSongs', []],
        AllArtistsAllAlbums: ['ArtistsAllAlbums_AllSongs', []],
        GenresAllArtists_AllAlbums: ['GenresAllArtists_AllAlbums_AllSongs', []],
        Genre_AllAlbums: ['Genre_AllAlbums_AllSongs', ['genre']],
        ArtistAlbums: ['Artist_AllSongs', ['artist']],
        GenresAllArtists_ArtistAlbums: ['GenresAllArtists_Artist_AllSongs', ['artist']],
        Genre_ArtistAlbums: ['Genre_Artist_AllSongs', ['genre', 'artist']]
    },
    BrowseArtistGUI: {
        AllArtists: ['ArtistAlbums', []],
        GenresAllArtists: ['GenresAllArtists_ArtistAlbums', []],
        GenreArtists: ['Genre_ArtistAlbums', ['genre']]
    },
    BrowseArtistAlbum: {
        AllArtists: ['Artist_OneAlbumSongs', []],
        GenresAllArtists: ['GenresAllArtists_Artist_OneAlbumSongs', []],
        GenreArtists: ['Genre_Artist_OneAlbumSongs', ['genre']]
    },
    BrowseAlbumArtist: {
        AllAlbums: ['AlbumSongs', []],
        AllArtistsAllAlbums: ['ArtistsAllAlbums_AlbumSongs', []],
        GenresAllArtists_AllAlbums: ['GenresAllArtists_AllAlbums_AlbumSongs', []],
        Genre_AllAlbums: ['Genre_AllAlbums_AlbumSongs', ['genre']],
        ArtistAlbums: ['Artist_AlbumSongs', ['artist']],
        GenresAllArtists_ArtistAlbums: ['GenresAllArtists_Artist_AlbumSongs', ['artist']],
        Genre_ArtistAlbums: ['Genre_Artist_AlbumSongs', ['genre', 'artist']]
    }
};

// Where MenuUp (the left button) goes from a list: the path above it. 'ROOT' is the root menu, 'COUNT' asks
// the GUI how many albums the artist has (BrowseArtistAlbumsInfo) and goes to the artist when it is one,
// else to the albums of the artist.
const PARENT = {
    AllGenres: ['ROOT'],
    AllPlaylists: ['ROOT'],
    AllArtists: ['ROOT'],
    GenreArtists: ['AllGenres', []],
    GenresAllArtists: ['AllGenres', []],
    AllAlbums: ['ROOT'],
    ArtistAlbums: ['AllArtists', []],
    GenresAllArtists_ArtistAlbums: ['GenresAllArtists', []],
    Genre_ArtistAlbums: ['GenreArtists', ['genre']],
    AllArtistsAllAlbums: ['AllArtists', []],
    GenresAllArtists_AllAlbums: ['GenresAllArtists', []],
    Genre_AllAlbums: ['GenreArtists', ['genre']],
    AllSongs: ['ROOT'],
    PlaylistSongs: ['AllPlaylists', []],
    AlbumSongs: ['AllAlbums', []],
    AlbumsAllSongs: ['AllAlbums', []],
    ArtistsAllAlbums_AlbumSongs: ['AllArtistsAllAlbums', []],
    ArtistsAllAlbums_AllSongs: ['AllArtistsAllAlbums', []],
    GenresAllArtists_AllAlbums_AlbumSongs: ['GenresAllArtists_AllAlbums', []],
    GenresAllArtists_AllAlbums_AllSongs: ['GenresAllArtists_AllAlbums', []],
    Genre_AllAlbums_AlbumSongs: ['Genre_AllAlbums', ['genre']],
    Genre_AllAlbums_AllSongs: ['Genre_AllAlbums', ['genre']],
    Artist_AlbumSongs: ['COUNT'],
    Genre_Artist_AlbumSongs: ['COUNT'],
    Artist_OneAlbumSongs: ['AllArtists', []],
    Genre_Artist_OneAlbumSongs: ['GenreArtists', ['genre']],
    GenresAllArtists_Artist_OneAlbumSongs: ['GenresAllArtists', []],
    GenresAllArtists_Artist_AlbumSongs: ['GenresAllArtists_ArtistAlbums', ['artist']],
    Artist_AllSongs: ['ArtistAlbums', ['artist']],
    Genre_Artist_AllSongs: ['Genre_ArtistAlbums', ['genre', 'artist']],
    GenresAllArtists_Artist_AllSongs: ['GenresAllArtists_ArtistAlbums', ['artist']]
};

const LIST_CONTEXTS = ['Genres', 'Artists', 'Albums', 'Songs', 'Playlists', 'Folders'];

function selectedVolume() {
    const socket = selectedSocket();
    return socket === null ? null : usbPorts.getState().sockets[socket].volume;
}

// The list screen on top of the back stack as { ctxtId, path, entities: { genre: { id, name } ... },
// folderId, folderName }, or null.
function currentList() {
    const top = topContext();
    const payload = top && top.uiaId === UIA_ID && top.params && top.params.payload;
    if (!payload || !LIST_CONTEXTS.includes(top.ctxtId) || !PATHS[payload.path]) {
        return null;
    }
    const metadata = payload.metadata || {};
    const entities = {};
    for (const name of ['genre', 'artist', 'album', 'playlist']) {
        if (metadata[`${name}Id`] !== undefined) {
            entities[name] = { id: metadata[`${name}Id`], name: metadata[`${name}Name`] };
        }
    }
    return {
        ctxtId: top.ctxtId,
        path: payload.path,
        entities,
        folderId: payload.folderId,
        folderName: payload.folderName
    };
}

function folderTitle(volume, folderId) {
    return folderId === ROOT_FOLDER_ID ? '/' : usbBrowse.nameOf(volume, 'folder', folderId) || '';
}

// Opens the list screen of a path with the entities it filters by.
function openList(ws, path, entities = {}) {
    const [ctxtId, , names] = PATHS[path];
    const metadata = {};
    for (const name of names.filter((candidate) => candidate !== 'folder')) {
        if (entities[name]) {
            metadata[`${name}Name`] = entities[name].name;
            metadata[`${name}Id`] = entities[name].id;
        }
    }
    sendContextChange(ws, UIA_ID, ctxtId, { payload: { path, metadata } });
}

function openFolder(ws, folderId, path = 'FolderSongs') {
    sendContextChange(ws, UIA_ID, 'Folders', {
        payload: { path, folderId, folderName: folderTitle(selectedVolume(), folderId) }
    });
}

function payloadOf(params) {
    return (params && params.payload) || {};
}

// The entity that an event names: BrowseGenre { genreName, genreId } and so on.
function namedEntity(params, name) {
    const payload = payloadOf(params);
    return payload[`${name}Id`] === undefined
        ? undefined
        : { id: payload[`${name}Id`], name: payload[`${name}Name`] };
}

// The root menu (context USBAudio): the rows of the lists. Without a stick that is the source there is
// no list (the GUI keeps the rows grey until the *BrowsingPossible signals).
function whileBrowsing(action) {
    return (ws, params) => {
        if (selectedSocket() === null) {
            logger.warn(UIA_ID, 'a list event without a USB source');
            return;
        }
        action(ws, params);
    };
}

const browseRoot = (path) => whileBrowsing((ws) => openList(ws, path));

// The event that goes on from the list on top by a row of NEXT, with the entity that it names.
function browseNext(eventId, entityName) {
    return whileBrowsing((ws, params) => {
        const list = currentList();
        const row = list && NEXT[eventId][list.path];
        if (!row) {
            logger.warn(UIA_ID, '%s does not fit the list on top (%s)', eventId, list && list.path);
            return;
        }
        const [path, keep] = row;
        const entities = Object.fromEntries(keep.map((name) => [name, list.entities[name]]));
        for (const name of entityName) {
            entities[name] = namedEntity(params, name);
        }
        openList(ws, path, entities);
    });
}

// The song list button of the Now Playing screen: the list that is playing, with the list focused on the
// track (SetSongsListIndex tells the GUI which row). A list that nothing was played from is all songs.
const handleSongList = whileBrowsing((ws) => {
    const socket = selectedSocket();
    const volume = selectedVolume();
    const queue = usbPorts.queueInfo(socket);
    const path = PATHS[queue.path]
        ? queue.path
        : PATH_OF_FILTER[queue.filter.filterEnum] || 'AllSongs';
    const [ctxtId, filterEnum, names, sortOrder] = PATHS[path];
    const playing = usbPorts.playlist(socket)[usbPorts.metadata() ? usbPorts.metadata().index : 0];
    const filter = { ...queue.filter, filterEnum, sortOrder };
    let index = playing ? usbBrowse.listIndexOf(volume, filter, playing) : -1;
    if (index >= 0) {
        // The folder list has the "All Songs" row above its items (GUI _hasAdditionalItem).
        send(ws, 'SetSongsListIndex', { path, index: path === 'FolderSongs' ? index + 1 : index });
    }
    if (ctxtId === 'Folders') {
        openFolder(ws, queue.filter.idLevel1, path);
        return;
    }
    const entities = {};
    names.forEach((name, i) => {
        const id = [queue.filter.idLevel1, queue.filter.idLevel2, queue.filter.idLevel3][i];
        entities[name] = { id, name: usbBrowse.nameOf(volume, name, id) };
    });
    openList(ws, path, entities);
});

// The left button: one level up the lists (the table of MenuUp, PARENT).
const handleMenuUp = whileBrowsing((ws) => {
    const top = topContext();
    if (top && top.uiaId === UIA_ID && top.ctxtId === 'USBAudio') {
        open(ws);
        return;
    }
    const list = currentList();
    if (!list) {
        return;
    }
    if (list.ctxtId === 'Folders') {
        menuUpFolder(ws, list);
        return;
    }
    const [target, keep] = PARENT[list.path];
    if (target === 'ROOT') {
        sendContextChange(ws, UIA_ID, 'USBAudio');
    } else if (target === 'COUNT') {
        // The GUI counts the artist's albums and answers BrowseArtistAlbumCount.
        send(ws, 'BrowseArtistAlbumsInfo', {
            path: list.path,
            genreId: list.entities.genre ? list.entities.genre.id : OBJECT_ID_INVALID,
            artistId: list.entities.artist.id
        });
    } else {
        openList(ws, target, Object.fromEntries(keep.map((name) => [name, list.entities[name]])));
    }
});

// A folder list goes up to its parent folder, from the root to the root menu. BrowseParentId has told the
// parent (the GUI asks the media service for it); the parent is read again when it was not told.
let parentOfFolder = null;

function menuUpFolder(ws, list) {
    if (list.folderId === ROOT_FOLDER_ID || list.path === 'FolderAllSongs') {
        if (list.path === 'FolderAllSongs') {
            openFolder(ws, list.folderId);
        } else {
            sendContextChange(ws, UIA_ID, 'USBAudio');
        }
        return;
    }
    const known =
        parentOfFolder && parentOfFolder.folderId === list.folderId
            ? parentOfFolder
            : { parentId: usbBrowse.folderInfo(selectedVolume(), list.folderId).parentId };
    openFolder(ws, known.parentId || ROOT_FOLDER_ID);
}

// The artist's albums were counted (the GUI answers BrowseArtistAlbumsInfo): one album goes to the artists,
// more to the albums of the artist.
function handleAlbumCount(ws, params) {
    const list = currentList();
    if (!list || !PARENT[list.path] || PARENT[list.path][0] !== 'COUNT') {
        logger.warn(UIA_ID, 'BrowseArtistAlbumCount without an artist song list');
        return;
    }
    const withGenre = list.path === 'Genre_Artist_AlbumSongs';
    const oneAlbum = payloadOf(params).albumCount === 1;
    const entities = withGenre ? { genre: list.entities.genre } : {};
    if (oneAlbum) {
        openList(ws, withGenre ? 'GenreArtists' : 'AllArtists', entities);
    } else {
        entities.artist = list.entities.artist;
        openList(ws, withGenre ? 'Genre_ArtistAlbums' : 'ArtistAlbums', entities);
    }
}

// The root of the lists: all the screens of the application on top of the stack go (CLEAR), then the root
// menu comes (EC 77). From the Now Playing screen the root menu is pushed.
function handleSelectRootFolder(ws) {
    const stack = navigationState.goBackStack;
    const top = topContext();
    if (top && top.uiaId === UIA_ID && LIST_CONTEXTS.includes(top.ctxtId)) {
        while (stack.length > 0 && stack[stack.length - 1].uiaId === UIA_ID) {
            stack.pop();
        }
    }
    sendContextChange(ws, UIA_ID, 'USBAudio');
}

// A song of a list was chosen (the GUI sends the filter it requested the list with, and the index of the
// song in that list): the playable songs of the list are the playing list from now on, and the song plays
// (EC 75).
const handlePlaySongIndex = whileBrowsing((ws, params) => {
    const { filter, objectId } = payloadOf(params);
    const volume = selectedVolume();
    const queue = filter && usbBrowse.queueFor(volume, filter, objectId);
    if (!queue) {
        logger.warn(UIA_ID, 'PlaySongIndex %s names no song', JSON.stringify(payloadOf(params)));
        return;
    }
    const list = currentList();
    const path = list ? list.path : PATH_OF_FILTER[filter.filterEnum] || 'AllSongs';
    usbPorts.playFrom(
        {
            filter: {
                filterEnum: filter.filterEnum,
                idLevel1: filter.idLevel1,
                idLevel2: filter.idLevel2,
                idLevel3: filter.idLevel3
            },
            path,
            playListName:
                filter.filterEnum === FILTER.PLAYLIST_ENTRIES
                    ? usbBrowse.nameOf(volume, 'playlist', filter.idLevel1) || ''
                    : '',
            files: queue.files
        },
        queue.index
    );
    open(ws);
});

// The player buttons act on the stick only while it is the source.
function whileSource(action) {
    return (...args) => {
        if (selectedSocket() !== null) {
            action(...args);
        }
    };
}

function percentOf(params) {
    return params && params.payload ? params.payload.percent : undefined;
}

// Events of this application (libjciuiausbaudio.so), dispatched by eventId; the Global.* ones are the
// buttons of the player (they are shared with the other sources, dispatcher.js).
const events = {
    // The source button: the Entertainment list. The source keeps playing.
    SelectSourceMenu: (ws) => sendContextChange(ws, 'system', 'Entertainment'),
    // The equalizer button: the Sound tab of Settings, on top of the player (as for the CD).
    SelectSettings: (ws) => sendContextChange(ws, 'audiosettings', 'SoundTab'),
    BrowseSongs: browseRoot('AllSongs'),
    BrowseAlbums: browseRoot('AllAlbums'),
    BrowseArtists: browseRoot('AllArtists'),
    BrowseGenres: browseRoot('AllGenres'),
    BrowsePlaylists: browseRoot('AllPlaylists'),
    BrowseFolders: whileBrowsing((ws) => openFolder(ws, ROOT_FOLDER_ID)),
    BrowseGenre: whileBrowsing((ws, params) =>
        openList(ws, 'GenreArtists', { genre: namedEntity(params, 'genre') })
    ),
    BrowsePlaylist: whileBrowsing((ws, params) =>
        openList(ws, 'PlaylistSongs', { playlist: namedEntity(params, 'playlist') })
    ),
    BrowseFolder: whileBrowsing((ws, params) => {
        const { folderId } = payloadOf(params);
        if (Number.isInteger(folderId)) {
            openFolder(ws, folderId);
        }
    }),
    BrowseParentId: (ws, params) => {
        const { folderId, parentId, parentName } = payloadOf(params);
        parentOfFolder = { folderId, parentId, parentName };
    },
    BrowseAll: whileBrowsing((ws, params) => {
        const list = currentList();
        if (list && list.ctxtId === 'Folders') {
            openFolder(ws, list.folderId, 'FolderAllSongs');
        } else {
            browseNext('BrowseAll', [])(ws, params);
        }
    }),
    BrowseArtistGUI: browseNext('BrowseArtistGUI', ['artist']),
    BrowseArtistAlbum: browseNext('BrowseArtistAlbum', ['artist', 'album']),
    BrowseAlbumArtist: browseNext('BrowseAlbumArtist', ['album']),
    BrowseArtistAlbumCount: whileBrowsing(handleAlbumCount),
    PlaySongIndex: handlePlaySongIndex,
    SongList: handleSongList,
    SelectRootFolder: whileBrowsing(handleSelectRootFolder),
    EmptyPlayingList: whileBrowsing((ws, params) => {
        // A list that the GUI found empty after an update: Now Playing, when it is the playing list.
        const { filter } = payloadOf(params);
        const queue = usbPorts.queueInfo(selectedSocket());
        if (filter && filter.filterEnum === queue.filter.filterEnum) {
            open(ws);
        }
    }),
    'Global.MenuUp': handleMenuUp,
    Repeat: whileSource(() => usbPorts.cycleRepeat()),
    Shuffle: whileSource(() => usbPorts.toggleShuffle()),
    PlaybackJumpToPosition: whileSource((ws, params) => {
        const percent = percentOf(params);
        if (Number.isFinite(percent)) {
            usbPorts.jump(percent);
        } else {
            logger.warn(UIA_ID, 'PlaybackJumpToPosition without a percent');
        }
    }),
    'Global.Pause': whileSource(() => usbPorts.pause()),
    'Global.Resume': whileSource(() => usbPorts.play()),
    'Global.Play': whileSource(() => usbPorts.play()),
    'Global.Next': whileSource(() => usbPorts.next()),
    'Global.Previous': whileSource(() => usbPorts.previous())
};

module.exports = {
    uiaId: UIA_ID,
    events: events,
    // The player buttons that every source answers while it plays (dispatcher.js).
    sharedEvents: ['Global.Pause', 'Global.Resume', 'Global.Next', 'Global.Previous'],
    register: register,
    sendState: sendState,
    open: open,
    deactivate: deactivate
};
