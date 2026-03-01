// DrawCell - Stable working version (Vanilla JS)
// Text: ONLY when Text tool selected. Click canvas -> floating input -> Enter commits.
// Mac: Undo Cmd+Z, Redo Cmd+Shift+Z (and Cmd+Y).
// Each page is an OFFSCREEN canvas (world). Visible canvas renders it with zoom/pan.

const canvas = document.getElementById("canvas");
const vctx = canvas.getContext("2d");

// UI
const toolEl = document.getElementById("tool");
const colorEl = document.getElementById("color");
const sizeEl = document.getElementById("size");
const sizeValEl = document.getElementById("sizeVal");
const fillEl = document.getElementById("fill");

const gridOnEl = document.getElementById("gridOn");
const gridSizeEl = document.getElementById("gridSize");
const snapOnEl = document.getElementById("snapOn");

const undoBtn = document.getElementById("undo");
const redoBtn = document.getElementById("redo");
const clearBtn = document.getElementById("clear");
const downloadBtn = document.getElementById("download");

const saveBtn = document.getElementById("save");
const loadBtn = document.getElementById("load");
const exportJsonBtn = document.getElementById("exportJson");
const importJsonInput = document.getElementById("importJson");

const fontEl = document.getElementById("font");

// Pages UI
const prevPageBtn = document.getElementById("prevPage");
const nextPageBtn = document.getElementById("nextPage");
const addPageBtn = document.getElementById("addPage");
const deletePageBtn = document.getElementById("deletePage");
const pageLabelEl = document.getElementById("pageLabel");
const pageNameEl = document.getElementById("pageName");

// View UI
const resetViewBtn = document.getElementById("resetView");
const zoomReadEl = document.getElementById("zoomRead");

const STORAGE_KEY = "drawcell_v1";

// WORLD SIZE (fixed internal page size)
const WORLD_W = 2000;
const WORLD_H = 1200;

// View (screen transform)
const view = {
  scale: 1,
  offsetX: 40,
  offsetY: 40,
};
const SCALE_MIN = 0.25;
const SCALE_MAX = 5;

// Pages: each has offscreen canvas + name + history
let pages = [];
let activePage = 0;

// Tool state
let currentTool = toolEl.value;
let drawing = false;
let startW = { x: 0, y: 0 };
let lastW = { x: 0, y: 0 };
let previewOn = false;

// Pan state
let spaceDown = false;
let panning = false;
let panStartS = { x: 0, y: 0 };
let panStartView = { x: 0, y: 0 };

// Text editor overlay
let activeTextEditor = null;

// ---------- Helpers ----------
function clamp(v, a, b){ return Math.min(Math.max(v, a), b); }
function getGridSize(){ return parseInt(gridSizeEl.value, 10); }

function snap(v){
  if (!snapOnEl.checked) return v;
  const g = getGridSize();
  return Math.round(v / g) * g;
}

function setCursor(){
  if (panning || spaceDown) canvas.style.cursor = "grab";
  else if (currentTool === "text") canvas.style.cursor = "text";
  else canvas.style.cursor = "crosshair";
}

function updateZoomRead(){
  zoomReadEl.textContent = `${Math.round(view.scale * 100)}%`;
}

function getSettings(){
  return {
    size: parseInt(sizeEl.value, 10),
    color: colorEl.value,
    fill: fillEl.checked
  };
}

function screenToWorld(ptS){
  return {
    x: (ptS.x - view.offsetX) / view.scale,
    y: (ptS.y - view.offsetY) / view.scale
  };
}

function worldToScreen(ptW){
  return {
    x: ptW.x * view.scale + view.offsetX,
    y: ptW.y * view.scale + view.offsetY
  };
}

