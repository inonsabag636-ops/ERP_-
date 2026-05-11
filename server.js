
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const os = require("os");

const app = express();
const PORT = 3000;

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "factory.json");
const UPLOAD_DIR = path.join(__dirname, "public", "uploads");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function emptyDb() {
  return {
    users: [],
    orders: [],
    history: [],
    stationNotes: [],
    deletedOrders: [],
    activityLog: [],
    nextActivityId: 1,
    nextUserId: 1,
    nextOrderId: 1,
    nextOrderNumber: 1000,
    nextHistoryId: 1,
    nextStationNoteId: 1,
    suppliers: [],
    inventory: [],
    customers: [],
    nextSupplierId: 1,
    nextInventoryId: 1,
    nextCustomerId: 1
  };
}



function addOrderEvent(order, action, details, user, extra = {}) {
  if (!order) return;
  order.events = order.events || [];
  order.nextEventId = order.nextEventId || 1;

  order.events.unshift({
    id: order.nextEventId++,
    time: new Date().toISOString(),
    action,
    details: details || "",
    user: user?.username || user?.displayName || user?.name || "system",
    ...extra
  });
}

function addActivity(db, action, orderId, details, user) {
  db.activityLog = db.activityLog || [];
  db.nextActivityId = db.nextActivityId || 1;
  db.activityLog.unshift({
    id: db.nextActivityId++,
    time: new Date().toISOString(),
    action,
    orderId: orderId || null,
    user: user?.username || user?.displayName || user?.name || "system",
    details: details || ""
  });
  if (db.activityLog.length > 2000) db.activityLog = db.activityLog.slice(0, 2000);
}

function loadDb() {
  if (!fs.existsSync(DB_FILE)) return emptyDb();
  try {
    return { ...emptyDb(), ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) };
  } catch {
    return emptyDb();
  }
}

let db = loadDb();

function saveDb() {
  const tmpFile = DB_FILE + ".tmp";
  const backupFile = DB_FILE + ".bak";
  try {
    if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, backupFile);
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(tmpFile, DB_FILE);
  } catch (e) {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    throw e;
  }
}

function seedUser(username, password, role, station, displayName) {
  if (db.users.find(u => u.username === username)) return;
  db.users.push({
    id: db.nextUserId++,
    username,
    displayName: displayName || username,
    passwordHash: bcrypt.hashSync(password, 10),
    role,
    station: station || null
  });
  saveDb();
}

seedUser("admin", "1234", "manager", null, "מנהל מערכת");
seedUser("neworders", "1234", "worker", "new_orders", "הזמנות חדשות");
seedUser("folding", "1234", "worker", "folding", "עמדת קיפול");
seedUser("gathering", "1234", "worker", "gathering", "עמדת איסוף");
seedUser("sewing", "1234", "worker", "sewing", "עמדת תפירה");
seedUser("glue", "1234", "worker", "glue", "עמדת דבק");
seedUser("binding", "1234", "worker", "binding", "עמדת כריכה");
seedUser("collection", "1234", "worker", "collection", "איסוף סופי");

app.use(express.json({ limit: "30mb" }));
app.use(express.urlencoded({ extended: true, limit: "30mb" }));
app.use(session({
  secret: process.env.SESSION_SECRET || "stable-clean-production-erp-secret-change-in-prod",
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 12 }
}));
app.use(express.static(path.join(__dirname, "public")));

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname || ".jpg");
    cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + ext);
  }
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024, fieldSize: 1024 * 1024 } });

function nowIso() { return new Date().toISOString(); }
function nowLocal() {
  return new Date().toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" });
}

function savePastedImage(dataUrl) {
  try {
    if (!dataUrl || typeof dataUrl !== "string") return "";
    const match = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/);
    if (!match) return "";
    const ext = match[2] === "jpeg" ? "jpg" : match[2];
    const filename = Date.now() + "-" + Math.round(Math.random() * 1e9) + "." + ext;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), Buffer.from(match[3], "base64"));
    return "/uploads/" + filename;
  } catch (e) {
    console.error("savePastedImage error:", e.message);
    return "";
  }
}

