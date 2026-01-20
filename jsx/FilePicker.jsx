// =================================================================================
// ExtendScript (JSX) File System Handler & Asset Manager
// =================================================================================

if (typeof $._ext === 'undefined') {
    $._ext = {};
}

$._ext.baseDirPath = null;

// --- PREFERENCE HANDLING ---
$._ext.getStoredBasePath = function() {
    var prefKey = "com.PSG.Nova.basePresetPath";
    if (app.settings.haveSetting("CEP", prefKey)) {
        $._ext.baseDirPath = app.settings.getSetting("CEP", prefKey);
        return $._ext.baseDirPath;
    }
    return "";
}

$._ext.storeBasePath = function(path) {
    var prefKey = "com.PSG.Nova.basePresetPath";
    var safePath = path.replace(/\\/g, "/");
    app.settings.saveSetting("CEP", prefKey, safePath);
    $._ext.baseDirPath = safePath;

    // Ensure the backup bin always exists.
    // Requirement: even if user never created #Bin manually, we must create it.
    try {
        var binFolder = new Folder($._ext.baseDirPath + "/#Bin");
        if (!binFolder.exists) binFolder.create();
    } catch (eBinCreate) {}
}

// --- FOLDER OPERATIONS ---
$._ext.pickBaseFolder = function() {
    try {
        var baseFolder = Folder.selectDialog("Pick Presets Folder");
        if (baseFolder === null) return "ERROR:CANCELED";

        var path = baseFolder.fsName.replace(/\\/g, "/");
        if (path.indexOf("DTC_Presets") === -1) {
            path += "/DTC_Presets";
        }

        var presetsFolder = new Folder(path);
        if (!presetsFolder.exists) presetsFolder.create();

        $._ext.storeBasePath(presetsFolder.fsName);
        return presetsFolder.fsName;
    } catch(e) {
        return "ERROR:" + e.toString();
    }
}

$._ext.deleteFolder = function(relPath) {
    if (!$._ext.baseDirPath) return "ERROR:Path missing";
    var targetFolder = new Folder($._ext.baseDirPath + "/" + relPath);
    
    function recursiveDelete(folder) {
        if (!folder.exists) return;
        var files = folder.getFiles();
        for (var i = 0; i < files.length; i++) {
            if (files[i] instanceof Folder) {
                recursiveDelete(files[i]);
            } else {
                files[i].remove();
            }
        }
        folder.remove();
    }

    try {
        recursiveDelete(targetFolder);
        return "SUCCESS";
    } catch(e) {
        return "ERROR:" + e.toString();
    }
};

// --- FILE OPERATIONS ---
$._ext.readTextFile = function(filePath) {
    if (!$._ext.baseDirPath) return "ERROR:Base path not set.";
    var fullPath = $._ext.baseDirPath + "/" + filePath;
    var file = new File(fullPath);
    if (!file.exists) {
        if (filePath.indexOf("presets_index.json") !== -1) return "ERROR:INDEX_NOT_FOUND";
        return "ERROR:File not found";
    }
    try {
        file.open("r");
        file.encoding = "UTF-8";
        var content = file.read();
        file.close();
        return content;
    } catch (e) {
        return "ERROR:" + e.toString();
    }
}

$._ext.writeTextFile = function(filePath, content) {
    if (!$._ext.baseDirPath) return "ERROR:Base path not set.";
    var fullPath = $._ext.baseDirPath + "/" + filePath;
    var file = new File(fullPath);
    try {
        var parentFolder = file.parent;
        // Robust directory creation for nested paths
        if (!parentFolder.exists) {
            var foldersToCreate = [];
            var curr = parentFolder;
            while (curr && !curr.exists) {
                foldersToCreate.push(curr);
                curr = curr.parent;
            }
            while (foldersToCreate.length > 0) {
                foldersToCreate.pop().create();
            }
        }
        
        file.open("w");
        file.encoding = "UTF-8";
        file.write(content);
        file.close();
        return "SUCCESS";
    } catch (e) {
        return "ERROR:" + e.toString();
    }
}

