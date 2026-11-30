import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { ageAt, outOfRangeReason } from '@/lib/ageAt';

export async function POST(req: Request) {
  if (!rateLimit(`assessment:${getClientIp(req)}`, 20, 10 * 60_000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  try {
    const body = await req.json();
    const { childDoB, sessionId } = body;

    if (!childDoB) {
      return NextResponse.json({ error: 'Missing Date of Birth' }, { status: 400 });
    }

    // Precise age calculation in months (day-of-month anniversary)
    const now = new Date();
    const dob = new Date(childDoB);
    
    let ageMonths = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth());
    if (now.getDate() < dob.getDate()) {
      ageMonths--;
    }

    if (ageMonths < 9 || ageMonths > 44) {
      // Task 8: log the attempt; never let logging change what the parent sees.
      try {
        const { months, days } = ageAt(dob, now);
        const reason = outOfRangeReason(months);
        if (reason) await prisma.outOfRangeAttempt.create({ data: { childDob: dob, ageMonths: months, ageDays: days, reason } });
      } catch (err) {
        console.error('Failed to record out-of-range attempt:', err);
      }
      return NextResponse.json({ 
        error: 'Oops! The Online Speechie Screener is only for children aged 9 to 44 months (9 months to 3 years 8 months)',
        outOfRange: true,
        calculated_age_months: ageMonths
      }, { status: 400 });
    }

    // Fetch the appropriate QuestionSequence
    const sequence = await prisma.questionSequence.findFirst({
      where: {
        id: { not: 'ICS_SEQUENCE' }, // ICS covers ages 0-999 and would otherwise match first
        minMonths: { lte: ageMonths },
        maxMonths: { gte: ageMonths },
      },
      include: {
        placements: {
          orderBy: { order: 'asc' },
          include: {
            question: {
              include: { options: true }
            }
          }
        }
      }
    });

    if (!sequence) {
      return NextResponse.json({ 
        error: 'No question sequence found for the given age bracket',
        ageMonths 
      }, { status: 404 });
    }

    // Fetch the ICS Sequence
    // No speech clarity questions at 10, 12 and 14 months (V1.03)
    const icsSequence = ageMonths <= 14 ? null : await prisma.questionSequence.findUnique({
      where: { id: 'ICS_SEQUENCE' },
      include: {
        placements: {
          orderBy: { order: 'asc' },
          include: {
            question: {
              include: { options: true }
            }
          }
        }
      }
    });

    // Calculate total question sequence length
    const totalQuestions = (sequence?.placements?.length || 0) + (icsSequence?.placements?.length || 0);

    // Create or update QuizSession
    let session;
    if (sessionId) {
      try {
        session = await prisma.quizSession.update({
          where: { id: sessionId },
          data: {
            currentStep: 1,
            sequenceLength: totalQuestions
          }
        });
      } catch (err) {
        console.error("Failed to update existing QuizSession, creating new one:", err);
      }
    }

    if (!session) {
      session = await prisma.quizSession.create({
        data: {
          currentStep: 1,
          sequenceLength: totalQuestions
        }
      });
    }

    return NextResponse.json({
      sessionId: session.id,
      ageMonths,
      sequence,
      icsSequence
    });

  } catch (error) {
    console.error('API /assessment Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