function parseJsonArray(raw) {
  try {
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "not_logged_in" });
  next();
}
function requireManager(req, res, next) {
  if (!req.session.user || req.session.user.role !== "manager") return res.status(403).json({ error: "manager_only" });
  next();
}
function canAccessOrder(user, order) {
  return user.role === "manager" || user.station === order.station;
}
function addHistory(orderId, key, data, workerName, signature) {
  db.history.push({
    id: db.nextHistoryId++,
    orderId,
    key,
    data: data || {},
    workerName: workerName || "",
    signature: signature || "",
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  });
}
function normalizeOrder(order) {
  const supply = { sheets: false, forzatz: false, cover: false, ...(order.supply || {}) };
  return {
    ...order,
    supply,
    history: db.history.filter(h => h.orderId === order.id).sort((a,b) => a.id - b.id),
    stationNotes: db.stationNotes.filter(n => n.orderId === order.id).sort((a,b) => a.id - b.id)
  };
}

app.post("/api/login", (req, res) => {
  const user = db.users.find(u => u.username === req.body.username);
  if (!user || !bcrypt.compareSync(req.body.password || "", user.passwordHash)) {
    return res.status(401).json({ error: "bad_login" });
  }
  req.session.user = {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    station: user.station
  };
  res.json({ user: req.session.user });
});

app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

app.get("/api/users", requireAuth, requireManager, (req, res) => {
  res.json({
    users: db.users.map(u => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      station: u.station || ""
    }))
  });
});

app.post("/api/users", requireAuth, requireManager, (req, res) => {
  const { username, password, role, station, displayName } = req.body;
  if (!username || !password || !role) return res.status(400).json({ error: "missing_user_fields" });
  if (db.users.find(u => u.username === username)) return res.status(400).json({ error: "user_exists" });
  db.users.push({
    id: db.nextUserId++,
    username,
    displayName: displayName || username,
    passwordHash: bcrypt.hashSync(password, 10),
    role,
    station: role === "worker" ? station : null
  });
  saveDb();
  res.json({ ok: true });
});

app.post("/api/users/:id/reset-password", requireAuth, requireManager, (req, res) => {
  const user = db.users.find(u => u.id === Number(req.params.id));
  if (!user) return res.status(404).json({ error: "user_not_found" });
  if (!req.body.password) return res.status(400).json({ error: "missing_password" });
  user.passwordHash = bcrypt.hashSync(req.body.password, 10);
  saveDb();
  res.json({ ok: true });
});

app.delete("/api/users/:id", requireAuth, requireManager, (req, res) => {
  const id = Number(req.params.id);
  if (req.session.user.id === id) return res.status(400).json({ error: "cannot_delete_self" });
  const before = db.users.length;
  db.users = db.users.filter(u => u.id !== id);
  if (before === db.users.length) return res.status(404).json({ error: "user_not_found" });
  saveDb();
  res.json({ ok: true });
});

app.get("/api/orders", requireAuth, (req, res) => {
  let orders = db.orders.filter(o => !o.isArchived);
  if (req.session.user.role === "worker") orders = orders.filter(o => o.station === req.session.user.station);
  const priorityRank = { urgent: 0, high: 1, normal: 2 };
  orders = orders.sort((a,b) => (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2) || b.id - a.id);
  res.json({ orders: orders.map(normalizeOrder) });
});










