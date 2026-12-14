const number = n => n == null ? '—' : n.toLocaleString('it-IT', { maximumFractionDigits: 2 });
const duration = ms => {
  const s = Math.round(ms / 1000);
  return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
};
const iso = d => d.toISOString().slice(0, 10);
const shift = (date, offset) => iso(new Date(Date.parse(date) + offset * 86400000));
const label = date => date.split('-').reverse().join('/');
export function period(date, unit) {
  if (unit === 'month') return date.slice(0, 7);
  if (unit === 'week') return shift(date, -((new Date(date).getUTCDay() + 6) % 7));
  return date;
}
function caption(key, unit) {
  if (unit === 'month') return key.split('-').reverse().join('/');
  return label(key) + (unit === 'week' ? ' – ' + label(shift(key, 6)) : '');
}
export function usage(days, key) {
  const values = days.map(d => d[key]?.used).filter(Number.isFinite);
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}

export function initStatistics({ api, escape }) {
  const $ = id => document.getElementById('stats-' + id);
  const unit = $('period'), date = $('date'), account = $('account');
  let data, timer, loading = false;
  function options(select, choices) {
    const old = select.value;
    select.replaceChildren(...choices.map(([value, name]) => new Option(name, value)));
    if (choices.some(([key]) => key === old)) select.value = old;
  }
  function dates() {
    const days = [data.today, ...Object.keys(data.switches), ...[...data.projects, ...data.accounts].flatMap(p => Object.keys(p.days))];
    const keys = [...new Set(days.map(d => period(d, unit.value)))].sort().reverse();
    options(date, [...keys.map(k => [k, caption(k, unit.value)]), ['all', 'Tutto lo storico']]);
  }
  function chart() {
    const days = data.accounts.find(a => a.id === account.value)?.days;
    const points = new Map();
    for (const [d, row] of Object.entries(days || {}).sort(([a],[b]) => a.localeCompare(b))) {
      const key = period(d, unit.value);
      if (date.value !== 'all' && key > date.value) continue;
      points.set(key, { ...points.get(key), ...row });
    }
    const bars = [...points].slice(-14).map(([key, row]) => {
      const title = caption(key, unit.value);
      const values = ['fiveHour', 'weekly'].map(k => row[k]?.remaining);
      const tip = title + ' · 5 ore ' + percent(values[0]) + ' · Settimana ' + percent(values[1]);
      return `<div class="stats-bar" tabindex="0" title="${tip}" aria-label="${tip}">
        <div>${values.map(v => `<span data-height="${v ?? 0}"><b>${percent(v)}</b></span>`).join('')}</div>
        <small>${title.slice(0, unit.value === 'month' ? 7 : 5)}</small></div>`;
    });
    $('chart').innerHTML = bars.length ? `<p class="stats-key">Residuo · <i></i> 5 ore <i></i> Settimana</p>
      <div class="stats-plot">${bars.join('')}</div><p>Ultima lettura di ciascun periodo, fino a 14 periodi con dati. Passa sul grafico per le date complete.</p>`
      : '<p>Nessuna lettura disponibile fino a questo periodo.</p>';
    for (const bar of $('chart').querySelectorAll('[data-height]')) bar.style.height = bar.dataset.height + '%';
  }
  function percent(v) { return v == null ? '—' : number(v) + '%'; }
  function panel(title, headers, rows, note) {
    return `<section class="stats-panel"><h2>${title}</h2><div class="stats-scroll"><table><thead><tr>${headers.map(h => '<th>' + h + '</th>').join('')}</tr></thead>
      <tbody>${rows.map(row => '<tr>' + row.map(cell => '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('')}</tbody></table></div>
      <p>${rows.length ? note : 'Nessun dato disponibile.'}</p></section>`;
  }
  function render() {
    if (!data) return;
    const matches = d => date.value === 'all' || period(d, unit.value) === date.value;
    const selected = obj => Object.keys(obj).filter(matches).map(k => obj[k]);
    const sum = values => values.reduce((a,b) => a+b, 0);
    const projects = data.projects.map(p => {
      const rows = selected(p.days);
      return { ...p, prompts: sum(rows.map(r => r.prompts)), ms: sum(rows.map(r => r.ms)) };
    }).sort((a,b) => b.ms - a.ms || b.prompts - a.prompts);
    const accounts = data.accounts.map(a => {
      const rows = selected(a.days);
      return [a.name, number(usage(rows, 'fiveHour')), number(usage(rows, 'weekly'))];
    });
    const cards = [['Prompt', number(sum(projects.map(p => p.prompts)))], ['Tempo di lavoro', duration(sum(projects.map(p => p.ms)))],
      ['Cambi account', number(sum(selected(data.switches)))], ['Progetti attivi', projects.filter(p => p.ms || p.prompts).length]];
    $('summary').innerHTML = cards.map(([name,value]) => `<div>${name}<strong>${value}</strong></div>`).join('');
    chart();
    $('details').innerHTML = panel('Consumo per account', ['Account', '5 ore · p.p.', 'Settimana · p.p.'], accounts,
      'Punti percentuali consumati tra letture dello stesso ciclo, attribuiti alla seconda lettura. Su più cicli il totale può superare 100. Il trattino indica dati insufficienti. Limiti e cambi registrati da MultiCodex dalla versione 0.8.') +
      panel('Attività per progetto', ['Progetto', 'Prompt', 'Tempo', 'Token totali¹'], projects.map(p => [p.name, number(p.prompts), duration(p.ms), number(p.tokens)]),
      '¹ Token dell’intera cronologia disponibile, indipendenti dal periodo. Prompt e durate sono assegnati alla data di avvio del turno. Sono inclusi i messaggi di ripresa e le durate parallele, esclusi i sottoagenti.');
  }
  async function load() {
    if (loading || document.hidden) return;
    loading = true;
    $('refresh').disabled = true;
    if (!data) $('status').textContent = 'Lettura della cronologia…';
    try {
      data = await api('statistics');
      $('status').textContent = data.partial ? 'Cronologia incompleta. Alcuni conteggi potrebbero mancare.' : '';
      options(account, data.accounts.map(a => [a.id, a.name]));
      dates();
      render();
    } catch { $('status').textContent = 'Statistiche non aggiornate. Riprova tra poco.'; }
    finally { loading = false; $('refresh').disabled = false; }
  }
  $('refresh').onclick = load;
  unit.onchange = () => { if (data) { date.value = ''; dates(); render(); } };
  date.onchange = render;
  account.onchange = chart;
  return { show(visible) {
    clearInterval(timer);
    if (visible) { load(); timer = setInterval(load, 60000); }
  } };
}
