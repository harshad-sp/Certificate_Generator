# Certificate Generator Module

A standalone, front-end reference implementation of the Certificate Generator
Module described in the spec: template management, dynamic data merging,
QR-coded verification, digital signatures, PDF generation, a searchable
repository, and an audit trail.

## Running it

No build step. Open `index.html` in a browser (or serve the folder with any
static file server — needed for the Google Fonts / CDN library requests to
resolve reliably):

```bash
cd certgen
python3 -m http.server 8080
# then visit http://localhost:8080
```

## What's implemented

| Spec section | Where |
|---|---|
| Template Manager (upload, edit, delete, preview, versioning, backgrounds) | `Templates` view, `js/app.js` editor, `CertDB.saveTemplate` (append-only versioning) |
| Dynamic Data Engine (`{{Field}}` merge) | `CertEngine.mergeFields` |
| Rendering Engine (fonts, alignment, responsive scaling, logo/signature placement) | `CertEngine.renderCertificate` — fields are stored as *fractions* of canvas size so any background resolution scales correctly |
| QR Code Generator | `CertEngine.generateQrDataUrl` (qrcodejs), points at `verify.html?id=…` |
| Digital Signature Manager | Template editor "Signatures" panel — drag-placed transparent PNGs |
| PDF Generator | `CertEngine.canvasToPdfBlob` (jsPDF), landscape, print-quality |
| Certificate Repository | `Repository` view — search, preview, download, email (mocked), reissue, revoke |
| Unique Certificate ID | `CertEngine.generateCertificateId` → `CERT-<year>-<dept>-<seq>` |
| QR verification page | `verify.html` — public, no login required |
| Bulk generation | `Generate` view, CSV upload via PapaParse |
| Smart name formatting | `CertEngine.smartFormatName` |
| AI-style template alignment | `renderCertificate`'s auto-shrink-on-overflow loop |
| Tamper detection | SHA-256 hash of the merged data, recomputed and compared at verify time (`CertEngine.hashCertificate`) |
| Auto eligibility detection | Attendance ≥ 80% check in `issueCertificate` |
| Certificate analytics | `Dashboard` view |
| Audit trail | `CertDB.logAction` / `CertDB.listAudit` |
| Certificate version control | Templates are append-only per `groupId`; a certificate stores the exact template version it was issued under, so later template edits never alter already-issued certificates |

## What's stubbed for the demo, and how to make it production-ready

This module is intentionally **backend-less** so it can be dropped into any
environment and inspected end to end. To wire it into a real Campus Event
Management System:

1. **Storage** — `js/storage.js` currently wraps `localStorage`. Every method
   (`saveTemplate`, `getCertificate`, `searchCertificates`, `logAction`, …) is
   already shaped like an API client; swap the internals for `fetch()` calls
   against your backend and nothing else in the app needs to change.
2. **Cloud storage of PDFs** — the demo re-renders the certificate PDF
   on-demand from the stored template + merged data (deterministic), rather
   than storing a binary blob. In production, upload the generated PDF to
   S3/GCS on issue and store the object URL instead.
3. **Email delivery** — `Email to student` in the repository is a mocked
   action that only writes an audit-log entry. Point it at your transactional
   email provider (SES, SendGrid, etc.) with the rendered PDF as an
   attachment.
4. **Digital signature / blockchain anchoring** — the SHA-256 hash produced
   for every certificate is already a suitable input to anchor on a
   blockchain or to sign with an institutional key pair; the demo verifies it
   locally instead of against a chain.
5. **Auth** — template management and generation should sit behind
   staff/admin auth in production; `verify.html` should remain public.
6. **Digital badges / social sharing** — the certificate record already
   carries everything (`hash`, `certificateId`, verification URL) needed to
   generate an Open Badges–style credential or a LinkedIn "Add to profile"
   link; add that serialization step where noted above.

## File map

```
certgen/
├── index.html          Main application (dashboard, templates, generate, repository)
├── verify.html          Public certificate verification page (QR destination)
├── css/style.css        Design system
├── js/storage.js        Persistence layer (swap for a real API)
├── js/certificateEngine.js   ID generation, rendering, QR, hashing, PDF export
└── js/app.js             UI wiring
```