app.get("/api/reports", requireAuth, requireManager, (req, res) => {
  const active = db.orders.filter(o => !o.isArchived);
  const archived = db.orders.filter(o => o.isArchived);
  const stations = ["new_orders", "folding", "gathering", "sewing", "glue", "binding", "collection"];
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const todayStart = new Date();
  todayStart.setHours(0,0,0,0);
  const weekStart = new Date(todayStart);
  weekStart.setDate(weekStart.getDate() - 6);

  const isOver = o => o.status !== "collected" && (now - new Date(o.createdAt).getTime()) > Number(o.slaDays || 3) * dayMs;
  const byStation = stations.map(station => ({
    station,
    count: active.filter(o => o.station === station).length,
    urgent: active.filter(o => o.station === station && o.priority === "urgent").length,
    overdue: active.filter(o => o.station === station && isOver(o)).length
  }));

  const relevantHistory = db.history.filter(h => ["order_moved", "order_collected_archived"].includes(h.action));
  const todayHistory = relevantHistory.filter(h => new Date(h.createdAt) >= todayStart);
  const weekHistory = relevantHistory.filter(h => new Date(h.createdAt) >= weekStart);

  const workerMap = {};
  relevantHistory.forEach(h => {
    const worker = h.workerName || "לא ידוע";
    workerMap[worker] = workerMap[worker] || { workerName: worker, moves: 0, collected: 0, qty: 0 };
    workerMap[worker].moves += h.action === "order_moved" ? 1 : 0;
    workerMap[worker].collected += h.action === "order_collected_archived" ? 1 : 0;
    const q = Number((h.payload && h.payload.qty) || 0);
    if (!Number.isNaN(q)) workerMap[worker].qty += q;
  });

  const deptMoves = {};
  relevantHistory.forEach(h => {
    const to = h.payload && (h.payload.to || h.payload.station || h.payload.from);
    const dept = to || "unknown";
    deptMoves[dept] = (deptMoves[dept] || 0) + 1;
  });

  res.json({
    activeOrders: active.length,
    archivedOrders: archived.length,
    urgentOrders: active.filter(o => o.priority === "urgent").length,
    overdueOrders: active.filter(isOver).length,
    waitingOrders: active.filter(o => o.workState === "waiting").length,
    inProgressOrders: active.filter(o => o.workState === "in_progress").length,
    completedToday: archived.filter(o => o.archivedAt && new Date(o.archivedAt) >= todayStart).length,
    completedWeek: archived.filter(o => o.archivedAt && new Date(o.archivedAt) >= weekStart).length,
    movesToday: todayHistory.length,
    movesWeek: weekHistory.length,
    byStation,
    byWorker: Object.values(workerMap).sort((a,b) => (b.moves + b.collected) - (a.moves + a.collected)).slice(0, 10),
    deptMoves: Object.entries(deptMoves).map(([station,count]) => ({ station, count })).sort((a,b) => b.count - a.count),
    generatedAt: nowLocal()
  });
});

app.get("/api/archive", requireAuth, requireManager, (req, res) => {
  // Support both legacy db.archive array and isArchived flag on orders
  const fromOrders = db.orders.filter(o => o.isArchived);
  const legacy = (db.archive || []).filter(o => !fromOrders.some(x => x.id === o.id));
  const all = [...fromOrders, ...legacy].sort((a,b) => b.id - a.id).map(normalizeOrder);
  res.json({ orders: all });
});

app.post("/api/orders", requireAuth, requireManager, upload.single("image"), (req, res) => {
  const order = {
    id: db.nextOrderId++,
    orderNumber: "ORD-" + db.nextOrderNumber++,
    customer: req.body.customer || "",
    bookName: req.body.bookName || "",
    productionType: req.body.productionType || "plain",
    qty: req.body.qty || "",
    originalQty: req.body.originalQty || req.body.qty || "",
    size: req.body.size || "",
    sheets: req.body.sheets || "",
    folds: req.body.folds || "",
    binding: req.body.binding || "soft",
    station: req.body.station || "new_orders",
    workState: req.body.workState || "waiting",
    priority: req.body.priority || "normal",
    slaDays: Number(req.body.slaDays || 3),
    deliveryDate: req.body.deliveryDate || "",
    deliveryTime: req.body.deliveryTime || "",
    supply: { sheets: false, forzatz: false, cover: false },
    missingReason: req.body.missingReason || "",
    statusDescription: req.body.statusDescription || "",
    extras: parseJsonArray(req.body.extras),
    notes: req.body.notes || "",
    image: req.file ? "/uploads/" + req.file.filename : (req.body.pastedImage ? savePastedImage(req.body.pastedImage) : (req.body.copyImagePath || "")),
    status: "active",
    collectionStartedAt: "",
    collectedAt: "",
    collectionNotes: "",
    isArchived: false,
    archivedAt: "",
    archivedBy: "",
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  };
  addOrderEvent(order, "פתיחת הזמנה", `נפתחה הזמנה ${order.orderNumber || order.id} - ${order.bookName || ""}`, req.session.user);
  db.orders.push(order);
  addHistory(order.id, "order_opened", { station: order.station }, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true, order: normalizeOrder(order) });
});

