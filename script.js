/* =========================================================
   Formulário de diagnóstico — etapas, validação e envio
   ========================================================= */
const form = document.getElementById('form');
const steps = Array.from(form.querySelectorAll('.step'));
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnSubmit = document.getElementById('btn-submit');
const errorEl = document.getElementById('error');
const stepNum = document.getElementById('step-num');
const fill = document.getElementById('progress-fill');
const waInput = document.getElementById('whatsapp');

// Pedidos também vão para a coleção "leads" do Firebase do Hub (aba Diagnósticos do admin).
// A chave abaixo é a chave pública do app web do Hub (a mesma que está no código do Hub);
// quem decide o que pode ser gravado são as regras do Firestore.
const FIRESTORE_LEADS_URL = 'https://firestore.googleapis.com/v1/projects/yv-hub-2253d/databases/(default)/documents/leads?key=AIzaSyDcwGG7pZu_coWB2G_vtI99LurRCZijFVw';

const toFirestore = (obj) => ({
  fields: Object.fromEntries(Object.entries(obj).map(([k, v]) => [
    k,
    Array.isArray(v) ? { arrayValue: v.length ? { values: v.map((s) => ({ stringValue: s })) } : {} } : { stringValue: v },
  ])),
});

function buildLead(fd) {
  const s = (v, max) => String(v || '').trim().slice(0, max);
  const list = (name) => fd.getAll(name).map((v) => s(v, 60)).slice(0, 10);
  const whatsapp = s(fd.get('whatsapp'), 30);
  const now = new Date().toISOString();
  return {
    nome: s(fd.get('nome'), 80),
    whatsapp,
    email: '', // As regras de criação do Hub exigem a chave, mesmo sem coleta de e-mail.
    whatsappDigits: whatsapp.replace(/\D/g, '').slice(0, 16),
    idioma: s(fd.get('idioma'), 40),
    nivel: s(fd.get('nivel'), 40),
    objetivo: list('objetivo[]'),
    dificuldades: list('dificuldades[]'),
    periodo: list('periodo[]'),
    dias: list('dias[]'),
    plano: s(fd.get('plano_de_interesse'), 40),
    idiomaDoSite: 'pt',
    status: 'novo',
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

const PT_ERRORS = {
  'err.lang': 'Escolha um idioma para continuar.',
  'err.goal': 'Marque pelo menos um objetivo.',
  'err.level': 'Escolha seu nível atual.',
  'err.period': 'Escolha pelo menos um período.',
  'err.send': 'Não foi possível enviar agora. Tente de novo ou me chame no WhatsApp.',
};
const msg = (key) => PT_ERRORS[key];

let current = 0;

/* ---------- Navegação ---------- */
function render() {
  steps.forEach((s, i) => s.classList.toggle('active', i === current));
  stepNum.textContent = current + 1;
  fill.style.width = `${((current + 1) / steps.length) * 100}%`;
  btnPrev.hidden = current === 0;
  const last = current === steps.length - 1;
  btnNext.hidden = last;
  btnSubmit.hidden = !last;
  // No passo 1 a escolha já avança sozinha
  btnNext.classList.toggle('is-quiet', current === 0);
  clearError();
}

function go(to) {
  current = Math.max(0, Math.min(steps.length - 1, to));
  render();
  const card = document.querySelector('.card');
  if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const focusable = steps[current].querySelector('input:not([type=hidden])');
  if (focusable && current === steps.length - 1) setTimeout(() => focusable.focus({ preventScroll: true }), 250);
}

/* ---------- Validação ---------- */
function showError(text, target) {
  errorEl.textContent = text;
  errorEl.classList.add('show');
  if (target) {
    target.classList.add('shake');
    setTimeout(() => target.classList.remove('shake'), 450);
  }
}
function clearError() {
  errorEl.textContent = '';
  errorEl.classList.remove('show');
  form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
}


function validate() {
  clearError();
  const step = steps[current];

  for (const group of step.querySelectorAll('[data-required]')) {
    if (!group.querySelector('input:checked')) {
      showError(msg(group.dataset.errorKey), group);
      return false;
    }
  }

  if (current === steps.length - 1) {
    for (const field of [form.nome, form.sobrenome]) {
      field.value = field.value.normalize('NFC').trim().replace(/\s+/g, ' ');
      if (!/^\p{L}[\p{L}\p{M}]*(?:[ '’-]\p{L}[\p{L}\p{M}]*)*$/u.test(field.value)
          || field.value.match(/\p{L}/gu).length < 2) {
        return invalidContact(field, 'Confira o ' + field.name + '. Use pelo menos duas letras e evite números e símbolos.');
      }
    }
    const phone = readPhone();
    if (!phone?.isValid() || phone.country !== country.value ||
        !['MOBILE', 'FIXED_LINE_OR_MOBILE'].includes(phone.getType()) ||
        (country.value === 'BR' && !/^\d{2}9\d{8}$/.test(phone.nationalNumber))) {
      return invalidContact(waInput, country.value === 'BR'
        ? 'Digite um DDD válido e um celular de 9 dígitos começando com 9.'
        : 'Confira o país e o número do celular.');
    }

  }
  return true;
}

/* ---------- Interações ---------- */
btnNext.addEventListener('click', () => { if (validate()) go(current + 1); });
btnPrev.addEventListener('click', () => go(current - 1));

// Escolher o idioma já avança e ajusta as cores
form.querySelectorAll('input[name="idioma"]').forEach((r) => {
  // "click" (e não "change") para avançar mesmo se o idioma já veio marcado pelo link
  r.addEventListener('click', () => {
    setTheme(r.value);
    if (current === 0) setTimeout(() => { if (current === 0) go(1); }, 260);
  });
});

function setTheme(idioma) {
  document.body.classList.toggle('theme-es', idioma === 'Espanhol');
}

form.addEventListener('change', (e) => {
  if (e.target.matches('input[type=checkbox], input[type=radio]')) clearError();
});

const country = document.getElementById('pais');
const regions = new Intl.DisplayNames(['pt-BR'], {type: 'region'});
const flag = code => Array.from(code, c => String.fromCodePoint(127397 + c.charCodeAt(0))).join('');
const prefix = code => flag(code) + ' +' + libphonenumber.getCountryCallingCode(code);
const countries = libphonenumber.getCountries().sort((a,b) =>
  regions.of(a).localeCompare(regions.of(b), 'pt-BR'));
for (const code of ['BR', ...countries.filter(c => c !== 'BR')]) {
  country.add(new Option(flag(code) + ' ' + regions.of(code) + ' +' +
    libphonenumber.getCountryCallingCode(code), code));
}
function refreshCountry() {
  document.getElementById('ddi').textContent = prefix(country.value);
  waInput.placeholder = country.value === 'BR' ? '(21) 99999-9999' : 'Número local';
}
refreshCountry();
country.addEventListener('change', () => { refreshCountry(); clearError(); });

function readPhone() {
  const raw = waInput.value.trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return;
  return libphonenumber.parsePhoneNumberFromString(raw, {defaultCountry: country.value, extract: false});
}
waInput.addEventListener('input', () => {
  clearError();
  if (waInput.value.trim().startsWith('+')) {
    const number = readPhone();
    if (number?.country && number.isValid()) {
      country.value = number.country;
      refreshCountry();
      waInput.value = number.formatNational();
    }
  }
});
waInput.addEventListener('blur', () => {
  const number = readPhone();
  if (number?.country === country.value && number.isValid()) waInput.value = number.formatNational();
});
function invalidContact(input, message) {
  input.classList.add('invalid');
  showError(message, input);
  input.focus();
  return false;
}
/* ---------- Envio ---------- */
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Enter num passo intermediário = continuar
  if (current < steps.length - 1) { if (validate()) go(current + 1); return; }
  if (!validate()) return;

  const fd = new FormData(form);
  fd.set('nome', form.nome.value + ' ' + form.sobrenome.value);
  fd.delete('sobrenome');
  fd.set('whatsapp', readPhone().number);
  const data = Object.fromEntries(fd);
  ['objetivo[]', 'dificuldades[]', 'periodo[]', 'dias[]'].forEach((name) => {
    const values = fd.getAll(name);
    delete data[name];
    data[name.replace('[]', '')] = values.length ? values.join(', ') : '—';
  });
  data.idioma_do_site = 'pt';
  data.subject = `Novo diagnóstico: ${data.nome} · ${data.idioma}`;
  if (!data.plano_de_interesse) delete data.plano_de_interesse;

  const label = btnSubmit.textContent;
  btnSubmit.disabled = true;
  btnSubmit.textContent = 'Enviando…';

  try {
    // Envia ao mesmo tempo para o e-mail (Web3Forms) e para a aba Diagnósticos do Hub.
    // Basta um dos dois dar certo para o pedido não se perder.
    const lead = buildLead(fd);
    const post = async (url, body, ok) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !ok(json)) throw new Error(json.message || json.error || `erro ${res.status}`);
    };
    const results = await Promise.allSettled([
      post('https://api.web3forms.com/submit', data, (j) => j.success),
      post(FIRESTORE_LEADS_URL, toFirestore(lead), (j) => !!j.name),
    ]);
    results.forEach((r, i) => { if (r.status === 'rejected') console.warn(i ? 'Hub:' : 'Web3Forms:', r.reason); });
    if (results.every((r) => r.status === 'rejected')) throw new Error('envio falhou');

    try {
      sessionStorage.setItem('yv-lead', JSON.stringify({
        nome: data.nome.trim().split(' ')[0],
        idioma: data.idioma,
        periodo: data.periodo,
        dias: data.dias === '—' ? '' : data.dias,
      }));
    } catch (err) { /* ignore */ }

    location.href = 'obrigada.html';
  } catch (err) {
    showError(msg('err.send'));
    btnSubmit.disabled = false;
    btnSubmit.textContent = label;
  }
});

/* ---------- Início ---------- */
document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(location.search);

  // ?plano=Fluency vindo do site
  const plano = params.get('plano');
  if (plano) document.getElementById('plano').value = plano.slice(0, 40);

  // ?idioma=en|es|ambos pré-seleciona o idioma
  const map = { en: 'Inglês', es: 'Espanhol', ambos: 'Inglês e Espanhol' };
  const pre = map[(params.get('idioma') || '').toLowerCase()];
  if (pre) {
    const radio = form.querySelector(`input[name="idioma"][value="${pre}"]`);
    if (radio) { radio.checked = true; setTheme(pre); }
  }

  render();
});
