import type { CSSProperties } from 'react'
import type { FinalReport as FinalReportType } from '../api/client'

interface Props {
  report: FinalReportType
}

const AGENT_COLOR: Record<string, string> = {
  claude: '#a78bfa',
  chatgpt: '#34d399',
  gemini: '#60a5fa',
}

const s = {
  card: {
    background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
    border: '1.5px solid #7c3aed',
    borderRadius: 16,
    padding: '1.5rem 1.75rem',
    marginTop: '2rem',
  } as CSSProperties,
  heading: {
    fontSize: '1.3rem',
    fontWeight: 800,
    color: '#c4b5fd',
    marginBottom: '1.25rem',
  } as CSSProperties,
  section: {
    marginBottom: '1.25rem',
  } as CSSProperties,
  sectionTitle: {
    fontWeight: 700,
    color: '#94a3b8',
    fontSize: '0.8rem',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.08em',
    marginBottom: '0.5rem',
  } as CSSProperties,
  list: {
    paddingLeft: '1.2rem',
    color: '#cbd5e1',
    lineHeight: 1.7,
    fontSize: '0.92rem',
  } as CSSProperties,
  recommendation: {
    background: '#0f172a',
    borderLeft: '3px solid #34d399',
    padding: '0.75rem 1rem',
    borderRadius: '0 8px 8px 0',
    color: '#e2e8f0',
    lineHeight: 1.7,
    fontSize: '0.97rem',
  } as CSSProperties,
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

      {/* Per-agent summaries */}
      <div style={s.section}>
        <div style={s.sectionTitle}>Agent Positions</div>
        {report.agent_summaries.map(summary => (
          <div key={summary.agent} style={{ marginBottom: '0.8rem' }}>
            <div style={{ marginBottom: '0.3rem' }}>
              <span style={pillStyle(AGENT_COLOR[summary.agent] ?? '#94a3b8')}>
                {summary.agent}
              </span>
              <span style={{ color: '#94a3b8', fontSize: '0.88rem' }}>{summary.stance}</span>
            </div>
            <ul style={s.list}>
              {summary.key_points.map((pt, i) => <li key={i}>{pt}</li>)}
            </ul>
          </div>
        ))}
      </div>

      {/* Agreements */}
      {report.agreements.length > 0 && (
        <div style={s.section}>
          <div style={s.sectionTitle}>Where they agree</div>
          <ul style={s.list}>
            {report.agreements.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        </div>
      )}

      {/* Disagreements */}
      {report.disagreements.length > 0 && (
        <div style={s.section}>
          <div style={s.sectionTitle}>Key disagreements</div>
          <ul style={s.list}>
            {report.disagreements.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        </div>
      )}

      {/* Recommendation */}
      <div style={s.section}>
        <div style={s.sectionTitle}>Final Recommendation</div>
        <div style={s.recommendation}>{report.recommendation}</div>
      </div>
    </div>
  )
}