app.put("/api/orders/:id", requireAuth, requireManager, upload.single("image"), (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });

  Object.assign(order, {
    customer: req.body.customer ?? order.customer,
    bookName: req.body.bookName ?? order.bookName,
    productionType: req.body.productionType ?? order.productionType,
    qty: req.body.qty ?? order.qty,
    originalQty: order.originalQty || order.qty || req.body.qty || "",
    size: req.body.size ?? order.size,
    sheets: req.body.sheets ?? order.sheets,
    folds: req.body.folds ?? order.folds,
    binding: req.body.binding ?? order.binding,
    station: req.body.station ?? order.station,
    workState: req.body.workState ?? order.workState,
    priority: req.body.priority ?? order.priority,
    slaDays: Number(req.body.slaDays || order.slaDays || 3),
    deliveryDate: req.body.deliveryDate ?? order.deliveryDate ?? "",
    deliveryTime: req.body.deliveryTime ?? order.deliveryTime ?? "",
    missingReason: req.body.missingReason ?? order.missingReason,
    statusDescription: req.body.statusDescription ?? order.statusDescription ?? "",
    extras: req.body.extras ? parseJsonArray(req.body.extras) : order.extras,
    notes: req.body.notes ?? order.notes
  });
  if (req.body.removeImage === "1") order.image = "";
  else if (req.file) order.image = "/uploads/" + req.file.filename;
  else if (req.body.pastedImage) order.image = savePastedImage(req.body.pastedImage);

  addHistory(order.id, "order_edited", {}, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true, order: normalizeOrder(order) });
});

app.post("/api/orders/:id/work-state", requireAuth, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  if (!canAccessOrder(req.session.user, order)) return res.status(403).json({ error: "forbidden" });
  order.workState = req.body.workState || order.workState;
  addHistory(order.id, "work_state_updated", { workState: order.workState }, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true });
});

app.post("/api/orders/:id/issue", requireAuth, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  if (!canAccessOrder(req.session.user, order)) return res.status(403).json({ error: "forbidden" });
  order.status = "active";
  order.workState = "issue";
  order.statusDescription = req.body.reason || order.statusDescription || "תקלה";
  addHistory(order.id, "issue_opened", { reason: req.body.reason || "" }, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true });
});

app.post("/api/orders/:id/station-note", requireAuth, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  if (!canAccessOrder(req.session.user, order)) return res.status(403).json({ error: "forbidden" });
  const noteType = req.body.noteType || "";
  const note = req.body.note || "";
  if (!noteType && !note) return res.status(400).json({ error: "missing_note" });
  db.stationNotes.push({
    id: db.nextStationNoteId++,
    orderId: order.id,
    station: req.session.user.station || order.station,
    noteType,
    note,
    workerName: req.session.user.displayName || req.session.user.username,
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  });
  addHistory(order.id, "station_note_added", { station: req.session.user.station || order.station, noteType, note }, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true });
});


app.post("/api/orders/:id/supply", requireAuth, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  if (!canAccessOrder(req.session.user, order)) return res.status(403).json({ error: "forbidden" });

  const allowed = ["sheets", "forzatz", "cover"];
  const key = req.body.key;
  if (!allowed.includes(key)) return res.status(400).json({ error: "bad_supply_key" });

  order.supply = { sheets: false, forzatz: false, cover: false, ...(order.supply || {}) };
  order.supply[key] = !!req.body.value;
  order.updatedAt = nowIso();

  const labels = { sheets: "גליונות", forzatz: "פורזץ", cover: "כריכה" };
  const actionText = order.supply[key] ? "סומן שהגיע" : "בוטל סימון הגעה";
  addOrderEvent(order, "עדכון אספקה", `${labels[key]} - ${actionText}`, req.session.user, { supplyKey: key, supplyValue: order.supply[key] });
  addHistory(order.id, "supply_updated", { key, value: order.supply[key] }, req.session.user.displayName || req.session.user.username, "");
  addActivity(db, "עדכון אספקה", order.id, `${order.orderNumber || order.id}: ${labels[key]} - ${actionText}`, req.session.user);

  saveDb();
  res.json({ ok: true, order: normalizeOrder(order) });
});


