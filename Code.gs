
/* =========================================================
   WILD & FREE ADOPTION PORTAL
   Simplified backend with manual payment verification.
   Public submissions: name, age and UPI reference are optional.
   Admin actions require a valid session.
========================================================= */

const APP = {
  SHEET_NAME: 'Animals',
  PHOTO_FOLDER_NAME: 'Wild & Free Adoption Photos',
  SESSION_SECONDS: 21600,
  MAX_PHOTO_BYTES: 5 * 1024 * 1024,
  MAX_PHOTOS: 2,
  LISTING_FEE: 49,

  HEADERS: [
    'Animal_ID', 'Name', 'Species', 'Age', 'Gender', 'Location',
    'Description', 'Photo_URL', 'Photo_File_ID', 'Status', 'Published',
    'Created_At', 'Updated_At', 'Photo2_URL', 'Photo2_File_ID',
    'Health_Condition', 'Vaccination_Status', 'Sterilisation_Status',
    'Temperament', 'Special_Care', 'Review_Status', 'Lister_Name',
    'Lister_Phone', 'Lister_Email', 'Listing_Payment_Reference',
    'Listing_Payment_Status', 'Listing_Payment_Amount'
  ]
};


/* =========================================================
   INITIAL SETUP
========================================================= */

function setupAdoptionBackend() {
  const props = PropertiesService.getScriptProperties();

  let spreadsheetId = props.getProperty('WF_ADOPTION_SHEET_ID');
  let folderId = props.getProperty('WF_ADOPTION_PHOTO_FOLDER_ID');

  const ss = spreadsheetId
    ? SpreadsheetApp.openById(spreadsheetId)
    : SpreadsheetApp.create('Wild & Free Adoption Database');

  if (!spreadsheetId) {
    props.setProperty('WF_ADOPTION_SHEET_ID', ss.getId());
  }

  const sheet = ss.getSheetByName(APP.SHEET_NAME) ||
    ss.insertSheet(APP.SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(APP.HEADERS);
    sheet.setFrozenRows(1);
  } else {
    const existing = sheet
      .getRange(1, 1, 1, sheet.getLastColumn())
      .getValues()[0]
      .map(String);

    APP.HEADERS.forEach(h => {
      if (!existing.includes(h)) {
        sheet.getRange(1, sheet.getLastColumn() + 1).setValue(h);
        existing.push(h);
      }
    });
  }

  if (!folderId) {
    folderId = DriveApp.createFolder(APP.PHOTO_FOLDER_NAME).getId();
    props.setProperty('WF_ADOPTION_PHOTO_FOLDER_ID', folderId);
  }

  if (!props.getProperty('WF_ADOPTION_ADMIN_EMAIL')) {
    props.setProperty(
      'WF_ADOPTION_ADMIN_EMAIL',
      Session.getEffectiveUser().getEmail() || ''
    );
  }

  Logger.log('Setup checked; existing data and login properties preserved.');
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Photo folder ID: ' + folderId);
}


/* =========================================================
   ADMIN PASSWORD SETUP
========================================================= */

function setAdoptionAdminPassword() {
  const TEMP_PASSWORD = '';

  if (!TEMP_PASSWORD || TEMP_PASSWORD.length < 12) {
    throw new Error('Only run when intentionally setting a new password.');
  }

  const salt = Utilities.getUuid() + Utilities.getUuid();

  PropertiesService.getScriptProperties().setProperties({
    WF_ADOPTION_ADMIN_SALT: salt,
    WF_ADOPTION_ADMIN_HASH: sha256Hex_(salt + TEMP_PASSWORD)
  });

  Logger.log('Password hash saved.');
}


/* =========================================================
   GET REQUEST
========================================================= */

function doGet(e) {
  const action =
    (e && e.parameter && e.parameter.action) || 'publicAnimals';

  if (action !== 'publicAnimals') {
    return json_({ ok: false, error: 'Unknown GET action' });
  }

  return json_({ ok: true, animals: getAnimals_(false) });
}


/* =========================================================
   POST REQUEST ROUTER
========================================================= */

