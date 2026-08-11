// Reflection → Markdown, for pasting into the Prompt Yourself journal (Obsidian).
// Format is intentionally simple and stable — change it only deliberately,
// since users may build on it in their vaults.

const ENERGY_EMOJI = { green: '🟢', yellow: '🟡', red: '🔴' };

const QUESTION_LABELS = {
  doing: 'Doing',
  goal: 'Goal',
  progressing: 'Progressing',
  feeling: 'Feeling',
  next: 'Next',
};

function hhmm(iso) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** One reflection as a `### HH:MM — …` block. */
export function reflectionToMarkdown(r) {
  const time = hhmm(r.at);
  switch (r.type) {
    case 'energy': {
      const head = `### ${time} — Energy ${ENERGY_EMOJI[r.data.level] ?? ''}`.trimEnd();
      return r.data.note ? `${head}\n${r.data.note}` : head;
    }
    case 'questions': {
      const head = `### ${time} — 5 Questions ${ENERGY_EMOJI[r.data.energy] ?? ''}`.trimEnd();
      // 'feeling' stays in QUESTION_LABELS for legacy records (free text); new
      // records have no text answer, so that line never renders for sliders.
      const lines = Object.entries(QUESTION_LABELS)
        .filter(([key]) => r.data[key])
        .map(([key, label]) => `- **${label}:** ${r.data[key]}`);
      if (r.data.values && Object.keys(r.data.values).length) {
        lines.push(...Object.entries(r.data.values).map(([name, value]) => `- ${name}: ${value}/100`));
      }
      return [head, ...lines].join('\n');
    }
    case 'feelings': {
      const lines = Object.entries(r.data.values ?? {}).map(
        ([name, value]) => `- ${name}: ${value}/100`
      );
      return [`### ${time} — Feelings`, ...lines].join('\n');
    }
    case 'value': {
      const feel = r.data.feel ?? 0;
      const signed = feel > 0 ? `+${feel}` : String(feel);
      return [
        `### ${time} — Value 💎`,
        `- **Value:** ${r.data.value ?? ''}`,
        `- **Actor:** ${r.data.actor ?? ''}`,
        `- **Situation:** ${r.data.situation ?? ''}`,
        `- **Feel:** ${signed}`,
      ].join('\n');
    }
    default:
      return `### ${time} — ${r.type}`;
  }
}

/** All of one day's reflections under a `## YYYY-MM-DD` header. */
export function dayToMarkdown(day, reflections) {
  return [`## ${day}`, ...reflections.map(reflectionToMarkdown)].join('\n\n');
}

/** Full history as markdown (backup / bulk paste). */
export function allToMarkdown(reflections) {
  const byDay = new Map();
  for (const r of reflections) {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    byDay.get(r.day).push(r);
  }
  return [...byDay.entries()]
    .map(([day, list]) => dayToMarkdown(day, list))
    .join('\n\n');
}