function getPointerScreen(e){
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function resizeVisibleCanvas(){
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.floor(r.width * dpr);
  const h = Math.floor(r.height * dpr);
  if (canvas.width !== w || canvas.height !== h){
    canvas.width = w;
    canvas.height = h;
  }
  vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

window.addEventListener("resize", resizeVisibleCanvas);

// ---------- Page creation ----------
function makePage(name){
  const c = document.createElement("canvas");
  c.width = WORLD_W;
  c.height = WORLD_H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  return {
    name,
    canvas: c,
    ctx,
    undo: [],
    redo: []
  };
}

function updatePageUI(){
  pageLabelEl.textContent = `Page ${activePage + 1} / ${pages.length}`;
  pageNameEl.value = pages[activePage].name;

  prevPageBtn.disabled = activePage === 0;
  nextPageBtn.disabled = activePage === pages.length - 1;
  deletePageBtn.disabled = pages.length === 1;

  updateUndoRedoUI();
}

function setActivePage(i){
  if (i < 0 || i >= pages.length) return;
  activePage = i;
  updatePageUI();
  render();
}

function addPage(){
  pages.push(makePage(`Page ${pages.length + 1}`));
  setActivePage(pages.length - 1);
}

function deletePage(){
  if (pages.length === 1) return;
  if (!confirm("Delete this page?")) return;
  pages.splice(activePage, 1);
  activePage = Math.min(activePage, pages.length - 1);
  updatePageUI();
  render();
}

function renamePage(name){
  pages[activePage].name = (name || `Page ${activePage + 1}`).trim();
  updatePageUI();
}

// ---------- Undo/Redo ----------
function snapshot(page){
  page.undo.push(page.canvas.toDataURL("image/png"));
  if (page.undo.length > 50) page.undo.shift();
  page.redo.length = 0;
  updateUndoRedoUI();
}

function restoreFromDataURL(page, url){
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      page.ctx.clearRect(0, 0, WORLD_W, WORLD_H);
      page.ctx.drawImage(img, 0, 0, WORLD_W, WORLD_H);
      resolve();
    };
    img.src = url;
  });
}

function updateUndoRedoUI(){
  const page = pages[activePage];
  undoBtn.disabled = page.undo.length === 0;
  redoBtn.disabled = page.redo.length === 0;
}

async function undo(){
  const page = pages[activePage];
  if (page.undo.length === 0) return;
  page.redo.push(page.canvas.toDataURL("image/png"));
  const prev = page.undo.pop();
  await restoreFromDataURL(page, prev);
  updateUndoRedoUI();
  render();
}

async function redo(){
  const page = pages[activePage];
  if (page.redo.length === 0) return;
  page.undo.push(page.canvas.toDataURL("image/png"));
  const next = page.redo.pop();
  await restoreFromDataURL(page, next);
  updateUndoRedoUI();
  render();
}

// ---------- Rendering ----------
function drawGrid(){
  if (!gridOnEl.checked) return;

  const g = getGridSize();
  const r = canvas.getBoundingClientRect();
  const tl = screenToWorld({ x: 0, y: 0 });
  const br = screenToWorld({ x: r.width, y: r.height });

  const startX = Math.floor(tl.x / g) * g;
  const endX = Math.ceil(br.x / g) * g;
  const startY = Math.floor(tl.y / g) * g;
  const endY = Math.ceil(br.y / g) * g;

  vctx.save();
  vctx.translate(view.offsetX, view.offsetY);
  vctx.scale(view.scale, view.scale);

  vctx.lineWidth = 1 / view.scale;
  vctx.strokeStyle = "rgba(0,0,0,0.10)";
  vctx.beginPath();

  for (let x = startX; x <= endX; x += g){
    vctx.moveTo(x, startY);
    vctx.lineTo(x, endY);
  }
  for (let y = startY; y <= endY; y += g){
    vctx.moveTo(startX, y);
    vctx.lineTo(endX, y);
  }
  vctx.stroke();
  vctx.restore();
}

