// V1.03 Task 4: question wording fixes and band changes for the existing 15-44 month bands.
// Safe to repeat. Only touches the questions/placements named below; never clears anything else.
// Run once per database after seed-v103-young-bands.ts:  npx tsx scripts/seed-v103-question-changes.ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Wording from handover tab 1. Q61 has two wordings in the sheet (long in scored bands, short "(ruler and car)" in
// bridge bands) but one row in the database, so every band shows the long one that includes the test instructions.
const texts: Record<string, string> = {
  Q60: 'Can your child tell you their first name or nickname if you ask "what\'s your name?"',
  Q61: 'Does your child understand "up" and "down"?\n\nLean a ruler against a box. Drive a toy car up and down it twice, saying "up" and "down". Then ask your child: "Drive the car up." "Drive the car down." Don\'t point or show them.',
  Q62: 'Can your child tell you their first and last name if you ask "what\'s your name?"',
  Q66: 'When your child talks to you, do they put two or more words together? (e.g. "more milk", "daddy come", "mum sit", "red car")',
  Q67: 'Does your child ask questions like "what\'s that?", "where\'s teddy?" or "why?"',
};

// Tab 2: Q66 added to 31-44 mo; 39-44 mo drops Q65/Q68 and shows Q56 (stage only) instead.
const add: [string, string][] = [
  ['31-34 months', 'Q66'], ['34-38 months', 'Q66'], ['39-44 months', 'Q66'], ['39-44 months', 'Q56'],
];
const remove: [string, string][] = [['39-44 months', 'Q65'], ['39-44 months', 'Q68']];

async function main() {
  for (const [code, text] of Object.entries(texts)) {
    const r = await prisma.question.updateMany({ where: { internalCode: code }, data: { text } });
    console.log(`${code}: ${r.count ? 'text set' : 'NOT FOUND'}`);
  }

  const seq = new Map((await prisma.questionSequence.findMany()).map((s) => [s.title, s.id]));
  const qs = new Map((await prisma.question.findMany()).map((q) => [q.internalCode, q.id]));
  const ids = ([t, c]: [string, string]) => ({ sequenceId: seq.get(t)!, questionId: qs.get(c)! });

  for (const pair of remove) {
    const r = await prisma.sequencePlacement.deleteMany({ where: ids(pair) });
    console.log(`Removed ${pair[1]} from ${pair[0]}: ${r.count}`);
  }
  for (const pair of add) {
    const { sequenceId, questionId } = ids(pair);
    if (!sequenceId || !questionId) { console.warn(`Missing ${pair}, skipped`); continue; }
    if (await prisma.sequencePlacement.findUnique({ where: { sequenceId_questionId: { sequenceId, questionId } } })) continue;
    const order = await prisma.sequencePlacement.count({ where: { sequenceId } });
    await prisma.sequencePlacement.create({ data: { sequenceId, questionId, order, isScored: false, questionType: 'Comm Stage' } });
    console.log(`Placed ${pair[1]} in ${pair[0]} (Comm Stage)`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
