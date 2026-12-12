// Quotas are usable only until their reset; an expired sample is never a new allowance.
function freshSample(account, now) {
  return account?.status === 'ok' && Number.isFinite(Date.parse(account.updatedAt)) &&
    now >= Date.parse(account.updatedAt) && now - Date.parse(account.updatedAt) < 120000;
}
export function freshLimits(account, now = Date.now()) {
  return freshSample(account, now) && ['fiveHour', 'weekly'].every(key => {
      const w = account.limits?.[key];
      return Number.isFinite(w?.remaining) && (!w.resetsAt || w.resetsAt * 1000 > now);
    });
}
export function exhausted(account, now = Date.now(), threshold = 0) {
  return freshSample(account, now) && ['fiveHour', 'weekly'].some(key => {
    const w = account.limits?.[key];
    return Number.isFinite(w?.remaining) && w.remaining <= threshold && (!w.resetsAt || w.resetsAt * 1000 > now);
  });
}
export function selectNextAccount(accounts, activeKey, settings, now = Date.now()) {
  let ordered = [...accounts];
  if (settings.switchStrategy === 'custom') {
    const ids = [...settings.accountOrder, ...accounts.map(a => a.id).filter(id => !settings.accountOrder.includes(id))];
    ordered.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  if (['ordered', 'custom'].includes(settings.switchStrategy)) {
    const index = ordered.findIndex(a => a.key === activeKey);
    ordered = [...ordered.slice(index + 1), ...ordered.slice(0, index + 1)];
  }
  const candidates = ordered.filter(a => a.key !== activeKey && (a.auth || a.hasSession) && freshLimits(a, now) && !exhausted(a, now, settings.switchThreshold));
  if (['fiveHour', 'weekly'].includes(settings.switchStrategy)) candidates.sort((a, b) => b.limits[settings.switchStrategy].remaining - a.limits[settings.switchStrategy].remaining);
  return candidates[0] || null;
}

export function lowQuotas(account, threshold, now = Date.now()) {
  if (!freshSample(account, now)) return [];
  const low = [];
  for (const [key, label] of [['fiveHour', '5 ore'], ['weekly', 'Settimana']]) {
    const quota = account.limits?.[key];
    if (!Number.isFinite(quota?.remaining) || quota.remaining > threshold) continue;
    if (quota.resetsAt && quota.resetsAt * 1000 <= now) continue;
    low.push({ key, reset: quota.resetsAt || 0, text: label + ' · ' + quota.remaining + '% residuo' });
  }
  return low;
}
