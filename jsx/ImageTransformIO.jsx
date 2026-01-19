// ImageTransformIO.jsx
// --------------------------------------------------
// Collects transform properties of the TOPMOST image layer in IMAGE i comps.
// CEP callable: $._ext.getTopImageTransforms(payloadJson)
//
// payloadJson shape:
// {
//   "is60s": true|false,
//   "limit30sTo": 3,
//   "limit60sTo": 6,
//   "compPrefix": "IMAGE "
// }
//
// Returns a JSON string:
// {
//   ok: true,
//   data: {
//     "1": { compName, fileName, layerName, transform: {...} },
//     ...
//   }
// }
//
// Also exposes: $._ext.applyTopImageTransforms(payloadJson)
// payloadJson shape:
// {
//   "is60s": true|false,
//   "limit30sTo": 3,
//   "limit60sTo": 6,
//   "compPrefix": "IMAGE ",
//   "imageTransforms": { "1": { transform: {...} }, ... }
// }

(function () {
    if (typeof $ === "undefined") return;
    if (typeof $._ext === 'undefined') { $._ext = {}; }

    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.name === name) return it;
        }
        return null;
    }

    function asArray(v) {
        try {
            if (!v) return null;
            // AE returns arrays already for most props
            if (v.length !== undefined) return v;
        } catch (e) {}
        return null;
    }

    function getLayerTransformBundle(layer) {
        if (!layer) return null;
        var tr = layer.property("ADBE Transform Group");
        if (!tr) return null;

        function getVal(matchName) {
            try {
                var p = tr.property(matchName);
                if (!p) return null;
                return p.value;
            } catch (e) { return null; }
        }

        var out = {
            anchorPoint: getVal("ADBE Anchor Point"),
            position: getVal("ADBE Position"),
            scale: getVal("ADBE Scale"),
            rotation: null,
            xRotation: null,
            yRotation: null,
            zRotation: null,
            orientation: null,
            opacity: getVal("ADBE Opacity")
        };

        // 2D rotation
        out.rotation = getVal("ADBE Rotate Z");
        // 3D rotations/orientation (may be null on 2D layers)
        out.xRotation = getVal("ADBE Rotate X");
        out.yRotation = getVal("ADBE Rotate Y");
        out.zRotation = getVal("ADBE Rotate Z");
        out.orientation = getVal("ADBE Orientation");

        return out;
    }

    function tryGetFileNameFromLayer(layer) {
        try {
            if (!layer || !(layer instanceof AVLayer)) return null;
            var src = layer.source;
            if (!src) return null;
            // FootageItem with a real file
            if (src instanceof FootageItem && src.mainSource && src.mainSource.file) {
                return String(src.mainSource.file.name);
            }
            // Fallback: use source name
            if (src.name) return String(src.name);
        } catch (e) {}
        return null;
    }

    function findTopmostImageLayer(comp) {
        if (!comp) return null;
        // Layer index 1 is top-most
        for (var i = 1; i <= comp.numLayers; i++) {
            var l = null;
            try { l = comp.layer(i); } catch (e) { l = null; }
            if (!l) continue;
            // Only AV layers (ignore cameras/lights/text)
            if (!(l instanceof AVLayer)) continue;

            // Must have a source and look like an imported image/footage
            var fn = tryGetFileNameFromLayer(l);
            if (!fn) continue;

            // Exclude nested "Grid"/"Tile"/etc comps when possible; we only want imagery.
            try {
                if (l.source && (l.source instanceof CompItem)) {
                    // Allow comp-based images only if explicitly named like an image (rare)
                    // Prefer FootageItem.
                    continue;
                }
            } catch (e2) {}

            return l;
        }
        return null;
    }

    $._ext.getTopImageTransforms = function (payloadJson) {
        if (!app.project) return JSON.stringify({ ok: false, error: "No project" });

        var payload = {};
        try { payload = payloadJson ? JSON.parse(payloadJson) : {}; } catch (e) { payload = {}; }

        var is60s = !!payload.is60s;
        var limit30 = parseInt(payload.limit30sTo, 10);
        var limit60 = parseInt(payload.limit60sTo, 10);
        if (!isFinite(limit30) || limit30 <= 0) limit30 = 3;
        if (!isFinite(limit60) || limit60 <= 0) limit60 = 6;
        var limit = is60s ? limit60 : limit30;

        var prefix = (payload.compPrefix !== undefined && payload.compPrefix !== null) ? String(payload.compPrefix) : "IMAGE ";
        if (prefix === "") prefix = "IMAGE ";

        var result = {};
        for (var i = 1; i <= limit; i++) {
            var compName = prefix + i;
            var c = findComp(compName);
            if (!c) continue;

            var top = findTopmostImageLayer(c);
            if (!top) continue;

            var bundle = {
                compName: compName,
                layerName: String(top.name),
                fileName: tryGetFileNameFromLayer(top),
                transform: getLayerTransformBundle(top)
            };
            result[String(i)] = bundle;
        }

        return JSON.stringify({ ok: true, data: result, limit: limit, is60s: is60s });
    };

    // Apply previously-saved transform values to the current TOPMOST image layer in IMAGE i comps.
    // This is used when the user re-applies a preset: we re-place images first, then re-apply transforms.
    $._ext.applyTopImageTransforms = function (payloadJson) {
        if (!app.project) return JSON.stringify({ ok: false, error: "No project" });

        var payload = {};
        try { payload = payloadJson ? JSON.parse(payloadJson) : {}; } catch (e) { payload = {}; }

        var is60s = !!payload.is60s;
        var limit30 = parseInt(payload.limit30sTo, 10);
        var limit60 = parseInt(payload.limit60sTo, 10);
        if (!isFinite(limit30) || limit30 <= 0) limit30 = 3;
        if (!isFinite(limit60) || limit60 <= 0) limit60 = 6;
        var limit = is60s ? limit60 : limit30;

        var prefix = (payload.compPrefix !== undefined && payload.compPrefix !== null) ? String(payload.compPrefix) : "IMAGE ";
        if (prefix === "") prefix = "IMAGE ";

        var map = (payload && payload.imageTransforms) ? payload.imageTransforms : null;
        if (!map) return JSON.stringify({ ok: false, error: "Missing imageTransforms" });

        function setVal(tr, matchName, v) {
            try {
                if (v === null || typeof v === "undefined") return;
                var p = tr.property(matchName);
                if (!p) return;
                p.setValue(v);
            } catch (e) {}
        }

        var applied = 0;
        var skipped = 0;

        app.beginUndoGroup("Apply Image Transforms");
        try {
            for (var i = 1; i <= limit; i++) {
                var key = String(i);
                if (!map[key] || !map[key].transform) { skipped++; continue; }

                var compName = prefix + i;
                var c = findComp(compName);
                if (!c) { skipped++; continue; }

                var top = findTopmostImageLayer(c);
                if (!top) { skipped++; continue; }

                var tr = top.property("ADBE Transform Group");
                if (!tr) { skipped++; continue; }

                var t = map[key].transform;

                setVal(tr, "ADBE Anchor Point", t.anchorPoint);
                setVal(tr, "ADBE Position", t.position);
                setVal(tr, "ADBE Scale", t.scale);
                // Rotation: prefer explicit Z rotation (works for both 2D and most 3D cases)
                setVal(tr, "ADBE Rotate Z", t.rotation);
                // Orientation + 3D rotations (safe to attempt)
                setVal(tr, "ADBE Orientation", t.orientation);
                setVal(tr, "ADBE Rotate X", t.xRotation);
                setVal(tr, "ADBE Rotate Y", t.yRotation);
                setVal(tr, "ADBE Rotate Z", t.zRotation);
                setVal(tr, "ADBE Opacity", t.opacity);

                applied++;
            }
        } catch (e2) {
            // continue
        }
        app.endUndoGroup();

        return JSON.stringify({ ok: true, applied: applied, skipped: skipped, limit: limit, is60s: is60s });
    };

    // Cleanup helper used when switching presets.
    // Removes image layers in IMAGE i comps whose source fileName does NOT match
    // the expected preset fileName for that slot. This prevents mixing assets
    // across presets while keeping project items intact.
    // CEP callable: $._ext.cleanupImageComps(payloadJson)
    // payloadJson:
    // {
    //   is60s, limit30sTo, limit60sTo, compPrefix: "IMAGE ",
    //   desiredFileNames: { "1": "foo.png", "2": "bar.jpg", ... }
    // }
    $._ext.cleanupImageComps = function (payloadJson) {
        if (!app.project) return JSON.stringify({ ok: false, error: "No project" });

        var payload = {};
        try { payload = payloadJson ? JSON.parse(payloadJson) : {}; } catch (e) { payload = {}; }

        var is60s = !!payload.is60s;
        var limit30 = parseInt(payload.limit30sTo, 10);
        var limit60 = parseInt(payload.limit60sTo, 10);
        if (!isFinite(limit30) || limit30 <= 0) limit30 = 3;
        if (!isFinite(limit60) || limit60 <= 0) limit60 = 6;
        var limit = is60s ? limit60 : limit30;

        var prefix = (payload.compPrefix !== undefined && payload.compPrefix !== null) ? String(payload.compPrefix) : "IMAGE ";
        if (prefix === "") prefix = "IMAGE ";

        var desired = payload.desiredFileNames || {};

        function isFootageImageLayer(l) {
            try {
                if (!l || !(l instanceof AVLayer)) return false;
                if (!l.source) return false;
                if (!(l.source instanceof FootageItem)) return false;
                if (l.source.mainSource && l.source.mainSource.file) return true;
            } catch (e) {}
            return false;
        }

        var removedLayers = 0;
        app.beginUndoGroup("Cleanup Image Comps");
        try {
            for (var i = 1; i <= limit; i++) {
                var key = String(i);
                var want = desired && desired[key] ? String(desired[key]) : null;
                if (!want) continue;

                var compName = prefix + i;
                var c = findComp(compName);
                if (!c) continue;

                // Safety: only clean non-matching layers if the desired image actually exists
                // in this comp. This prevents accidentally emptying the comp if a preset asset
                // is missing or apply failed.
                var hasDesired = false;
                for (var ck = 1; ck <= c.numLayers; ck++) {
                    var cl = null;
                    try { cl = c.layer(ck); } catch (eck) { cl = null; }
                    if (!cl) continue;
                    if (!isFootageImageLayer(cl)) continue;
                    var cfn = tryGetFileNameFromLayer(cl);
                    if (cfn && cfn === want) { hasDesired = true; break; }
                }
                if (!hasDesired) continue;

                // Remove non-matching footage image layers
                for (var li = c.numLayers; li >= 1; li--) {
                    var l = null;
                    try { l = c.layer(li); } catch (e0) { l = null; }
                    if (!l) continue;
                    if (!isFootageImageLayer(l)) continue;
                    var fn = tryGetFileNameFromLayer(l);
                    if (!fn) continue;
                    if (fn !== want) {
                        try { l.remove(); removedLayers++; } catch (e1) {}
                    }
                }
            }
        } catch (e2) {}
        app.endUndoGroup();

        return JSON.stringify({ ok: true, removedLayers: removedLayers, limit: limit, is60s: is60s });
    };

})();
