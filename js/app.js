Here is the complete, self-contained js/app.js with full support for the Owned Library and Wishlist (Looking For) tabs, including the "Got It!" button that moves found items straight from your Wishlist into your Owned Library (and automatically merges seasons if you already own part of that TV series).

Complete js/app.js

javascript
var VIDEO_EXTS = {
  '.mp4':1, '.mkv':1, '.avi':1, '.mov':1, '.wmv':1, '.flv':1,
  '.webm':1, '.m4v':1, '.mpg':1, '.mpeg':1, '.ts':1, '.vob':1, '.iso':1
};

var EP_RE = new RegExp('[\\s._-]+(?:s(\\d{1,2})e\\d{1,3}(?:e\\d{1,3})*|(\\d{1,2})x\\d{1,3}).*$', 'i');
var RENAME_RE = new RegExp('(?:[\\s._-]+(?:e|ep|episode)\\s*\\d{1,3}(?:[\\s._-]|$)|[\\s._]+-\\s*\\d{2,3}(?:[\\s._-]|$))', 'i');
var STRIP_EP_RE = new RegExp('(?:[\\s._-]+(?:e|ep|episode)\\s*\\d{1,3}|[\\s._]+-\\s*\\d{2,3}).*$', 'i');

var rawFiles = [];
var importedItems = [];
var processedItems = [];
var deletedStack = [];
var currentTab = 'owned'; // 'owned' or 'wish'

var tabOwnedBtn = document.getElementById('tabOwnedBtn');
var tabWishBtn = document.getElementById('tabWishBtn');

var pickBtn = document.getElementById('pickBtn');
var loadBtn = document.getElementById('loadBtn');
var fileInput = document.getElementById('fileInput');
var exportTxtBtn = document.getElementById('exportTxtBtn');
var exportCsvBtn = document.getElementById('exportCsvBtn');
var undoBtn = document.getElementById('undoBtn');
var clearBtn = document.getElementById('clearBtn');

var openSettingsBtn = document.getElementById('openSettingsBtn');
var closeSettingsBtn = document.getElementById('closeSettingsBtn');
var doneSettingsBtn = document.getElementById('doneSettingsBtn');
var settingsModal = document.getElementById('settingsModal');

var showDeleteCb = document.getElementById('showDeleteBtns');
var simpleViewCb = document.getElementById('simpleView');
var groupSeriesCb = document.getElementById('groupSeries');
var stripExtCb = document.getElementById('stripExt');
var onlyRenameCb = document.getElementById('onlyNeedsRename');
var onlyDupCb = document.getElementById('onlyDuplicates');

var statusEl = document.getElementById('status');
var searchInput = document.getElementById('searchInput');
var alphaBarEl = document.getElementById('alphaBar');
var movieListEl = document.getElementById('movieList');

statusEl.textContent = 'Ready. Tap "+ Add Folder" or "+ Load List" to begin.';

// Tab switching
tabOwnedBtn.onclick = function() {
  currentTab = 'owned';
  tabOwnedBtn.classList.add('active');
  tabWishBtn.classList.remove('active');
  renderList();
};

tabWishBtn.onclick = function() {
  currentTab = 'wish';
  tabWishBtn.classList.add('active');
  tabOwnedBtn.classList.remove('active');
  renderList();
};

// Settings modal
openSettingsBtn.onclick = function() { settingsModal.classList.add('open'); };
function closeSettings() { settingsModal.classList.remove('open'); }
closeSettingsBtn.onclick = closeSettings;
doneSettingsBtn.onclick = closeSettings;
settingsModal.onclick = function(e) { if (e.target === settingsModal) closeSettings(); };

