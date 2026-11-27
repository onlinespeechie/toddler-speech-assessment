// V1.03 Task 3: adds the 10, 12 and 14 month bands and the new questions Q29-Q36.
// Additive only: creates what is missing, never deletes or edits existing questions or placements.
// Run once per database:  npx tsx scripts/seed-v103-young-bands.ts   (check DATABASE_URL first, this writes to it)
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Age windows are whole months (route.ts looks up by months); 9 is the new minimum age.
const sequences = [
  { title: '10 months', min: 9, max: 10 },
  { title: '12 months', min: 11, max: 12 },
  { title: '14 months', min: 13, max: 14 },
];

const A = { options: [['Yes', 10], ['Not yet', 0]] as const };
const B = { options: [['Always/Mostly', 10], ['Sometimes', 5], ['Rarely/Not Yet', 0]] as const };

// Texts from handover tab 1 (V1.03).
const newQuestions: { code: string; text: string; category: string; fmt: typeof A | typeof B }[] = [
  { code: 'Q29', category: 'Expressive', fmt: B, text: "Does your child say sounds such as 'ma', 'ba', 'ga', or 'ka'?" },
  { code: 'Q30', category: 'Expressive', fmt: B, text: 'When you imitate the sounds your child makes, do they repeat back the same sounds?' },
  { code: 'Q31', category: 'Expressive', fmt: B, text: "Does your child babble with repeated sounds such as da-da, ga-ga, ba-ba, ma-ma? These sounds don't need to be real words or have meaning." },
  { code: 'Q32', category: 'Expressive', fmt: B, text: "If you ask your child to play a hand gesture game (e.g. clap your hands, peekaboo, bye bye), will they try to do so (when you haven't shown them the game first)?" },
  { code: 'Q33', category: 'Comprehension', fmt: B, text: 'When you ask your child to follow a simple instruction without gestures, such as "give to mum, put down, come here", will they do so?' },
  { code: 'Q34', category: 'Expressive', fmt: A, text: "Can your child say at least three words/sounds to refer to something? E.g. Mama, Dada, 'Wawa' for water, 'Nana' for banana. (It doesn't need to be an accurate word, but used consistently to mean something or someone)." },
  { code: 'Q35', category: 'Comprehension', fmt: A, text: 'Does your child look at objects you name, when you ask "Where is the cup"? (or ball, shoe, teddy). Ensure that the named object is physically present. Mark yes if they know at least one object.' },
  { code: 'Q36', category: 'Expressive', fmt: A, text: 'Can your child indicate they mean "no" or "yes" by shaking their head?' },
];

// Handover tab 2 "Age Range View". Q37-Q41 and Q40 already exist in the database.
const placements: [string, string, 'Scored' | 'Comm Stage'][] = [
  ...['Q29', 'Q30', 'Q31', 'Q32', 'Q33', 'Q34'].map((c) => ['10 months', c, 'Scored'] as [string, string, 'Scored']),
  ...['Q31', 'Q32', 'Q33', 'Q34', 'Q35', 'Q40'].map((c) => ['12 months', c, 'Scored'] as [string, string, 'Scored']),
  ...['Q34', 'Q40', 'Q36', 'Q38', 'Q37', 'Q39'].map((c) => ['14 months', c, 'Scored'] as [string, string, 'Scored']),
  ['14 months', 'Q41', 'Comm Stage'], // stage only, not scored
];

async function main() {
  for (const s of sequences) {
    await prisma.questionSequence.upsert({
      where: { id: s.title.replace(' ', '_') },
      update: { minMonths: s.min, maxMonths: s.max },
      create: { id: s.title.replace(' ', '_'), title: s.title, minMonths: s.min, maxMonths: s.max },
    });
  }

  for (const q of newQuestions) {
    const exists = await prisma.question.findUnique({ where: { internalCode: q.code } });
    if (exists) { console.log(`${q.code} exists, left alone`); continue; }
    await prisma.question.create({
      data: {
        internalCode: q.code, text: q.text, category: q.category, videoUrl: null,
        options: { create: q.fmt.options.map(([text, weight]) => ({ text, weight })) },
      },
    });
    console.log(`Created ${q.code}`);
  }

  const seq = new Map((await prisma.questionSequence.findMany()).map((s) => [s.title, s.id]));
  const qs = new Map((await prisma.question.findMany()).map((q) => [q.internalCode, q.id]));
  for (const [title, code, type] of placements) {
    const sequenceId = seq.get(title), questionId = qs.get(code);
    if (!sequenceId || !questionId) { console.warn(`Missing ${!sequenceId ? title : code}, skipped`); continue; }
    const exists = await prisma.sequencePlacement.findUnique({ where: { sequenceId_questionId: { sequenceId, questionId } } });
    if (exists) continue;
    const order = await prisma.sequencePlacement.count({ where: { sequenceId } });
    await prisma.sequencePlacement.create({ data: { sequenceId, questionId, order, isScored: type === 'Scored', questionType: type } });
    console.log(`Placed ${code} in ${title} (${type})`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
