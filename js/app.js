var VIDEO_EXTS = {
  ".mp4": 1,
  ".mkv": 1,
  ".avi": 1,
  ".mov": 1,
  ".wmv": 1,
  ".flv": 1,
  ".webm": 1,
  ".m4v": 1,
  ".mpg": 1,
  ".mpeg": 1,
  ".ts": 1,
  ".vob": 1,
  ".iso": 1,
};

var EP_RE = /[\s._-]+(?:s(\d{1,2})e\d{1,3}(?:e\d{1,3})*|(\d{1,2})x\d{1,3}).*$/i;
var RENAME_RE =
  /(?:[\s._-]+(?:e|ep|episode)\s*\d{1,3}(?:[\s._-]|$)|[\s._]+-\s*\d{2,3}(?:[\s._-]|$))/i;
var STRIP_EP_RE =
  /(?:[\s._-]+(?:e|ep|episode)\s*\d{1,3}|[\s._]+-\s*\d{2,3}).*$/i;

var rawFiles = [];
var importedItems = [];
var processedItems = [];
var deletedStack = [];

var pickBtn = document.getElementById("pickBtn");
var loadBtn = document.getElementById("loadBtn");
var fileInput = document.getElementById("fileInput");
var exportTxtBtn = document.getElementById("exportTxtBtn");
var exportCsvBtn = document.getElementById("exportCsvBtn");
var undoBtn = document.getElementById("undoBtn");
var clearBtn = document.getElementById("clearBtn");

var openSettingsBtn = document.getElementById("openSettingsBtn");
var closeSettingsBtn = document.getElementById("closeSettingsBtn");
var doneSettingsBtn = document.getElementById("doneSettingsBtn");
var settingsModal = document.getElementById("settingsModal");

var showDeleteCb = document.getElementById("showDeleteBtns");
var simpleViewCb = document.getElementById("simpleView");
var groupSeriesCb = document.getElementById("groupSeries");
var stripExtCb = document.getElementById("stripExt");
var onlyRenameCb = document.getElementById("onlyNeedsRename");
var onlyDupCb = document.getElementById("onlyDuplicates");

var statusEl = document.getElementById("status");
var searchInput = document.getElementById("searchInput");
var alphaBarEl = document.getElementById("alphaBar");
var movieListEl = document.getElementById("movieList");

statusEl.textContent = 'Ready. Tap "+ Add Folder" or "+ Load List" to begin.';

openSettingsBtn.onclick = function () {
  settingsModal.classList.add("open");
};
function closeSettings() {
  settingsModal.classList.remove("open");
}
closeSettingsBtn.onclick = closeSettings;
doneSettingsBtn.onclick = closeSettings;
settingsModal.onclick = function (e) {
  if (e.target === settingsModal) closeSettings();
};

/* Manual Add Modal Start */
var manualAddBtn = document.getElementById('manualAddBtn');
var addModal = document.getElementById('addModal');
var addModalTitle = document.getElementById('addModalTitle');
var singleFilePickerRow = document.getElementById('singleFilePickerRow');
var closeAddBtn = document.getElementById('closeAddBtn');
var cancelAddBtn = document.getElementById('cancelAddBtn');
var saveManualBtn = document.getElementById('saveManualBtn');
var pickSingleFileBtn = document.getElementById('pickSingleFileBtn');
var singleVideoInput = document.getElementById('singleVideoInput');
var manualTitleInput = document.getElementById('manualTitleInput');
var manualIsSeries = document.getElementById('manualIsSeries');
var manualSeriesFields = document.getElementById('manualSeriesFields');
var manualSeasonsInput = document.getElementById('manualSeasonsInput');
var manualEpCountInput = document.getElementById('manualEpCountInput');

var pickedSingleFileMode = false;
var editingItem = null;

manualAddBtn.onclick = function() {
  editingItem = null;
  pickedSingleFileMode = false;
  addModalTitle.textContent = 'Add Title';
  saveManualBtn.textContent = 'Add to List';
  singleFilePickerRow.style.display = 'block';
  manualTitleInput.value = '';
  manualIsSeries.checked = false;
  manualSeriesFields.style.display = 'none';
  manualSeasonsInput.value = '';
  manualEpCountInput.value = '1';
  addModal.classList.add('open');
  setTimeout(function() { manualTitleInput.focus(); }, 50);
};