function doPost(e) {
  try {
    const body = JSON.parse(
      (e && e.postData && e.postData.contents) || '{}'
    );

    const action = String(body.action || '');

    if (action === 'login') {
      return json_(login_(body.email, body.password));
    }

    if (action === 'publicAnimals') {
      return json_({ ok: true, animals: getAnimals_(false) });
    }

    if (action === 'submitAnimal') {
      return json_(submitPublicAnimal_(body));
    }

    requireSession_(body.token);

    if (action === 'listAdmin') {
      return json_({ ok: true, animals: getAnimals_(true) });
    }

    if (action === 'saveAnimal') {
      return json_(saveAnimal_(body));
    }

    if (action === 'setStatus') {
      return json_(setStatus_(body));
    }

    if (action === 'reviewSubmission') {
      return json_(reviewSubmission_(body));
    }

    if (action === 'verifyListingPayment') {
      return json_(verifyListingPayment_(body));
    }

    if (action === 'deleteAnimal') {
      return json_(deleteAnimal_(body.id));
    }

    return json_({ ok: false, error: 'Unknown action' });

  } catch (err) {
    return json_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}


/* =========================================================
   ADMIN LOGIN
========================================================= */

function login_(email, password) {
  const props = PropertiesService.getScriptProperties();

  const adminEmail = String(
    props.getProperty('WF_ADOPTION_ADMIN_EMAIL') || ''
  ).trim().toLowerCase();

  const salt = props.getProperty('WF_ADOPTION_ADMIN_SALT') || '';
  const expected = props.getProperty('WF_ADOPTION_ADMIN_HASH') || '';

  if (!adminEmail || !salt || !expected) {
    return {
      ok: false,
      error: 'Admin setup incomplete. Check Script Properties.'
    };
  }

  if (
    String(email || '').trim().toLowerCase() !== adminEmail ||
    sha256Hex_(salt + String(password || '')) !== expected
  ) {
    return { ok: false, error: 'Incorrect email or password.' };
  }

  const token = Utilities.getUuid() + Utilities.getUuid();

  CacheService.getScriptCache().put(
    'WFAD_SESSION_' + token,
    '1',
    APP.SESSION_SECONDS
  );

  return {
    ok: true,
    token: token,
    expiresIn: APP.SESSION_SECONDS
  };
}


function requireSession_(token) {
  if (
    !token ||
    CacheService.getScriptCache().get('WFAD_SESSION_' + token) !== '1'
  ) {
    throw new Error('Session expired. Please log in again.');
  }
}


/* =========================================================
   PUBLIC SUBMISSION
   Name, age and UPI reference are optional.
========================================================= */

function submitPublicAnimal_(body) {
  if (String(body.website || '').trim()) {
    throw new Error('Submission could not be accepted.');
  }

  if (body.consent !== true) {
    throw new Error('Please confirm permission to share these details.');
  }

  if (body.paymentConfirmation !== true) {
    throw new Error('Please confirm that the listing fee has been paid.');
  }

  // Optional UPI reference.
  const reference = String(body.paymentReference || '').trim();

  if (reference && (reference.length < 6 || reference.length > 50)) {
    throw new Error('UPI reference must be 6–50 characters, or left blank.');
  }

  const listerName = String(body.listerName || '').trim();
  const listerPhone = String(body.listerPhone || '').trim();
  const listerEmail = String(body.listerEmail || '').trim();

  if (listerName.length < 2 || listerName.length > 80) {
    throw new Error('Please enter your name (2–80 characters).');
  }

  const digits = listerPhone.replace(/\D/g, '');

  if (digits.length < 10 || digits.length > 15) {
    throw new Error('Please enter a valid contact number.');
  }

  if (
    listerEmail &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(listerEmail)
  ) {
    throw new Error('Please enter a valid email address.');
  }

  const cache = CacheService.getScriptCache();

  const rateKey = 'WFAD_PUBLIC_SUBMIT_' +
    sha256Hex_(digits).slice(0, 32);

  if (cache.get(rateKey)) {
    throw new Error(
      'A submission from this number was received recently. Please try again later.'
    );
  }

  // Check duplicates only when a reference was provided.
  if (reference && paymentReferenceExists_(reference)) {
    throw new Error(
      'This transaction reference has already been submitted. Please check it and contact the admin if needed.'
    );
  }

  const photos = Array.isArray(body.photos) ? body.photos : [];

  if (photos.length < 1 || photos.length > APP.MAX_PHOTOS) {
    throw new Error('Upload one or two photos.');
  }

  const result = saveAnimal_({
    name: body.name,
    species: body.species,
    age: body.age,
    gender: body.gender,
    location: body.location,
    description: body.description,
    status: 'available',
    published: false,
    reviewStatus: 'Pending',
    listerName: listerName,
    listerPhone: listerPhone,
    listerEmail: listerEmail,
    photos: photos,
    listingPaymentReference: reference,
    listingPaymentStatus: 'Pending',
    listingPaymentAmount: APP.LISTING_FEE
  }, true); // Allow blank name and age for public submissions.

  cache.put(rateKey, '1', 3600);

  return {
    ok: true,
    message: 'Submission received for review.',
    id: result.animal.id
  };
}


/* =========================================================
   DUPLICATE UPI REFERENCE CHECK
========================================================= */

function paymentReferenceExists_(reference) {
  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const rows = sheet.getDataRange().getValues();

  const refCol = headers.indexOf('Listing_Payment_Reference');
  const target = String(reference).trim().toLowerCase();

  return rows.slice(1).some(row =>
    String(row[refCol] || '').trim().toLowerCase() === target
  );
}


/* =========================================================
   SAVE / EDIT ANIMAL
   Public submissions may have blank name and age.
   Admin saves still require name and age.
========================================================= */

function saveAnimal_(body, allowOptionalPublicFields) {
  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const rows = sheet.getDataRange().getValues();

  const id = String(body.id || '').trim() ||
    ('WF-' + Utilities.getUuid().slice(0, 8).toUpperCase());

  const idCol = headers.indexOf('Animal_ID');

  const rowIndex = rows.findIndex((r, i) =>
    i > 0 && String(r[idCol]) === id
  );

  const oldRow = rowIndex > 0 ? rows[rowIndex] : null;
  const old = oldRow ? rowToObject_(headers, oldRow) : null;

  const merged = Object.assign({}, old || {}, body);

  if (old && body.published === undefined) {
    merged.published = old.Published;
  }

  if (old && body.reviewStatus === undefined) {
    merged.reviewStatus = old.Review_Status;
  }

  const data = validateAnimal_(merged, allowOptionalPublicFields === true);

  let photo1 = {
    url: old ? old.Photo_URL : '',
    id: old ? old.Photo_File_ID : ''
  };

  let photo2 = {
    url: old ? old.Photo2_URL : '',
    id: old ? old.Photo2_File_ID : ''
  };

  const incoming = Array.isArray(body.photos) ? body.photos : [];

  if (incoming.length > APP.MAX_PHOTOS) {
    throw new Error('Maximum 2 photos per animal.');
  }

  let savedPhotos = [];

  if (incoming.length) {
    try {
      incoming.forEach(p => {
        if (p && p.data) savedPhotos.push(savePhoto_(p));
      });

      if (!savedPhotos.length) {
        throw new Error('Selected photos could not be read.');
      }

      photo1 = savedPhotos[0] || { url: '', id: '' };
      photo2 = savedPhotos[1] || { url: '', id: '' };

    } catch (uploadErr) {
      savedPhotos.forEach(p => trashPhoto_(p.id));
      throw uploadErr;
    }

  } else if (!old || !photo1.url) {
    throw new Error('Please select at least one photo.');
  }

  const now = new Date();

  const rec = {
    Animal_ID: id,
    Name: data.name,
    Species: data.species,
    Age: data.age,
    Gender: data.gender,
    Location: data.location,
    Description: data.description,
    Photo_URL: photo1.url,
    Photo_File_ID: photo1.id,
    Status: data.status,
    Published: data.published,
    Created_At: old ? old.Created_At : now,
    Updated_At: now,
    Photo2_URL: photo2.url,
    Photo2_File_ID: photo2.id,
    Health_Condition: data.healthCondition,
    Vaccination_Status: data.vaccinationStatus,
    Sterilisation_Status: data.sterilisationStatus,
    Temperament: data.temperament,
    Special_Care: data.specialCare,
    Review_Status: String(
      body.reviewStatus !== undefined
        ? body.reviewStatus
        : (old && old.Review_Status) || 'Approved'
    ),
    Lister_Name: String(
      body.listerName !== undefined
        ? body.listerName
        : (old && old.Lister_Name) || ''
    ),
    Lister_Phone: String(
      body.listerPhone !== undefined
        ? body.listerPhone
        : (old && old.Lister_Phone) || ''
    ),
    Lister_Email: String(
      body.listerEmail !== undefined
        ? body.listerEmail
        : (old && old.Lister_Email) || ''
    ),
    Listing_Payment_Reference: String(
      body.listingPaymentReference !== undefined
        ? body.listingPaymentReference
        : (old && old.Listing_Payment_Reference) || ''
    ),
    Listing_Payment_Status: String(
      body.listingPaymentStatus !== undefined
        ? body.listingPaymentStatus
        : (old && old.Listing_Payment_Status) ||
          (body.listerName ? 'Pending' : 'Not Required')
    ),
    Listing_Payment_Amount: Number(
      body.listingPaymentAmount !== undefined
        ? body.listingPaymentAmount
        : (old && old.Listing_Payment_Amount) ||
          (body.listerName ? APP.LISTING_FEE : 0)
    )
  };

  const record = headers.map(h =>
    rec[h] !== undefined ? rec[h] : (old ? old[h] : '')
  );

  try {
    if (oldRow) {
      sheet.getRange(rowIndex + 1, 1, 1, headers.length)
        .setValues([record]);
    } else {
      sheet.appendRow(record);
    }

  } catch (writeErr) {
    savedPhotos.forEach(p => trashPhoto_(p.id));
    throw writeErr;
  }

  if (incoming.length && old) {
    trashPhoto_(old.Photo_File_ID);
    trashPhoto_(old.Photo2_File_ID);
  }

  return {
    ok: true,
    animal: objectToAnimal_(rec)
  };
}


/* =========================================================
   VALIDATE ANIMAL
========================================================= */

function validateAnimal_(b, allowOptionalNameAndAge) {
  const species = String(b.species || '').toLowerCase();
  const gender = String(b.gender || 'Unknown');

  const name = String(b.name || '').trim();
  const age = String(b.age || '').trim();

  if (!allowOptionalNameAndAge && !name) {
    throw new Error('Animal name required.');
  }

  if (!['dog', 'cat'].includes(species)) {
    throw new Error('Species must be Dog or Cat.');
  }

  if (!allowOptionalNameAndAge && !age) {
    throw new Error('Age required.');
  }

  if (!['Male', 'Female', 'Unknown'].includes(gender)) {
    throw new Error('Invalid gender.');
  }

  return {
    name: name.slice(0, 60),
    species: species,
    age: age.slice(0, 40),
    gender: gender,
    location: String(b.location || '').trim().slice(0, 100),
    description: String(b.description || '').trim().slice(0, 1500),
    status: b.status === 'adopted' ? 'adopted' : 'available',
    published: b.published !== false && b.published !== 'false',
    healthCondition: String(b.healthCondition || b.Health_Condition || '').trim(),
    vaccinationStatus: String(b.vaccinationStatus || b.Vaccination_Status || '').trim(),
    sterilisationStatus: String(b.sterilisationStatus || b.Sterilisation_Status || '').trim(),
    temperament: String(b.temperament || b.Temperament || '').trim(),
    specialCare: String(b.specialCare || b.Special_Care || '').trim()
  };
}


/* =========================================================
   PHOTO UPLOAD
========================================================= */

function savePhoto_(photo) {
  const data = String(photo.data || '');

  const match = data.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) {
    throw new Error('Use a valid JPG, PNG or WebP photo.');
  }

  const mime = match[1].toLowerCase();
  const bytes = Utilities.base64Decode(match[2]);

  if (bytes.length > APP.MAX_PHOTO_BYTES) {
    throw new Error('Each photo must be 5 MB or less.');
  }

  const ext = mime.split('/')[1].replace('jpeg', 'jpg');

  const folderId = PropertiesService.getScriptProperties()
    .getProperty('WF_ADOPTION_PHOTO_FOLDER_ID');

  if (!folderId) {
    throw new Error('Photo folder is not configured.');
  }

  const file = DriveApp.getFolderById(folderId).createFile(
    Utilities.newBlob(
      bytes,
      mime,
      'animal-' + Utilities.getUuid() + '.' + ext
    )
  );

  file.setSharing(
    DriveApp.Access.ANYONE_WITH_LINK,
    DriveApp.Permission.VIEW
  );

  return {
    id: file.getId(),
    url: 'https://drive.google.com/thumbnail?id=' +
      encodeURIComponent(file.getId()) + '&sz=w1200'
  };
}


