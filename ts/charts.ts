function escSvg(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncateLabel(text: string, maxLen = 14): string {
  const clean = text.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}

export function renderBarChart(container: HTMLElement | null, items: BarDatum[], unit = '%'): void {
  if (!container) return;
  if (items.length === 0) {
    container.innerHTML =
      '<div class="bm-chart-empty">Complete or review assessments to populate category breakdown charts.</div>';
    return;
  }

  const width = 560;
  const height = 240;
  const padL = 42;
  const padR = 16;
  const padT = 22;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / items.length;
  const barW = Math.min(44, slotW * 0.56);

  const gridLines = [0, 25, 50, 75, 100]
    .map((tick) => {
      const y = padT + plotH - (tick / 100) * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#E2E8F0" stroke-width="1" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748B" font-family="IBM Plex Mono, monospace">${tick}</text>
      `;
    })
    .join('');

  const palette = ['#1E40AF', '#0284C7', '#059669', '#D97706', '#334155'];
  const bars = items
    .map((item, idx) => {
      const val = Math.max(0, Math.min(100, Math.round(item.value)));
      const bh = (val / 100) * plotH;
      const cx = padL + idx * slotW + slotW / 2;
      const x = cx - barW / 2;
      const y = padT + plotH - bh;
      const color = item.color ?? palette[idx % palette.length];
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(2, bh)}" rx="5" fill="${color}" />
        <text x="${cx}" y="${Math.max(14, y - 6)}" text-anchor="middle" font-size="11" font-weight="600" fill="#0F172A" font-family="IBM Plex Mono, monospace">${val}${escSvg(unit)}</text>
        <text x="${cx}" y="${height - 16}" text-anchor="middle" font-size="11" fill="#475569" font-family="DM Sans, sans-serif">${escSvg(truncateLabel(item.label, 14))}</text>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="bm-svg-chart" role="img" aria-label="Bar chart of scores">
      ${gridLines}
      <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#CBD5E1" stroke-width="1.2" />
      ${bars}
    </svg>
  `;
}

export interface TrendDatum {
  label: string;
  value: number;
}

export function renderTrendLineChart(container: HTMLElement | null, points: TrendDatum[]): void {
  if (!container) return;
  if (points.length === 0) {
    container.innerHTML =
      '<div class="bm-chart-empty">No submitted attempts yet. Take a published assessment to see your score trend.</div>';
    return;
  }

  const width = 560;
  const height = 240;
  const padL = 42;
  const padR = 24;
  const padT = 22;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const gridLines = [0, 25, 50, 75, 100]
    .map((tick) => {
      const y = padT + plotH - (tick / 100) * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#E2E8F0" stroke-width="1" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748B" font-family="IBM Plex Mono, monospace">${tick}</text>
      `;
    })
    .join('');

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : padL + (idx / (points.length - 1)) * plotW;
    const val = Math.max(0, Math.min(100, pt.value));
    const y = padT + plotH - (val / 100) * plotH;
    return { x, y, val, label: pt.label };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${padT + plotH} L ${coords[0].x} ${padT + plotH} Z`
      : '';

  const dots = coords
    .map(
      (c) => `
      <circle cx="${c.x}" cy="${c.y}" r="5" fill="#1E40AF" stroke="#FFFFFF" stroke-width="2" />
      <text x="${c.x}" y="${Math.max(14, c.y - 10)}" text-anchor="middle" font-size="11" font-weight="600" fill="#0F172A" font-family="IBM Plex Mono, monospace">${Math.round(c.val)}%</text>
      <text x="${c.x}" y="${height - 16}" text-anchor="middle" font-size="11" fill="#475569" font-family="DM Sans, sans-serif">${escSvg(truncateLabel(c.label, 12))}</text>
    `
    )
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="bm-svg-chart" role="img" aria-label="Assessment score progression chart">
      ${gridLines}
      ${areaPath ? `<path d="${areaPath}" fill="rgba(30, 64, 175, 0.1)" />` : ''}
      ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="#1E40AF" stroke-width="2.5" stroke-linejoin="round" />` : ''}
      ${dots}
    </svg>
  `;
}

export function renderRadarChart(container: HTMLElement | null, axes: BarDatum[]): void {
  if (!container) return;
  if (axes.length < 3) {
    renderBarChart(container, axes);
    return;
  }

  const width = 520;
  const height = 380;
  const cx = 200;
  const cy = 180;
  const maxR = 110;
  const count = axes.length;

  const rings = [25, 50, 75, 100]
    .map((pct) => {
      const r = (pct / 100) * maxR;
      const pts = axes
        .map((_, idx) => {
          const ang = -Math.PI / 2 + (idx / count) * Math.PI * 2;
          return `${cx + Math.cos(ang) * r},${cy + Math.sin(ang) * r}`;
        })
        .join(' ');
      return `<polygon points="${pts}" fill="none" stroke="#E2E8F0" stroke-width="1.2" />`;
    })
    .join('');

  const spokes = axes
    .map((ax, idx) => {
      const ang = -Math.PI / 2 + (idx / count) * Math.PI * 2;
      const x2 = cx + Math.cos(ang) * maxR;
      const y2 = cy + Math.sin(ang) * maxR;
      const lx = cx + Math.cos(ang) * (maxR + 32);
      const ly = cy + Math.sin(ang) * (maxR + 22);
      const cosA = Math.cos(ang);
      const anchor = Math.abs(cosA) < 0.25 ? 'middle' : cosA > 0 ? 'start' : 'end';
      const valRounded = Math.max(0, Math.min(100, Math.round(ax.value)));
      return `
        <line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="#CBD5E1" stroke-width="1" />
        <text x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="11" font-weight="600" fill="#334155" font-family="DM Sans, sans-serif">
          ${escSvg(ax.label)}
          <title>${escSvg(ax.label)}: ${valRounded}%</title>
        </text>
      `;
    })
    .join('');

  const dataPts = axes
    .map((ax, idx) => {
      const r = (Math.max(0, Math.min(100, ax.value)) / 100) * maxR;
      const ang = -Math.PI / 2 + (idx / count) * Math.PI * 2;
      return { x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r, val: ax.value, label: ax.label };
    });

  const polyStr = dataPts.map((p) => `${p.x},${p.y}`).join(' ');
  const dots = dataPts
    .map((p) => `
      <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#1E40AF" stroke="#FFFFFF" stroke-width="1.8">
        <title>${escSvg(p.label)}: ${Math.round(p.val)}%</title>
      </circle>
    `)
    .join('');

  const legendItems = axes
    .map((ax) => {
      const v = Math.max(0, Math.min(100, Math.round(ax.value)));
      return `
        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.82rem; padding: 0.35rem 0.6rem; background: var(--bm-surface-inset, #F8FAFC); border-radius: 6px; border: 1px solid var(--bm-border, #E2E8F0);" title="${escSvg(ax.label)}: ${v}%">
          <span style="font-weight: 500; color: #334155;">${escSvg(ax.label)}</span>
          <span class="bm-mono" style="font-weight: 700; color: #1E40AF;">${v}%</span>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div style="display: flex; flex-direction: column; align-items: center; width: 100%; gap: 1rem;">
      <div style="width: 100%; max-width: 520px; overflow: visible;">
        <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: auto; display: block; overflow: visible;" class="bm-svg-chart bm-svg-radar" role="img" aria-label="7-Domain cognitive skill mastery radar chart">
          ${rings}
          ${spokes}
          <polygon points="${polyStr}" fill="rgba(30, 64, 175, 0.18)" stroke="#1E40AF" stroke-width="2.2" />
          ${dots}
        </svg>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.5rem; width: 100%; margin-top: 0.25rem;">
        ${legendItems}
      </div>
    </div>
  `;
}