app.post("/api/orders/:id/collection-note", requireAuth, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  if (req.session.user.role === "worker" && req.session.user.station !== "collection") return res.status(403).json({ error: "forbidden" });
  order.collectionNotes = req.body.note || "";
  addHistory(order.id, "collection_note_updated", { note: order.collectionNotes }, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true });
});


app.post("/api/archive/:id/restore", requireAuth, requireManager, (req, res) => {
  const order = db.orders.find(o => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: "order_not_found" });
  order.isArchived = false;
  order.status = "active";
  order.workState = "waiting";
  order.station = req.body.station || "collection";
  order.archivedAt = "";
  order.archivedBy = "";
  addHistory(order.id, "order_restored", {}, req.session.user.displayName || req.session.user.username, "");
  saveDb();
  res.json({ ok: true });
});

app.use((err, req, res, next) => {
  console.error("SERVER ERROR:", err);
  res.status(500).json({ error: err.message || "server_error" });
});



app.delete("/api/orders/:id", requireAuth, requireManager, (req, res) => {
  try {
    const user = req.session.user;
    const id = Number(req.params.id);
    const order = db.orders.find(o => Number(o.id) === id);
    if (!order) return res.status(404).json({ error: "order_not_found" });

    order.isArchived = true;
    order.status = "deleted";
    order.archivedAt = order.archivedAt || new Date().toISOString();
    order.archivedBy = user.username || user.displayName || "manager";
    order.deletedAt = new Date().toISOString();
    order.deletedBy = user.username || user.displayName || "manager";

    db.deletedOrders = db.deletedOrders || [];
    if (!db.deletedOrders.some(o => Number(o.id) === id)) db.deletedOrders.unshift({ ...order });

    addOrderEvent(order, "העברה לארכיון", `הזמנה ${order.orderNumber || order.id} הועברה לארכיון ולא נמחקה מהשרת`, user);
    addActivity(db, "העברה לארכיון", order.id, `הזמנה ${order.orderNumber || order.id} הועברה לארכיון`, user);

    saveDb();
    res.json({ ok: true, order: normalizeOrder(order) });
  } catch (err) {
    console.error("archive order error:", err);
    res.status(500).json({ error: err.message || "archive_order_failed" });
  }
});

app.get("/api/orders/:id/events", requireAuth, (req, res) => {

  const id = Number(req.params.id);
  const order = db.orders.find(o => Number(o.id) === id)
    || (db.deletedOrders || []).find(o => Number(o.id) === id);

  if (!order) return res.status(404).json({ error: "order_not_found" });

  res.json({ events: order.events || [] });
});

app.get("/api/activity", requireAuth, (req, res) => {
  res.json({ activityLog: db.activityLog || [] });
});






app.post("/api/orders/:id/collected", requireAuth, (req, res) => {
  try {
    const user = req.session.user;

    const id = Number(req.params.id);
    const order = db.orders.find(o => Number(o.id) === id);
    if (!order) return res.status(404).json({ error: "order_not_found" });
    if (!canAccessOrder(user, order)) return res.status(403).json({ error: "forbidden" });

    addOrderEvent(order, "נאסף וסגירה", "ההזמנה נאספה והועברה לארכיון", user, {
      workerName: req.body.workerName || "",
      qty: req.body.qty || "",
      notes: req.body.notes || "",
      signature: req.body.signature || ""
    });

    order.status = "collected";
    order.isArchived = true;
    order.collectedAt = new Date().toISOString();
    order.archivedAt = new Date().toISOString();
    order.archivedBy = user.username || user.displayName || "system";

    addActivity(db, "נאסף וסגירה", order.id, `הזמנה ${order.orderNumber || order.id} נאספה והועברה לארכיון`, user);
    addHistory(order.id, "order_collected_archived", { workerName: req.body.workerName || "", qty: req.body.qty || "" }, user.displayName || user.username, req.body.signature || "");

    saveDb();
    res.json({ ok: true, order: normalizeOrder(order) });
  } catch (err) {
    console.error("collected order error:", err);
    res.status(500).json({ error: err.message || "collected_failed" });
  }
});