/* =========================================================
   STATUS / PUBLISHING
========================================================= */

function setStatus_(body) {
  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const values = sheet.getDataRange().getValues();

  const idx = headers.indexOf('Animal_ID');

  const ri = values.findIndex((r, i) =>
    i > 0 && String(r[idx]) === String(body.id)
  );

  if (ri < 1) throw new Error('Animal not found.');

  const publishedCol = headers.indexOf('Published');
  const existingPublished = values[ri][publishedCol];

  const published = body.published === undefined
    ? existingPublished
    : (body.published !== false && body.published !== 'false');

  sheet.getRange(ri + 1, headers.indexOf('Status') + 1)
    .setValue(body.status === 'adopted' ? 'adopted' : 'available');

  sheet.getRange(ri + 1, publishedCol + 1).setValue(published);

  sheet.getRange(ri + 1, headers.indexOf('Updated_At') + 1)
    .setValue(new Date());

  return { ok: true };
}


/* =========================================================
   VERIFY LISTING PAYMENT
   UPI reference is optional.
   Admin may manually verify without a reference.
========================================================= */

function verifyListingPayment_(body) {
  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const values = sheet.getDataRange().getValues();

  const idCol = headers.indexOf('Animal_ID');

  const row = values.findIndex((r, i) =>
    i > 0 && String(r[idCol]) === String(body.id)
  );

  if (row < 1) throw new Error('Submission not found.');

  const obj = rowToObject_(headers, values[row]);

  if (!String(obj.Lister_Name || '').trim()) {
    throw new Error('This is not a public paid listing.');
  }

  if (String(obj.Review_Status || '') !== 'Pending') {
    throw new Error('Payment verification is only available for pending submissions.');
  }

  if (String(obj.Listing_Payment_Status || '') === 'Verified') {
    throw new Error('Payment is already marked Verified.');
  }

  // Reference is intentionally NOT required.
  // Admin must manually confirm the actual payment before verifying.

  sheet.getRange(row + 1, headers.indexOf('Listing_Payment_Status') + 1)
    .setValue('Verified');

  sheet.getRange(row + 1, headers.indexOf('Listing_Payment_Amount') + 1)
    .setValue(APP.LISTING_FEE);

  sheet.getRange(row + 1, headers.indexOf('Updated_At') + 1)
    .setValue(new Date());

  return {
    ok: true,
    message: 'Payment marked Verified. Ensure the actual payment was checked.'
  };
}


