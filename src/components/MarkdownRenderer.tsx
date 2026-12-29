import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface ChartSpec {
  type?: 'bar' | 'line';
  title?: string;
  unit?: string;
  data: Array<{ label: string; value: number }>;
}

const DECISION_KEYS = [
  'OBJECTIVE',
  'CURRENT SITUATION',
  'OPTIONS',
  'RISKS',
  'RECOMMENDATION',
  'NEXT ACTION',
] as const;

const MSL_KEYS = [
  'MARKET CONTEXT',
  'POI',
  'CONFIRMATION',
  'DISPLACEMENT',
  'EXECUTION',
  'INVALIDATION',
  'DECISION',
] as const;

function parseStructuredSections(
  content: string,
  keys: readonly string[]
): { intro: string; sections: Array<{ key: string; value: string }>; outro: string } | null {
  const escapedKeys = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const headerRegex = new RegExp(`^(?:\\*\\*|#+\\s*)?(${escapedKeys})(?:\\*\\*)?:\\s*(.*)$`, 'i');
  const lines = content.split('\n');
  const matches: Array<{ lineIdx: number; key: string; inline: string }> = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    const m = trimmed.match(headerRegex);
    if (m) {
      matches.push({ lineIdx: idx, key: m[1].toUpperCase(), inline: (m[2] || '').trim() });
    }
  });

  if (matches.length < 3) return null;
  const distinctKeys = new Set(matches.map((m) => m.key));
  if (distinctKeys.size < 3) return null;

  const firstIdx = matches[0].lineIdx;
  const intro = lines.slice(0, firstIdx).join('\n').trim();
  const sections: Array<{ key: string; value: string }> = [];

  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].lineIdx + 1;
    const end = i + 1 < matches.length ? matches[i + 1].lineIdx : lines.length;
    const bodyLines = lines.slice(start, end);
    const body = bodyLines.join('\n').trim();
    const combined = [matches[i].inline, body].filter(Boolean).join('\n');
    sections.push({ key: matches[i].key, value: combined });
  }

  return { intro, sections, outro: '' };
}

function getDecisionVerdictTone(value: string): string {
  const lower = value.toLowerCase();
  if (lower.startsWith('valid') || /\bdecision:\s*valid\b/.test(lower)) {
    return 'text-[var(--j-success)] bg-[var(--j-success-soft)]';
  }
  if (lower.startsWith('invalid')) {
    return 'text-[var(--j-error)] bg-[var(--j-error-soft)]';
  }
  if (lower.startsWith('incomplete') || lower.startsWith('insufficient')) {
    return 'text-[var(--j-warning)] bg-[var(--j-warning-soft)]';
  }
  return 'text-[var(--j-accent)] bg-[var(--j-accent-soft)]';
}

