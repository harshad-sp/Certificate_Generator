/**
 * app.js — UI wiring for the Certificate Generator Module.
 */
(function () {
  "use strict";

  const VERIFY_URL = (() => {
    try {
      const url = new URL("verify.html", window.location.href);
      return url.protocol === "file:" ? "verify.html" : url.toString();
    } catch {
      return "verify.html";
    }
  })();

  // ------------------------------------------------------------- Utilities
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
  function fmtDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return isNaN(d) ? iso : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  function textToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  function base64ToText(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function toast(msg, type) {
    const stack = $("#toastStack");
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  const FIELD_LABELS = {
    StudentName: "Student Name", RegisterNumber: "Register Number", Department: "Department",
    CollegeName: "College Name", EventName: "Event Name", CertificateType: "Certificate Type",
    IssueDate: "Issue Date", CertificateId: "Certificate ID", OrganizerName: "Organizer Name",
    Position: "Position", Duration: "Duration", AcademicYear: "Academic Year",
  };

  // ------------------------------------------------------------- Navigation
  function showView(name) {
    $all(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
    $all(".nav-item[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    if (name === "dashboard") renderDashboard();
    if (name === "templates") renderTemplateGrid();
    if (name === "generate") populateTemplateDropdown();
    if (name === "repository") renderRepository();
  }
  $all(".nav-item[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $all("[data-goto]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.goto)));
  $("#navVerify").addEventListener("click", () => window.open("verify.html", "_blank"));

  // ================================================================ DASHBOARD
  function renderDashboard() {
    const certs = CertDB.listCertificates();
    $("#statGenerated").textContent = certs.length;
    $("#statDownloaded").textContent = certs.reduce((s, c) => s + (c.downloadCount || 0), 0);
    $("#statVerified").textContent = certs.reduce((s, c) => s + (c.verificationCount || 0), 0);
    $("#statTemplates").textContent = CertDB.listLatestTemplates().length;

    const byEvent = {};
    certs.forEach((c) => { byEvent[c.eventName] = (byEvent[c.eventName] || 0) + 1; });
    const top = Object.entries(byEvent).sort((a, b) => b[1] - a[1]).slice(0, 5);
    $("#topEvents").innerHTML = top.length
      ? top.map(([name, n]) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line);"><span>${escapeHtml(name)}</span><strong>${n}</strong></div>`).join("")
      : "No certificates yet.";

    const log = CertDB.listAudit().slice(0, 8);
    $("#recentActivity").innerHTML = log.length
      ? log.map((l) => `<div style="padding:6px 0;border-bottom:1px solid var(--line);"><span class="tag">${l.action}</span> ${escapeHtml(l.certificateId)} <span style="color:var(--slate-soft);">· ${new Date(l.timestamp).toLocaleString()}</span></div>`).join("")
      : "Actions you take — generating, downloading, emailing, verifying — will show up here.";
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ================================================================ TEMPLATES
  let editorState = null; // { groupId, id, name, type, backgroundImage, fields:[], signatures:[] }

  function defaultFieldLayout() {
    return [
      { id: CertDB.uid("f"), text: "{{CollegeName}}", x: 0.5, y: 0.13, fontSize: 32, color: "#45505E", align: "center", fontWeight: "600", maxWidthFrac: 0.8 },
      { id: CertDB.uid("f"), text: "This certificate is proudly presented to", x: 0.5, y: 0.25, fontSize: 24, color: "#7C8798", align: "center", fontWeight: "500", maxWidthFrac: 0.7 },
      { id: CertDB.uid("f"), text: "{{StudentName}}", x: 0.5, y: 0.35, fontSize: 72, color: "#14213D", align: "center", fontWeight: "700", maxWidthFrac: 0.85 },
      { id: CertDB.uid("f"), text: "for successfully participating in", x: 0.5, y: 0.44, fontSize: 22, color: "#7C8798", align: "center", fontWeight: "500", maxWidthFrac: 0.7 },
      { id: CertDB.uid("f"), text: "{{EventName}}", x: 0.5, y: 0.52, fontSize: 42, color: "#B8862B", align: "center", fontWeight: "700", maxWidthFrac: 0.9 },
      { id: CertDB.uid("f"), text: "Certificate Type: {{CertificateType}}", x: 0.5, y: 0.60, fontSize: 24, color: "#45505E", align: "center", fontWeight: "500", maxWidthFrac: 0.8 },
      { id: CertDB.uid("f"), text: "Register No: {{RegisterNumber}}", x: 0.32, y: 0.68, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "Department: {{Department}}", x: 0.32, y: 0.74, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "College: {{CollegeName}}", x: 0.32, y: 0.80, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "Organizer: {{OrganizerName}}", x: 0.68, y: 0.68, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "Position: {{Position}}", x: 0.68, y: 0.74, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "Duration: {{Duration}}", x: 0.68, y: 0.80, fontSize: 20, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.35 },
      { id: CertDB.uid("f"), text: "Academic Year: {{AcademicYear}}", x: 0.5, y: 0.86, fontSize: 20, color: "#45505E", align: "center", fontWeight: "500", maxWidthFrac: 0.55 },
      { id: CertDB.uid("f"), text: "Issued: {{IssueDate}}", x: 0.16, y: 0.93, fontSize: 18, color: "#45505E", align: "left", fontWeight: "500", maxWidthFrac: 0.4 },
      { id: CertDB.uid("f"), text: "Certificate ID: {{CertificateId}}", x: 0.84, y: 0.93, fontSize: 18, color: "#7C8798", align: "right", fontWeight: "500", maxWidthFrac: 0.4 },
    ];
  }

  function blankTemplateState(withDefaults) {
    return {
      groupId: null, name: "", type: "Participation", backgroundImage: null,
      fields: withDefaults ? defaultFieldLayout() : [], signatures: [],
    };
  }

  /** Creates and immediately saves the built-in default certificate template. */
  function createDefaultTemplate() {
    const templates = CertDB.listLatestTemplates();
    const state = blankTemplateState(true);
    state.name = templates.length ? `Default template ${templates.length + 1}` : "Default certificate template";
    state.type = "Participation";
    return CertDB.saveTemplate(state);
  }

  function ensureDefaultTemplate() {
    const templates = CertDB.listLatestTemplates();
    if (!templates.length) {
      return createDefaultTemplate();
    }
    return templates[0];
  }

  function renderTemplateGrid() {
    const grid = $("#templateGrid");
    const templates = CertDB.listLatestTemplates();
    if (!templates.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <div class="seal"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2l2.4 4.86 5.36.78-3.88 3.78.92 5.34L12 14.27l-4.8 2.49.92-5.34L4.24 7.64l5.36-.78L12 2z" fill="#fff"/></svg></div>
        <h3>No templates yet</h3>
        <p>Create your first certificate template to start generating.</p>
      </div>`;
      return;
    }
    grid.innerHTML = templates.map((t) => `
      <div class="card" style="cursor:pointer;" data-open-template="${t.groupId}">
        <div style="aspect-ratio:1600/1131;border-radius:4px;overflow:hidden;border:1px solid var(--line);margin-bottom:12px;background:var(--parchment);">
          ${t.backgroundImage ? `<img src="${t.backgroundImage}" style="width:100%;height:100%;object-fit:cover;" />` : ""}
        </div>
        <h3 style="font-size:16px;">${escapeHtml(t.name || "Untitled")}</h3>
        <p style="font-size:12px;color:var(--slate);margin-top:4px;">${escapeHtml(t.type)} · v${t.version} · ${t.fields.length} fields</p>
        <div style="display:flex;gap:8px;margin-top:12px;">
          <button class="btn btn-ghost btn-sm" data-open-template="${t.groupId}">Edit</button>
          <button class="btn btn-danger btn-sm" data-delete-template="${t.groupId}">Delete</button>
        </div>
      </div>`).join("");

    $all("[data-open-template]", grid).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      openTemplateEditor(b.dataset.openTemplate);
    }));
    $all("[data-delete-template]", grid).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (confirm("Delete this template and all its versions? Existing certificates are unaffected.")) {
        CertDB.deleteTemplate(b.dataset.deleteTemplate);
        renderTemplateGrid();
        toast("Template deleted", "success");
      }
    }));
  }

  function openTemplateEditor(groupId) {
    if (groupId) {
      const templates = CertDB.listLatestTemplates();
      const t = templates.find((x) => x.groupId === groupId);
      editorState = JSON.parse(JSON.stringify(t));
    } else {
      editorState = blankTemplateState(true);
    }
    $("#tplName").value = editorState.name || "";
    $("#tplType").value = editorState.type || "Participation";
    $("#templateEditor").style.display = "block";
    $("#templateListWrap").style.display = "none";
    $("#btnNewTemplate").style.display = "none";
    renderCanvasEditor();
  }

  function closeTemplateEditor() {
    editorState = null;
    $("#templateEditor").style.display = "none";
    $("#templateListWrap").style.display = "block";
    $("#btnNewTemplate").style.display = "inline-block";
  }

  $("#btnNewTemplate").addEventListener("click", () => openTemplateEditor(null));
  $("#btnCancelTemplate").addEventListener("click", closeTemplateEditor);

  $("#tplBgInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    editorState.backgroundImage = await fileToDataUrl(file);
    renderCanvasEditor();
  });

  function renderCanvasEditor() {
    const bgImg = $("#bgPreview");
    if (editorState.backgroundImage) {
      bgImg.src = editorState.backgroundImage;
      bgImg.style.display = "block";
    } else {
      bgImg.style.display = "none";
    }

    const wrap = $("#canvasWrap");
    $all(".field-token, .field-token-sig", wrap).forEach((n) => n.remove());

    editorState.fields.forEach((f) => wrap.appendChild(makeFieldToken(f, "field")));
    editorState.signatures.forEach((s) => wrap.appendChild(makeFieldToken(s, "sig")));

    renderFieldList();
    renderSigList();
  }

  function makeFieldToken(item, kind) {
    const el = document.createElement("div");
    el.className = "field-token";
    el.textContent = kind === "sig" ? (item.label || "Signature") : item.text;
    el.style.left = (item.x * 100) + "%";
    el.style.top = (item.y * 100) + "%";
    el.dataset.id = item.id;
    el.dataset.kind = kind;

    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      selectItem(item.id, kind);
      const wrap = $("#canvasWrap");
      function onMove(ev) {
        const rect = wrap.getBoundingClientRect();
        let x = (ev.clientX - rect.left) / rect.width;
        let y = (ev.clientY - rect.top) / rect.height;
        x = Math.min(1, Math.max(0, x));
        y = Math.min(1, Math.max(0, y));
        item.x = x; item.y = y;
        el.style.left = (x * 100) + "%";
        el.style.top = (y * 100) + "%";
      }
      function onUp() {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      }
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
    return el;
  }

  let selected = null; // { id, kind }
  function selectItem(id, kind) {
    selected = { id, kind };
    $all(".field-token").forEach((n) => n.classList.toggle("selected", n.dataset.id === id));
    renderFieldList();
    renderSigList();
    if (kind === "field") {
      const f = editorState.fields.find((x) => x.id === id);
      $("#fieldStylePanel").style.display = "block";
      $("#styleFontSize").value = f.fontSize;
      $("#styleFontFamily").value = f.fontFamily || "'Cormorant Garamond', serif";
      $("#styleColor").value = f.color;
      $("#styleAlign").value = f.align;
      $("#styleFontWeight").value = f.fontWeight || "600";
      $("#styleFontStyle").value = f.fontStyle || "normal";
    } else {
      $("#fieldStylePanel").style.display = "none";
    }
  }

  $("#styleFontSize").addEventListener("input", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.fontSize = Number(e.target.value);
  });
  $("#styleFontFamily").addEventListener("change", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.fontFamily = e.target.value;
  });
  $("#styleColor").addEventListener("input", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.color = e.target.value;
  });
  $("#styleAlign").addEventListener("change", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.align = e.target.value;
  });
  $("#styleFontWeight").addEventListener("change", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.fontWeight = e.target.value;
  });
  $("#styleFontStyle").addEventListener("change", (e) => {
    const f = editorState.fields.find((x) => x.id === selected.id);
    if (f) f.fontStyle = e.target.value;
  });

  function renderFieldList() {
    const list = $("#fieldList");
    if (!editorState.fields.length) { list.innerHTML = `<p class="hint">No fields yet — add one above.</p>`; return; }
    list.innerHTML = editorState.fields.map((f) => `
      <div class="field-list-item ${selected && selected.id === f.id ? "selected" : ""}" data-id="${f.id}">
        <span>${escapeHtml(f.text)}</span>
        <button data-remove-field="${f.id}">Remove</button>
      </div>`).join("");
    $all("[data-remove-field]", list).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      editorState.fields = editorState.fields.filter((f) => f.id !== b.dataset.removeField);
      renderCanvasEditor();
    }));
    $all(".field-list-item", list).forEach((row) => row.addEventListener("click", () => selectItem(row.dataset.id, "field")));
  }

  function renderSigList() {
    const list = $("#sigList");
    if (!editorState.signatures.length) { list.innerHTML = ""; return; }
    list.innerHTML = editorState.signatures.map((s) => `
      <div class="field-list-item ${selected && selected.id === s.id ? "selected" : ""}" data-id="${s.id}">
        <span>${escapeHtml(s.label || "Signature")}</span>
        <button data-remove-sig="${s.id}">Remove</button>
      </div>`).join("");
    $all("[data-remove-sig]", list).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      editorState.signatures = editorState.signatures.filter((s) => s.id !== b.dataset.removeSig);
      renderCanvasEditor();
    }));
  }

  $("#btnAddField").addEventListener("click", () => {
    const sel = $("#newFieldSource");
    let text = sel.value;
    if (text === "custom") {
      text = prompt("Custom text (you may include {{FieldName}} placeholders):", "");
      if (!text) return;
    }
    editorState.fields.push({
      id: CertDB.uid("f"), text, x: 0.5, y: 0.5,
      fontSize: 52, color: "#14213D", align: "center", fontWeight: "600", fontFamily: "'Cormorant Garamond', serif", fontStyle: "normal", maxWidthFrac: 0.8,
    });
    renderCanvasEditor();
  });

  $("#btnAddSig").addEventListener("click", async () => {
    const file = $("#sigInput").files[0];
    if (!file) { toast("Choose a signature PNG first", "error"); return; }
    const dataUrl = await fileToDataUrl(file);
    editorState.signatures.push({
      id: CertDB.uid("s"), image: dataUrl, label: $("#sigLabel").value || "Signature",
      x: 0.5, y: 0.85, wFrac: 0.16,
    });
    renderCanvasEditor();
  });

  $("#btnSaveTemplate").addEventListener("click", () => {
    editorState.name = $("#tplName").value.trim() || "Untitled template";
    editorState.type = $("#tplType").value;
    if (!editorState.fields.length) {
      toast("Add at least one merge field before saving", "error");
      return;
    }
    CertDB.saveTemplate(editorState);
    toast("Template saved", "success");
    closeTemplateEditor();
    renderTemplateGrid();
  });

  // ================================================================ GENERATE
  function populateTemplateDropdown() {
    const sel = $("#genTemplate");
    const hint = $("#genNoTemplateHint");
    let templates = CertDB.listLatestTemplates();
    if (!templates.length) {
      const created = createDefaultTemplate();
      templates = CertDB.listLatestTemplates();
      if (created) {
        hint.style.display = "block";
      }
    } else {
      hint.style.display = "none";
    }
    sel.innerHTML = templates.map((t) => `<option value="${t.id}">${escapeHtml(t.name)} (${escapeHtml(t.type)})</option>`).join("");
    if (templates.length) {
      sel.value = templates[0].id;
    }
  }

  function currentTemplateById(id) {
    return CertDB.listTemplates().find((t) => t.id === id);
  }

  function collectSingleFormData() {
    const ids = ["StudentName", "RegisterNumber", "Department", "CollegeName", "EventName",
      "CertificateType", "IssueDate", "OrganizerName", "Position", "Duration", "AcademicYear"];
    const data = {};
    ids.forEach((id) => { data[id] = $("#f_" + id).value.trim(); });
    data.StudentName = CertEngine.smartFormatName(data.StudentName);
    return data;
  }

  async function issueCertificate(template, data, attendance) {
    if (attendance !== null && attendance !== undefined && attendance !== "" && Number(attendance) < 80) {
      throw new Error(`Eligibility not met: attendance ${attendance}% is below the 80% threshold.`);
    }
    if (!data.StudentName || !data.EventName) {
      throw new Error("Student name and event name are required.");
    }

    const year = (data.AcademicYear || "").match(/\d{4}/);
    const certificateId = CertEngine.generateCertificateId({
      department: data.Department,
      year: year ? year[0] : new Date().getFullYear(),
    });
    data.CertificateId = certificateId;
    data.IssueDate = data.IssueDate || new Date().toISOString().slice(0, 10);

    const hash = await CertEngine.hashCertificate({ certificateId, ...data, templateId: template.id });
    const qrPayload = {
      certificateId,
      mergedData: data,
      templateId: template.id,
      templateGroupId: template.groupId,
      hash,
      status: "valid",
      issueDate: data.IssueDate,
      issuedAt: new Date().toISOString(),
    };
    const encodedPayload = textToBase64(JSON.stringify(qrPayload));
    const qrUrl = `${VERIFY_URL}?payload=${encodeURIComponent(encodedPayload)}`;
    const qrDataUrl = await CertEngine.generateQrDataUrl(qrUrl);
    const canvas = await CertEngine.renderCertificate({ template, data, qrDataUrl });

    const thumb = document.createElement("canvas");
    thumb.width = 640; thumb.height = Math.round(640 * (CertEngine.CANVAS_H / CertEngine.CANVAS_W));
    thumb.getContext("2d").drawImage(canvas, 0, 0, thumb.width, thumb.height);

    const record = {
      certificateId,
      templateId: template.id,
      templateGroupId: template.groupId,
      studentName: data.StudentName,
      registerNumber: data.RegisterNumber,
      department: data.Department,
      collegeName: data.CollegeName,
      eventName: data.EventName,
      certificateType: data.CertificateType,
      issueDate: data.IssueDate,
      organizerName: data.OrganizerName,
      position: data.Position,
      duration: data.Duration,
      academicYear: data.AcademicYear,
      mergedData: data,
      hash,
      status: "valid",
      previewThumb: thumb.toDataURL("image/jpeg", 0.75),
      downloadCount: 0,
      verificationCount: 0,
      createdAt: new Date().toISOString(),
    };
    CertDB.saveCertificate(record);
    CertDB.logAction(certificateId, "generated");
    return record;
  }

  $("#btnGenerateSingle").addEventListener("click", async () => {
    const template = currentTemplateById($("#genTemplate").value);
    if (!template) { toast("Select a template first", "error"); return; }
    const track = $("#singleProgressTrack"), bar = $("#singleProgressBar");
    track.style.display = "block"; bar.style.width = "30%";
    try {
      const data = collectSingleFormData();
      const attendance = $("#f_Attendance").value;
      const record = await issueCertificate(template, data, attendance);
      bar.style.width = "100%";
      toast(`Certificate ${record.certificateId} generated`, "success");
      openPreview(record);
      setTimeout(() => { track.style.display = "none"; bar.style.width = "0%"; }, 500);
    } catch (err) {
      toast(err.message, "error");
      track.style.display = "none"; bar.style.width = "0%";
    }
  });

  // ---- Bulk (CSV)
  let csvRows = [];
  $("#btnSampleCsv").addEventListener("click", () => {
    const header = "StudentName,RegisterNumber,Department,CollegeName,EventName,CertificateType,IssueDate,OrganizerName,Position,Duration,AcademicYear,Attendance";
    const row = "hariharan sivakumar,21CS045,CS,ABC College of Engineering,National Level Hackathon 2026,Participation,2026-03-14,IEEE Student Chapter,—,3 Days,2025-26,92";
    const blob = new Blob([header + "\n" + row], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "sample_participants.csv"; a.click();
  });

  $("#csvInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (res) => {
        csvRows = res.data;
        $("#csvPreview").textContent = `${csvRows.length} participant row(s) loaded.`;
        $("#btnGenerateBulk").disabled = csvRows.length === 0;
      },
      error: () => toast("Could not parse CSV", "error"),
    });
  });

  $("#btnGenerateBulk").addEventListener("click", async () => {
    const template = currentTemplateById($("#genTemplate").value);
    if (!template) { toast("Select a template first", "error"); return; }
    const track = $("#bulkProgressTrack"), bar = $("#bulkProgressBar");
    track.style.display = "block";
    let ok = 0, skipped = [];
    for (let i = 0; i < csvRows.length; i++) {
      const row = csvRows[i];
      bar.style.width = Math.round(((i + 1) / csvRows.length) * 100) + "%";
      try {
        const data = {
          StudentName: CertEngine.smartFormatName(row.StudentName || ""),
          RegisterNumber: row.RegisterNumber || "", Department: row.Department || "",
          CollegeName: row.CollegeName || "", EventName: row.EventName || "",
          CertificateType: row.CertificateType || "Participation", IssueDate: row.IssueDate || "",
          OrganizerName: row.OrganizerName || "", Position: row.Position || "",
          Duration: row.Duration || "", AcademicYear: row.AcademicYear || "",
        };
        await issueCertificate(template, data, row.Attendance);
        ok++;
      } catch (err) {
        skipped.push(`${row.StudentName || "row " + (i + 1)}: ${err.message}`);
      }
      // yield to keep the UI responsive on large batches
      await new Promise((r) => setTimeout(r, 0));
    }
    $("#bulkResult").innerHTML = `<strong>${ok}</strong> generated` +
      (skipped.length ? `, <strong style="color:var(--danger)">${skipped.length}</strong> skipped:<br>` + skipped.slice(0, 10).map(escapeHtml).join("<br>") : ".");
    toast(`Bulk generation complete: ${ok} issued`, "success");
    setTimeout(() => { track.style.display = "none"; bar.style.width = "0%"; }, 600);
  });

  // ================================================================ REPOSITORY
  function renderRepository(query) {
    const certs = CertDB.searchCertificates(query || $("#repoSearch").value);
    const body = $("#repoTableBody");
    $("#repoEmpty").style.display = certs.length ? "none" : "block";
    body.innerHTML = certs
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((c) => `
      <tr data-cert="${c.certificateId}">
        <td class="mono">${c.certificateId}</td>
        <td>${escapeHtml(c.studentName)}</td>
        <td>${escapeHtml(c.eventName)}</td>
        <td>${escapeHtml(c.certificateType)}</td>
        <td>${fmtDate(c.issueDate)}</td>
        <td><span class="badge ${c.status === "revoked" ? "badge-revoked" : "badge-valid"}">${c.status === "revoked" ? "Revoked" : "Valid"}</span></td>
        <td><button class="btn btn-ghost btn-sm" data-view-cert="${c.certificateId}">Open</button></td>
      </tr>`).join("");
    $all("[data-view-cert]", body).forEach((b) => b.addEventListener("click", () => openPreview(CertDB.getCertificate(b.dataset.viewCert))));
  }
  $("#repoSearch").addEventListener("input", (e) => renderRepository(e.target.value));

  // ---- Preview modal
  let previewCert = null;
  async function openPreview(cert) {
    previewCert = cert;
    $("#previewTitle").textContent = `${cert.studentName} — ${cert.eventName}`;
    $("#previewImg").src = cert.previewThumb;
    $("#previewId").textContent = cert.certificateId;
    $("#previewHash").textContent = cert.hash;
    $("#btnRevoke").style.display = cert.status === "revoked" ? "none" : "inline-block";
    renderAuditTrail(cert.certificateId);
    $("#previewModal").classList.add("open");
  }
  function renderAuditTrail(certId) {
    const log = CertDB.listAudit(certId);
    $("#auditTrail").innerHTML = log.length
      ? log.map((l) => `<div style="padding:5px 0;border-bottom:1px solid var(--line);"><span class="tag">${l.action}</span> ${new Date(l.timestamp).toLocaleString()}${l.meta ? " — " + escapeHtml(l.meta) : ""}</div>`).join("")
      : "No activity recorded yet.";
  }

  $all("[data-close]").forEach((b) => b.addEventListener("click", () => $("#previewModal").classList.remove("open")));
  $("#previewModal").addEventListener("click", (e) => { if (e.target.id === "previewModal") e.currentTarget.classList.remove("open"); });

  async function rebuildFullCanvas(cert) {
    const template = currentTemplateById(cert.templateId);
    const qrDataUrl = await CertEngine.generateQrDataUrl(cert.certificateId, VERIFY_URL);
    return CertEngine.renderCertificate({ template, data: cert.mergedData, qrDataUrl });
  }

  $("#btnDownloadPdf").addEventListener("click", async () => {
    if (!previewCert) return;
    toast("Preparing PDF…");
    const canvas = await rebuildFullCanvas(previewCert);
    const pdf = CertEngine.canvasToPdfBlob(canvas);
    pdf.save(`${previewCert.certificateId}.pdf`);
    CertDB.incrementCounter(previewCert.certificateId, "downloadCount");
    CertDB.logAction(previewCert.certificateId, "downloaded");
    renderAuditTrail(previewCert.certificateId);
    toast("Downloaded", "success");
  });

  $("#btnMockEmail").addEventListener("click", () => {
    if (!previewCert) return;
    CertDB.logAction(previewCert.certificateId, "emailed", "Sent as PDF attachment (demo — no SMTP configured)");
    renderAuditTrail(previewCert.certificateId);
    toast(`Certificate emailed to ${previewCert.studentName} (demo)`, "success");
  });

  $("#btnCopyVerifyLink").addEventListener("click", () => {
    if (!previewCert) return;
    const link = `${VERIFY_URL}?id=${encodeURIComponent(previewCert.certificateId)}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    toast("Verification link copied", "success");
  });

  $("#btnReissue").addEventListener("click", async () => {
    if (!previewCert) return;
    if (!confirm("Reissue this certificate using the original data? No new ID will be created.")) return;
    CertDB.logAction(previewCert.certificateId, "reissued");
    renderAuditTrail(previewCert.certificateId);
    toast("Certificate reissued using original data", "success");
  });

  $("#btnRevoke").addEventListener("click", () => {
    if (!previewCert) return;
    const reason = prompt("Reason for revocation:", "Issued in error");
    if (reason === null) return;
    CertDB.revokeCertificate(previewCert.certificateId, reason);
    previewCert = CertDB.getCertificate(previewCert.certificateId);
    $("#btnRevoke").style.display = "none";
    renderAuditTrail(previewCert.certificateId);
    renderRepository();
    toast("Certificate revoked", "success");
  });

  // ================================================================ INIT
  if (!CertDB.listTemplates().length) {
    createDefaultTemplate();
  }
  showView("dashboard");
})();
