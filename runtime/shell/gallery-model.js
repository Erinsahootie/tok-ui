// Photo gallery/albums model (rustos UI R21): pure
// JS, ES5. Photo metadata, albums, smart views,
// selection batch ops, trash, and a viewer state.
// No decode/filesystem claim: the host owns the image
// files behind each photo's uri, paints thumbnails,
// and applies {type:"gallery-trash"} /
// {type:"gallery-edit"} intents. Caller time,
// validation never throws, caps explicit.
var GalleryModel = (function () {
  var MAX_PHOTOS = 2000, MAX_ALBUMS = 128;
  var MAX_PER_ALBUM = 1000, MAX_TAGS = 16;
  var MAX_ID = 64, MAX_TITLE = 120, MAX_URI = 512;
  var MAX_TAG = 32;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(list) {
    var out = [], i;
    if (!(list instanceof Array)) return out;
    for (i = 0; i < list.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(list[i], MAX_TAG);
      if (t) {
        t = t.toLowerCase();
        if (out.indexOf(t) < 0) out.push(t);
      }
    }
    return out;
  }
  // "2026-12" bucket for a taken-at epoch (UTC, so the
  // grouping is deterministic in every host).
  function monthKey(ms) {
    var d = new Date(ms);
    var m = d.getUTCMonth() + 1;
    return d.getUTCFullYear() + "-" +
      (m < 10 ? "0" : "") + m;
  }

  // createGallery: creates the gallery model with validated state and
  // intents.
  function createGallery() {
    var photos = {};     // id -> photo
    var order = [];      // insertion order of photo ids
    var albums = {};     // id -> {id,title,photoIds,coverId}
    var albumOrder = [];
    var selected = {};   // id -> 1
    var viewer = null;   // {id, list:[ids], zoom, rotation}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validatePhoto: validates the photo.
    function validatePhoto(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var uri = clean(raw.uri, MAX_URI);
      if (!id) return { error: "bad-id" };
      if (!uri) return { error: "bad-uri" };
      var taken = num(raw.takenMs);
      var rating = num(raw.rating);
      return { photo: { id: id, uri: uri,
        title: clean(raw.title, MAX_TITLE) || id,
        takenMs: taken === null ? 0 : Math.round(taken),
        width: Math.max(0, Math.round(num(raw.width) || 0)),
        height: Math.max(0,
          Math.round(num(raw.height) || 0)),
        sizeBytes: Math.max(0,
          Math.round(num(raw.sizeBytes) || 0)),
        favourite: !!raw.favourite,
        rating: rating === null ? 0 :
          clamp(Math.round(rating), 0, 5),
        tags: cleanTags(raw.tags),
        rotation: [0, 90, 180, 270].indexOf(raw.rotation) >= 0 ?
          raw.rotation : 0,
        trashed: !!raw.trashed } };
    }
    // photoView: returns the photo view.
    function photoView(p) {
      return { id: p.id, uri: p.uri, title: p.title,
        takenMs: p.takenMs, width: p.width,
        height: p.height, sizeBytes: p.sizeBytes,
        favourite: p.favourite, rating: p.rating,
        tags: p.tags.slice(0), rotation: p.rotation,
        trashed: p.trashed, selected: !!selected[p.id],
        aspect: p.height ? p.width / p.height : null };
    }
    // liveIds: returns the live ids.
    function liveIds() {
      return order.filter(function (id) {
        return !photos[id].trashed; });
    }
    // albumView: returns the album view.
    function albumView(a) {
      var live = a.photoIds.filter(function (id) {
        return photos[id] && !photos[id].trashed; });
      var cover = a.coverId && live.indexOf(a.coverId) >= 0 ?
        a.coverId : (live.length ? live[0] : null);
      return { id: a.id, title: a.title,
        count: live.length, coverId: cover,
        photoIds: live };
    }
    // sortIds: sorts the ids.
    function sortIds(ids, sort) {
      var out = ids.slice(0);
      out.sort(function (x, y) {
        var a = photos[x], b = photos[y];
        if (sort === "title")
          return a.title.toLowerCase() <
            b.title.toLowerCase() ? -1 : 1;
        if (sort === "size")
          return b.sizeBytes - a.sizeBytes ||
            b.takenMs - a.takenMs;
        if (sort === "oldest") return a.takenMs - b.takenMs;
        return b.takenMs - a.takenMs ||
          (a.id < b.id ? -1 : 1);   // newest first
      });
      return out;
    }
    // views: returns the views.
    function views(ids) {
      return ids.map(function (id) {
        return photoView(photos[id]); });
    }

    var model = {
      // addPhotos: adds the photos.
      addPhotos: function (list) {
        if (!(list instanceof Array))
          return { ok: false, errors: ["not-an-array"] };
        var errors = [], added = 0, i;
        for (i = 0; i < list.length; i++) {
          var v = validatePhoto(list[i]);
          if (v.error) {
            errors.push(v.error + ":" + i); continue;
          }
          if (photos[v.photo.id]) {
            errors.push("duplicate-id:" + i); continue;
          }
          if (order.length >= MAX_PHOTOS) {
            errors.push("gallery-full:" + i); continue;
          }
          photos[v.photo.id] = v.photo;
          order.push(v.photo.id); added++;
        }
        emit("photos", null);
        return { ok: errors.length === 0, errors: errors,
          added: added, count: order.length };
      },
      // photo: returns the photo.
      photo: function (id) {
        return photos[id] ? photoView(photos[id]) : null;
      },
      // count: counts.
      count: function () { return liveIds().length; },
      // trashCount: counts the trash.
      trashCount: function () {
        return order.length - liveIds().length;
      },
      // Smart views over live photos.
      view: function (kind, sort) {
        var ids = liveIds();
        if (kind === "favourites")
          ids = ids.filter(function (id) {
            return photos[id].favourite; });
        else if (kind === "untagged")
          ids = ids.filter(function (id) {
            return photos[id].tags.length === 0; });
        else if (kind === "top-rated")
          ids = ids.filter(function (id) {
            return photos[id].rating >= 4; });
        return views(sortIds(ids, sort));
      },
      // byMonth: returns the by month.
      byMonth: function () {
        var buckets = {}, keys = [], i;
        var ids = sortIds(liveIds(), "newest");
        for (i = 0; i < ids.length; i++) {
          var k = monthKey(photos[ids[i]].takenMs);
          if (!buckets[k]) { buckets[k] = []; keys.push(k); }
          buckets[k].push(ids[i]);
        }
        keys.sort().reverse();
        return keys.map(function (k) {
          return { month: k, count: buckets[k].length,
            photos: views(buckets[k]) }; });
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.view("all");
        q = q.toLowerCase();
        var scored = [], i, j;
        var ids = liveIds();
        for (i = 0; i < ids.length; i++) {
          var p = photos[ids[i]], score = -1;
          if (p.title.toLowerCase().indexOf(q) === 0)
            score = 3;
          else if (p.title.toLowerCase().indexOf(q) >= 0)
            score = 2;
          else {
            for (j = 0; j < p.tags.length; j++)
              if (p.tags[j].indexOf(q) >= 0) score = 1;
          }
          if (score >= 0)
            scored.push({ id: p.id, score: score,
              takenMs: p.takenMs });
        }
        scored.sort(function (x, y) {
          return y.score - x.score ||
            y.takenMs - x.takenMs; });
        return views(scored.slice(0, 200).map(
          function (s) { return s.id; }));
      },
      // tags: returns the tags.
      tags: function () {
        var seen = {}, out = [], i, j;
        var ids = liveIds();
        for (i = 0; i < ids.length; i++)
          for (j = 0; j < photos[ids[i]].tags.length; j++) {
            var t = photos[ids[i]].tags[j];
            if (!seen[t]) { seen[t] = 0; out.push(t); }
            seen[t]++;
          }
        return out.sort().map(function (t) {
          return { tag: t, count: seen[t] }; });
      },
      // Grid paging over a view (host paints thumbnails).
      page: function (kind, sort, pageNo, perPage) {
        var all = model.view(kind, sort);
        var per = clamp(Math.round(num(perPage) || 60),
          1, 500);
        var pages = Math.max(1, Math.ceil(all.length / per));
        var p = clamp(Math.round(num(pageNo) || 0),
          0, pages - 1);
        return { photos: all.slice(p * per, p * per + per),
          page: p, pages: pages, total: all.length };
      },
      // setFavourite: sets the favourite.
      setFavourite: function (id, fav) {
        if (!photos[id])
          return { ok: false, error: "unknown-id" };
        photos[id].favourite = !!fav; emit("photo", id);
        return { ok: true, photo: photoView(photos[id]) };
      },
      // setRating: sets the rating.
      setRating: function (id, rating) {
        if (!photos[id])
          return { ok: false, error: "unknown-id" };
        if (num(rating) === null)
          return { ok: false, error: "bad-rating" };
        photos[id].rating =
          clamp(Math.round(rating), 0, 5);
        emit("photo", id);
        return { ok: true, rating: photos[id].rating };
      },
      // setTags: sets the tags.
      setTags: function (id, tags) {
        if (!photos[id])
          return { ok: false, error: "unknown-id" };
        photos[id].tags = cleanTags(tags);
        emit("photo", id);
        return { ok: true, tags: photos[id].tags.slice(0) };
      },
      // rename: renames.
      rename: function (id, title) {
        if (!photos[id])
          return { ok: false, error: "unknown-id" };
        var t = clean(title, MAX_TITLE);
        if (!t) return { ok: false, error: "bad-title" };
        photos[id].title = t; emit("photo", id);
        return { ok: true, title: t };
      },
      // Albums: membership only, photos survive deletion.
      createAlbum: function (id, title) {
        var aid = clean(id, MAX_ID);
        var t = clean(title, MAX_TITLE);
        if (!aid) return { ok: false, error: "bad-id" };
        if (!t) return { ok: false, error: "bad-title" };
        if (albums[aid])
          return { ok: false, error: "duplicate-id" };
        if (albumOrder.length >= MAX_ALBUMS)
          return { ok: false, error: "albums-full" };
        albums[aid] = { id: aid, title: t, photoIds: [],
          coverId: null };
        albumOrder.push(aid); emit("album", aid);
        return { ok: true, album: albumView(albums[aid]) };
      },
      // renameAlbum: renames the album.
      renameAlbum: function (id, title) {
        if (!albums[id])
          return { ok: false, error: "unknown-id" };
        var t = clean(title, MAX_TITLE);
        if (!t) return { ok: false, error: "bad-title" };
        albums[id].title = t; emit("album", id);
        return { ok: true, album: albumView(albums[id]) };
      },
      // deleteAlbum: deletes the album.
      deleteAlbum: function (id) {
        if (!albums[id])
          return { ok: false, error: "unknown-id" };
        delete albums[id];
        albumOrder.splice(albumOrder.indexOf(id), 1);
        emit("album", id);
        return { ok: true };
      },
      // albums: returns the albums.
      albums: function () {
        return albumOrder.map(function (id) {
          return albumView(albums[id]); });
      },
      // album: returns the album.
      album: function (id) {
        return albums[id] ? albumView(albums[id]) : null;
      },
      // albumPhotos: returns the album photos.
      albumPhotos: function (id) {
        if (!albums[id]) return null;
        return views(albumView(albums[id]).photoIds);
      },
      // addToAlbum: adds the to album.
      addToAlbum: function (albumId, photoIds) {
        var a = albums[albumId];
        if (!a) return { ok: false, error: "unknown-id" };
        if (!(photoIds instanceof Array))
          return { ok: false, error: "not-an-array" };
        var added = 0, skipped = [], i;
        for (i = 0; i < photoIds.length; i++) {
          var pid = photoIds[i];
          if (!photos[pid] || photos[pid].trashed ||
              a.photoIds.indexOf(pid) >= 0 ||
              a.photoIds.length >= MAX_PER_ALBUM) {
            skipped.push(pid); continue;
          }
          a.photoIds.push(pid); added++;
        }
        emit("album", albumId);
        return { ok: true, added: added, skipped: skipped,
          album: albumView(a) };
      },
      // removeFromAlbum: removes the from album.
      removeFromAlbum: function (albumId, photoIds) {
        var a = albums[albumId];
        if (!a) return { ok: false, error: "unknown-id" };
        var list = photoIds instanceof Array ? photoIds : [];
        var removed = 0, i;
        for (i = 0; i < list.length; i++) {
          var at = a.photoIds.indexOf(list[i]);
          if (at >= 0) { a.photoIds.splice(at, 1); removed++; }
        }
        if (a.coverId &&
            a.photoIds.indexOf(a.coverId) < 0)
          a.coverId = null;
        emit("album", albumId);
        return { ok: true, removed: removed,
          album: albumView(a) };
      },
      // moveInAlbum: moves the in album.
      moveInAlbum: function (albumId, photoId, toIndex) {
        var a = albums[albumId];
        if (!a) return { ok: false, error: "unknown-id" };
        var at = a.photoIds.indexOf(photoId);
        if (at < 0)
          return { ok: false, error: "not-in-album" };
        a.photoIds.splice(at, 1);
        var to = clamp(Math.round(num(toIndex) || 0), 0,
          a.photoIds.length);
        a.photoIds.splice(to, 0, photoId);
        emit("album", albumId);
        return { ok: true, album: albumView(a) };
      },
      // setCover: sets the cover.
      setCover: function (albumId, photoId) {
        var a = albums[albumId];
        if (!a) return { ok: false, error: "unknown-id" };
        if (a.photoIds.indexOf(photoId) < 0)
          return { ok: false, error: "not-in-album" };
        a.coverId = photoId; emit("album", albumId);
        return { ok: true, album: albumView(a) };
      },
      // albumsOf: returns the albums of.
      albumsOf: function (photoId) {
        return albumOrder.filter(function (id) {
          return albums[id].photoIds.indexOf(photoId) >= 0;
        });
      },
      // Selection + batch ops.
      select: function (id, on) {
        if (!photos[id] || photos[id].trashed)
          return { ok: false, error: "unknown-id" };
        if (on === false) delete selected[id];
        else selected[id] = 1;
        emit("selection", id);
        return { ok: true, selected: model.selectedIds() };
      },
      // toggleSelect: toggles the select.
      toggleSelect: function (id) {
        return model.select(id, !selected[id]);
      },
      // selectAll: selects the all.
      selectAll: function (ids) {
        var list = ids instanceof Array ? ids : liveIds();
        selected = {};
        for (var i = 0; i < list.length; i++)
          if (photos[list[i]] && !photos[list[i]].trashed)
            selected[list[i]] = 1;
        emit("selection", null);
        return { ok: true, selected: model.selectedIds() };
      },
      // clearSelection: clears the selection.
      clearSelection: function () {
        selected = {}; emit("selection", null);
        return { ok: true, selected: [] };
      },
      // selectedIds: returns the selected ids.
      selectedIds: function () {
        return order.filter(function (id) {
          return selected[id] && !photos[id].trashed; });
      },
      // batchFavourite: returns the batch favourite.
      batchFavourite: function (fav) {
        var ids = model.selectedIds(), i;
        for (i = 0; i < ids.length; i++)
          photos[ids[i]].favourite = !!fav;
        emit("photos", null);
        return { ok: true, count: ids.length };
      },
      // batchTag: tags the batch.
      batchTag: function (tag, add) {
        var t = clean(tag, MAX_TAG);
        if (!t) return { ok: false, error: "bad-tag" };
        t = t.toLowerCase();
        var ids = model.selectedIds(), i, at;
        for (i = 0; i < ids.length; i++) {
          var tags = photos[ids[i]].tags;
          at = tags.indexOf(t);
          if (add === false) {
            if (at >= 0) tags.splice(at, 1);
          } else if (at < 0 && tags.length < MAX_TAGS)
            tags.push(t);
        }
        emit("photos", null);
        return { ok: true, count: ids.length, tag: t };
      },
      // batchAddToAlbum: returns the batch add to album.
      batchAddToAlbum: function (albumId) {
        return model.addToAlbum(albumId,
          model.selectedIds());
      },
      // Trash: soft delete; host deletes files only on
      // the empty-trash intent.
      trash: function (ids) {
        var list = ids instanceof Array ? ids :
          model.selectedIds();
        var n = 0, i;
        for (i = 0; i < list.length; i++)
          if (photos[list[i]] && !photos[list[i]].trashed) {
            photos[list[i]].trashed = true;
            delete selected[list[i]]; n++;
          }
        if (viewer && photos[viewer.id] &&
            photos[viewer.id].trashed) viewer = null;
        emit("photos", null);
        return { ok: true, trashed: n };
      },
      // trashed: returns the trashed.
      trashed: function () {
        return views(order.filter(function (id) {
          return photos[id].trashed; }));
      },
      // restoreFromTrash: restores the from trash.
      restoreFromTrash: function (ids) {
        var list = ids instanceof Array ? ids : [];
        var n = 0, i;
        for (i = 0; i < list.length; i++)
          if (photos[list[i]] && photos[list[i]].trashed) {
            photos[list[i]].trashed = false; n++;
          }
        emit("photos", null);
        return { ok: true, restored: n };
      },
      // emptyTrash: returns the empty trash.
      emptyTrash: function () {
        var gone = order.filter(function (id) {
          return photos[id].trashed; });
        var uris = gone.map(function (id) {
          return photos[id].uri; });
        var i, j;
        for (i = 0; i < gone.length; i++) {
          delete photos[gone[i]];
          order.splice(order.indexOf(gone[i]), 1);
          for (j = 0; j < albumOrder.length; j++) {
            var a = albums[albumOrder[j]];
            var at = a.photoIds.indexOf(gone[i]);
            if (at >= 0) a.photoIds.splice(at, 1);
            if (a.coverId === gone[i]) a.coverId = null;
          }
        }
        emit("photos", null);
        return { ok: true, removed: gone.length,
          intent: { type: "gallery-trash", ids: gone,
            uris: uris } };
      },
      // Viewer over a caller-supplied list context.
      openViewer: function (id, listIds) {
        if (!photos[id] || photos[id].trashed)
          return { ok: false, error: "unknown-id" };
        // list: builds a descriptor list node.
        var list = (listIds instanceof Array ? listIds :
          sortIds(liveIds(), "newest")).filter(
          function (x) {
            return photos[x] && !photos[x].trashed; });
        if (list.indexOf(id) < 0) list = [id];
        viewer = { id: id, list: list, zoom: 1,
          rotation: photos[id].rotation };
        emit("viewer", id);
        return { ok: true, viewer: model.viewerState(),
          intent: { type: "gallery-open", id: id,
            uri: photos[id].uri } };
      },
      // viewerState: returns the viewer state.
      viewerState: function () {
        if (!viewer) return null;
        var at = viewer.list.indexOf(viewer.id);
        return { id: viewer.id,
          photo: photoView(photos[viewer.id]),
          index: at, total: viewer.list.length,
          hasPrev: at > 0,
          hasNext: at >= 0 && at < viewer.list.length - 1,
          zoom: viewer.zoom, rotation: viewer.rotation };
      },
      // viewerStep: steps the viewer.
      viewerStep: function (delta) {
        if (!viewer)
          return { ok: false, error: "no-viewer" };
        var at = viewer.list.indexOf(viewer.id);
        var to = clamp(at + (num(delta) || 0), 0,
          viewer.list.length - 1);
        viewer.id = viewer.list[to];
        viewer.zoom = 1;
        viewer.rotation = photos[viewer.id].rotation;
        emit("viewer", viewer.id);
        return { ok: true, viewer: model.viewerState(),
          moved: to !== at };
      },
      // viewerZoom: zooms the viewer.
      viewerZoom: function (zoom) {
        if (!viewer)
          return { ok: false, error: "no-viewer" };
        if (num(zoom) === null)
          return { ok: false, error: "bad-zoom" };
        viewer.zoom = clamp(zoom, 0.25, 8);
        return { ok: true, zoom: viewer.zoom };
      },
      // Rotate is an edit intent; model records the
      // resulting orientation, host rewrites pixels.
      rotate: function (id, quarterTurns) {
        if (!photos[id])
          return { ok: false, error: "unknown-id" };
        var q = Math.round(num(quarterTurns) || 1);
        photos[id].rotation =
          ((photos[id].rotation + q * 90) % 360 + 360) % 360;
        if (viewer && viewer.id === id)
          viewer.rotation = photos[id].rotation;
        emit("photo", id);
        return { ok: true, rotation: photos[id].rotation,
          intent: { type: "gallery-edit", id: id,
            uri: photos[id].uri, action: "rotate",
            rotation: photos[id].rotation } };
      },
      // closeViewer: closes the viewer.
      closeViewer: function () {
        viewer = null; emit("viewer", null);
        return { ok: true };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { photos: order.map(function (id) {
            var p = photos[id];
            return { id: p.id, uri: p.uri, title: p.title,
              takenMs: p.takenMs, width: p.width,
              height: p.height, sizeBytes: p.sizeBytes,
              favourite: p.favourite, rating: p.rating,
              tags: p.tags.slice(0), rotation: p.rotation,
              trashed: p.trashed }; }),
          albums: albumOrder.map(function (id) {
            var a = albums[id];
            return { id: a.id, title: a.title,
              photoIds: a.photoIds.slice(0),
              coverId: a.coverId }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i, j;
        photos = {}; order = []; albums = {};
        albumOrder = []; selected = {}; viewer = null;
        var list = snap.photos || [];
        for (i = 0; i < list.length; i++) {
          var v = validatePhoto(list[i]);
          if (v.error) {
            errors.push(v.error + ":photo:" + i); continue;
          }
          if (photos[v.photo.id]) {
            errors.push("duplicate-id:photo:" + i); continue;
          }
          if (order.length >= MAX_PHOTOS) {
            errors.push("gallery-full:photo:" + i); continue;
          }
          photos[v.photo.id] = v.photo;
          order.push(v.photo.id);
        }
        var al = snap.albums || [];
        for (i = 0; i < al.length; i++) {
          var raw = al[i] || {};
          var r = model.createAlbum(raw.id, raw.title);
          if (!r.ok) {
            errors.push(r.error + ":album:" + i); continue;
          }
          var members = raw.photoIds || [];
          for (j = 0; j < members.length; j++)
            if (photos[members[j]] &&
                albums[raw.id].photoIds
                  .indexOf(members[j]) < 0 &&
                albums[raw.id].photoIds.length <
                  MAX_PER_ALBUM)
              albums[raw.id].photoIds.push(members[j]);
            else if (!photos[members[j]])
              errors.push("unknown-photo:album:" + i);
          if (raw.coverId &&
              albums[raw.id].photoIds.indexOf(raw.coverId) >= 0)
            albums[raw.id].coverId = raw.coverId;
        }
        emit("restore", null);
        return { ok: errors.length === 0, errors: errors };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
    return model;
  }

  return { createGallery: createGallery,
    MAX_PHOTOS: MAX_PHOTOS, MAX_ALBUMS: MAX_ALBUMS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GalleryModel;
if (typeof globalThis !== "undefined")
  globalThis.GalleryModel = GalleryModel;