const CodeBlock: React.FC<{ code: string; language?: string }> = React.memo(
  ({ code, language }) => {
    const [copied, setCopied] = useState(false);
    const lineCount = code.split('\n').length;
    const isLong = lineCount > 18;
    const [expanded, setExpanded] = useState(!isLong);

    const handleCopy = () => {
      void navigator.clipboard?.writeText(code).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      });
    };

    const langLabel = (language || 'code').trim().toLowerCase();

    return (
      <div className="my-3 overflow-hidden rounded-xl bg-[var(--j-code-bg)] border border-[var(--j-border)]">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--j-border)] bg-[var(--j-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
              {langLabel}
            </span>
            {isLong && (
              <span className="text-[11px] text-[var(--j-text-muted)] tabular-nums">
                · {lineCount} lines
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isLong && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
              >
                {expanded ? (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>Collapse</span>
                  </>
                ) : (
                  <>
                    <ChevronRight className="w-3 h-3" />
                    <span>Expand</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-accent)] transition"
            >
              {copied ? (
                <Check className="w-3 h-3 text-[var(--j-success)]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
        {expanded ? (
          <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed text-[var(--j-text)]">
            <code>{code}</code>
          </pre>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="w-full px-3.5 py-2.5 text-left font-mono text-[11px] text-[var(--j-text-muted)] hover:text-[var(--j-text-secondary)] transition"
          >
            {code.split('\n').slice(0, 3).join('\n')} …
          </button>
        )}
      </div>
    );
  }
);
CodeBlock.displayName = 'CodeBlock';

const InlineChartBlock: React.FC<{ rawJson: string }> = React.memo(({ rawJson }) => {
  const spec = useMemo<ChartSpec | null>(() => {
    try {
      const parsed = JSON.parse(rawJson) as ChartSpec;
      if (!parsed || !Array.isArray(parsed.data) || parsed.data.length === 0) return null;
      const valid = parsed.data
        .filter((d) => d && typeof d.label === 'string' && Number.isFinite(Number(d.value)))
        .map((d) => ({ label: String(d.label).slice(0, 24), value: Number(d.value) }));
      if (valid.length === 0) return null;
      return {
        type: parsed.type === 'line' ? 'line' : 'bar',
        title: typeof parsed.title === 'string' ? parsed.title : undefined,
        unit: typeof parsed.unit === 'string' ? parsed.unit : '',
        data: valid.slice(0, 24),
      };
    } catch {
      return null;
    }
  }, [rawJson]);

  if (!spec) {
    return <CodeBlock code={rawJson} language="json" />;
  }

  return (
    <div className="my-3 rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5">
      {spec.title && (
        <p className="mb-2.5 text-xs font-semibold text-[var(--j-text)]">{spec.title}</p>
      )}
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {spec.type === 'line' ? (
            <LineChart data={spec.data} margin={{ top: 4, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--j-border)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--j-text-muted)' }}
                axisLine={{ stroke: 'var(--j-border)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: 'var(--j-text-muted)' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--j-elevated)',
                  border: '1px solid var(--j-border-strong)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: 'var(--j-text)',
                }}
                formatter={(val: unknown) => [`${val}${spec.unit || ''}`, 'Value']}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="var(--j-accent)"
                strokeWidth={2}
                dot={{ r: 3, fill: 'var(--j-accent)' }}
              />
            </LineChart>
          ) : (
            <BarChart data={spec.data} margin={{ top: 4, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--j-border)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--j-text-muted)' }}
                axisLine={{ stroke: 'var(--j-border)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: 'var(--j-text-muted)' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--j-elevated)',
                  border: '1px solid var(--j-border-strong)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: 'var(--j-text)',
                }}
                formatter={(val: unknown) => [`${val}${spec.unit || ''}`, 'Value']}
              />
              <Bar dataKey="value" fill="var(--j-accent)" radius={[6, 6, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
});
InlineChartBlock.displayName = 'InlineChartBlock';

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('[') && token.includes('](')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (linkMatch) {
        parts.push(
          <a
            key={keyIdx++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--j-accent)] underline decoration-[var(--j-accent-border)] underline-offset-2 hover:opacity-80"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={keyIdx++} className="font-semibold text-[var(--j-text)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={keyIdx++}
          className="rounded-md bg-[var(--j-surface)] border border-[var(--j-border)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--j-accent)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={keyIdx++} className="italic text-[var(--j-text-secondary)]">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function parseBlockNodes(blockText: string): React.ReactNode[] {
  const lines = blockText.split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Expandable :::details Title ... :::
    const detailsStart = line.trim().match(/^:::details\s*(.*)$/i);
    if (detailsStart) {
      const title = detailsStart[1].trim() || 'Details';
      const innerLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') {
        innerLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(
        <details
          key={blockKey++}
          className="my-2.5 rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-3.5 py-2.5 group"
        >
          <summary className="cursor-pointer list-none flex items-center gap-2 text-xs font-semibold text-[var(--j-text)] select-none">
            <ChevronRight className="w-3.5 h-3.5 text-[var(--j-accent)] transition-transform group-open:rotate-90 shrink-0" />
            <span>{title}</span>
          </summary>
          <div className="mt-2 pt-2 border-t border-[var(--j-border)] text-sm text-[var(--j-text-secondary)]">
            {parseBlockNodes(innerLines.join('\n'))}
          </div>
        </details>
      );
      continue;
    }

    // Fenced code or chart block
    const fenceMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      const joined = codeLines.join('\n');
      if (language.toLowerCase() === 'chart') {
        out.push(<InlineChartBlock key={blockKey++} rawJson={joined} />);
      } else {
        out.push(<CodeBlock key={blockKey++} code={joined} language={language} />);
      }
      continue;
    }

    // Markdown Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i++;
      }

      out.push(
        <div
          key={blockKey++}
          className="my-3 overflow-x-auto rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)]"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--j-border-strong)] bg-[var(--j-elevated)]/60 text-[var(--j-text)]">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--j-border)]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 text-[var(--j-text-secondary)] tabular-nums"
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'mt-3.5 mb-1.5 font-display text-base font-bold text-[var(--j-text)]'
          : level === 2
          ? 'mt-3 mb-1 font-display text-sm font-bold text-[var(--j-text)]'
          : 'mt-2.5 mb-1 font-display text-[13px] font-semibold text-[var(--j-accent)]';
      out.push(
        <h4 key={blockKey++} className={cls}>
          {renderInline(text)}
        </h4>
      );
      i++;
      continue;
    }

    // Bullet list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      out.push(
        <ul
          key={blockKey++}
          className="my-2 space-y-1.5 pl-4 list-disc marker:text-[var(--j-accent)]"
        >
          {items.map((item, idx) => (
            <li key={idx} className="text-[14px] leading-relaxed text-[var(--j-text)]">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      out.push(
        <ol
          key={blockKey++}
          className="my-2 space-y-1.5 pl-5 list-decimal marker:text-[var(--j-accent)] marker:font-mono marker:text-xs"
        >
          {items.map((item, idx) => (
            <li key={idx} className="text-[14px] leading-relaxed text-[var(--j-text)]">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Subtle editorial blockquote (no heavy border-l-4)
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(
        <blockquote
          key={blockKey++}
          className="my-2.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3.5 py-2.5 text-[13px] italic text-[var(--j-text-secondary)]"
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // Horizontal divider
    if (/^\s*[-*_]{3,}\s*$/.test(line)) {
      out.push(<hr key={blockKey++} className="my-3.5 border-[var(--j-border)]" />);
      i++;
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    out.push(
      <p key={blockKey++} className="my-1.5 text-[14px] leading-relaxed text-[var(--j-text)]">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return out;
}

function splitMarkdownBlocks(content: string): string[] {
  const lines = content.split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let inDetails = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (!inFence && /^:::details/i.test(trimmed)) {
      inDetails = true;
      current.push(line);
      continue;
    }
    if (!inFence && inDetails && trimmed === ':::') {
      inDetails = false;
      current.push(line);
      blocks.push(current.join('\n'));
      current = [];
      continue;
    }
    if (!inFence && !inDetails && trimmed === '' && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [];
      continue;
    }
    current.push(line);
  }

  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }

  return blocks;
}

const StructuredReportCard: React.FC<{
  title: string;
  sections: Array<{ key: string; value: string }>;
  verdictKey?: string;
}> = ({ title, sections, verdictKey }) => (
  <div className="my-2.5 rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] overflow-hidden">
    <div className="px-4 py-2.5 border-b border-[var(--j-border)] bg-[var(--j-elevated)]/60 flex items-center justify-between">
      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--j-text-secondary)]">
        {title}
      </span>
    </div>
    <div className="divide-y divide-[var(--j-border)]">
      {sections.map((sec, idx) => {
        const isVerdict = verdictKey && sec.key === verdictKey;
        return (
          <div
            key={`${sec.key}-${idx}`}
            className={`px-4 py-3 space-y-1 ${isVerdict ? getDecisionVerdictTone(sec.value) : ''}`}
          >
            <p
              className={`text-[10px] font-semibold uppercase tracking-[0.1em] ${
                isVerdict ? 'opacity-90' : 'text-[var(--j-accent)]'
              }`}
            >
              {sec.key}
            </p>
            <div className="text-[13.5px] leading-relaxed">
              {parseBlockNodes(sec.value)}
            </div>
          </div>
        );
      })}
    </div>
  </div>
);

const MemoMarkdownBlock = React.memo<{ text: string }>(({ text }) => {
  const nodes = React.useMemo(() => parseBlockNodes(text), [text]);
  return <>{nodes}</>;
});
MemoMarkdownBlock.displayName = 'MemoMarkdownBlock';

export const MarkdownRenderer: React.FC<{ content: string; isStreaming?: boolean }> = React.memo(
  ({ content, isStreaming }) => {
    const structuredDecision = useMemo(() => {
      if (isStreaming) return null;
      return parseStructuredSections(content, DECISION_KEYS);
    }, [content, isStreaming]);

    const structuredMsl = useMemo(() => {
      if (isStreaming || structuredDecision) return null;
      return parseStructuredSections(content, MSL_KEYS);
    }, [content, isStreaming, structuredDecision]);

    const isPlainSingleLine =
      !content.includes('\n') &&
      !content.includes('*') &&
      !content.includes('`') &&
      !content.includes('#') &&
      !content.includes('|') &&
      !content.startsWith('>');

    const blockTexts = React.useMemo(
      () =>
        isPlainSingleLine || structuredDecision || structuredMsl
          ? []
          : splitMarkdownBlocks(content),
      [content, isPlainSingleLine, structuredDecision, structuredMsl]
    );

    if (structuredMsl) {
      return (
        <div className="space-y-2">
          {structuredMsl.intro && (
            <div className="space-y-0.5">{parseBlockNodes(structuredMsl.intro)}</div>
          )}
          <StructuredReportCard
            title="MSL Setup Evaluation"
            sections={structuredMsl.sections}
            verdictKey="DECISION"
          />
        </div>
      );
    }

    if (structuredDecision) {
      return (
        <div className="space-y-2">
          {structuredDecision.intro && (
            <div className="space-y-0.5">{parseBlockNodes(structuredDecision.intro)}</div>
          )}
          <StructuredReportCard
            title="Decision Brief"
            sections={structuredDecision.sections}
            verdictKey="RECOMMENDATION"
          />
        </div>
      );
    }

    if (isPlainSingleLine) {
      return (
        <div className="space-y-0.5">
          <p className="my-1 text-[14px] leading-relaxed text-[var(--j-text)]">{content}</p>
        </div>
      );
    }

    return (
      <div className="space-y-0.5">
        {blockTexts.map((blockText, idx) => (
          <MemoMarkdownBlock key={idx} text={blockText} />
        ))}
      </div>
    );
  }
);

MarkdownRenderer.displayName = 'MarkdownRenderer';
