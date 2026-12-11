const { loadFixture } = require('../../fixtures');

// The fake media of the emulator: a library of tracks with their tags, and the volumes (a data
// disc and USB sticks) that hold them as files in folders (fixtures/media-library.json).
//
// The head unit never opens a file or reads a tag: the disc unit (for a data CD) and the RACE
// scanner (for a USB stick) do, and hand the head unit names and text fields. So the emulator
// carries the fields as data, with no audio files and no tag parser (analysis 23a, 23b).
//
// A volume is { kind, deviceName, deviceType, root, files }: `root` is the tree { name, folders:
// [tree...], files: [file...] }, `playlists` is [{ name, files: [file...] }] and `files` is every file in the order of the fixture (the playing
// order of a USB stick, EC 62). A file is
// { name, path, format, playable, art, durationSec, trackNumber, tags: { title, artist, album, genre } }. The folder tree is
// derived from the paths of the fixture, in the order of the fixture (the order that the unit lists
// them in is not known, EC 57). There is no limit on files, folders or depth (owner decision).

// The audio formats of the RACE scanner (uiSupportedAudioFormats 95 = mp3, wma, wav, aac, m4a/mp4,
// ogg/oga; analysis 23b section 3.3). A file of another format is on the stick but cannot be played.
const PLAYABLE_FORMATS = ['mp3', 'wma', 'wav', 'aac', 'm4a', 'mp4', 'ogg', 'oga'];

// Where ui-server.js serves the images of fixtures/art.
const ART_URL_PREFIX = '/emulator/art/';

let library = null;

function load() {
    library = library || loadFixture('media-library');
    return library;
}

// The name without its extension.
function stem(name) {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
}

function tagOf(value) {
    return typeof value === 'string' ? value : '';
}

// The tags as the head unit gets them: a missing tag is an empty string. For a data disc, an empty
// title is replaced by the file name without its extension (owner's expectation; the unit's own
// behaviour is not known, EC 58). A USB stick passes the empty title on (EC 63).
function tagsOf(track, name, kind) {
    const tags = track.tags || {};
    return {
        title: tagOf(tags.title) || (kind === 'dataCd' ? stem(name) : ''),
        artist: tagOf(tags.artist),
        album: tagOf(tags.album),
        genre: tagOf(tags.genre)
    };
}

function folderNode(name) {
    return { name, folders: [], files: [] };
}

function buildVolume(volume) {
    const { tracks } = load();
    const root = folderNode('');
    const files = [];
    for (const entry of volume.files) {
        const track = tracks[entry.track];
        if (!track) {
            throw new Error(`media-library: no track ${entry.track}`);
        }
        const parts = entry.path.split('/');
        const name = parts.pop();
        let folder = root;
        for (const part of parts) {
            let child = folder.folders.find((candidate) => candidate.name === part);
            if (!child) {
                child = folderNode(part);
                folder.folders.push(child);
            }
            folder = child;
        }
        const file = {
            // The URL of the cover on the emulator's web server (ui-server.js mounts fixtures/art),
            // or null: a track without a cover.
            art: track.art ? `${ART_URL_PREFIX}${load().art[track.art]}` : null,
            name,
            path: entry.path,
            format: track.format,
            playable: PLAYABLE_FORMATS.includes(track.format),
            durationSec: track.durationSec,
            // The place in its album (0: none); it only orders the songs of an album (23b section 4).
            trackNumber: Number.isInteger(track.trackNumber) ? track.trackNumber : 0,
            tags: tagsOf(track, name, volume.kind)
        };
        folder.files.push(file);
        files.push(file);
    }
    // The playlists of the volume: a name and the files, in order (a playlist names files of the volume).
    const playlists = (volume.playlists || []).map((playlist) => ({
        name: playlist.name,
        files: playlist.files.map((path) => {
            const file = files.find((candidate) => candidate.path === path);
            if (!file) {
                throw new Error(`media-library: playlist ${playlist.name} names no file ${path}`);
            }
            return file;
        })
    }));
    return {
        kind: volume.kind,
        playlists,
        // The device that a stick is (a USB volume only).
        deviceName: volume.deviceName,
        deviceType: volume.deviceType,
        root,
        files
    };
}

const volumes = new Map();

// The tree of a volume of the fixture ('dataCd'), built once.
function getVolume(volumeName) {
    if (!volumes.has(volumeName)) {
        const volume = load().volumes[volumeName];
        if (!volume) {
            throw new Error(`media-library: no volume ${volumeName}`);
        }
        volumes.set(volumeName, buildVolume(volume));
    }
    return volumes.get(volumeName);
}

// The names of the volumes of a kind ('usb', 'dataCd'), in the order of the fixture.
function volumeNames(kind) {
    return Object.keys(load().volumes).filter((name) => load().volumes[name].kind === kind);
}

// The playing list of a volume: its playable files in the order of the fixture (EC 62).
function playlistOf(volumeName) {
    return getVolume(volumeName).files.filter((file) => file.playable);
}

// The folder at a path (an array of folder names from the root), or undefined.
function folderAt(volumeName, path) {
    let folder = getVolume(volumeName).root;
    for (const part of path) {
        folder = folder && folder.folders.find((candidate) => candidate.name === part);
    }
    return folder;
}

// What a list of a folder shows: the folders first, then the files (the order of the unit's lists,
// 23a), each with its absolute index in the list.
function listOf(folder) {
    return [
        ...folder.folders.map((child, index) => ({
            index,
            type: 'folder',
            name: child.name,
            folder: child
        })),
        ...folder.files.map((file, index) => ({
            index: folder.folders.length + index,
            type: 'file',
            name: file.name,
            file
        }))
    ];
}

module.exports = {
    PLAYABLE_FORMATS,
    getVolume,
    volumeNames,
    playlistOf,
    folderAt,
    listOf,
    // Forgets the loaded fixture and the built trees (tests).
    reset: () => {
        library = null;
        volumes.clear();
    }
};
