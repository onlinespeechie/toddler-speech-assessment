import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { signPdfUrl } from '@/lib/pdfToken';
import { checkEmail } from '@/lib/emailCheck';
import { normaliseEmail } from '@/lib/emailTypo';
import { scoreOutcome, speechClarityConcern as icsConcern } from '@/lib/scoring';
import { delayFlag, type DelayFlag } from '@/lib/delayFlag';
import { commStage as computeCommStage, bandForAge, normaliseAnswer, STAGE_LABEL } from '@/lib/commStage';

export async function POST(req: Request) {
  if (!rateLimit(`submit:${getClientIp(req)}`, 10, 10 * 60_000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  try {
    const body = await req.json();
    const { parentName, parentEmail: rawParentEmail, childFirstName, childDoB, totalScore, finalTag, answers, sessionId } = body;

    if (!parentName || !rawParentEmail || !childDoB) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Trim + lowercase the domain, then block bad/disposable/no-mail addresses before anything is saved or sent to Kit.
    const parentEmail = normaliseEmail(String(rawParentEmail));
    const emailCheck = await checkEmail(parentEmail);
    if (!emailCheck.ok) {
      return NextResponse.json({ error: emailCheck.message }, { status: 400 });
    }

    // Precise age calculation in months and days
    const now = new Date();
    const dob = new Date(childDoB);

    if (isNaN(dob.getTime())) {
      return NextResponse.json({ error: 'Invalid date of birth' }, { status: 400 });
    }

    let ageMonths = (now.getFullYear() - dob.getFullYear()) * 12 + now.getMonth() - dob.getMonth();
    let ageDays = now.getDate() - dob.getDate();
    
    if (ageDays < 0) {
      ageMonths--;
      // get days in the previous month
      const daysInPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
      ageDays += daysInPrevMonth;
    }
    
    const recommendations: string[] = [];
    const expressiveCodes = ['Q29', 'Q30', 'Q31', 'Q32', 'Q34', 'Q36', 'Q37', 'Q40', 'Q41', 'Q42', 'Q44', 'Q45', 'Q46', 'Q47', 'Q48', 'Q49', 'Q50', 'Q51', 'Q52', 'Q53', 'Q55', 'Q56', 'Q58', 'Q60', 'Q62', 'Q64'];
    const comprehensionCodes = ['Q33', 'Q35', 'Q38', 'Q39', 'Q43', 'Q54', 'Q57', 'Q59', 'Q61', 'Q63'];

    interface QuizAnswer {
      questionId: string;
      questionText: string;
      questionCode: string | null;
      weight: number;
      text: string;
    }

    function getCategory(code: string | null) {
      if (!code) return null;
      if (expressiveCodes.includes(code)) return 'Expressive';
      if (comprehensionCodes.includes(code)) return 'Comprehension';
      return null;
    }

    // 1. Scoring Thresholds (Output 1)
    const score = typeof totalScore === 'number' ? totalScore : 0;
    const output1 = scoreOutcome(ageMonths, ageDays, score);

    let answersToSave: { questionId: string; questionText: string; value: string }[] = [];
    let commStage = "ENGAGER";
    let speechClarityConcern = false;
    let flag: DelayFlag | null = null;

    const userAnswers = (answers || []) as QuizAnswer[];

    if (answers && Array.isArray(answers)) {
      let expressiveTotal = 0;
      let comprehensionTotal = 0;

      answersToSave = userAnswers.map((a: QuizAnswer) => {
        const cat = getCategory(a.questionCode);
        if (cat === 'Expressive') expressiveTotal += (a.weight || 0);
        if (cat === 'Comprehension') comprehensionTotal += (a.weight || 0);
        return {
          questionId: a.questionId || 'Unknown',
          questionText: a.questionText || 'Unknown',
          value: a.text || 'Unknown'
        };
      });

      if (expressiveTotal > 0 || comprehensionTotal > 0) {
        recommendations.push(`Sub-totals - Expressive: ${expressiveTotal}, Comprehension: ${comprehensionTotal}`);
      }

      // 2. Speech Clarity (Output 2)
      const icsAnswers = userAnswers.filter((a: QuizAnswer) => a.questionCode?.startsWith('ICS'));
      if (icsAnswers.length > 0) {
        if (icsConcern(icsAnswers.map((a: QuizAnswer) => a.weight || 0))) {
          recommendations.push("SPEECH CLARITY CONCERN");
          speechClarityConcern = true;
        }
      }

      // 4. Comm Stage (Output 3): V1.03 rules per age band, see src/lib/commStage.ts (handover tab 5)
      const answerFor = (code: string) => {
        const found = userAnswers.find((a: QuizAnswer) => a.questionCode && a.questionCode.split('_')[0] === code);
        return normaliseAnswer(found?.text);
      };
      const band = bandForAge(ageMonths, ageDays);
      const stageKey = computeCommStage(band, answerFor);
      commStage = STAGE_LABEL[stageKey];

      // 5. Delay flag (Output 4): Early concern / Severe delay, see src/lib/delayFlag.ts (handover tab 9)
      flag = delayFlag(band, ageMonths, stageKey, answerFor);
      if (flag) recommendations.push(flag.level.toUpperCase());

      recommendations.push(commStage);
    }

    const submission = await prisma.submission.create({
      data: {
        parentName,
        parentEmail,
        childFirstName: childFirstName || null,
        childDob: new Date(childDoB),
        totalScore: score,
        scoreStatus: output1,
        speechClarity: speechClarityConcern ? "SPEECH CLARITY CONCERN" : "NO CONCERN",
        communicationStage: commStage,
        delayFlag: flag?.level ?? null,
        delayFlagTagId: flag?.tagId ?? null,
        answers: {
          create: answersToSave
        }
      }
    });

    if (sessionId) {
      try {
        await prisma.quizSession.update({
          where: { id: sessionId },
          data: {
            completedAt: new Date(),
            submissionId: submission.id
          }
        });
      } catch (err) {
        console.error("Failed to update QuizSession for sessionId:", sessionId, err);
      }
    }

    // --- ConvertKit CRM Sync ---
    // Reliability note: each call below gets its own retry-with-backoff, and the three
    // independent tag calls run in parallel instead of sequentially, so a single slow/flaky
    // ConvertKit request can no longer block or silently swallow the others. Each failure is
    // logged individually (with the submission id + email) rather than one generic error, so a
    // partial sync failure is actually diagnosable in Vercel logs afterward.
    try {
      const CONVERTKIT_API_KEY = process.env.CONVERTKIT_API_KEY;
      const CONVERTKIT_FORM_ID = process.env.CONVERTKIT_FORM_ID;

      if (CONVERTKIT_API_KEY && CONVERTKIT_FORM_ID) {
        type CkResult = { ok: boolean; label: string; error?: unknown };

        async function ckFetchWithRetry(
          label: string,
          url: string,
          payload: Record<string, unknown>,
          retries = 2
        ): Promise<CkResult> {
          let lastError: unknown = null;
          for (let attempt = 0; attempt <= retries; attempt++) {
            try {
              const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify(payload)
              });
              if (res.ok) return { ok: true, label };
              lastError = await res.text();
              console.error(
                `ConvertKit ${label} failed for ${parentEmail} (submission ${submission.id}), attempt ${attempt + 1}/${retries + 1}, status ${res.status}:`,
                lastError
              );
            } catch (err) {
              lastError = err;
              console.error(
                `ConvertKit ${label} threw for ${parentEmail} (submission ${submission.id}), attempt ${attempt + 1}/${retries + 1}:`,
                err
              );
            }
            if (attempt < retries) {
              const delayMs = 300 * Math.pow(3, attempt); // 300ms, then 900ms
              await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
          }
          return { ok: false, label, error: lastError };
        }

        const ckEndpoint = `https://api.convertkit.com/v3/forms/${CONVERTKIT_FORM_ID}/subscribe`;
        const subscribePayload = {
          api_key: CONVERTKIT_API_KEY,
          email: parentEmail,
          first_name: parentName,
          fields: {
            childs_date_of_birth: childDoB,
            child_first_name: childFirstName || '',
            childs_first_name: childFirstName || '',
            overall_score: output1,
            speech_clarity: speechClarityConcern ? "SPEECH CLARITY CONCERN" : "NO CONCERN",
            comm_stage: commStage
          }
        };

        const subscribeResult = await ckFetchWithRetry('form subscribe', ckEndpoint, subscribePayload);

        // --- Tagging Logic (score, comm stage, speech clarity) - independent, run in parallel ---
        let tagId: number | null = null;
        if (output1 === 'Delayed') tagId = 3672935;
        else if (output1 === 'At Risk') tagId = 3672943;
        else if (output1 === 'On Track') tagId = 3672966;

        let stageTagId: number | null = null;
        if (commStage === 'ENGAGER') stageTagId = 3672938;
        else if (commStage === 'SINGLE WORD USER') stageTagId = 3673005;
        else if (commStage === 'PHRASE USER') stageTagId = 3719653;
        else if (commStage === 'CONVERSATIONALIST') stageTagId = 3719655;

        const tagCalls: Promise<CkResult>[] = [];

        if (tagId) {
          tagCalls.push(ckFetchWithRetry(
            `score tag (${output1})`,
            `https://api.convertkit.com/v3/tags/${tagId}/subscribe`,
            { api_key: CONVERTKIT_API_KEY, email: parentEmail }
          ));
        }
        if (stageTagId) {
          tagCalls.push(ckFetchWithRetry(
            `comm stage tag (${commStage})`,
            `https://api.convertkit.com/v3/tags/${stageTagId}/subscribe`,
            { api_key: CONVERTKIT_API_KEY, email: parentEmail }
          ));
        }
        if (speechClarityConcern) {
          tagCalls.push(ckFetchWithRetry(
            'speech clarity tag',
            `https://api.convertkit.com/v3/tags/20536350/subscribe`,
            { api_key: CONVERTKIT_API_KEY, email: parentEmail }
          ));
        }

        if (flag) {
          tagCalls.push(ckFetchWithRetry(
            `delay flag tag (${flag.level})`,
            `https://api.convertkit.com/v3/tags/${flag.tagId}/subscribe`,
            { api_key: CONVERTKIT_API_KEY, email: parentEmail }
          ));
        }

        // Repeat quiz: a child (same date of birth) keeps only their latest flag. Remove tags that no child of this
        // parent has as their latest flag any more; another child's (different date of birth) flag is never removed.
        const CONVERTKIT_API_SECRET = process.env.CONVERTKIT_API_SECRET;
        if (CONVERTKIT_API_SECRET) {
          try {
            const all = await prisma.submission.findMany({
              where: { parentEmail: { equals: parentEmail, mode: 'insensitive' } },
              orderBy: { createdAt: 'asc' },
              select: { id: true, childDob: true, delayFlagTagId: true },
            });
            const latestTags = (rows: typeof all) => {
              const perChild = new Map<string, number | null>();
              for (const r of rows) perChild.set(r.childDob.toISOString().slice(0, 10), r.delayFlagTagId);
              return new Set([...perChild.values()].filter((t): t is number => t != null));
            };
            const before = latestTags(all.filter((r) => r.id !== submission.id));
            const after = latestTags(all);
            const stale = [...before].filter((t) => !after.has(t));
            if (stale.length > 0) {
              const lookup = await fetch(`https://api.convertkit.com/v3/subscribers?api_secret=${CONVERTKIT_API_SECRET}&email_address=${encodeURIComponent(parentEmail)}`);
              const subscriberId = (await lookup.json())?.subscribers?.[0]?.id;
              if (subscriberId) {
                for (const t of stale) {
                  const rm = await fetch(`https://api.convertkit.com/v3/subscribers/${subscriberId}/tags/${t}?api_secret=${CONVERTKIT_API_SECRET}`, { method: 'DELETE' });
                  if (!rm.ok) console.error(`ConvertKit old flag tag ${t} removal failed for ${parentEmail} (submission ${submission.id}), status ${rm.status}`);
                }
              } else {
                console.error(`ConvertKit subscriber lookup failed, old flag tags not removed for ${parentEmail} (submission ${submission.id})`);
              }
            }
          } catch (err) {
            console.error(`Old delay flag tag cleanup failed for ${parentEmail} (submission ${submission.id}):`, err);
          }
        }

        const tagResults = await Promise.allSettled(tagCalls);

        const failedLabels = [
          ...(subscribeResult.ok ? [] : [subscribeResult.label]),
          ...tagResults
            .map((r) => (r.status === 'fulfilled' ? r.value : { ok: false, label: 'tag call (rejected)' } as CkResult))
            .filter((r) => !r.ok)
            .map((r) => r.label)
        ];

        if (failedLabels.length > 0) {
          console.error(
            `ConvertKit sync partially failed for ${parentEmail} (submission ${submission.id}) after retries: ${failedLabels.join(', ')}`
          );
        }
      } else {
        console.warn('ConvertKit API Key or Form ID is missing. Please add CONVERTKIT_FORM_ID to .env. Skipping ConvertKit sync.');
      }
    } catch (crmError) {
      console.error('ConvertKit Sync failed:', crmError);
    }
    const pdfLink = signPdfUrl(submission.id);
    const pdfUrl = pdfLink ? `/api/pdf/${submission.id}?exp=${pdfLink.exp}&sig=${pdfLink.sig}` : null;

    return NextResponse.json({
      success: true,
      submission: submission,
      pdfUrl,
    });

  } catch (error) {
    console.error('API /assessment/submit Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
