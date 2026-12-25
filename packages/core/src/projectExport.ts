import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import {
  ClaimView,
  ConflictRecord,
  ProjectDto,
  ProjectQuestion,
  ReplyChangeProposal,
} from '@briefready/contracts';

export interface ProjectExportInput {
  project: ProjectDto;
  claims: ClaimView[];
  conflicts: ConflictRecord[];
  questions: ProjectQuestion[];
  proposals: ReplyChangeProposal[];
}

export function buildDeterministicExportModel(input: ProjectExportInput) {
  const confirmed = input.claims.filter((c) => c.state === 'Confirmed');
  const proposedOrUnresolved = input.claims.filter(
    (c) => c.state === 'Proposed' || c.state === 'Unresolved' || c.state === 'Conflicting'
  );
  const missing = input.claims.filter((c) => c.state === 'Missing');
  const acceptedProposals = input.proposals.filter((p) => p.status === 'ACCEPTED');
  const resolvedConflicts = input.conflicts.filter((c) => c.status === 'RESOLVED');

  return {
    projectId: input.project.id,
    projectName: input.project.name,
    projectVersion: input.project.version,
    templateHint: input.project.templateHint,
    confirmed,
    proposedOrUnresolved,
    missing,
    acceptedProposals,
    resolvedConflicts,
    openQuestions: input.questions.filter((q) => q.status === 'OPEN' || q.status === 'SENT'),
  };
}

export function exportProjectAsJson(input: ProjectExportInput): string {
  const model = buildDeterministicExportModel(input);
  return JSON.stringify(model, null, 2);
}

export function exportProjectAsMarkdown(input: ProjectExportInput): string {
  const m = buildDeterministicExportModel(input);
  const lines: string[] = [
    `# ${m.projectName}`,
    ``,
    `> Project Version: \`v${m.projectVersion}\` · Template: \`${m.templateHint}\``,
    ``,
    `## 1. Confirmed Requirements`,
  ];

  if (m.confirmed.length === 0) {
    lines.push('- _None confirmed yet._');
  } else {
    for (const c of m.confirmed) {
      const quote = c.supportingEvidence[0]?.quote ? ` — *"${c.supportingEvidence[0].quote}"*` : '';
      lines.push(`- **[${c.category}]** ${c.title}${quote} (source: \`${c.provenance}\`)`);
    }
  }

  lines.push('', '## 2. Proposed / Unresolved / Conflicting (Not Yet Confirmed)');
  if (m.proposedOrUnresolved.length === 0) {
    lines.push('- _None._');
  } else {
    for (const c of m.proposedOrUnresolved) {
      lines.push(`- **[${c.state}] [${c.category}]** ${c.title}`);
    }
  }

  lines.push('', '## 3. Missing Information');
  if (m.missing.length === 0) {
    lines.push('- _None._');
  } else {
    for (const c of m.missing) {
      lines.push(`- **[${c.category}]** ${c.title}`);
    }
  }

  lines.push('', '## 4. Accepted Clarification Decisions');
  if (m.acceptedProposals.length === 0) {
    lines.push('- _None._');
  } else {
    for (const p of m.acceptedProposals) {
      lines.push(`- ${p.proposedValue} (replaces: ${p.previousValue ?? 'new'}) — *"${p.supportingQuote}"*`);
    }
  }

  lines.push('', '## 5. Conflict Resolution History');
  if (m.resolvedConflicts.length === 0) {
    lines.push('- _No resolved conflicts._');
  } else {
    for (const cf of m.resolvedConflicts) {
      lines.push(`- **${cf.slotId}**: ${cf.reason} -> Resolution: ${cf.resolutionNote ?? 'Resolved'}`);
    }
  }

  return lines.join('\n') + '\n';
}

export function exportProjectAsPrintHtml(input: ProjectExportInput): string {
  const m = buildDeterministicExportModel(input);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    `<title>${esc(m.projectName)} (v${m.projectVersion})</title>`,
    '<style>body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;line-height:1.5;color:#111}h1,h2{margin-top:1.5rem}@media print{body{margin:0}}</style>',
    '</head><body>',
    `<h1>${esc(m.projectName)}</h1>`,
    `<p>Saved Project Version: v${m.projectVersion}</p>`,
    '<h2>Confirmed Requirements</h2><ul>',
    ...m.confirmed.map((c) => `<li><strong>[${esc(c.category)}]</strong> ${esc(c.title)}</li>`),
    '</ul><h2>Proposed / Unresolved</h2><ul>',
    ...m.proposedOrUnresolved.map((c) => `<li>[${esc(c.state)}] ${esc(c.title)}</li>`),
    '</ul><h2>Accepted Clarifications</h2><ul>',
    ...m.acceptedProposals.map((p) => `<li>${esc(p.proposedValue)}</li>`),
    '</ul></body></html>',
  ].join('\n');
}

export async function exportProjectAsDocx(input: ProjectExportInput): Promise<Buffer> {
  const m = buildDeterministicExportModel(input);
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: m.projectName, heading: HeadingLevel.TITLE }),
          new Paragraph({
            children: [new TextRun({ text: `Saved Project Version: v${m.projectVersion}`, italics: true })],
          }),
          new Paragraph({ text: '1. Confirmed Requirements', heading: HeadingLevel.HEADING_1 }),
          ...(m.confirmed.length > 0
            ? m.confirmed.map(
                (c) =>
                  new Paragraph({
                    text: `[${c.category}] ${c.title}${c.supportingEvidence[0]?.quote ? ` — "${c.supportingEvidence[0].quote}"` : ''}`,
                  })
              )
            : [new Paragraph({ text: 'None confirmed yet.' })]),
          new Paragraph({ text: '2. Proposed / Unresolved', heading: HeadingLevel.HEADING_1 }),
          ...(m.proposedOrUnresolved.length > 0
            ? m.proposedOrUnresolved.map((c) => new Paragraph({ text: `[${c.state}] ${c.title}` }))
            : [new Paragraph({ text: 'None.' })]),
          new Paragraph({ text: '3. Accepted Clarifications', heading: HeadingLevel.HEADING_1 }),
          ...(m.acceptedProposals.length > 0
            ? m.acceptedProposals.map((p) => new Paragraph({ text: p.proposedValue }))
            : [new Paragraph({ text: 'None.' })]),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}