app.post("/api/orders/:id/move", requireAuth, (req, res) => {
  try {
    const user = req.session.user;

    const id = Number(req.params.id);
    const order = db.orders.find(o => Number(o.id) === id);
    if (!order) return res.status(404).json({ error: "order_not_found" });

    const stations = ["new_orders", "folding", "gathering", "sewing", "glue", "binding", "collection"];
    const oldStation = order.station || "new_orders";
    const currentIndex = stations.indexOf(oldStation);
    let nextStation = req.body.station || stations[Math.min(currentIndex + 1, stations.length - 1)] || oldStation;

    // כריכה רכה: אחרי שלב אסוף מדלגים על תפירה ודבק ועוברים ישירות לכריכה.
    // כריכה קשה ממשיכה במסלול הרגיל: אסוף -> תפירה -> דבק -> כריכה.
    if (!req.body.station && oldStation === "gathering" && order.binding === "soft") {
      nextStation = "binding";
    }

    const workerName = req.body.workerName || req.body.employeeName || req.body.worker || "";
    const qty = req.body.qty || req.body.quantity || "";
    const notes = req.body.notes || req.body.moveNotes || "";
    const signature = req.body.signature || "";
    const openedQty = Number(order.originalQty || order.qty || 0);
    const movedQty = Number(qty || 0);
    if (openedQty > 0 && movedQty > 0 && movedQty < openedQty && user.role !== "manager") {
      return res.status(403).json({ error: "manager_required_for_partial_qty" });
    }

    order.station = nextStation;
    order.workState = "waiting";
    order.updatedAt = new Date().toISOString();

    if (nextStation === "collection" && !order.collectionStartedAt) {
      order.collectionStartedAt = new Date().toISOString();
    }

    addOrderEvent(order, "סיום והעברה", `מעבר מ-${oldStation} אל ${nextStation}`, user, {
      fromStation: oldStation,
      toStation: nextStation,
      workerName,
      qty,
      notes,
      signature
    });

    if (typeof addActivity === "function") {
      addActivity(db, "סיום והעברה", order.id, `הזמנה ${order.orderNumber || order.id}: ${oldStation} -> ${nextStation}`, user);
    }
    addHistory(order.id, "order_moved", { from: oldStation, to: nextStation, workerName, qty, notes }, user.displayName || user.username, signature);

    saveDb();
    res.json({ ok: true, order });
  } catch (err) {
    console.error("move order error:", err);
    res.status(500).json({ error: err.message || "move_failed" });
  }
});


// ===== BookERP extra modules: suppliers / inventory / customers =====
// These modules are additive only. They use the same data/factory.json file and do not overwrite existing orders/users/history.
function ensureBookErpCollections() {
  db.suppliers = db.suppliers || [];
  db.inventory = db.inventory || [];
  db.customers = db.customers || [];
  db.nextSupplierId = db.nextSupplierId || 1;
  db.nextInventoryId = db.nextInventoryId || 1;
  db.nextCustomerId = db.nextCustomerId || 1;
}

app.get('/api/bookerp/summary', requireAuth, (req, res) => {
  ensureBookErpCollections();
  const active = db.orders.filter(o => !o.isArchived);
  const shortages = db.suppliers.filter(s => Number(s.received || 0) < Number(s.ordered || 0)).length + db.inventory.filter(i => Number(i.qty || 0) < Number(i.minQty || 0)).length;
  res.json({
    activeOrders: active.length,
    inProduction: active.filter(o => o.station && o.status !== 'collected').length,
    urgentOrders: active.filter(o => o.priority === 'urgent').length,
    stuckOrders: active.filter(o => o.status === 'issue' || o.workState === 'waiting').length,
    shortages,
    suppliers: db.suppliers.length,
    inventoryItems: db.inventory.length,
    customers: db.customers.length
  });
});

