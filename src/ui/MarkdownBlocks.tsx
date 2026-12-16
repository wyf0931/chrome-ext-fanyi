import React from 'react';

interface MarkdownBlocksProps {
  text: string;
  streaming?: boolean;
}

/**
 * Lightweight, zero-dependency Swiss-typographic renderer for Summarizer & Outline outputs.
 * Cleanly renders ## headings, nested bullets, and **bold** inline spans without XSS risks.
 */
export const MarkdownBlocks: React.FC<MarkdownBlocksProps> = ({ text, streaming }) => {
  const lines = text.split('\n');

  return (
    <div className="space-y-1.5 text-[14px] leading-[1.68]" style={{ color: 'var(--gloss-ink)' }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const isLast = idx === lines.length - 1;
        if (!line.trim()) {
          return <div key={idx} className="h-1" />;
        }

        // Heading (## or ###)
        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          return (
            <div
              key={idx}
              className={level <= 2 ? 'pt-1.5 font-semibold text-[14px]' : 'pt-1 font-medium text-[13.5px]'}
              style={{ color: 'var(--gloss-ink)' }}
            >
              {renderInlineBold(headingMatch[2])}
              {streaming && isLast && <span className="gloss-caret" />}
            </div>
          );
        }

        // Bullet (- or * or numbered 1.)
        const bulletMatch = line.match(/^(\s*)(?:[-*•]|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
          const indentLevel = Math.min(2, Math.floor(bulletMatch[1].length / 2));
          return (
            <div
              key={idx}
              className="flex items-start gap-2"
              style={{ paddingLeft: `${indentLevel * 14}px` }}
            >
              <span
                className="mt-[9px] h-[4.5px] w-[4.5px] shrink-0 rounded-full"
                style={{
                  background: indentLevel === 0 ? 'var(--gloss-accent)' : 'var(--gloss-ink-muted)',
                }}
              />
              <span className="flex-1">
                {renderInlineBold(bulletMatch[2])}
                {streaming && isLast && <span className="gloss-caret" />}
              </span>
            </div>
          );
        }

        return (
          <p key={idx} className="m-0">
            {renderInlineBold(line)}
            {streaming && isLast && <span className="gloss-caret" />}
          </p>
        );
      })}
    </div>
  );
};

function renderInlineBold(text: string): React.ReactNode[] {
  const segments = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      return (
        <strong key={i} className="font-semibold" style={{ color: 'var(--gloss-ink)' }}>
          {seg.slice(2, -2)}
        </strong>
      );
    }
    if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
      return (
        <code
          key={i}
          className="gloss-mono rounded px-1 py-0.5 text-[12.5px]"
          style={{
            background: 'var(--gloss-bg-subtle)',
            color: 'var(--gloss-accent-ink)',
          }}
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{seg}</React.Fragment>;
  });
}