function render(){
  const r = canvas.getBoundingClientRect();

  vctx.save();
  vctx.setTransform(1, 0, 0, 1, 0, 0);
  vctx.clearRect(0, 0, r.width, r.height);
  vctx.restore();

  vctx.fillStyle = "#ffffff";
  vctx.fillRect(0, 0, r.width, r.height);

  const page = pages[activePage];
  vctx.save();
  vctx.translate(view.offsetX, view.offsetY);
  vctx.scale(view.scale, view.scale);
  vctx.drawImage(page.canvas, 0, 0);
  vctx.restore();

  drawGrid();
  updateZoomRead();
  setCursor();
}

// ---------- Drawing on WORLD ----------
function drawLineWorld(ctx, p1, p2, settings, isEraser){
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = settings.size;
  ctx.strokeStyle = isEraser ? "#ffffff" : settings.color;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  ctx.restore();
}

function drawShapeWorld(ctx, tool, p1, p2, settings, shiftLock){
  const w = p2.x - p1.x;
  const h = p2.y - p1.y;

  ctx.save();
  ctx.lineWidth = settings.size;
  ctx.strokeStyle = settings.color;

  if (tool === "line"){
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  if (tool === "rect"){
    let rw = w, rh = h;
    if (shiftLock){
      const s = Math.min(Math.abs(w), Math.abs(h));
      rw = Math.sign(w || 1) * s;
      rh = Math.sign(h || 1) * s;
    }
    if (settings.fill){
      ctx.fillStyle = settings.color;
      ctx.fillRect(p1.x, p1.y, rw, rh);
    } else {
      ctx.strokeRect(p1.x, p1.y, rw, rh);
    }
  }

  if (tool === "circle"){
    let rx = Math.abs(w)/2;
    let ry = Math.abs(h)/2;
    if (shiftLock){
      const r = Math.min(rx, ry);
      rx = r; ry = r;
    }
    const cx = p1.x + w/2;
    const cy = p1.y + h/2;

    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI*2);
    if (settings.fill){
      ctx.fillStyle = settings.color;
      ctx.fill();
    } else {
      ctx.stroke();
    }
  }

  ctx.restore();
}

// Preview (shapes)
let previewBaseURL = null;

async function startAction(e){
  closeTextEditor();

  const page = pages[activePage];
  const ps = getPointerScreen(e);
  let pw = screenToWorld(ps);

  if (currentTool !== "pencil" && currentTool !== "eraser"){
    pw.x = snap(pw.x); pw.y = snap(pw.y);
  }

  drawing = true;
  startW = { ...pw };
  lastW = { ...pw };

  snapshot(page);

  if (currentTool === "line" || currentTool === "rect" || currentTool === "circle"){
    previewBaseURL = page.canvas.toDataURL("image/png");
    previewOn = true;
  } else {
    previewOn = false;
    previewBaseURL = null;
  }

  if (currentTool === "pencil" || currentTool === "eraser"){
    const settings = getSettings();
    drawLineWorld(page.ctx, pw, { x: pw.x + 0.01, y: pw.y + 0.01 }, settings, currentTool === "eraser");
    render();
  }
}

async function moveAction(e){
  if (!drawing) return;
  const page = pages[activePage];
  const settings = getSettings();

  const ps = getPointerScreen(e);
  let pw = screenToWorld(ps);

  if (currentTool !== "pencil" && currentTool !== "eraser"){
    pw.x = snap(pw.x); pw.y = snap(pw.y);
  }

  if (currentTool === "pencil" || currentTool === "eraser"){
    drawLineWorld(page.ctx, lastW, pw, settings, currentTool === "eraser");
    lastW = { ...pw };
    render();
    return;
  }

  if (previewOn && previewBaseURL){
    await restoreFromDataURL(page, previewBaseURL);
    drawShapeWorld(page.ctx, currentTool, startW, pw, settings, e.shiftKey);
    render();
  }
}

