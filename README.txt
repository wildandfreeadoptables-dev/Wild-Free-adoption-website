WILD & FREE — SIMPLE ADOPTION PORTAL

Files included:
- index.html: public Adopt and List an Animal page
- script.js: public listing fetch, filters, submission form
- style.css: shared public/admin styling
- admin.html: admin login and management dashboard
- Code.gs: Google Apps Script backend

USER IMAGE ASSETS TO ADD
Place these two files beside index.html and admin.html:
- logo.png (your existing Wild & Free logo)
- qr.png (your listing fee payment QR)

IMPORTANT
1. Code.gs is the corrected backend source. It preserves the existing Script Properties/database IDs.
2. Do not run setAdoptionAdminPassword() unless intentionally changing the admin password. The temporary password variable is blank by design.
3. If the existing Apps Script deployment is already active, paste the corrected Code.gs into the project, save, then deploy a new version of the existing web app. Do not create a new spreadsheet or photo folder.
4. Existing public endpoint is retained in index/script/admin files.
5. Admin-created animal records default to Approved and Not Required payment. Public listings stay Pending until payment is verified and approved.
6. Payment must be manually checked in the actual payment account before clicking Verify ₹49 payment.

No domain/hosting changes are included.