function openEditModal(item) {
  editingItem = item;
  pickedSingleFileMode = false;
  addModalTitle.textContent = 'Edit Title';
  saveManualBtn.textContent = 'Save Changes';
  singleFilePickerRow.style.display = 'none';
  manualTitleInput.value = item.title;
  manualIsSeries.checked = !!item.isSeries;
  manualSeriesFields.style.display = item.isSeries ? 'flex' : 'none';
  manualSeasonsInput.value = item.seasonsText || '';
  manualEpCountInput.value = item.count || 1;
  addModal.classList.add('open');
  setTimeout(function() { manualTitleInput.focus(); }, 50);
}

function closeAddModal() {
  addModal.classList.remove('open');
  editingItem = null;
}

closeAddBtn.onclick = closeAddModal;
cancelAddBtn.onclick = closeAddModal;
addModal.onclick = function(e) {
  if (e.target === addModal) closeAddModal();
};

manualIsSeries.onchange = function() {
  manualSeriesFields.style.display = manualIsSeries.checked ? 'flex' : 'none';
};

pickSingleFileBtn.onclick = function() {
  singleVideoInput.value = '';
  singleVideoInput.click();
};

singleVideoInput.onchange = function(e) {
  var file = e.target.files[0];
  if (!file) return;

  var name = file.name;
  var dot = name.lastIndexOf('.');
  var cleanName = (dot !== -1 && stripExtCb.checked) ? name.slice(0, dot) : name;
  var baseForMatch = (dot !== -1) ? name.slice(0, dot) : name;

  pickedSingleFileMode = true;

  var epMatch = groupSeriesCb.checked ? baseForMatch.match(EP_RE) : null;
  if (epMatch) {
    var showTitle = baseForMatch.slice(0, epMatch.index).replace(/[._-]+$/, '').trim();
    var sNum = parseInt(epMatch[1] || epMatch[2], 10);
    manualTitleInput.value = showTitle;
    manualIsSeries.checked = true;
    manualSeriesFields.style.display = 'flex';
    manualSeasonsInput.value = !isNaN(sNum) ? ('S' + sNum) : '';
    manualEpCountInput.value = '1';
  } else {
    manualTitleInput.value = cleanName;
    manualIsSeries.checked = false;
    manualSeriesFields.style.display = 'none';
    manualSeasonsInput.value = '';
    manualEpCountInput.value = '1';
  }
};

function parseSeasonNumbers(str) {
  var set = new Set();
  if (!str) return set;
  var parts = str.split(',');
  for (var i = 0; i < parts.length; i++) {
    var range = parts[i].replace(/s/gi, '').trim().split(/[-–]/);
    if (range.length === 2) {
      var start = parseInt(range[0], 10);
      var end = parseInt(range[1], 10);
      if (!isNaN(start) && !isNaN(end)) {
        for (var n = start; n <= end; n++) set.add(n);
      }
    } else if (range.length === 1) {
      var single = parseInt(range[0], 10);
      if (!isNaN(single)) set.add(single);
    }
  }
  return set;
}