/* =========================================================
   APPROVE / REJECT SUBMISSION
========================================================= */

function reviewSubmission_(body) {
  const decision = String(body.decision || '');

  if (!['Approved', 'Rejected'].includes(decision)) {
    throw new Error('Invalid review decision.');
  }

  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const rows = sheet.getDataRange().getValues();

  const idIndex = headers.indexOf('Animal_ID');

  const ri = rows.findIndex((r, i) =>
    i > 0 && String(r[idIndex]) === String(body.id)
  );

  if (ri < 1) throw new Error('Submission not found.');

  const obj = rowToObject_(headers, rows[ri]);

  if (
    decision === 'Approved' &&
    String(obj.Lister_Name || '').trim() &&
    String(obj.Listing_Payment_Status || '') !== 'Verified'
  ) {
    throw new Error(
      'Cannot approve: listing payment must be Verified first.'
    );
  }

  sheet.getRange(ri + 1, headers.indexOf('Review_Status') + 1)
    .setValue(decision);

  sheet.getRange(ri + 1, headers.indexOf('Published') + 1)
    .setValue(decision === 'Approved');

  if (decision === 'Approved') {
    sheet.getRange(ri + 1, headers.indexOf('Status') + 1)
      .setValue('available');
  }

  sheet.getRange(ri + 1, headers.indexOf('Updated_At') + 1)
    .setValue(new Date());

  return { ok: true, message: decision + ' successfully.' };
}