function getNormalizedKey(title) {
  var t = title.toLowerCase().trim();
  t = t.replace(/,\s*(the|a|an)(?=(\s*\(\d{4}\)|\s*\[\d{4}\]|\s*$))/i, '');
  t = t.replace(/^(the|a|an)\s+/i, '');
  t = t.replace(/[._:,'"-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t;
}

function getJumpLetter(title) {
  var clean = title.trim().replace(/^(the|a|an)\s+/i, '');
  var ch = clean.charAt(0).toUpperCase();
  return (ch >= 'A' && ch <= 'Z') ? ch : '#';
}

function parseCsvLine(line) {
  var res = [], cur = '', inQ = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line.charAt(i);
    if (inQ) {
      if (ch === '"' && line.charAt(i + 1) === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') { inQ = true; }
      else if (ch === ',') { res.push(cur.trim()); cur = ''; }
      else { cur += ch; }
    }
  }
  res.push(cur.trim());
  return res;
}

function parseTxtLine(ln) {
  var isWish = false;
  if (ln.slice(-10).toLowerCase() === '[wishlist]') {
    isWish = true;
    ln = ln.slice(0, -10).trim();
  }

  var idx = ln.lastIndexOf('[TV Series');
  if (idx !== -1 && ln.slice(-1) === ']') {
    var baseTitle = ln.slice(0, idx).trim();
    var inside = ln.slice(idx + 10, -1).trim();
    var parts = inside.split(/\||•/).map(function(p) { return p.trim(); }).filter(Boolean);
    var seasons = '';
    var epCount = 1;
    for (var i = 0; i < parts.length; i++) {
      var epMatch = parts[i].match(/(\d+)\s*eps/i);
      if (epMatch) epCount = parseInt(epMatch[1], 10);
      else seasons = parts[i].replace(/^-+\s*/, '').trim();
    }
    return {
      title: baseTitle,
      isSeries: true,
      isWishlist: isWish,
      needsRename: false,
      seasonsText: seasons,
      count: epCount,
      folder: ''
    };
  }

  var rm = ln.match(/^(.*?)\s*\[Needs Rename\]$/i);
  if (rm) {
    return {
      title: rm[1].trim(),
      isSeries: false,
      isWishlist: isWish,
      needsRename: true,
      seasonsText: '',
      count: 1,
      folder: ''
    };
  }

  return {
    title: ln,
    isSeries: false,
    isWishlist: isWish,
    needsRename: !isWish && RENAME_RE.test(ln),
    seasonsText: '',
    count: 1,
    folder: ''
  };
}

function formatSeasons(setObj) {
  var nums = Array.from(setObj).sort(function(a, b) { return a - b; });
  if (!nums.length) return '';
  var out = [], start = nums[0], end = nums[0];
  for (var i = 1; i < nums.length; i++) {
    if (nums[i] === end + 1) { end = nums[i]; }
    else {
      out.push(start === end ? 'S' + start : 'S' + start + '-S' + end);
      start = end = nums[i];
    }
  }
  out.push(start === end ? 'S' + start : 'S' + start + '-S' + end);
  return out.join(', ');
}

function extractBaseSeriesTitle(title) {
  var m = title.match(STRIP_EP_RE);
  if (m && m.index > 0) return title.slice(0, m.index).replace(/[._-]+$/, '').trim();
  return title.trim();
}

async function scanDirectory(dirHandle, path, seen) {
  for await (var entry of dirHandle.values()) {
    if (entry.kind === 'file') {
      var name = entry.name;
      var dot = name.lastIndexOf('.');
      if (dot !== -1 && VIDEO_EXTS[name.slice(dot).toLowerCase()]) {
        var key = (path + '/' + name).toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          rawFiles.push({ rawName: name, cleanName: name.slice(0, dot), folder: path });
          if (rawFiles.length % 50 === 0) {
            statusEl.textContent = 'Scanning... ' + rawFiles.length + ' files found...';
          }
        }
      }
    } else if (entry.kind === 'directory') {
      if (entry.name.charAt(0) !== '.' && entry.name.charAt(0) !== '$') {
        await scanDirectory(entry, path + '/' + entry.name, seen);
      }
    }
  }
}

function flagDuplicates(items) {
  var counts = new Map();
  for (var i = 0; i < items.length; i++) {
    if (items[i].isWishlist) {
      items[i].isDuplicate = false;
      continue;
    }
    var k = getNormalizedKey(items[i].title) + '|' + (items[i].isSeries ? 'tv' : 'mv');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (var j = 0; j < items.length; j++) {
    if (!items[j].isWishlist) {
      var k2 = getNormalizedKey(items[j].title) + '|' + (items[j].isSeries ? 'tv' : 'mv');
      items[j].isDuplicate = counts.get(k2) > 1;
    }
  }
}

function buildList() {
  var group = groupSeriesCb.checked;
  var strip = stripExtCb.checked;
  var scanned = [];
  var seasonTrimRe = new RegExp('/(season|series|s)\\s*\\d+$', 'i');

  if (!group) {
    scanned = rawFiles.map(function(f) {
      return {
        title: strip ? f.cleanName : f.rawName,
        folder: f.folder,
        isSeries: false,
        isWishlist: false,
        needsRename: !EP_RE.test(f.cleanName) && RENAME_RE.test(f.cleanName),
        seasonsText: '',
        count: 1
      };
    });
  } else {
    var sMap = new Map();
    var movies = [];
    for (var i = 0; i < rawFiles.length; i++) {
      var f = rawFiles[i];
      var m = f.cleanName.match(EP_RE);
      if (m) {
        var show = f.cleanName.slice(0, m.index).replace(/[._-]+$/, '').trim();
        var sNum = parseInt(m[1] || m[2], 10);
        var key = show.toLowerCase();
        var cleanDir = f.folder.replace(seasonTrimRe, '');
        if (!sMap.has(key)) {
          var sSet = new Set();
          if (!isNaN(sNum)) sSet.add(sNum);
          sMap.set(key, { title: show, folder: cleanDir, seasons: sSet, count: 1 });
        } else {
          var ex = sMap.get(key);
          ex.count++;
          if (!isNaN(sNum)) ex.seasons.add(sNum);
          if (ex.folder.indexOf(cleanDir) === -1) ex.folder += ' + ' + cleanDir;
        }
      } else {
        movies.push({
          title: strip ? f.cleanName : f.rawName,
          folder: f.folder,
          isSeries: false,
          isWishlist: false,
          needsRename: RENAME_RE.test(f.cleanName),
          seasonsText: '',
          count: 1
        });
      }
    }
    var seriesArr = Array.from(sMap.values()).map(function(s) {
      return {
        title: s.title,
        folder: s.folder,
        isSeries: true,
        isWishlist: false,
        needsRename: false,
        seasonsText: formatSeasons(s.seasons),
        count: s.count
      };
    });
    scanned = movies.concat(seriesArr);
  }

  var combined = importedItems.concat(scanned);
  var uMap = new Map();
  for (var j = 0; j < combined.length; j++) {
    var it = combined[j];
    var uKey = it.title.toLowerCase() + '|' + (it.isSeries ? 'tv' : 'mv') + '|' + (it.isWishlist ? 'w' : 'o') + '|' + (it.folder || '').toLowerCase();
    if (!uMap.has(uKey)) {
      uMap.set(uKey, Object.assign({}, it));
    } else {
      var prev = uMap.get(uKey);
      if (it.isSeries) {
        prev.count = Math.max(prev.count, it.count);
        if (!prev.seasonsText && it.seasonsText) prev.seasonsText = it.seasonsText;
      }
      if (it.needsRename) prev.needsRename = true;
    }
  }

  processedItems = Array.from(uMap.values()).sort(function(a, b) {
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
  });

  flagDuplicates(processedItems);
}

function saveCache() {
Use code with caution.
try { localStorage.setItem('savedMediaLibrary', JSON.stringify(processedItems)); } catch (e) {}
}
function deleteItem(targetItem) {
deletedStack.push(targetItem);
rawFiles = rawFiles.filter(function(f) {
var sameName = f.cleanName.toLowerCase() === targetItem.title.toLowerCase() ||
f.rawName.toLowerCase() === targetItem.title.toLowerCase();
if (!sameName) return true;
if (targetItem.folder && f.folder !== targetItem.folder) return true;
return false;
});
var removed = false;
processedItems = processedItems.filter(function(it) {
if (!removed && it === targetItem) {
removed = true;
return false;
}
return true;
});
flagDuplicates(processedItems);
importedItems = processedItems.slice();
saveCache();
renderList();
statusEl.textContent = 'Removed "' + targetItem.title + '".';
}
undoBtn.onclick = function() {
if (!deletedStack.length) return;
var restored = deletedStack.pop();
importedItems.push(restored);
refreshAll();
statusEl.textContent = 'Restored "' + restored.title + '".';
};
// Move a Wishlist item into Owned Library (merging seasons if series already owned)
function moveWishlistToOwned(wishItem) {
wishItem.isWishlist = false;
wishItem.folder = 'Purchased / Found';
if (wishItem.isSeries) {
var normKey = getNormalizedKey(wishItem.title);
var existingShow = null;
for (var i = 0; i < processedItems.length; i++) {
if (processedItems[i] !== wishItem && !processedItems[i].isWishlist && processedItems[i].isSeries && getNormalizedKey(processedItems[i].title) === normKey) {
existingShow = processedItems[i];
break;
}
}
if (existingShow) {
var combinedSet = parseSeasonNumbers(existingShow.seasonsText);
var addedSet = parseSeasonNumbers(wishItem.seasonsText);
addedSet.forEach(function(num) { combinedSet.add(num); });
if (combinedSet.size > 0) {
existingShow.seasonsText = formatSeasons(combinedSet);
} else if (wishItem.seasonsText) {
existingShow.seasonsText = existingShow.seasonsText
? (existingShow.seasonsText + ', ' + wishItem.seasonsText)
: wishItem.seasonsText;
}
if (existingShow.folder && existingShow.folder.indexOf('Purchased') === -1) {
existingShow.folder += ' + Purchased';
}
// Remove the separate wishlist item now that it merged into existingShow
processedItems = processedItems.filter(function(it) { return it !== wishItem; });
importedItems = processedItems.slice();
refreshAll();
statusEl.textContent = 'Moved "' + existingShow.title + '" to Owned Library (' + (existingShow.seasonsText || 'updated') + ')!';
return;
}
}
importedItems = processedItems.slice();
refreshAll();
statusEl.textContent = 'Moved "' + wishItem.title + '" to Owned Library!';
}
function markSeriesFixed(clickedItem) {
var baseTitle = extractBaseSeriesTitle(clickedItem.title);
var baseKey = baseTitle.toLowerCase();
var seasonTrimRe = new RegExp('/(season|series|s)\s*\d+$', 'i');
rawFiles = rawFiles.filter(function(f) {
return extractBaseSeriesTitle(f.cleanName).toLowerCase() !== baseKey;
});
var matchedCount = 0;
var mergedFolder = clickedItem.folder || '';
var remaining = [];
for (var i = 0; i < processedItems.length; i++) {
var it = processedItems[i];
var itBase = extractBaseSeriesTitle(it.title).toLowerCase();
if (!it.isWishlist && itBase === baseKey) {
matchedCount += (it.count || 1);
if (it.folder) {
var cleanF = it.folder.replace(seasonTrimRe, '');
if (!mergedFolder) mergedFolder = cleanF;
else if (mergedFolder.indexOf(cleanF) === -1) mergedFolder += ' + ' + cleanF;
}
} else {
remaining.push(it);
}
}
remaining.push({
title: baseTitle,
folder: mergedFolder,
isSeries: true,
isWishlist: false,
needsRename: false,
seasonsText: '',
count: matchedCount
});
remaining.sort(function(a, b) {
return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
});
flagDuplicates(remaining);
processedItems = remaining;
importedItems = remaining.slice();
saveCache();
renderList();
statusEl.textContent = 'Condensed ' + matchedCount + ' episodes into "' + baseTitle + '".';
}