saveManualBtn.onclick = function() {
  var title = manualTitleInput.value.trim();
  if (!title) {
    manualTitleInput.focus();
    return;
  }

  var isTv = manualIsSeries.checked;
  var newSeasons = isTv ? manualSeasonsInput.value.trim() : '';
  var epCount = isTv ? (parseInt(manualEpCountInput.value, 10) || 1) : 1;

  // MODE 1: Editing an existing entry
  if (editingItem) {
    var oldTitleLower = editingItem.title.toLowerCase();

    // Remove matching scanned rawFiles so refreshAll() keeps our edited entry
    rawFiles = rawFiles.filter(function(f) {
      if (f.cleanName.toLowerCase() === oldTitleLower || f.rawName.toLowerCase() === oldTitleLower) return false;
      var m = f.cleanName.match(EP_RE);
      if (m) {
        var sTitle = f.cleanName.slice(0, m.index).replace(/[._-]+$/, '').trim().toLowerCase();
        if (sTitle === oldTitleLower) return false;
      }
      return true;
    });

    editingItem.title = title;
    editingItem.isSeries = isTv;
    editingItem.needsRename = !isTv && RENAME_RE.test(title);
    editingItem.seasonsText = newSeasons;
    editingItem.count = epCount;

    importedItems = processedItems.slice();
    refreshAll();
    closeAddModal();
    statusEl.textContent = 'Updated "' + title + '".';
    return;
  }

  // MODE 2: Adding a new entry (with auto-merge for existing TV series)
  var sourceTag = pickedSingleFileMode ? 'Single File' : 'Manual Entry';

  if (isTv) {
    var normKey = getNormalizedKey(title);
    var existingShow = null;

    for (var i = 0; i < processedItems.length; i++) {
      if (processedItems[i].isSeries && getNormalizedKey(processedItems[i].title) === normKey) {
        existingShow = processedItems[i];
        break;
      }
    }

    if (existingShow) {
      var combinedSet = parseSeasonNumbers(existingShow.seasonsText);
      var addedSet = parseSeasonNumbers(newSeasons);
      addedSet.forEach(function(num) { combinedSet.add(num); });

      if (combinedSet.size > 0) {
        existingShow.seasonsText = formatSeasons(combinedSet);
      } else if (newSeasons) {
        existingShow.seasonsText = existingShow.seasonsText
          ? (existingShow.seasonsText + ', ' + newSeasons)
          : newSeasons;
      }

      if (pickedSingleFileMode) {
        existingShow.count = (existingShow.count || 1) + 1;
      }

      if (existingShow.folder && existingShow.folder.indexOf(sourceTag) === -1) {
        existingShow.folder += ' + ' + sourceTag;
      } else if (!existingShow.folder) {
        existingShow.folder = sourceTag;
      }

      rawFiles = rawFiles.filter(function(f) {
        var m = f.cleanName.match(EP_RE);
        if (!m) return true;
        var showName = f.cleanName.slice(0, m.index).replace(/[._-]+$/, '').trim();
        return getNormalizedKey(showName) !== normKey;
      });
      importedItems = processedItems.slice();

      refreshAll();
      closeAddModal();
      statusEl.textContent = 'Merged into existing "' + existingShow.title + '" (' + (existingShow.seasonsText || 'updated') + ').';
      return;
    }
  }

  importedItems.push({
    title: title,
    folder: sourceTag,
    isSeries: isTv,
    needsRename: !isTv && RENAME_RE.test(title),
    seasonsText: newSeasons,
    count: epCount
  });

  refreshAll();
  closeAddModal();
  statusEl.textContent = 'Added "' + title + '" to your library.';
};

manualTitleInput.onkeydown = function(e) {
  if (e.key === 'Enter') saveManualBtn.onclick();
};

/* Manual Add Modal End */