$._ext.copyFile = function(sourcePath, destRelPath) {
    if (!$._ext.baseDirPath) return "ERROR:Base path not set.";
    
    var destFullPath = $._ext.baseDirPath + "/" + destRelPath;
    var sourceFile = new File(sourcePath);
    var destFile = new File(destFullPath);
    
    if (!sourceFile.exists) return "ERROR:Source file missing";
    
    try {
        var targetFolder = destFile.parent;
        // Robust directory creation for assets subfolder
        if (!targetFolder.exists) {
            var foldersToCreate = [];
            var curr = targetFolder;
            while (curr && !curr.exists) {
                foldersToCreate.push(curr);
                curr = curr.parent;
            }
            while (foldersToCreate.length > 0) {
                foldersToCreate.pop().create();
            }
        }

        if (destFile.exists) destFile.remove(); 
        
        if (sourceFile.copy(destFile)) {
            return "SUCCESS";
        } else {
            return "ERROR:Copy operation failed";
        }
    } catch (e) { return "ERROR:" + e.toString(); }
}

// =================================================================================
// Preset Import / Export helpers
// =================================================================================

// Export a preset package as a SINGLE ZIP file:
//  <chosen>.novaPreset.zip
// Inside the zip:
//  - preset.json
//  - assets/<referenced asset files>
//
// Args:
//  defaultName: suggested file name
//  presetJson: full preset.json content (string)
//  presetFolderRel: preset folder inside baseDirPath (e.g. "abc123_name")
//  assetNamesCsv: comma-separated asset file names to copy from presetFolderRel/assets/
$._ext.exportPresetPackage = function(defaultName, presetJson, presetFolderRel, assetNamesCsv) {
    try {
        var name = String(defaultName || 'Preset').replace(/[^a-z0-9 _\-]/gi, '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
        if (!name) name = 'Preset';
        var f = File.saveDialog('Export Preset', name + '.novaPreset.zip');
        if (f === null) return 'ERROR:CANCELED';

        // Create a temp export folder
        var tmpRoot = new Folder(Folder.temp.fsName + '/NOVA_PresetExport_' + (new Date().getTime()));
        if (!tmpRoot.exists) tmpRoot.create();
        var tmpAssets = new Folder(tmpRoot.fsName + '/assets');
        if (!tmpAssets.exists) tmpAssets.create();

        // Write preset.json into temp
        var presetFile = new File(tmpRoot.fsName + '/preset.json');
        presetFile.encoding = 'UTF-8';
        presetFile.open('w');
        presetFile.write(String(presetJson || ''));
        presetFile.close();

        // Copy referenced assets into temp/assets
        var list = String(assetNamesCsv || '').split(',');
        for (var i = 0; i < list.length; i++) {
            var nm = String(list[i] || '').replace(/^\s+|\s+$/g, '');
            if (!nm) continue;
            var src = new File($._ext.baseDirPath + '/' + presetFolderRel + '/assets/' + nm);
            if (!src.exists) continue;
            var dst = new File(tmpAssets.fsName + '/' + nm);
            if (dst.exists) { try { dst.remove(); } catch (_) {} }
            try { src.copy(dst); } catch (eCp) {}
        }

        // Zip it (macOS: /usr/bin/zip)
        // Use system.callSystem to run the command.
        // We cd into temp root so the zip contains preset.json + assets/ at the top-level.
        var dest = f.fsName;
        // Ensure extension
        if (dest.toLowerCase().indexOf('.zip') === -1) dest = dest + '.zip';
        // Remove existing
        try { var df = new File(dest); if (df.exists) df.remove(); } catch(_) {}
        var cmd = 'cd "' + tmpRoot.fsName + '" && /usr/bin/zip -r "' + dest + '" preset.json assets';
        system.callSystem(cmd);

        // Best-effort cleanup
        try {
            // Remove files first
            try { presetFile.remove(); } catch(_) {}
            if (tmpAssets.exists) {
                var af = tmpAssets.getFiles();
                for (var j = 0; j < af.length; j++) { try { af[j].remove(); } catch(_) {} }
                try { tmpAssets.remove(); } catch(_) {}
            }
            try { tmpRoot.remove(); } catch(_) {}
        } catch(_) {}

        return dest;
    } catch(e) {
        return 'ERROR:' + e.toString();
    }
}

// Pick a preset package to import (ZIP) and return JSON with:
//  - filePath: zip path
//  - content: preset.json content
//  - assetsDir: extracted assets directory (if present)
$._ext.pickPresetPackageFile = function() {
    try {
        var f = File.openDialog('Import Preset', function(file) {
            if (!file) return false;
            var n = String(file.name || '').toLowerCase();
            return (n.indexOf('.zip') !== -1) || (n.indexOf('.novapreset') !== -1) || (n.indexOf('.json') !== -1);
        });
        if (f === null) return 'ERROR:CANCELED';

        var fp = f.fsName;
        var lower = String(f.name || '').toLowerCase();

        // If user picked a legacy .novaPreset/.json, keep behavior.
        if (lower.indexOf('.zip') === -1) {
            f.encoding = 'UTF-8';
            f.open('r');
            var c = f.read();
            f.close();
            return JSON.stringify({ filePath: fp, content: c, assetsDir: '' });
        }

        // ZIP import: extract to temp
        var tmpRoot = new Folder(Folder.temp.fsName + '/NOVA_PresetImport_' + (new Date().getTime()));
        if (!tmpRoot.exists) tmpRoot.create();

        var cmd = '/usr/bin/unzip -o "' + fp + '" -d "' + tmpRoot.fsName + '"';
        system.callSystem(cmd);

        // Read preset.json from extracted root
        var presetFile = new File(tmpRoot.fsName + '/preset.json');
        if (!presetFile.exists) {
            // fallback: maybe exported as <name>.novaPreset; try to find first json-ish file
            var files = tmpRoot.getFiles();
            for (var i = 0; i < files.length; i++) {
                try {
                    var ff = files[i];
                    if (ff instanceof File) {
                        var nn = String(ff.name || '').toLowerCase();
                        if (nn.indexOf('.json') !== -1 || nn.indexOf('.novapreset') !== -1) { presetFile = ff; break; }
                    }
                } catch(_) {}
            }
        }

        if (!presetFile || !presetFile.exists) return 'ERROR:Invalid preset zip (missing preset.json)';
        presetFile.encoding = 'UTF-8';
        presetFile.open('r');
        var content = presetFile.read();
        presetFile.close();

        var assetsFolder = new Folder(tmpRoot.fsName + '/assets');
        var assetsDir = (assetsFolder.exists) ? assetsFolder.fsName : '';

        return JSON.stringify({ filePath: fp, content: content, assetsDir: assetsDir });
    } catch(e) {
        return 'ERROR:' + e.toString();
    }
}

// =================================================================================
// Grid Preset Import / Export (single ZIP)
// =================================================================================

// Export grid preset as a SINGLE ZIP file:
//  <chosen>.novaGrid.zip
// Inside the zip:
//  - grid.png
//  - preset.json
$._ext.exportGridPresetPackage = function(gridId) {
    try {
        if (!$._ext.baseDirPath) return 'ERROR:Base path not set.';
        var id = parseInt(gridId, 10);
        if (!isFinite(id) || id <= 0) return 'ERROR:Invalid grid id';

        var gridsFolder = new Folder($._ext.baseDirPath + '/DTC_Grids');
        if (!gridsFolder.exists) return 'ERROR:No grids folder';

        var presetsFolder = new Folder(gridsFolder.fsName + '/DTC_GridPresets');
        if (!presetsFolder.exists) { try { presetsFolder.create(); } catch(_) {} }

        var pngFile = new File(gridsFolder.fsName + '/' + id + '.png');
        if (!pngFile.exists) return 'ERROR:Grid PNG missing';

        var jsonFile = new File(presetsFolder.fsName + '/' + id + '.json');
        if (!jsonFile.exists) return 'ERROR:Grid preset JSON missing';
        jsonFile.encoding = 'UTF-8';
        jsonFile.open('r');
        var presetJson = jsonFile.read();
        jsonFile.close();

        var f = File.saveDialog('Export Grid Preset', 'Grid_' + id + '.novaGrid.zip');
        if (f === null) return 'ERROR:CANCELED';

        var tmpRoot = new Folder(Folder.temp.fsName + '/NOVA_GridExport_' + (new Date().getTime()));
        if (!tmpRoot.exists) tmpRoot.create();

        // Copy png into temp as grid.png
        var tmpPng = new File(tmpRoot.fsName + '/grid.png');
        if (tmpPng.exists) { try { tmpPng.remove(); } catch(_) {} }
        try { pngFile.copy(tmpPng); } catch(eCp) {}

        // Write preset.json into temp
        var tmpJson = new File(tmpRoot.fsName + '/preset.json');
        tmpJson.encoding = 'UTF-8';
        tmpJson.open('w');
        tmpJson.write(String(presetJson || ''));
        tmpJson.close();

        // Zip it
        var dest = f.fsName;
        if (dest.toLowerCase().indexOf('.zip') === -1) dest = dest + '.zip';
        try { var df = new File(dest); if (df.exists) df.remove(); } catch(_) {}
        var cmd = 'cd "' + tmpRoot.fsName + '" && /usr/bin/zip -r "' + dest + '" grid.png preset.json';
        system.callSystem(cmd);

        // Cleanup
        try { if (tmpPng.exists) tmpPng.remove(); } catch(_) {}
        try { if (tmpJson.exists) tmpJson.remove(); } catch(_) {}
        try { if (tmpRoot.exists) tmpRoot.remove(); } catch(_) {}

        return dest;
    } catch(e) {
        return 'ERROR:' + e.toString();
    }
}

// Import grid preset ZIP:
// Expects grid.png + preset.json inside.
// Copies them into DTC_Grids/<newId>.png and DTC_Grids/DTC_GridPresets/<newId>.json
// Returns JSON: { id: <newId>, fileName: "<newId>.png" }
$._ext.importGridPresetPackage = function() {
    try {
        if (!$._ext.baseDirPath) return 'ERROR:Base path not set.';

        var f = File.openDialog('Import Grid Preset', function(file) {
            if (!file) return false;
            var n = String(file.name || '').toLowerCase();
            return (n.indexOf('.zip') !== -1) || (n.indexOf('.novagrid') !== -1);
        });
        if (f === null) return 'ERROR:CANCELED';

        var fp = f.fsName;
        var tmpRoot = new Folder(Folder.temp.fsName + '/NOVA_GridImport_' + (new Date().getTime()));
        if (!tmpRoot.exists) tmpRoot.create();

        var cmd = '/usr/bin/unzip -o "' + fp + '" -d "' + tmpRoot.fsName + '"';
        system.callSystem(cmd);

        var tmpPng = new File(tmpRoot.fsName + '/grid.png');
        var tmpJson = new File(tmpRoot.fsName + '/preset.json');
        if (!tmpPng.exists || !tmpJson.exists) return 'ERROR:Invalid grid zip (missing grid.png/preset.json)';

        // Determine next id
        var gridsFolder = new Folder($._ext.baseDirPath + '/DTC_Grids');
        if (!gridsFolder.exists) gridsFolder.create();
        var files = gridsFolder.getFiles('*.png');
        var maxId = 0;
        for (var i = 0; i < files.length; i++) {
            var m = String(files[i].name || '').match(/^(\d+)\.png$/);
            if (m) {
                var fid = parseInt(m[1], 10);
                if (fid > maxId) maxId = fid;
            }
        }
        var newId = maxId + 1;

        // Ensure presets folder
        var presetsFolder = new Folder(gridsFolder.fsName + '/DTC_GridPresets');
        if (!presetsFolder.exists) { try { presetsFolder.create(); } catch(_) {} }

        // Copy png
        var destPng = new File(gridsFolder.fsName + '/' + newId + '.png');
        if (destPng.exists) { try { destPng.remove(); } catch(_) {} }
        try { tmpPng.copy(destPng); } catch(eCp2) { return 'ERROR:Copy failed'; }

        // Write json
        tmpJson.encoding = 'UTF-8';
        tmpJson.open('r');
        var content = tmpJson.read();
        tmpJson.close();

        var destJson = new File(presetsFolder.fsName + '/' + newId + '.json');
        destJson.encoding = 'UTF-8';
        destJson.open('w');
        destJson.write(String(content || ''));
        destJson.close();

        // Cleanup
        try { if (tmpPng.exists) tmpPng.remove(); } catch(_) {}
        try { if (tmpJson.exists) tmpJson.remove(); } catch(_) {}
        try { if (tmpRoot.exists) tmpRoot.remove(); } catch(_) {}

        return JSON.stringify({ id: newId, fileName: newId + '.png' });
    } catch(e) {
        return 'ERROR:' + e.toString();
    }
}

// Delete a single file by relative path inside the base directory.
// Additive helper used by UI "Save Changes" cleanup when thumbnails are removed.
$._ext.deleteFile = function(relPath) {
    try {
        if (!$._ext.baseDirPath) return "ERROR:Base path not set.";
        if (!relPath) return "ERROR:Missing path";

        // SAFETY UPDATE (Jan 2026):
        // Instead of permanently deleting preset assets, we move them into a backup bin.
        // IMPORTANT (latest requirement):
        //  - The bin folder sits BESIDE DTC_Grids (same level) inside the chosen base directory.
        //  - The bin is a flat folder: NO subfolders.
        //  - If a name collision happens in #Bin, we DO NOT create duplicates; one backup is enough.
        // We also remove the corresponding FootageItem(s) from the AE project panel (old path)
        // and then (re)import the binned file into an AE project folder named "#Bin".

        var fullPath = $._ext.baseDirPath + "/" + relPath;
        var f = new File(fullPath);
        if (!f.exists) return "SUCCESS"; // already gone

        // Remove any project footage items that still point to this file (old path).
        try {
            var targetFs = f.fsName;
            for (var i = app.project.numItems; i >= 1; i--) {
                var it = app.project.item(i);
                try {
                    if (it instanceof FootageItem && it.mainSource && it.mainSource.file) {
                        var srcFs = it.mainSource.file.fsName;
                        if (srcFs === targetFs) {
                            try { it.remove(); } catch (_) {}
                        }
                    }
                } catch (eIt) {}
            }
        } catch (eRm) {}

        // Move file into #Bin (backup) beside DTC_Grids.
        // baseDirPath points to .../DTC_Presets
        var binRoot = new Folder($._ext.baseDirPath + "/#Bin");
        if (!binRoot.exists) {
            try { binRoot.create(); } catch (eBin) {}
        }

        // Flat bin: destination is just <baseDir>/#Bin/<filename>
        var destFile = new File(binRoot.fsName + "/" + f.name);

        // Move by copy+remove (robust across volumes).
        // If file already exists in #Bin, skip copying (no duplicates).
        if (!destFile.exists) {
            var copied = false;
            try { copied = f.copy(destFile); } catch (eCp) { copied = false; }
            if (!copied) {
                // If copy failed, fall back to hard delete to prevent broken links.
                try { f.remove(); } catch (eDel0) {}
            } else {
                try { f.remove(); } catch (eDel1) {}
            }
        } else {
            // Bin already contains this filename; remove original.
            try { f.remove(); } catch (eDel2) {}
        }

        // Ensure the binned file exists, then import it into AE under a project folder named "#Bin".
        try {
            if (destFile.exists) {
                // Find or create AE folder "#Bin"
                var binFolderItem = null;
                for (var bi = 1; bi <= app.project.numItems; bi++) {
                    var bit = app.project.item(bi);
                    if (bit instanceof FolderItem && bit.name === "#Bin") { binFolderItem = bit; break; }
                }
                if (!binFolderItem) {
                    try { binFolderItem = app.project.items.addFolder("#Bin"); } catch (eAddF) { binFolderItem = null; }
                }

                // Avoid importing duplicates: if a FootageItem already points to destFile, just parent it.
                var already = null;
                var destFs = destFile.fsName;
                for (var pi = 1; pi <= app.project.numItems; pi++) {
                    var pit = app.project.item(pi);
                    try {
                        if (pit instanceof FootageItem && pit.mainSource && pit.mainSource.file) {
                            if (pit.mainSource.file.fsName === destFs) { already = pit; break; }
                        }
                    } catch (eChk) {}
                }

                if (already) {
                    try { if (binFolderItem) already.parentFolder = binFolderItem; } catch (ePar) {}
                } else {
                    try {
                        var io = new ImportOptions(destFile);
                        var imported = app.project.importFile(io);
                        if (imported && binFolderItem) {
                            try { imported.parentFolder = binFolderItem; } catch (ePar2) {}
                        }
                    } catch (eImp) {}
                }
            }
        } catch (eImpAll) {}

        return "SUCCESS";
    } catch (e) {
        return "ERROR:" + e.toString();
    }
}

// --- GRID OPERATIONS ---
$._ext.saveSnapshot = function() {
    try {
        if (!$._ext.baseDirPath) return JSON.stringify({ status: "error", message: "Path missing" });
        var gridsFolder = new Folder($._ext.baseDirPath + "/DTC_Grids");
        if (!gridsFolder.exists) gridsFolder.create();

        var gridComp = null;
        for (var i = 1; i <= app.project.numItems; i++) {
            if (app.project.item(i).name === "Grid") { 
                gridComp = app.project.item(i); 
                break; 
            }
        }
        
        if (!gridComp) return JSON.stringify({ status: "error", message: "Comp 'Grid' missing" });

        var files = gridsFolder.getFiles("*.png");
        var maxId = 0;
        for (var f = 0; f < files.length; f++) {
            var match = files[f].name.match(/^(\d+)\.png$/);
            if (match) {
                var fid = parseInt(match[1]);
                if (fid > maxId) maxId = fid;
            }
        }
        
        var newId = maxId + 1;
        var destFile = new File(gridsFolder.fsName + "/" + newId + ".png");
        
        var oldRes = gridComp.resolutionFactor;
        gridComp.resolutionFactor = [1, 1];
        gridComp.saveFrameToPng(0, destFile);
        gridComp.resolutionFactor = oldRes;

        return JSON.stringify({ status: "success", id: newId, fileName: newId + ".png" });
    } catch(e) { return JSON.stringify({ status: "error", message: e.toString() }); }
};

$._ext.getGridFiles = function() {
    try {
        if (!$._ext.baseDirPath) return "[]";
        var gridsFolder = new Folder($._ext.baseDirPath + "/DTC_Grids");
        if (!gridsFolder.exists) return "[]";
        
        var files = gridsFolder.getFiles("*.png");
        var gridList = [];
        for (var f = 0; f < files.length; f++) {
            var match = files[f].name.match(/^(\d+)\.png$/);
            if (match) {
                gridList.push({ id: parseInt(match[1]), fileName: files[f].name });
            }
        }
        
        gridList.sort(function(a,b){ return a.id - b.id });
        return JSON.stringify(gridList);
    } catch(e) { return "[]"; }
};

$._ext.deleteGridFile = function(fileName) {
    try {
        if (!$._ext.baseDirPath) return "ERROR:Path missing";
        var gridsFolder = new Folder($._ext.baseDirPath + "/DTC_Grids");
        // Requirement: JSON presets live inside DTC_Grids/DTC_GridPresets
        var presetsFolder = new Folder(gridsFolder.fsName + "/DTC_GridPresets");
        if (!presetsFolder.exists) {
            // Create if missing to keep structure consistent
            try { presetsFolder.create(); } catch (e) {}
        }

        // Delete the PNG + matching JSON (if present)
        var idMatch = (fileName || "").match(/^(\d+)\.png$/);
        var deletedId = idMatch ? parseInt(idMatch[1], 10) : null;
        var fileToDelete = new File(gridsFolder.fsName + "/" + fileName);
        if (fileToDelete.exists) fileToDelete.remove();

        if (deletedId !== null && !isNaN(deletedId)) {
            var jsonToDelete = new File(presetsFolder.fsName + "/" + deletedId + ".json");
            if (jsonToDelete.exists) jsonToDelete.remove();
        }

        var files = gridsFolder.getFiles("*.png");
        files.sort(function(a, b) {
            var nA = parseInt(a.name.match(/\d+/));
            var nB = parseInt(b.name.match(/\d+/));
            return nA - nB;
        });

        // IMPORTANT: keep JSON presets in sync with PNG renumbering
        // We use the sorted list as the canonical order and renumber both png + json.
        for (var k = 0; k < files.length; k++) {
            var oldMatch = files[k].name.match(/^(\d+)\.png$/);
            var oldId = oldMatch ? parseInt(oldMatch[1], 10) : null;
            var newId = k + 1;
            var expectedName = newId + ".png";

            if (files[k].name !== expectedName) {
                // Rename PNG
                files[k].rename(expectedName);
            }

            // Rename JSON if exists and id changed
            if (oldId !== null && !isNaN(oldId) && oldId !== newId) {
                var oldJson = new File(presetsFolder.fsName + "/" + oldId + ".json");
                if (oldJson.exists) {
                    try { oldJson.rename(newId + ".json"); } catch (e) {}
                }
            }
        }
        return "SUCCESS";
    } catch(e) { return "ERROR:" + e.toString(); }
};