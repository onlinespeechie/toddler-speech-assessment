import { prisma } from '@/lib/prisma';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function OutOfRangePage() {
  const attempts = await prisma.outOfRangeAttempt.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  const young = attempts.filter((a) => a.reason === 'too young').length;
  const th = { padding: '12px 8px' } as const;

  return (
    <div style={{ padding: '40px', maxWidth: '1000px', margin: '0 auto', fontFamily: "'Quicksand', sans-serif" }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <h1 style={{ fontSize: '2.5rem', margin: 0 }}>Out-of-range attempts</h1>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          <a href="/api/admin/spot-check?type=out-of-range" className="btn btn-primary" style={{ textDecoration: 'none', padding: '8px 16px' }}>Download all as CSV</a>
          <Link href="/admin" style={{ color: 'var(--text-muted)', textDecoration: 'none', fontWeight: 600 }}>&larr; Back to Admin</Link>
        </div>
      </div>
      <p style={{ marginBottom: '24px', color: 'var(--text-muted)' }}>
        Dates of birth entered outside 9 months 0 days to 44 months 30 days. Latest {attempts.length}: {young} too young, {attempts.length - young} too old.
      </p>
      <div className="card-panel" style={{ overflowX: 'auto', padding: '24px 16px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.95rem' }}>
          <thead>
            <tr style={{ borderBottom: '2px solid var(--border-color)' }}>
              <th style={th}>Entered (UTC)</th><th style={th}>Date of birth</th><th style={th}>Age</th><th style={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((a) => (
              <tr key={a.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                <td style={{ ...th, whiteSpace: 'nowrap' }}>{a.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                <td style={{ ...th, whiteSpace: 'nowrap' }}>{a.childDob.toISOString().slice(0, 10)}</td>
                <td style={{ ...th, whiteSpace: 'nowrap' }}>{a.ageMonths} months {a.ageDays} days</td>
                <td style={{ ...th, fontWeight: 700 }}>{a.reason === 'too young' ? 'Too young' : 'Too old'}</td>
              </tr>
            ))}
            {attempts.length === 0 && (
              <tr><td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>No attempts recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
