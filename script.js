
const API_URL = 'https://script.google.com/macros/s/AKfycbz535cfygBLSBHX6IvMQPgjy4d0ONNnKiwPvzSRWLxA28uxkp3jjusiArJRqfGNx1Wcvw/exec';
const animalGrid = document.getElementById('animalGrid');
let currentFilter = 'all';

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function photoUrls(animal) {
  let list = Array.isArray(animal.images) ? animal.images : [];
  if (!list.length && animal.image) list = [animal.image];
  return list.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
}

function renderAnimals(animals) {
  const visible = animals.filter(a =>
    currentFilter === 'all' ||
    String(a.species).toLowerCase() === currentFilter
  );

  if (!visible.length) {
    animalGrid.innerHTML =
      '<p class="empty-state">No animals are currently listed in this category.</p>';
    return;
  }

  animalGrid.innerHTML = visible.map(a => {
    const pics = photoUrls(a);
    const img = pics[0] || '';

    return `<article class="animal-card">
      ${img ? `<img loading="lazy" src="${escapeHTML(img)}" alt="${escapeHTML(a.name || 'Animal')}" onerror="this.style.display='none'">` : ''}
      <div class="animal-card-body">
        <h3>${escapeHTML(a.name || 'Animal')}</h3>
        <div class="animal-meta">
          ${escapeHTML(a.species || '')} ·
          ${escapeHTML(a.age || 'Age unknown')} ·
          ${escapeHTML(a.gender || '')}
        </div>
        <div class="animal-description">${escapeHTML(a.description || '')}</div>
        ${a.location ? `<p class="animal-location">📍 ${escapeHTML(a.location)}</p>` : ''}
        <a class="animal-contact"
          href="https://wa.me/919957641865?text=${encodeURIComponent('Hello, I am interested in adopting ' + (a.name || 'this animal') + '.')}"
          target="_blank" rel="noopener">
          Enquire about adoption
        </a>
      </div>
    </article>`;
  }).join('');
}

async function loadAnimals() {
  try {
    const r = await fetch(API_URL, { cache: 'no-store' });
    const data = await r.json();

    if (!data.ok) throw new Error(data.error || 'Could not load listings');

    renderAnimals(data.animals || []);
  } catch (e) {
    animalGrid.innerHTML =
      '<p class="empty-state">Unable to load animals right now. Please try again later.</p>';
  }
}

document.querySelectorAll('.filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter || 'all';
    loadAnimals();
  });
});

const form = document.getElementById('publicListingForm');
const message = document.getElementById('publicFormMessage');
const submitBtn = document.getElementById('publicSubmitButton');

function readFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve({ name: file.name, data: fr.result });
    fr.onerror = () => reject(new Error('Could not read photo'));
    fr.readAsDataURL(file);
  });
}

form.addEventListener('submit', async e => {
  e.preventDefault();

  message.className = 'form-message';
  message.textContent = '';

  const photos = [...document.getElementById('publicPhotos').files];

  if (!photos.length || photos.length > 2) {
    message.className = 'form-message err';
    message.textContent = 'Please select 1 or 2 photos.';
    return;
  }

  if (photos.some(f => f.size > 5 * 1024 * 1024)) {
    message.className = 'form-message err';
    message.textContent = 'Each photo must be 5 MB or less.';
    return;
  }

  if (photos.some(f => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))) {
    message.className = 'form-message err';
    message.textContent = 'Please use JPG, PNG or WebP images.';
    return;
  }

  // UPI reference is optional. If provided, validate it.
  const ref = document.getElementById('paymentReference').value.trim();

  if (ref && (ref.length < 6 || ref.length > 50)) {
    message.className = 'form-message err';
    message.textContent = 'UPI reference must be 6–50 characters, or left blank.';
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting…';

  try {
    const body = {
      action: 'submitAnimal',
      name: document.getElementById('publicName').value.trim(),
      species: document.getElementById('publicSpecies').value,
      age: document.getElementById('publicAge').value.trim(),
      gender: document.getElementById('publicGender').value,
      location: document.getElementById('publicLocation').value.trim(),
      description: document.getElementById('publicDescription').value.trim(),
      listerName: document.getElementById('listerName').value.trim(),
      listerPhone: document.getElementById('listerPhone').value.trim(),
      listerEmail: document.getElementById('listerEmail').value.trim(),
      paymentReference: ref,
      paymentConfirmation: document.getElementById('paymentConfirmation').checked,
      consent: document.getElementById('publicConsent').checked,
      website: document.getElementById('website').value,
      photos: await Promise.all(photos.map(readFile))
    };

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });

    const result = await response.json();

    if (!result.ok) throw new Error(result.error || 'Submission failed');

    form.reset();
    message.className = 'form-message ok';
    message.textContent = 'Submission received. The admin will review your payment and listing.';
  } catch (err) {
    message.className = 'form-message err';
    message.textContent = err.message || 'Unable to submit. Please try again.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit for Review';
  }
});

loadAnimals();
