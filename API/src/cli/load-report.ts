/** A data load's preview as plain text, for the import CLIs. */
import type { DataLoad } from '../domain/data-sources.js';

export function loadReport(load: DataLoad, title = `Season ${String(load.seasonStartYear)}`): string {
  const { preview } = load;
  const lines = [
    `${title}: load ${String(load.id)} ${load.status}; ` +
      `${String(preview.counts.added)} added, ${String(preview.counts.changed)} changed, ` +
      `${String(preview.counts.removed)} removed, ${String(preview.counts.unchanged)} unchanged`,
    ...preview.facts.map((f) => `  ${f.label}: ${String(f.value)}`),
  ];
  const section = (title: string, items: readonly string[]): void => {
    if (items.length === 0) return;
    lines.push(`  ${title} (${String(items.length)}):`, ...items.map((i) => `    ${i}`));
  };
  section(
    'Loose area matches',
    preview.looseMatches.map((f) => `${f.sourceName}  ->  ${f.matchedName}  [${f.method}]`),
  );
  section('Areas not found (rows not stored)', preview.notMatched);
  section('Errors', preview.errors);
  section('Warnings', preview.warnings);
  return lines.join('\n');
}