// Normalizes titles so "The Way (2021)" and "Way, The (2021)" produce the exact same key
function getNormalizedKey(title) {
  var t = title.toLowerCase().trim();
  // Convert "way, the (2021)" -> "way (2021)"
  t = t.replace(/,\s*(the|a|an)(?=(\s*\(\d{4}\)|\s*\[\d{4}\]|\s*$))/i, "");
  // Strip leading "the ", "a ", "an "
  t = t.replace(/^(the|a|an)\s+/i, "");
  // Normalize dots/underscores/extra spaces/punctuation
  t = t
    .replace(/[._:,'"-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

// Determines the jump letter (ignoring leading "The ", "A ", "An ")
function getJumpLetter(title) {
  var clean = title.trim().replace(/^(the|a|an)\s+/i, "");
  var ch = clean.charAt(0).toUpperCase();
  return ch >= "A" && ch <= "Z" ? ch : "#";
}

function parseCsvLine(line) {
  var res = [],
    cur = "",
    inQ = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line.charAt(i);
    if (inQ) {
      if (ch === '"' && line.charAt(i + 1) === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQ = true;
      } else if (ch === ",") {
        res.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  res.push(cur.trim());
  return res;
}

function parseTxtLine(ln) {
  var idx = ln.lastIndexOf("[TV Series");
  if (idx !== -1 && ln.slice(-1) === "]") {
    var baseTitle = ln.slice(0, idx).trim();
    var inside = ln.slice(idx + 10, -1).trim();
    var parts = inside
      .split(/\||•/)
      .map(function (p) {
        return p.trim();
      })
      .filter(Boolean);
    var seasons = "";
    var epCount = 1;
    for (var i = 0; i < parts.length; i++) {
      var epMatch = parts[i].match(/(\d+)\s*eps/i);
      if (epMatch) {
        epCount = parseInt(epMatch[1], 10);
      } else {
        seasons = parts[i].replace(/^-+\s*/, "").trim();
      }
    }
    return {
      title: baseTitle,
      isSeries: true,
      needsRename: false,
      seasonsText: seasons,
      count: epCount,
      folder: "",
    };
  }

  var rm = ln.match(/^(.*?)\s*\[Needs Rename\]$/i);
  if (rm) {
    return {
      title: rm[1].trim(),
      isSeries: false,
      needsRename: true,
      seasonsText: "",
      count: 1,
      folder: "",
    };
  }

  return {
    title: ln,
    isSeries: false,
    needsRename: RENAME_RE.test(ln),
    seasonsText: "",
    count: 1,
    folder: "",
  };
}

function formatSeasons(setObj) {
  var nums = Array.from(setObj).sort(function (a, b) {
    return a - b;
  });
  if (!nums.length) return "";
  var out = [],
    start = nums[0],
    end = nums[0];
  for (var i = 1; i < nums.length; i++) {
    if (nums[i] === end + 1) {
      end = nums[i];
    } else {
      out.push(start === end ? "S" + start : "S" + start + "-S" + end);
      start = end = nums[i];
    }
  }
  out.push(start === end ? "S" + start : "S" + start + "-S" + end);
  return out.join(", ");
}

function extractBaseSeriesTitle(title) {
  var m = title.match(STRIP_EP_RE);
  if (m && m.index > 0) {
    return title
      .slice(0, m.index)
      .replace(/[._-]+$/, "")
      .trim();
  }
  return title.trim();
}

async function scanDirectory(dirHandle, path, seen) {
  for await (var entry of dirHandle.values()) {
    if (entry.kind === "file") {
      var name = entry.name;
      var dot = name.lastIndexOf(".");
      if (dot !== -1 && VIDEO_EXTS[name.slice(dot).toLowerCase()]) {
        var key = (path + "/" + name).toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          rawFiles.push({
            rawName: name,
            cleanName: name.slice(0, dot),
            folder: path,
          });
          if (rawFiles.length % 50 === 0) {
            statusEl.textContent =
              "Scanning... " + rawFiles.length + " files found...";
          }
        }
      }
    } else if (entry.kind === "directory") {
      if (entry.name.charAt(0) !== "." && entry.name.charAt(0) !== "$") {
        await scanDirectory(entry, path + "/" + entry.name, seen);
      }
    }
  }
}

function flagDuplicates(items) {
  var counts = new Map();
  for (var i = 0; i < items.length; i++) {
    var k =
      getNormalizedKey(items[i].title) +
      "|" +
      (items[i].isSeries ? "tv" : "mv");
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (var j = 0; j < items.length; j++) {
    var k2 =
      getNormalizedKey(items[j].title) +
      "|" +
      (items[j].isSeries ? "tv" : "mv");
    items[j].isDuplicate = counts.get(k2) > 1;
  }
}

function buildList() {
  var group = groupSeriesCb.checked;
  var strip = stripExtCb.checked;
  var scanned = [];

  if (!group) {
    scanned = rawFiles.map(function (f) {
      return {
        title: strip ? f.cleanName : f.rawName,
        folder: f.folder,
        isSeries: false,
        needsRename: !EP_RE.test(f.cleanName) && RENAME_RE.test(f.cleanName),
        seasonsText: "",
        count: 1,
      };
    });
  } else {
    var sMap = new Map();
    var movies = [];
    for (var i = 0; i < rawFiles.length; i++) {
      var f = rawFiles[i];
      var m = f.cleanName.match(EP_RE);
      if (m) {
        var show = f.cleanName
          .slice(0, m.index)
          .replace(/[._-]+$/, "")
          .trim();
        var sNum = parseInt(m[1] || m[2], 10);
        var key = show.toLowerCase();
        var cleanDir = f.folder.replace(/\/(season|series|s)\s*\d+$/i, "");
        if (!sMap.has(key)) {
          var sSet = new Set();
          if (!isNaN(sNum)) sSet.add(sNum);
          sMap.set(key, {
            title: show,
            folder: cleanDir,
            seasons: sSet,
            count: 1,
          });
        } else {
          var ex = sMap.get(key);
          ex.count++;
          if (!isNaN(sNum)) ex.seasons.add(sNum);
          if (ex.folder.indexOf(cleanDir) === -1) ex.folder += " + " + cleanDir;
        }
      } else {
        movies.push({
          title: strip ? f.cleanName : f.rawName,
          folder: f.folder,
          isSeries: false,
          needsRename: RENAME_RE.test(f.cleanName),
          seasonsText: "",
          count: 1,
        });
      }
    }
    var seriesArr = Array.from(sMap.values()).map(function (s) {
      return {
        title: s.title,
        folder: s.folder,
        isSeries: true,
        needsRename: false,
        seasonsText: formatSeasons(s.seasons),
        count: s.count,
      };
    });
    scanned = movies.concat(seriesArr);
  }

  var combined = importedItems.concat(scanned);

  // Only collapse exact string matches so variations like "The Way" vs "Way, The" stay visible to be flagged as duplicates
  var uMap = new Map();
  for (var j = 0; j < combined.length; j++) {
    var it = combined[j];
    var uKey =
      it.title.toLowerCase() +
      "|" +
      (it.isSeries ? "tv" : "mv") +
      "|" +
      (it.folder || "").toLowerCase();
    if (!uMap.has(uKey)) {
      uMap.set(uKey, Object.assign({}, it));
    } else {
      var prev = uMap.get(uKey);
      if (it.isSeries) {
        prev.count = Math.max(prev.count, it.count);
        if (!prev.seasonsText && it.seasonsText)
          prev.seasonsText = it.seasonsText;
      }
      if (it.needsRename) prev.needsRename = true;
    }
  }

  processedItems = Array.from(uMap.values()).sort(function (a, b) {
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });

  flagDuplicates(processedItems);
}

function saveCache() {
  try {
    localStorage.setItem("savedMediaLibrary", JSON.stringify(processedItems));
  } catch (e) {}
}

function deleteItem(targetItem) {
  deletedStack.push(targetItem);

  rawFiles = rawFiles.filter(function (f) {
    var sameName =
      f.cleanName.toLowerCase() === targetItem.title.toLowerCase() ||
      f.rawName.toLowerCase() === targetItem.title.toLowerCase();
    if (!sameName) return true;
    if (targetItem.folder && f.folder !== targetItem.folder) return true;
    return false;
  });

  var removed = false;
  processedItems = processedItems.filter(function (it) {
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
undoBtn.onclick = function () {
  if (!deletedStack.length) return;
  var restored = deletedStack.pop();
  importedItems.push(restored);
  refreshAll();
  statusEl.textContent = 'Restored "' + restored.title + '".';
};
function markSeriesFixed(clickedItem) {
  var baseTitle = extractBaseSeriesTitle(clickedItem.title);
  var baseKey = baseTitle.toLowerCase();
  rawFiles = rawFiles.filter(function (f) {
    return extractBaseSeriesTitle(f.cleanName).toLowerCase() !== baseKey;
  });
  var matchedCount = 0;
  var mergedFolder = clickedItem.folder || "";
  var remaining = [];
  for (var i = 0; i < processedItems.length; i++) {
    var it = processedItems[i];
    var itBase = extractBaseSeriesTitle(it.title).toLowerCase();
    if (itBase === baseKey) {
      matchedCount += it.count || 1;
      if (it.folder) {
        var cleanF = it.folder.replace(
          new RegExp("/(season|series|s)\\s*\\d+$", "i"),
          "",
        );

        if (!mergedFolder) mergedFolder = cleanF;
        else if (mergedFolder.indexOf(cleanF) === -1)
          mergedFolder += " + " + cleanF;
      }
    } else {
      remaining.push(it);
    }
  }
  remaining.push({
    title: baseTitle,
    folder: mergedFolder,
    isSeries: true,
    needsRename: false,
    seasonsText: "",
    count: matchedCount,
  });
  remaining.sort(function (a, b) {
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });
  flagDuplicates(remaining);
  processedItems = remaining;
  importedItems = remaining.slice();
  saveCache();
  renderList();
  statusEl.textContent =
    "Condensed " + matchedCount + ' episodes into "' + baseTitle + '".';
}
function buildAlphaBar(firstNodesMap) {
  var letters = [
    "#",
    "A",
    "B",
    "C",
    "D",
    "E",
    "F",
    "G",
    "H",
    "I",
    "J",
    "K",
    "L",
    "M",
    "N",
    "O",
    "P",
    "Q",
    "R",
    "S",
    "T",
    "U",
    "V",
    "W",
    "X",
    "Y",
    "Z",
  ];
  alphaBarEl.innerHTML = "";
  if (processedItems.length === 0) return;
  var frag = document.createDocumentFragment();
  for (var i = 0; i < letters.length; i++) {
    (function (ch) {
      var btn = document.createElement("button");
      btn.type = "button";
      var targetNode = firstNodesMap.get(ch);
      btn.className = targetNode ? "alpha-btn" : "alpha-btn empty";
      btn.textContent = ch;
      if (targetNode) {
        btn.onclick = function () {
          movieListEl.scrollTop = targetNode.offsetTop - movieListEl.offsetTop;
        };
      }
      frag.appendChild(btn);
    })(letters[i]);
  }
  alphaBarEl.appendChild(frag);
}
function renderList() {
  var q = searchInput.value.toLowerCase();
  var simple = simpleViewCb.checked;
  var onlyRen = onlyRenameCb.checked;
  var onlyDup = onlyDupCb.checked;
  movieListEl.innerHTML = "";
  movieListEl.className = simple ? "simple-mode" : "";
  var filtered = processedItems.filter(function (it) {
    if (onlyRen && !it.needsRename) return false;
    if (onlyDup && !it.isDuplicate) return false;
    return (
      it.title.toLowerCase().indexOf(q) !== -1 ||
      (!simple && it.folder && it.folder.toLowerCase().indexOf(q) !== -1) ||
      (it.seasonsText && it.seasonsText.toLowerCase().indexOf(q) !== -1)
    );
  });
  var firstNodesMap = new Map();
  var frag = document.createDocumentFragment();
  for (var i = 0; i < filtered.length; i++) {
    (function (it) {
      var li = document.createElement("li");
      var jumpChar = getJumpLetter(it.title);
      if (!firstNodesMap.has(jumpChar)) {
        firstNodesMap.set(jumpChar, li);
      }
      var tSpan = document.createElement("span");
      tSpan.className = "title-text";
      tSpan.textContent = it.title;
      tSpan.title = 'Tap to edit';
      tSpan.onclick = function() {
        openEditModal(it);
      };
      li.appendChild(tSpan);
      if (it.isDuplicate) {
        var dBadge = document.createElement("span");
        dBadge.className = "dup-badge";
        dBadge.textContent = "Duplicate";
        li.appendChild(dBadge);
      }
      if (it.needsRename) {
        var rBadge = document.createElement("span");
        rBadge.className = "rename-badge";
        rBadge.textContent = "Needs Rename";
        li.appendChild(rBadge);
      }
      if (it.isSeries) {
        var sBadge = document.createElement("span");
        sBadge.className = "series-badge";
        var sPart = it.seasonsText ? it.seasonsText + " | " : "";
        sBadge.textContent = "TV Series (" + sPart + it.count + " eps)";
        li.appendChild(sBadge);
      }
      if (!simple && it.folder) {
        var fTag = document.createElement("span");
        fTag.className = "folder-tag";
        fTag.textContent = it.folder;
        li.appendChild(fTag);
      }
      if (it.needsRename || showDeleteCb.checked) {
        var actions = document.createElement("span");
        actions.className = "item-actions";
        if (it.needsRename) {
          var fixBtn = document.createElement("button");
          fixBtn.className = "fix-btn";
          fixBtn.textContent = "Mark Fixed";
          fixBtn.onclick = function () {
            markSeriesFixed(it);
          };
          actions.appendChild(fixBtn);
        }
        if (showDeleteCb.checked) {
          var delBtn = document.createElement("button");
          delBtn.className = "del-btn";
          delBtn.textContent = "×";
          delBtn.title = "Remove from list";
          delBtn.onclick = function () {
            deleteItem(it);
          };
          actions.appendChild(delBtn);
        }
        li.appendChild(actions);
      }
      frag.appendChild(li);
    })(filtered[i]);
  }
  movieListEl.appendChild(frag);
  buildAlphaBar(firstNodesMap);
  var has = processedItems.length > 0;
  searchInput.disabled = !has;
  exportTxtBtn.disabled = !has;
  exportCsvBtn.disabled = !has;
  clearBtn.disabled = !has;
  undoBtn.style.display = deletedStack.length > 0 ? "inline-block" : "none";
  if (!has) {
    statusEl.textContent =
      'Ready. Tap "+ Add Folder" or "+ Load List" to begin.';
  } else {
    var renCount = processedItems.filter(function (x) {
      return x.needsRename;
    }).length;
    var dupCount = processedItems.filter(function (x) {
      return x.isDuplicate;
    }).length;
    var notes = [];
    if (dupCount) notes.push(dupCount + " duplicates");
    if (renCount) notes.push(renCount + " to rename");
    var extra = notes.length ? " | " + notes.join(", ") : "";
    statusEl.textContent =
      "Showing " +
      filtered.length +
      " of " +
      processedItems.length +
      " titles" +
      extra +
      ".";
  }
}
function refreshAll() {
  buildList();
  saveCache();
  renderList();
}
pickBtn.onclick = async function () {
  if (!window.showDirectoryPicker) {
    alert(
      'Folder selection is not supported in this browser view. Use "+ Load List" or open in full Chrome.',
    );
    return;
  }
  try {
    var dir = await window.showDirectoryPicker();
    statusEl.textContent = 'Scanning "' + dir.name + '"...';
    var seen = new Set(
      rawFiles.map(function (f) {
        return (f.folder + "/" + f.rawName).toLowerCase();
      }),
    );
    await scanDirectory(dir, dir.name, seen);
    refreshAll();
  } catch (err) {
    if (err.name !== "AbortError")
      statusEl.textContent = "Error: " + err.message;
  }
};
loadBtn.onclick = function () {
  fileInput.value = "";
  fileInput.click();
};
fileInput.onchange = function (e) {
  var file = e.target.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function (ev) {
    var lines = ev.target.result
      .split(/\r?\n/)
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean);
    var parsed = [];
    if (file.name.toLowerCase().slice(-4) === ".csv" && lines.length) {
      var hdr = parseCsvLine(lines[0]).map(function (h) {
        return h.toLowerCase();
      });
      var hasHdr = hdr[0] === "title";
      var oldFmt = hasHdr && hdr.length === 4 && hdr[2] === "episode count";
      for (var i = hasHdr ? 1 : 0; i < lines.length; i++) {
        var c = parseCsvLine(lines[i]);
        if (c[0]) {
          var tVal = (c[1] || "").toLowerCase();
          var isTv = tVal === "tv series";
          var ren = tVal === "needs rename" || (!isTv && RENAME_RE.test(c[0]));
          parsed.push({
            title: c[0],
            isSeries: isTv,
            needsRename: ren,
            seasonsText: oldFmt ? "" : c[2] || "",
            count: parseInt(oldFmt ? c[2] : c[3], 10) || 1,
            folder: (oldFmt ? c[3] : c[4]) || "",
          });
        }
      }
    } else {
      for (var k = 0; k < lines.length; k++) {
        parsed.push(parseTxtLine(lines[k]));
      }
    }
    importedItems = importedItems.concat(parsed);
    refreshAll();
  };
  reader.readAsText(file);
};
clearBtn.onclick = function () {
  rawFiles = [];
  importedItems = [];
  processedItems = [];
  deletedStack = [];
  searchInput.value = "";
  onlyRenameCb.checked = false;
  onlyDupCb.checked = false;
  localStorage.removeItem("savedMediaLibrary");
  renderList();
};
showDeleteCb.onchange = function () {
  try {
    localStorage.setItem("showDeletePref", showDeleteCb.checked ? "1" : "0");
  } catch (e) {}
  renderList();
};
simpleViewCb.onchange = function () {
  try {
    localStorage.setItem("simpleViewPref", simpleViewCb.checked ? "1" : "0");
  } catch (e) {}
  renderList();
};
onlyRenameCb.onchange = renderList;
onlyDupCb.onchange = renderList;
searchInput.oninput = renderList;
groupSeriesCb.onchange = refreshAll;
stripExtCb.onchange = refreshAll;
function downloadFile(content, filename, mime) {
  var a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = filename;
  a.click();
}
exportTxtBtn.onclick = function () {
  var out = processedItems
    .map(function (it) {
      if (it.isSeries)
        return (
          it.title +
          " [TV Series | " +
          (it.seasonsText ? it.seasonsText + " | " : "") +
          it.count +
          " eps]"
        );
      return it.needsRename ? it.title + " [Needs Rename]" : it.title;
    })
    .join("\n");
  downloadFile(out, "my_library.txt", "text/plain;charset=utf-8");
};
exportCsvBtn.onclick = function () {
  var rows = ["Title,Type,Seasons,Episode Count,Folder"].concat(
    processedItems.map(function (it) {
      var t = '"' + it.title.replace(/"/g, '""') + '"';
      var tp = it.isSeries
        ? "TV Series"
        : it.needsRename
          ? "Needs Rename"
          : "Movie";
      var s = '"' + (it.seasonsText || "").replace(/"/g, '""') + '"';
      var f = '"' + (it.folder || "").replace(/"/g, '""') + '"';
      return t + "," + tp + "," + s + "," + it.count + "," + f;
    }),
  );
  downloadFile(rows.join("\n"), "my_library.csv", "text/csv;charset=utf-8");
};
try {
  if (localStorage.getItem("showDeletePref") === "1")
    showDeleteCb.checked = true;
} catch (e) {}
try {
  if (localStorage.getItem("simpleViewPref") === "1")
    simpleViewCb.checked = true;
} catch (e) {}
try {
  var cached = JSON.parse(localStorage.getItem("savedMediaLibrary") || "[]");
  if (cached.length) {
    importedItems = cached.map(function (it) {
      if (!it.isSeries && it.title && it.title.indexOf("[TV Series") !== -1) {
        return parseTxtLine(it.title);
      }
      return it;
    });
    refreshAll();
    statusEl.textContent =
      "Restored " + processedItems.length + " titles from cache.";
  }
} catch (e) {}
if ("serviceWorker" in navigator) {
  var waitingWorker = null;
  var banner = document.getElementById("updateBanner");
  document.getElementById("reloadAppBtn").onclick = function () {
    if (waitingWorker) waitingWorker.postMessage({ action: "skipWaiting" });
  };
  navigator.serviceWorker
    .register("./service-worker.js")
    .then(function (reg) {
      if (reg.waiting) {
        waitingWorker = reg.waiting;
        banner.classList.add("show");
      }
      reg.onupdatefound = function () {
        var nw = reg.installing;
        nw.onstatechange = function () {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            waitingWorker = nw;
            banner.classList.add("show");
          }
        };
      };
    })
    .catch(function () {});
  var reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (!reloading) {
      reloading = true;
      window.location.reload();
    }
  });
}
