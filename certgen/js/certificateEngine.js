/**
 * certificateEngine.js
 * -----------------------------------------------------------------------
 * Implements: Dynamic Data Engine, Certificate Rendering Engine,
 * QR Code Generator, Digital Signature placement, PDF Generator,
 * and the tamper-detection hash used by the verification page.
 * -----------------------------------------------------------------------
 */

const CertEngine = (() => {
  const CANVAS_W = 1600; // render resolution (landscape, print quality)
  const CANVAS_H = 1131; // ~A4 landscape ratio

  /** Generates a unique, human-readable certificate ID like CERT-2026-CS-000501 */
  function generateCertificateId({ department, year }) {
    const deptCode = (department || "GEN")
      .replace(/[^a-zA-Z]/g, "")
      .slice(0, 4)
      .toUpperCase() || "GEN";
    const y = year || new Date().getFullYear();
    const seq = CertDB.nextSequence(`${y}-${deptCode}`);
    return `CERT-${y}-${deptCode}-${String(seq).padStart(6, "0")}`;
  }

  /** Cleans up free-typed names: trims, collapses spaces, strips invalid symbols, title-cases */
  function smartFormatName(raw) {
    if (!raw) return "";
    const cleaned = raw
      .replace(/[^a-zA-Z.\-'\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }

  /** Replaces {{Field}} placeholders in arbitrary text with participant data */
  function mergeFields(text, data) {
    return (text || "").replace(/{{\s*([\w]+)\s*}}/g, (_, key) => {
      const v = data[key];
      return v === undefined || v === null || v === "" ? `{{${key}}}` : v;
    });
  }

  /** SHA-256 hash of the certificate's canonical data — used for tamper detection */
  async function hashCertificate(payload) {
    const canonical = JSON.stringify(payload, Object.keys(payload).sort());
    const enc = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest("SHA-256", enc);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  /** Loads an image from a data URL / object URL as a Promise */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  /**
   * Renders one certificate onto an offscreen canvas: background + merged
   * text fields + signatures + QR code. Returns the canvas element.
   * `fields` are template field definitions with {x,y,fontSize,align,color,fontFamily}
   * expressed as FRACTIONS of canvas width/height so any template scales cleanly
   * (Responsive scaling requirement).
   */
  async function renderCertificate({ template, data, qrDataUrl }) {
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext("2d");

    // Background
    if (template.backgroundImage) {
      const bg = await loadImage(template.backgroundImage);
      ctx.drawImage(bg, 0, 0, CANVAS_W, CANVAS_H);
    } else {
      ctx.fillStyle = "#FBF9F4";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.strokeStyle = "#B8862B";
      ctx.lineWidth = 10;
      ctx.strokeRect(30, 30, CANVAS_W - 60, CANVAS_H - 60);
    }

    // Text fields (AI Template Alignment: auto-shrink font on overflow)
    (template.fields || []).forEach((field) => {
      const raw = mergeFields(field.text, data);
      let fontSize = field.fontSize || 48;
      const x = field.x * CANVAS_W;
      const y = field.y * CANVAS_H;
      const maxWidth = (field.maxWidthFrac || 0.8) * CANVAS_W;

      ctx.textBaseline = "middle";
      ctx.fillStyle = field.color || "#14213D";

      const family = field.fontFamily || "'Cormorant Garamond', serif";
      const weight = field.fontWeight || "600";
      const style = field.fontStyle || "normal";
      let text = raw;
      ctx.font = `${style} ${weight} ${fontSize}px ${family}`;

      // Overflow handling: shrink until it fits or hits a floor
      while (ctx.measureText(text).width > maxWidth && fontSize > 14) {
        fontSize -= 2;
        ctx.font = `${weight} ${fontSize}px ${family}`;
      }

      ctx.textAlign = field.align || "center";
      ctx.fillText(text, x, y, maxWidth);
    });

    // Signatures
    for (const sig of template.signatures || []) {
      if (!sig.image) continue;
      const img = await loadImage(sig.image);
      const w = (sig.wFrac || 0.16) * CANVAS_W;
      const h = w * (img.height / img.width);
      const x = sig.x * CANVAS_W - w / 2;
      const y = sig.y * CANVAS_H - h / 2;
      ctx.drawImage(img, x, y, w, h);
      if (sig.label) {
        ctx.font = `500 22px 'Inter', sans-serif`;
        ctx.fillStyle = "#45505E";
        ctx.textAlign = "center";
        ctx.fillText(sig.label, sig.x * CANVAS_W, y + h + 28);
      }
    }

    // QR code (bottom-right by convention)
    if (qrDataUrl) {
      const qrImg = await loadImage(qrDataUrl);
      const qrSize = 0.09 * CANVAS_W;
      ctx.drawImage(qrImg, CANVAS_W - qrSize - 60, CANVAS_H - qrSize - 60, qrSize, qrSize);
    }

    return canvas;
  }

  /** Generates a QR code data URL pointing at a verification URL or directly at a payload URL. */
  function generateQrDataUrl(certificateIdOrUrl, verifyBaseUrl) {
    return new Promise((resolve, reject) => {
      const container = document.createElement("div");
      const url = verifyBaseUrl
        ? `${verifyBaseUrl}?id=${encodeURIComponent(certificateIdOrUrl)}`
        : certificateIdOrUrl;
      // eslint-disable-next-line no-undef
      new QRCode(container, {
        text: url,
        width: 256,
        height: 256,
        correctLevel: QRCode.CorrectLevel.M,
      });
      // qrcodejs renders async onto an <img> or <canvas> inside container
      setTimeout(() => {
        const img = container.querySelector("img");
        const cnv = container.querySelector("canvas");
        if (img && img.src) resolve(img.src);
        else if (cnv) resolve(cnv.toDataURL("image/png"));
        else reject(new Error("QR generation failed"));
      }, 60);
    });
  }

  /** Wraps a rendered canvas into a print-quality landscape PDF via jsPDF */
  function canvasToPdfBlob(canvas) {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgData = canvas.toDataURL("image/jpeg", 0.95);
    pdf.addImage(imgData, "JPEG", 0, 0, pageW, pageH);
    return pdf;
  }

  return {
    generateCertificateId,
    smartFormatName,
    mergeFields,
    hashCertificate,
    renderCertificate,
    generateQrDataUrl,
    canvasToPdfBlob,
    CANVAS_W,
    CANVAS_H,
  };
})();

window.CertEngine = CertEngine;
