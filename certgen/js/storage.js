/**
 * storage.js
 * -----------------------------------------------------------------------
 * Persistence layer for the Certificate Generator Module.
 *
 * This demo runs entirely client-side and uses localStorage as a stand-in
 * database, but every method is written against the same shape a real
 * backend (REST/GraphQL) would return. To wire this module into an actual
 * Campus Event Management System, replace the bodies of the methods below
 * with fetch() calls — nothing else in the app needs to change.
 * -----------------------------------------------------------------------
 */

const DB_KEYS = {
  TEMPLATES: "cgm_templates",
  CERTIFICATES: "cgm_certificates",
  AUDIT: "cgm_audit_log",
  COUNTERS: "cgm_counters",
};

function readTable(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error("Storage read failed for", key, e);
    return [];
  }
}

function writeTable(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error("Storage write failed for", key, e);
    return false;
  }
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

const CertDB = {
  // ---------------------------------------------------------------- Templates
  listTemplates() {
    return readTable(DB_KEYS.TEMPLATES);
  },
  getTemplate(id) {
    return this.listTemplates().find((t) => t.id === id) || null;
  },
  /**
   * Templates are append-only per `groupId` so a certificate that stores an
   * exact `templateId` always renders with the design it was issued under,
   * even after the template is edited later (Certificate Version Control).
   */
  saveTemplate(template) {
    const templates = this.listTemplates();
    const groupId = template.groupId || uid("tplgrp");
    const priorVersions = templates.filter((t) => t.groupId === groupId);
    const version = priorVersions.length
      ? Math.max(...priorVersions.map((t) => t.version)) + 1
      : 1;
    const record = {
      ...template,
      id: uid("tpl"),
      groupId,
      version,
      createdAt: new Date().toISOString(),
    };
    templates.push(record);
    writeTable(DB_KEYS.TEMPLATES, templates);
    return record;
  },
  /** Latest version of every template family, for pickers/grids */
  listLatestTemplates() {
    const templates = this.listTemplates();
    const byGroup = {};
    templates.forEach((t) => {
      if (!byGroup[t.groupId] || t.version > byGroup[t.groupId].version) byGroup[t.groupId] = t;
    });
    return Object.values(byGroup).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  },
  deleteTemplate(groupId) {
    const templates = this.listTemplates().filter((t) => t.groupId !== groupId);
    writeTable(DB_KEYS.TEMPLATES, templates);
  },

  // ------------------------------------------------------------- Certificates
  listCertificates() {
    return readTable(DB_KEYS.CERTIFICATES);
  },
  getCertificate(certId) {
    return this.listCertificates().find((c) => c.certificateId === certId) || null;
  },
  saveCertificate(cert) {
    const certs = this.listCertificates();
    const idx = certs.findIndex((c) => c.certificateId === cert.certificateId);
    if (idx >= 0) certs[idx] = cert;
    else certs.push(cert);
    writeTable(DB_KEYS.CERTIFICATES, certs);
    return cert;
  },
  searchCertificates(query) {
    const q = (query || "").trim().toLowerCase();
    const certs = this.listCertificates();
    if (!q) return certs;
    return certs.filter((c) =>
      [c.certificateId, c.studentName, c.registerNumber, c.eventName, c.department]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(q))
    );
  },
  incrementCounter(certId, field) {
    const cert = this.getCertificate(certId);
    if (!cert) return null;
    cert[field] = (cert[field] || 0) + 1;
    this.saveCertificate(cert);
    return cert;
  },
  revokeCertificate(certId, reason) {
    const cert = this.getCertificate(certId);
    if (!cert) return null;
    cert.status = "revoked";
    cert.revokedReason = reason || "Revoked by administrator";
    this.saveCertificate(cert);
    CertDB.logAction(certId, "revoked", reason);
    return cert;
  },

  // ------------------------------------------------------------------- Audit
  logAction(certId, action, meta) {
    const log = readTable(DB_KEYS.AUDIT);
    log.unshift({
      id: uid("log"),
      certificateId: certId,
      action, // generated | downloaded | emailed | verified | reissued | revoked
      meta: meta || null,
      timestamp: new Date().toISOString(),
    });
    writeTable(DB_KEYS.AUDIT, log.slice(0, 2000)); // cap growth
  },
  listAudit(certId) {
    const log = readTable(DB_KEYS.AUDIT);
    return certId ? log.filter((l) => l.certificateId === certId) : log;
  },

  // ---------------------------------------------------------------- Counters
  nextSequence(scopeKey) {
    let counters;
    try {
      const raw = localStorage.getItem(DB_KEYS.COUNTERS);
      counters = raw ? JSON.parse(raw) : {};
    } catch (e) {
      counters = {};
    }
    if (Array.isArray(counters)) counters = {}; // guard against stale shape
    counters[scopeKey] = (counters[scopeKey] || 0) + 1;
    writeTable(DB_KEYS.COUNTERS, counters);
    return counters[scopeKey];
  },

  // ------------------------------------------------------------------ Utils
  uid,
  wipeAll() {
    Object.values(DB_KEYS).forEach((k) => localStorage.removeItem(k));
  },
};

window.CertDB = CertDB;
