import type { CSSProperties } from 'react'
import ReactMarkdown from 'react-markdown'
import type { FinalReport as FinalReportType } from '../api/client'

interface Props {
  report: FinalReportType
}

const AGENT_COLOR: Record<string, string> = {
  claude:  '#a78bfa',
  chatgpt: '#34d399',
  gemini:  '#60a5fa',
}

const s: Record<string, CSSProperties> = {
  card: {
    background: 'var(--final-report-bg)',
    border: '1.5px solid var(--border-final-report)',
    borderRadius: 16,
    padding: '1.5rem 1.75rem',
    marginTop: '1rem',
  },
  heading: {
    fontSize: '1.1rem',
    fontWeight: 800,
    color: 'var(--accent-light)',
    marginBottom: '1.25rem',
  },
  section: {
    marginBottom: '1.25rem',
  },
  sectionTitle: {
    fontWeight: 700,
    color: 'var(--text-muted)',
    fontSize: '0.78rem',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.08em',
    marginBottom: '0.5rem',
  },
  list: {
    paddingLeft: '1.2rem',
    color: 'var(--text)',
    lineHeight: 1.7,
    fontSize: '0.92rem',
  },
  stance: {
    color: 'var(--text-muted)',
    fontSize: '0.88rem',
  },
  recommendation: {
    background: 'var(--bg-recommendation)',
    borderLeft: '3px solid #34d399',
    padding: '0.75rem 1rem',
    borderRadius: '0 8px 8px 0',
    color: 'var(--text-recommendation)',
    lineHeight: 1.7,
    fontSize: '0.97rem',
  },
  recMd: {
    all: 'unset' as const,
    display: 'block',
  },
}

function pillStyle(color: string): CSSProperties {
  return {
    display: 'inline-block',
    padding: '0.2rem 0.6rem',
    borderRadius: 999,
    background: `${color}22`,
    color: color,
    fontSize: '0.8rem',
    fontWeight: 700,
    marginRight: '0.4rem',
  }
}

export default function FinalReport({ report }: Props) {
  return (
    <div style={s.card}>
      <div style={s.heading}>Synthesis Report</div>

      <div style={s.section}>
        <div style={s.sectionTitle}>Agent Positions</div>
        {report.agent_summaries.map(summary => (
          <div key={summary.agent} style={{ marginBottom: '0.8rem' }}>
            <div style={{ marginBottom: '0.3rem' }}>
              <span style={pillStyle(AGENT_COLOR[summary.agent] ?? '#94a3b8')}>
                {summary.agent}
              </span>
              <span style={s.stance}>{summary.stance}</span>
            </div>
            <ul style={s.list}>
              {summary.key_points.map((pt, i) => <li key={i}>{pt}</li>)}
            </ul>
          </div>
        ))}
      </div>

      {report.agreements.length > 0 && (
        <div style={s.section}>
          <div style={s.sectionTitle}>Where they agree</div>
          <ul style={s.list}>
            {report.agreements.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        </div>
      )}

      {report.disagreements.length > 0 && (
        <div style={s.section}>
          <div style={s.sectionTitle}>Key disagreements</div>
          <ul style={s.list}>
            {report.disagreements.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        </div>
      )}

      <div style={s.section}>
        <div style={s.sectionTitle}>Final Recommendation</div>
        <div style={s.recommendation}>
          <ReactMarkdown
            components={{
              p: ({ children }) => <p style={{ margin: '0 0 0.5rem 0' }}>{children}</p>,
              ul: ({ children }) => <ul style={{ paddingLeft: '1.2rem', margin: '0.25rem 0' }}>{children}</ul>,
              ol: ({ children }) => <ol style={{ paddingLeft: '1.2rem', margin: '0.25rem 0' }}>{children}</ol>,
              li: ({ children }) => <li style={{ marginBottom: '0.25rem' }}>{children}</li>,
              strong: ({ children }) => <strong style={{ color: 'var(--text)' }}>{children}</strong>,
              h3: ({ children }) => <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0.5rem 0 0.25rem' }}>{children}</h3>,
            }}
          >
            {report.recommendation}
          </ReactMarkdown>
        </div>
      </div>
    </div>
  )
}
