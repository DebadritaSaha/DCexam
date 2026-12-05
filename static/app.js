(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("person-form");
  const list = $("list");
  const empty = $("empty");
  const search = $("search");
  const saveBtn = $("save");
  const toast = $("toast");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const AVATAR_COLOURS = ["#2748e8", "#e5533d", "#0b9a72", "#a8438a", "#2a7ab8", "#8a5a14"];
  let people = [];
  let activeFilter = "";
  let shownTotal = 0;
  let toastTimer;

  /* ---------- helpers ---------- */
  const slug = (s) => s.toLowerCase().replace(/\s+/g, "-");
  const rollNo = (id) => `DC-${String(id).padStart(4, "0")}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const initials = (name) =>
    name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  const hash = (text) => {
    let h = 0;
    for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h;
  };

  const parseISO = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const ageOf = (iso) => {
    const dob = parseISO(iso), now = new Date();
    const had = now.getMonth() > dob.getMonth() ||
      (now.getMonth() === dob.getMonth() && now.getDate() >= dob.getDate());
    return now.getFullYear() - dob.getFullYear() - (had ? 0 : 1);
  };
  const formatDate = (iso) =>
    parseISO(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  function showToast(message, isError = false) {
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  /* a small barcode that is always the same for the same candidate */
  function barcode(seed) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 78 56");
    svg.setAttribute("class", "barcode");
    svg.setAttribute("aria-hidden", "true");
    let x = 0, s = seed || 1;
    while (x < 76) {
      s = (s * 1103515245 + 12345) >>> 0;
      const w = 1 + ((s >> 8) % 3);
      const gap = 1 + ((s >> 12) % 2);
      const rect = document.createElementNS(NS, "rect");
      rect.setAttribute("x", x);
      rect.setAttribute("y", 0);
      rect.setAttribute("width", Math.min(w, 78 - x));
      rect.setAttribute("height", 56);
      svg.append(rect);
      x += w + gap;
    }
    return svg;
  }

  /* ---------- overview: animated total + subject bars ---------- */
  function countTo(target) {
    const el = $("total-num");
    const from = shownTotal;
    shownTotal = target;
    if (reduceMotion || from === target) { el.textContent = target; return; }
    const start = performance.now(), dur = 650;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function renderOverview() {
    const n = people.length;
    countTo(n);
    $("total-label").textContent = n === 1 ? "candidate registered" : "candidates registered";
    document.querySelectorAll(".bars li").forEach((li) => {
      const count = people.filter((p) => p.subjects.includes(li.dataset.subject)).length;
      li.querySelector(".bar-count").textContent = n ? `${count} of ${n}` : "0";
      li.querySelector(".bar-fill").style.width = n ? `${(count / n) * 100}%` : "0%";
    });
  }

  /* ---------- admit cards ---------- */
  function buildTicket(p, isNew) {
    const li = document.createElement("li");
    li.className = "ticket" + (isNew ? " enter" : "");

    const inner = document.createElement("div");
    inner.className = "ticket-in";

    /* main part */
    const main = document.createElement("div");
    main.className = "ticket-main";
    const colours = p.subjects.map((s) =>
      getComputedStyle(document.querySelector(`.bars li[data-slug="${slug(s)}"]`)).getPropertyValue("--subj").trim());
    if (colours.length) {
      const step = 100 / colours.length;
      main.style.setProperty("--spine", `linear-gradient(180deg, ${colours
        .map((c, i) => `${c} ${i * step}%, ${c} ${(i + 1) * step}%`).join(", ")})`);
    }

    const idRow = document.createElement("div");
    idRow.className = "id-row";
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.style.background = AVATAR_COLOURS[hash(p.name) % AVATAR_COLOURS.length];
    avatar.textContent = initials(p.name);
    const who = document.createElement("div");
    who.className = "who";
    const strong = document.createElement("strong");
    strong.textContent = p.name;
    const roll = document.createElement("span");
    roll.textContent = `Roll no. ${rollNo(p.id)}`;
    who.append(strong, roll);
    idRow.append(avatar, who);

    const facts = document.createElement("dl");
    facts.className = "facts";
    [["Date of birth", formatDate(p.date_of_birth)], ["Age", `${ageOf(p.date_of_birth)} years`]].forEach(([k, v]) => {
      const box = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      box.append(dt, dd);
      facts.append(box);
    });

    const tags = document.createElement("div");
    tags.className = "tags";
    if (p.subjects.length) {
      p.subjects.forEach((s) => {
        const t = document.createElement("span");
        t.className = "tag";
        t.dataset.slug = slug(s);
        const dot = document.createElement("i");
        t.append(dot, document.createTextNode(s));
        tags.append(t);
      });
    } else {
      const none = document.createElement("span");
      none.className = "none";
      none.textContent = "No subjects chosen";
      tags.append(none);
    }
    main.append(idRow, facts, tags);

    /* tear-off stub */
    const stub = document.createElement("div");
    stub.className = "stub";
    const id = document.createElement("p");
    id.className = "stub-id";
    id.textContent = rollNo(p.id);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete";
    del.textContent = "Delete";
    del.setAttribute("aria-label", `Delete ${p.name}`);
    let armed;
    del.addEventListener("click", () => {
      if (!del.classList.contains("confirm")) {
        del.classList.add("confirm");
        del.textContent = "Confirm";
        armed = setTimeout(() => { del.classList.remove("confirm"); del.textContent = "Delete"; }, 3000);
        return;
      }
      clearTimeout(armed);
      removePerson(p);
    });
    stub.append(barcode(p.id * 7919 + hash(p.name)), id, del);

    inner.append(main, stub);
    li.append(inner);
    return li;
  }

  function renderList(newId = null) {
    const q = search.value.trim().toLowerCase();
    const visible = people.filter((p) =>
      p.name.toLowerCase().includes(q) && (!activeFilter || p.subjects.includes(activeFilter)));

    list.replaceChildren(...visible.map((p) => buildTicket(p, p.id === newId)));

    const filtered = q || activeFilter;
    $("records-sub").textContent = !people.length ? ""
      : filtered ? `Showing ${visible.length} of ${plural(people.length, "candidate", "candidates")}`
      : `${plural(people.length, "candidate", "candidates")} registered`;

    empty.hidden = visible.length > 0;
    if (!visible.length) {
      $("empty-title").textContent = people.length ? "No admit cards match" : "No candidates yet";
      $("empty-text").textContent = people.length
        ? "Try a different name or choose another subject."
        : "Fill in the form above and press Save. Your first admit card will appear here.";
    }
  }

  function renderAll(newId = null) {
    renderOverview();
    renderList(newId);
  }

  /* ---------- server calls ---------- */
  async function loadPeople() {
    try {
      const res = await fetch("/api/people");
      if (!res.ok) throw new Error();
      people = await res.json();
      renderList();
      requestAnimationFrame(() => requestAnimationFrame(renderOverview));
    } catch {
      showToast("Couldn't load saved records. Check that the server is running.", true);
    }
  }

  async function removePerson(p) {
    try {
      const res = await fetch(`/api/people/${p.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      people = people.filter((x) => x.id !== p.id);
      renderAll();
      const synced = res.headers.get("X-Excel-Synced") !== "false";
      setExcelState(synced);
      showToast(synced ? `Deleted ${p.name} and updated Excel`
                        : `Deleted ${p.name}. Excel is open, so it wasn't updated.`, !synced);
    } catch {
      showToast("Couldn't delete that record. Try again.", true);
    }
  }

  /* ---------- form ---------- */
  const clearErrors = () => {
    form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    form.querySelectorAll(".field").forEach((el) => el.classList.remove("invalid"));
  };

  function showErrors(errors) {
    Object.entries(errors).forEach(([field, message]) => {
      const el = $(`error-${field}`);
      if (!el) return;
      el.textContent = message;
      el.closest(".field").classList.add("invalid");
    });
    const first = form.querySelector(".field.invalid input");
    if (first) first.focus();
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors();

    const data = new FormData(form);
    const payload = {
      name: data.get("name"),
      date_of_birth: data.get("date_of_birth"),
      subjects: data.getAll("subjects"),
    };

    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const res = await fetch("/api/people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (res.status === 400) return showErrors(body.errors);
      if (!res.ok) throw new Error();

      people.unshift(body);
      search.value = "";
      setFilter("");
      renderAll(body.id);
      form.reset();
      $("name").focus();
      const synced = res.headers.get("X-Excel-Synced") !== "false";
      setExcelState(synced);
      if (synced) {
        showToast(`Saved ${body.name} to the database and Excel`);
      } else {
        showToast(`Saved ${body.name}, but Excel is open. Close it, then press Retry update.`, true);
      }
    } catch {
      showToast("Couldn't save. Check that the server is running and try again.", true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save";
    }
  });

  form.addEventListener("reset", clearErrors);

  /* ---------- search + subject filter ---------- */
  function setFilter(value) {
    activeFilter = value;
    document.querySelectorAll(".chip").forEach((chip) => {
      const on = chip.dataset.filter === value;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", String(on));
    });
  }

  document.querySelectorAll(".chip").forEach((chip) =>
    chip.addEventListener("click", () => { setFilter(chip.dataset.filter); renderList(); }));
  search.addEventListener("input", () => renderList());

  /* ---------- excel bar ---------- */
  const excelBar = $("excel-bar");
  const excelStatus = $("excel-status");
  const excelRetry = $("excel-retry");
  const clock = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  function setExcelState(ok, when = new Date()) {
    excelBar.classList.toggle("warn", !ok);
    excelRetry.hidden = ok;
    excelStatus.textContent = ok
      ? `Last written at ${clock(when)}. File: ${excelName}`
      : "Not updated: the file is open in Excel. Close it and press Retry update.";
  }

  let excelName = "DC-Exam-Registrations.xlsx";
  async function loadExcelStatus() {
    try {
      const info = await (await fetch("/api/excel")).json();
      excelName = info.name;
      if (info.exists) setExcelState(true, new Date(info.updated_at * 1000));
      else excelStatus.textContent = "File will be created on your first save.";
    } catch {
      excelStatus.textContent = "Couldn't check the Excel file. Is the server running?";
    }
  }

  $("excel-open").addEventListener("click", async () => {
    try {
      const res = await fetch("/api/excel/open", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      showToast("Opening the Excel file…");
    } catch (err) {
      showToast(err.message || "Couldn't open Excel.", true);
    }
  });

  excelRetry.addEventListener("click", async () => {
    try {
      const body = await (await fetch("/api/excel/sync", { method: "POST" })).json();
      setExcelState(body.ok);
      showToast(body.ok ? "Excel updated" : "Excel is still open. Close it and try again.", !body.ok);
    } catch {
      showToast("Couldn't reach the server.", true);
    }
  });

  loadPeople();
  loadExcelStatus();
})();