/* =========================================================
   DELETE ANIMAL
========================================================= */

function deleteAnimal_(id) {
  if (!id) throw new Error('Animal ID missing.');

  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const rows = sheet.getDataRange().getValues();

  const idx = headers.indexOf('Animal_ID');

  const ri = rows.findIndex((r, i) =>
    i > 0 && String(r[idx]) === String(id)
  );

  if (ri < 1) throw new Error('Animal not found.');

  const obj = rowToObject_(headers, rows[ri]);

  sheet.deleteRow(ri + 1);

  trashPhoto_(obj.Photo_File_ID);
  trashPhoto_(obj.Photo2_File_ID);

  return { ok: true };
}


/* =========================================================
   GET ANIMALS
========================================================= */

function getAnimals_(admin) {
  const sheet = getSheet_();
  const headers = getHeaders_(sheet);
  const rows = sheet.getDataRange().getValues();

  if (rows.length < 2) return [];

  return rows.slice(1)
    .filter(r => r[headers.indexOf('Animal_ID')])
    .map(r => {
      const raw = rowToObject_(headers, r);
      const a = objectToAnimal_(raw);

      if (admin) {
        a.listerName = String(raw.Lister_Name || '');
        a.listerPhone = String(raw.Lister_Phone || '');
        a.listerEmail = String(raw.Lister_Email || '');
        a.listingPaymentReference =
          String(raw.Listing_Payment_Reference || '');
        a.listingPaymentStatus =
          String(raw.Listing_Payment_Status || 'Not Provided');
        a.listingPaymentAmount =
          Number(raw.Listing_Payment_Amount || 0);
      }

      return a;
    })
    .filter(a =>
      admin ||
      (
        a.status === 'available' &&
        a.published &&
        a.reviewStatus !== 'Pending' &&
        a.reviewStatus !== 'Rejected'
      )
    );
}


