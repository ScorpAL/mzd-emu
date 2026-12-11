const { loadFixture } = require('../../fixtures');

// The fake media of the emulator: a library of tracks with their tags, and the volumes (a data
// disc now, USB sticks later) that hold them as files in folders (fixtures/media-library.json).
//
// The head unit never opens a file or reads a tag: the disc unit (for a data CD) and the RACE
// scanner (for a USB stick) do, and hand the head unit names and text fields. So the emulator
// carries the fields as data, with no audio files and no tag parser (analysis 23a, 23b).
//
// A volume is a tree: { name, folders: [tree...], files: [file...] }; a file is
// { name, path, format, durationSec, tags: { title, artist, album, genre } }. The folder tree is
// derived from the paths of the fixture, in the order of the fixture (the order that the unit lists
// them in is not known, EC 57). There is no limit on files, folders or depth (owner decision).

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
// behaviour is not known, EC 58).
function tagsOf(track, name) {
    const tags = track.tags || {};
    return {
        title: tagOf(tags.title) || stem(name),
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
        folder.files.push({
            // The URL of the cover on the emulator's web server (ui-server.js mounts fixtures/art),
            // or null: a track without a cover.
            art: track.art ? `${ART_URL_PREFIX}${load().art[track.art]}` : null,
            name,
            path: entry.path,
            format: track.format,
            durationSec: track.durationSec,
            tags: tagsOf(track, name)
        });
    }
    return { kind: volume.kind, root };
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
    getVolume,
    folderAt,
    listOf,
    // Forgets the loaded fixture and the built trees (tests).
    reset: () => {
        library = null;
        volumes.clear();
    }
};