async function endAction(){
  if (!drawing) return;
  drawing = false;
  previewOn = false;
  previewBaseURL = null;
  render();
}

// ---------- Text: click-to-type overlay ----------
function closeTextEditor(){
  if (activeTextEditor){
    activeTextEditor.remove();
    activeTextEditor = null;
  }
}

function placeText(e){
  if (currentTool !== "text") return;

  closeTextEditor();

  const page = pages[activePage];
  const ps = getPointerScreen(e);
  let pw = screenToWorld(ps);
  pw.x = snap(pw.x);
  pw.y = snap(pw.y);

  const s = worldToScreen(pw);
  const canvasRect = canvas.getBoundingClientRect();

  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Type and press Enter…";
  input.className = "canvasTextEditor";
  input.style.left = `${canvasRect.left + s.x}px`;
  input.style.top  = `${canvasRect.top + s.y}px`;

  document.body.appendChild(input);
  input.focus();
  activeTextEditor = input;

  const settings = getSettings();
  const fontSize = parseInt(fontEl.value, 10);

  const commit = () => {
    const txt = (input.value || "").trim();
    closeTextEditor();
    if (!txt) return;

    snapshot(page);

    page.ctx.save();
    page.ctx.fillStyle = settings.color;
    page.ctx.font = `${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
    page.ctx.textBaseline = "top";
    page.ctx.fillText(txt, pw.x, pw.y);
    page.ctx.restore();

    render();
  };

  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); commit(); }
    if (ev.key === "Escape") { ev.preventDefault(); closeTextEditor(); render(); }
  });

  setTimeout(() => {
    const onDocClick = (ev) => {
      if (!activeTextEditor) return document.removeEventListener("mousedown", onDocClick);
      if (ev.target === activeTextEditor) return;
      document.removeEventListener("mousedown", onDocClick);
      commit();
    };
    document.addEventListener("mousedown", onDocClick);
  }, 0);
}

// ---------- View ----------
function zoomAt(screenPt, factor){
  const old = view.scale;
  const next = clamp(old * factor, SCALE_MIN, SCALE_MAX);
  if (next === old) return;

  const worldBefore = screenToWorld(screenPt);
  view.scale = next;
  const screenAfter = worldToScreen(worldBefore);

  view.offsetX += (screenPt.x - screenAfter.x);
  view.offsetY += (screenPt.y - screenAfter.y);

  render();
}

function resetView(){
  view.scale = 1;
  view.offsetX = 40;
  view.offsetY = 40;
  render();
}

// ---------- Save/Load/Export/Import ----------
function makePayload(){
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    activePage,
    view,
    grid: { on: gridOnEl.checked, size: getGridSize(), snap: snapOnEl.checked },
    pages: pages.map(p => ({ name: p.name, imageData: p.canvas.toDataURL("image/png") }))
  };
}

async function applyPayload(payload){
  if (!payload?.pages?.length) throw new Error("Invalid save data");

  pages = payload.pages.map((p, i) => {
    const page = makePage(p.name || `Page ${i+1}`);
    page._imageData = p.imageData;
    return page;
  });

  for (const p of pages){
    if (p._imageData){
      await restoreFromDataURL(p, p._imageData);
      delete p._imageData;
    }
  }

  activePage = clamp(payload.activePage ?? 0, 0, pages.length - 1);

  if (payload.view){
    view.scale = clamp(payload.view.scale ?? 1, SCALE_MIN, SCALE_MAX);
    view.offsetX = payload.view.offsetX ?? 40;
    view.offsetY = payload.view.offsetY ?? 40;
  } else {
    resetView();
  }

  if (payload.grid){
    gridOnEl.checked = !!payload.grid.on;
    snapOnEl.checked = !!payload.grid.snap;
    if (payload.grid.size) gridSizeEl.value = String(payload.grid.size);
  }

  updatePageUI();
  render();
}

function saveLocal(){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(makePayload()));
  alert("Saved ✅");
}

async function loadLocal(){
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return alert("No save found.");
  await applyPayload(JSON.parse(raw));
  alert("Loaded ✅");
}

function exportJSON(){
  const blob = new Blob([JSON.stringify(makePayload(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `drawcell_${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importJSON(file){
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      await applyPayload(JSON.parse(reader.result));
      alert("Imported ✅");
    } catch {
      alert("Invalid JSON file.");
    }
  };
  reader.readAsText(file);
}

function downloadPNG(){
  const a = document.createElement("a");
  a.download = `drawcell_page${activePage+1}_${Date.now()}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
}

// ---------- Events ----------
function hookEvents(){
  toolEl.addEventListener("change", () => {
    currentTool = toolEl.value;
    closeTextEditor();
    setCursor();
  });

  sizeEl.addEventListener("input", () => sizeValEl.textContent = sizeEl.value);

  gridOnEl.addEventListener("change", render);
  gridSizeEl.addEventListener("change", render);
  snapOnEl.addEventListener("change", render);

  undoBtn.addEventListener("click", undo);
  redoBtn.addEventListener("click", redo);

  clearBtn.addEventListener("click", () => {
    closeTextEditor();
    const page = pages[activePage];
    snapshot(page);
    page.ctx.fillStyle = "#ffffff";
    page.ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    render();
  });

  downloadBtn.addEventListener("click", downloadPNG);

  saveBtn.addEventListener("click", saveLocal);
  loadBtn.addEventListener("click", loadLocal);
  exportJsonBtn.addEventListener("click", exportJSON);
  importJsonInput.addEventListener("change", (e) => {
    importJSON(e.target.files?.[0]);
    e.target.value = "";
  });

  prevPageBtn.addEventListener("click", () => setActivePage(activePage - 1));
  nextPageBtn.addEventListener("click", () => setActivePage(activePage + 1));
  addPageBtn.addEventListener("click", addPage);
  deletePageBtn.addEventListener("click", deletePage);
  pageNameEl.addEventListener("change", () => renamePage(pageNameEl.value));

  resetViewBtn.addEventListener("click", resetView);

  canvas.addEventListener("mousedown", async (e) => {
    if (activeTextEditor) return;

    if (spaceDown){
      panning = true;
      panStartS = getPointerScreen(e);
      panStartView = { x: view.offsetX, y: view.offsetY };
      setCursor();
      return;
    }
    if (currentTool === "text") return;
    await startAction(e);
  });

  canvas.addEventListener("mousemove", async (e) => {
    if (panning){
      const p = getPointerScreen(e);
      view.offsetX = panStartView.x + (p.x - panStartS.x);
      view.offsetY = panStartView.y + (p.y - panStartS.y);
      render();
      return;
    }
    await moveAction(e);
  });

  window.addEventListener("mouseup", async () => {
    if (panning){
      panning = false;
      setCursor();
      return;
    }
    await endAction();
  });

  canvas.addEventListener("click", (e) => {
    if (spaceDown) return;
    if (currentTool === "text") placeText(e);
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (activeTextEditor) return;
    const p = getPointerScreen(e);
    const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
    zoomAt(p, factor);
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    if (activeTextEditor) return;

    if (e.code === "Space"){
      spaceDown = true;
      setCursor();
    }

    const isMac = navigator.platform.toLowerCase().includes("mac");
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (!mod) return;

    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey){ e.preventDefault(); undo(); }
    else if (key === "z" && e.shiftKey){ e.preventDefault(); redo(); }
    else if (key === "y"){ e.preventDefault(); redo(); }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space"){
      spaceDown = false;
      panning = false;
      setCursor();
    }
  });
}

// ---------- Start ----------
function init(){
  pages = [makePage("Page 1")];
  activePage = 0;
  updatePageUI();
  resizeVisibleCanvas();
  hookEvents();
  render();
}
init();