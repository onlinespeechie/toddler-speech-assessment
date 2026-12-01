import { prisma } from '@/lib/prisma';
import { buildSpotCheck, csvCell } from '@/lib/spotCheck';

export const dynamic = 'force-dynamic';

// Task 9: GET /api/admin/spot-check?from=YYYY-MM-DD&to=YYYY-MM-DD (default: last 3 months)
//         GET /api/admin/spot-check?type=out-of-range  (Task 8 attempts; all of them unless from/to are given)
// Behind the admin login (src/proxy.ts covers /api/admin/*). Contains personal details: do not store copies elsewhere.
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  const to = u.get('to') ? new Date(u.get('to') + 'T23:59:59Z') : new Date();
  const oor = u.get('type') === 'out-of-range';
  // default window: last 3 months for submissions, everything for the (small) out-of-range list
  const from = u.get('from') ? new Date(u.get('from') + 'T00:00:00Z') : oor ? new Date(0) : new Date(new Date(to).setMonth(to.getMonth() - 3));
  if (isNaN(+from) || isNaN(+to)) return new Response('Bad date', { status: 400 });
  const day = new Date().toISOString().slice(0, 10);
  const headers = (name: string) => ({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });

  if (oor) {
    const rows = await prisma.outOfRangeAttempt.findMany({ where: { createdAt: { gte: from, lte: to } }, orderBy: { createdAt: 'asc' } });
    const csv = [['Entered (UTC)', 'Date of birth', 'Age months', 'Age days', 'Result'],
      ...rows.map((r) => [r.createdAt.toISOString().slice(0, 19).replace('T', ' '), r.childDob.toISOString().slice(0, 10), r.ageMonths, r.ageDays, r.reason])]
      .map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
    return new Response(csv, { headers: headers(`${day} Out-of-range attempts.csv`) });
  }

  const [subs, questions, all] = await Promise.all([
    prisma.submission.findMany({ where: { createdAt: { gte: from, lte: to } }, orderBy: { createdAt: 'asc' }, include: { answers: { select: { questionId: true, value: true } } } }),
    prisma.question.findMany({ select: { id: true, internalCode: true, options: { select: { text: true, weight: true } } } }),
    prisma.submission.findMany({ select: { id: true, createdAt: true, parentEmail: true } }), // whole history, so repeat quizzes are found
  ]);
  const csv = buildSpotCheck(subs, questions.map((q) => ({ id: q.id, code: q.internalCode, options: q.options })), all);
  return new Response(csv, { headers: headers(`${day} Quiz Results Spot Check.csv`) });
}