/* =========================================================
   HELPERS
========================================================= */

function rowToObject_(headers, row) {
  const o = {};
  headers.forEach((h, i) => o[h] = row[i]);
  return o;
}


function objectToAnimal_(o) {
  const id1 = String(o.Photo_File_ID || '');
  const id2 = String(o.Photo2_File_ID || '');

  const p1 = id1
    ? 'https://drive.google.com/thumbnail?id=' +
      encodeURIComponent(id1) + '&sz=w1200'
    : '';

  const p2 = id2
    ? 'https://drive.google.com/thumbnail?id=' +
      encodeURIComponent(id2) + '&sz=w1200'
    : '';

  return {
    id: String(o.Animal_ID || ''),
    name: String(o.Name || ''),
    species: String(o.Species || '').toLowerCase(),
    age: String(o.Age || ''),
    gender: String(o.Gender || ''),
    location: String(o.Location || ''),
    description: String(o.Description || ''),
    image: p1,
    images: [p1, p2].filter(Boolean),
    status: String(o.Status || 'available'),
    published: o.Published === true ||
      String(o.Published).toLowerCase() === 'true',
    reviewStatus: String(o.Review_Status || ''),
    healthCondition: String(o.Health_Condition || ''),
    vaccinationStatus: String(o.Vaccination_Status || ''),
    sterilisationStatus: String(o.Sterilisation_Status || ''),
    temperament: String(o.Temperament || ''),
    specialCare: String(o.Special_Care || '')
  };
}


function trashPhoto_(id) {
  if (!id) return;

  try {
    DriveApp.getFileById(String(id)).setTrashed(true);
  } catch (e) {}
}


function getHeaders_(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0]
    .map(String);
}


function getSheet_() {
  const id = PropertiesService.getScriptProperties()
    .getProperty('WF_ADOPTION_SHEET_ID');

  if (!id) {
    throw new Error(
      'Backend not initialized; run setupAdoptionBackend only if needed.'
    );
  }

  const sheet = SpreadsheetApp.openById(id)
    .getSheetByName(APP.SHEET_NAME);

  if (!sheet) throw new Error('Animals sheet missing.');

  return sheet;
}


function sha256Hex_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8
  );

  return bytes.map(b =>
    ('0' + (b & 255).toString(16)).slice(-2)
  ).join('');
}


function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


/* =========================================================
   DIAGNOSTIC
========================================================= */

function diagnoseAdoptionDatabase() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('WF_ADOPTION_SHEET_ID');

  if (!id) {
    Logger.log('ERROR: Spreadsheet ID property missing.');
    return;
  }

  const ss = SpreadsheetApp.openById(id);
  const sheet = ss.getSheetByName(APP.SHEET_NAME);

  Logger.log('Spreadsheet name: ' + ss.getName());
  Logger.log('Spreadsheet URL: ' + ss.getUrl());
  Logger.log('Animals sheet exists: ' + Boolean(sheet));

  if (sheet) {
    Logger.log('Rows: ' + sheet.getLastRow());
    Logger.log('Columns: ' + sheet.getLastColumn());

    if (sheet.getLastRow()) {
      Logger.log('Headers: ' + JSON.stringify(
        sheet.getRange(1, 1, 1, sheet.getLastColumn())
          .getValues()[0]
      ));
    }
  }

  Logger.log('Photo folder property exists: ' +
    Boolean(props.getProperty('WF_ADOPTION_PHOTO_FOLDER_ID')));

  Logger.log('Admin email property exists: ' +
    Boolean(props.getProperty('WF_ADOPTION_ADMIN_EMAIL')));
}