app.get('/api/bookerp/suppliers', requireAuth, (req, res) => {
  ensureBookErpCollections();
  res.json({ suppliers: db.suppliers.slice().sort((a,b) => b.id - a.id) });
});

app.post('/api/bookerp/suppliers', requireAuth, requireManager, (req, res) => {
  ensureBookErpCollections();
  const item = {
    id: db.nextSupplierId++,
    supplierName: req.body.supplierName || '',
    itemName: req.body.itemName || '',
    ordered: Number(req.body.ordered || 0),
    received: Number(req.body.received || 0),
    location: req.body.location || '',
    status: req.body.status || 'open',
    notes: req.body.notes || '',
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  };
  db.suppliers.push(item);
  if (item.itemName && item.received > 0) {
    db.inventory.push({
      id: db.nextInventoryId++,
      itemName: item.itemName,
      qty: item.received,
      minQty: Number(req.body.minQty || 0),
      location: item.location || 'מחסן',
      supplierName: item.supplierName,
      notes: 'נוצר מקליטת סחורה',
      createdAt: nowIso(),
      createdAtLocal: nowLocal()
    });
  }
  addActivity(db, 'supplier_received', null, `קליטת סחורה: ${item.itemName} מספק ${item.supplierName}`, req.session.user);
  saveDb();
  res.json({ ok: true, supplier: item });
});

app.get('/api/bookerp/inventory', requireAuth, (req, res) => {
  ensureBookErpCollections();
  res.json({ inventory: db.inventory.slice().sort((a,b) => b.id - a.id) });
});

app.post('/api/bookerp/inventory', requireAuth, requireManager, (req, res) => {
  ensureBookErpCollections();
  const item = {
    id: db.nextInventoryId++,
    itemName: req.body.itemName || '',
    qty: Number(req.body.qty || 0),
    minQty: Number(req.body.minQty || 0),
    location: req.body.location || '',
    supplierName: req.body.supplierName || '',
    notes: req.body.notes || '',
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  };
  db.inventory.push(item);
  addActivity(db, 'inventory_added', null, `פריט מלאי חדש: ${item.itemName}`, req.session.user);
  saveDb();
  res.json({ ok: true, item });
});

app.get('/api/bookerp/customers', requireAuth, (req, res) => {
  ensureBookErpCollections();
  const orderCustomers = [...new Set(db.orders.map(o => o.customer).filter(Boolean))].map(name => ({
    id: 'order-' + name,
    customerName: name,
    contactName: '',
    phone: '',
    fromOrders: true,
    openOrders: db.orders.filter(o => !o.isArchived && o.customer === name).length
  }));
  const manual = db.customers.slice().sort((a,b) => b.id - a.id);
  const manualNames = new Set(manual.map(c => c.customerName));
  res.json({ customers: [...manual, ...orderCustomers.filter(c => !manualNames.has(c.customerName))] });
});

app.post('/api/bookerp/customers', requireAuth, requireManager, (req, res) => {
  ensureBookErpCollections();
  const customer = {
    id: db.nextCustomerId++,
    customerName: req.body.customerName || '',
    contactName: req.body.contactName || '',
    phone: req.body.phone || '',
    email: req.body.email || '',
    notes: req.body.notes || '',
    createdAt: nowIso(),
    createdAtLocal: nowLocal()
  };
  db.customers.push(customer);
  addActivity(db, 'customer_added', null, `לקוח חדש: ${customer.customerName}`, req.session.user);
  saveDb();
  res.json({ ok: true, customer });
});


// Client-side route support for real-looking pages
app.get(["/dashboard", "/orders", "/production", "/reports", "/activity", "/users", "/archive", "/department/:station"], (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) if (net.family === "IPv4" && !net.internal) ips.push(net.address);
  }
  console.log("Stable Clean Production ERP is running");
  console.log(`Local:   http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`Network: http://${ip}:${PORT}`));
  console.log("");
  console.log("Default users:");
  console.log("admin / 1234");
  console.log("neworders / 1234");
  console.log("folding / 1234");
  console.log("gathering / 1234");
  console.log("sewing / 1234");
  console.log("glue / 1234");
  console.log("binding / 1234");
  console.log("collection / 1234");
});
