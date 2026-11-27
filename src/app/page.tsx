'use client';

import { useState, useEffect } from 'react';
import ResultsPage from '../components/ResultsPage';
import EmailFixBanner from '../components/EmailFixBanner';
import { suggestEmail, normaliseEmail } from '../lib/emailTypo';

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    posthog?: { capture: (event: string) => void };
  }
}

type Option = {
  id: string;
  text: string;
  weight: number;
};

type Question = {
  id: string;
  text: string;
  internalCode?: string | null;
  videoUrl?: string | null;
  options: Option[];
};

type Placement = {
  isScored: boolean;
  questionType?: string | null;
  question: Question;
};

type SequenceData = {
  id: string;
  title: string;
  placements: Placement[];
};

type AssessmentData = {
  ageMonths: number;
  sequence: SequenceData;
  icsSequence: SequenceData | null;
};

// Fires an fbq event at most once per browser tab session (mirrors the Lead event guard in ResultsPage.tsx)
function fireFbqOnce(key: string, ...args: Parameters<NonNullable<Window['fbq']>>) {
  if (typeof window === 'undefined' || !window.fbq) return;
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, 'true');
  window.fbq(...args);
}

// Child's age in whole months from their date of birth (same rule the API uses), or null if unusable.
function ageInMonths(dob: string): number | null {
  const d = new Date(dob);
  if (!dob || Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months--;
  return months >= 0 ? months : null;
}

export default function AssessmentApp() {
  const getSafeEmbedUrl = (url: string) => {
    if (!url) return '';
    try {
      let finalUrl = url;
      // Handle YouTube
      if (url.includes('youtube.com/watch?v=')) {
        const urlObj = new URL(url);
        const v = urlObj.searchParams.get('v');
        finalUrl = v ? `https://www.youtube.com/embed/${v}` : url;
      }
      else if (url.includes('youtu.be/')) {
        const v = url.split('youtu.be/')[1]?.split('?')[0];
        finalUrl = v ? `https://www.youtube.com/embed/${v}` : url;
      }
      // Handle Vimeo
      else if (url.includes('vimeo.com/') && !url.includes('player.vimeo.com')) {
        const v = url.split('vimeo.com/')[1]?.split(/[?#]/)[0];
        if (v && !isNaN(Number(v))) {
          finalUrl = `https://player.vimeo.com/video/${v}`;
        }
      }

      // Add Autoplay params (Warning: browsers may block autoplay if not muted)
      if (finalUrl.includes('youtube.com/embed/') || finalUrl.includes('player.vimeo.com/video/')) {
        const char = finalUrl.includes('?') ? '&' : '?';
        let autoplayParams = 'autoplay=1';
        if (finalUrl.includes('youtube.com/embed/')) {
          autoplayParams += '&mute=1';
        } else if (finalUrl.includes('player.vimeo.com/video/')) {
          autoplayParams += '&muted=1';
        }
        return `${finalUrl}${char}${autoplayParams}`;
      }
      return finalUrl;
    } catch(e) { return url; }
  };

  const [step, setStep] = useState<'age' | 'quiz' | 'ics' | 'contact' | 'result'>('age');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  
  const [childDoB, setChildDoB] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [childFirstName, setChildFirstName] = useState('');
  const [agreeConsent, setAgreeConsent] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const [emailError, setEmailError] = useState('');

  const [sequence, setSequence] = useState<SequenceData | null>(null);
  const [icsSequence, setIcsSequence] = useState<SequenceData | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [pastAnswers, setPastAnswers] = useState<{questionCode: string | null, questionId: string, questionText: string, weight: number, text: string}[]>([]);

  const [submissionResult, setSubmissionResult] = useState<any>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [fixAuth, setFixAuth] = useState<{ exp: string; sig: string } | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  useEffect(() => {
    // Check if sessionId is in sessionStorage
    const cachedSessionId = sessionStorage.getItem('quiz_session_id');
    if (cachedSessionId) {
      setSessionId(cachedSessionId);
    } else {
      // Create a new session
      fetch('/api/assessment/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      .then(res => res.json())
      .then(data => {
        if (data.sessionId) {
          setSessionId(data.sessionId);
          sessionStorage.setItem('quiz_session_id', data.sessionId);
        }
      })
      .catch(err => console.error("Failed to initialize landing session:", err));
    }
  }, []);

  useEffect(() => {
    // Mid-funnel Meta Event Tracking on Step 1 (DOB step)
    if (step === 'age') {
      fireFbqOnce('meta_quizstart_fired', 'trackCustom', 'QuizStart', { quiz_name: 'speech_assessment' });
      fireFbqOnce('meta_viewcontent_dob_fired', 'track', 'ViewContent', { content_name: 'Quiz - Step DOB', content_category: 'assessment' });
    }
  }, [step]);

  // 1. Submit DoB only to get Sequence
  const handleStartAge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!childDoB) {
      setError('Please provide your child\'s date of birth');
      return;
    }
    setLoading(true);
    setError('');

    // Trigger ViewContent event on DOB step submission (no-op if already fired on mount)
    fireFbqOnce('meta_viewcontent_dob_fired', 'track', 'ViewContent', { content_name: 'Quiz - Step DOB', content_category: 'assessment' });

    try {
      const res = await fetch('/api/assessment', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        credentials: 'include',
        body: JSON.stringify({ childDoB, sessionId }),
      });

      const data: AssessmentData & { outOfRange?: boolean; calculated_age_months?: number; error?: string; sessionId?: string } = await res.json();
      if (!res.ok) {
        if (data.outOfRange) {
          if (typeof window !== 'undefined') {
            const eventData = {
              event: 'out_of_range_submission',
              age: data.calculated_age_months
            };
            
            // Push to local dataLayer (if available)
            if ((window as any).dataLayer) {
              (window as any).dataLayer.push(eventData);
            }
            
            // Push to parent window for GTM to catch (if in iframe)
            if (window.parent !== window) {
              window.parent.postMessage(eventData, '*');
            }
          }
        }
        throw new Error(data.error || 'Failed to start assessment');
      }

      setSequence(data.sequence);
      setIcsSequence(data.icsSequence);
      setSessionId(data.sessionId || null);
      setStep('quiz');

      // No-op if already fired on mount
      fireFbqOnce('meta_quizstart_fired', 'trackCustom', 'QuizStart', { quiz_name: 'speech_assessment' });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // 2. Process Quiz Answers
  const allPlacements = sequence ? [...sequence.placements, ...(icsSequence ? icsSequence.placements : [])] : [];

  const handleAnswer = (option: Option, placement: Placement) => {
    const isScored = placement.questionType === 'Scored';
    const isICS = placement.question.internalCode?.startsWith('ICS');
    const effectiveWeight = (isScored || isICS) ? option.weight : 0;

    setPastAnswers([...pastAnswers, { 
      questionCode: placement.question.internalCode || null, 
      questionId: placement.question.id,
      questionText: placement.question.text,
      weight: effectiveWeight, 
      text: option.text 
    }]);
    
    // Only add to score if the placement specifically marks it as 'Scored'
    if (isScored) {
      setScore(score + option.weight);
    }

    if (currentQuestionIndex < allPlacements.length - 1) {
      const nextIndex = currentQuestionIndex + 1;
      setCurrentQuestionIndex(nextIndex);
      if (sessionId) {
        fetch('/api/assessment/session', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, currentStep: nextIndex + 1 }),
        }).catch(err => console.error("Failed to update progress:", err));
      }
    } else {
      setStep('contact');
      if (sessionId) {
        fetch('/api/assessment/session', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, currentStep: allPlacements.length + 1 }),
        }).catch(err => console.error("Failed to update progress:", err));
      }
    }
  };

  const handleBack = () => {
    if (currentQuestionIndex > 0) {
      const lastAnswer = pastAnswers[pastAnswers.length - 1];
      const prevPlacement = allPlacements[currentQuestionIndex - 1];
      if (prevPlacement.questionType === 'Scored') {
        setScore(score - lastAnswer.weight);
      }
      setPastAnswers(pastAnswers.slice(0, -1));
      const prevIndex = currentQuestionIndex - 1;
      setCurrentQuestionIndex(prevIndex);
      if (sessionId) {
        fetch('/api/assessment/session', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, currentStep: prevIndex + 1 }),
        }).catch(err => console.error("Failed to update progress:", err));
      }
    }
  };

  const track = (event: string) => window.posthog?.capture(event);

  // Runs on blur: typo suggestion (never blocks) + server check (blocks bad/disposable/no-mail addresses).
  // Server errors or slowness fail open here; the submit route checks again.
  const checkEmailField = async (): Promise<boolean> => {
    const email = normaliseEmail(parentEmail);
    if (email !== parentEmail) setParentEmail(email);
    setEmailError('');
    const s = email ? suggestEmail(email) : null;
    if (s !== emailSuggestion) {
      setEmailSuggestion(s);
      if (s) track('email_typo_suggested');
    }
    if (!email) return true;
    try {
      const res = await fetch('/api/assessment/validate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(4000),
      });
      const data = await res.json();
      if (data.ok === false) { setEmailError(data.message); return false; }
    } catch { /* fail open */ }
    return true;
  };

  // 3. Final Submit with Parent Info
  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentName || !parentEmail) {
      setError('Please fill out your contact details');
      return;
    }
    if (!(await checkEmailField())) return;
    if (!agreeConsent) {
      setError('You must agree to the processing of your personal data and Terms and Conditions to proceed.');
      return;
    }
    setLoading(true);
    setError('');
    
    try {
      const res = await fetch('/api/assessment/submit', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        credentials: 'include',
        body: JSON.stringify({ 
          parentName, 
          parentEmail, 
          childFirstName,
          childDoB,
          totalScore: score,
          answers: pastAnswers,
          sessionId
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');
      
      setSubmissionResult(data.submission);
      if (data.pdfUrl) {
        const q = new URL(data.pdfUrl, window.location.origin).searchParams;
        setFixAuth({ exp: q.get('exp') || '', sig: q.get('sig') || '' });
      }
      setSubmissionId(data.submission.id);
      setStep('result');
      sessionStorage.removeItem('quiz_session_id');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <header className="site-header">
        <a href="https://onlinespeechie.com/" className="site-header-logo">
          <img src="https://onlinespeechie.com/wp-content/uploads/2024/03/os-logo-new.png" alt="Online Speechie" />
        </a>
        
        <button className="mobile-menu-toggle" onClick={() => setIsMenuOpen(!isMenuOpen)} data-fb-event-ignore="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>

        <div className={`site-header-menu ${isMenuOpen ? 'open' : ''}`}>
          <nav className="site-header-nav">
            <a href="https://onlinespeechie.com/language-quiz">Late Talker Quiz™</a>
            <a href="https://onlinespeechie.com/programs/">Programs</a>
            <a href="https://onlinespeechie.com/activity">Activity Library</a>
            <a href="https://onlinespeechie.com/clinic/">Clinic</a>
          </nav>
          <div className="site-header-right">
            <a href="https://onlinespeechie.com/login">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
              Login
            </a>
          </div>
        </div>
      </header>

      <main className={`main-layout${step === 'result' ? ' main-layout--results' : ''}`}>
      
      {step !== 'result' ? (
        <div className="card-panel animate-fade-in" style={{ width: '100%', maxWidth: step === 'quiz' ? '1200px' : '600px' }}>
        
        {/* Step 1: Getting DoB */}
        {step === 'age' && (
          <div>
            <h1 style={{ marginBottom: '16px', fontSize: '2rem' }}>Late Talker Quiz</h1>
            <p style={{ color: 'var(--text-muted)', marginBottom: '32px', fontSize: '1.1rem' }}>
              Let's find out exactly where your child is at. To begin, please enter your child's date of birth.
            </p>

            {error && <div style={{ color: '#ef4444', marginBottom: '16px', fontWeight: 600 }}>{error}</div>}

            <div 
              onKeyDown={e => { if (e.key === 'Enter') handleStartAge(e as any); }}
              suppressHydrationWarning
              data-dashlane-ignore="true"
              data-lpignore="true"
              data-fb-event-ignore="true"
            >
              <div className="input-group">
                <label className="input-label">Child's Date of Birth</label>
                <input 
                  type="date" 
                  className="input-field" 
                  value={childDoB}
                  onChange={e => setChildDoB(e.target.value)}
                  disabled={loading}
                  max={new Date().toISOString().split('T')[0]}
                  autoComplete="off"
                  data-dashlane-ignore="true"
                  data-lpignore="true"
                  suppressHydrationWarning
                />
              </div>

              <button 
                type="button" 
                onClick={handleStartAge} 
                className="btn btn-start" 
                style={{ width: '100%', marginTop: '16px' }} 
                disabled={loading}
                suppressHydrationWarning
                data-fb-event-ignore="true"
              >
                {loading ? 'Loading Questions...' : 'Start Quiz'}
              </button>
            </div>
          </div>
        )}

        {/* Persistent DoB UI (Visible in Quiz, Final-Tag, Contact) */}
        {step !== 'age' && (
          <div className="dob-card" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Child's Date of Birth</div>
              <div suppressHydrationWarning style={{ fontSize: '1.1rem', fontWeight: 500 }}>{childDoB ? new Date(childDoB).toLocaleDateString() : ''}</div>
            </div>
            <button 
              onClick={() => {
                setStep('age');
                setSequence(null);
                setIcsSequence(null);
                setScore(0);
                setPastAnswers([]);
                setCurrentQuestionIndex(0);
                if (sessionId) {
                  fetch('/api/assessment/session', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sessionId, currentStep: 0 }),
                  }).catch(err => console.error("Failed to update progress:", err));
                }
              }}
              className="btn btn-secondary"
              style={{ padding: '8px 16px', fontSize: '0.9rem' }}
              data-fb-event-ignore="true"
            >
              Edit
            </button>
          </div>
        )}

        {/* Step 2: Unified Quiz Layout */}
        {step === 'quiz' && allPlacements.length > 0 && (
          <div key={currentQuestionIndex} className="animate-fade-in">
            <div className="progress-bar-bg" style={{ marginBottom: '16px' }}>
              <div 
                className="progress-bar-fill" 
                style={{ width: `${((currentQuestionIndex) / allPlacements.length) * 100}%` }}
              />
            </div>
            
            {currentQuestionIndex > 0 && (
              <button 
                onClick={handleBack}
                style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '8px', padding: 0 }}
                data-fb-event-ignore="true"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
                Previous Question
              </button>
            )}

            <p style={{ color: 'var(--text-muted)', fontWeight: 700, marginBottom: '16px', fontSize: '1rem' }}>
              Question {currentQuestionIndex + 1} of {allPlacements.length}
            </p>
            
            <div className="question-layout">
              {/* TEXT SECTION FIRST IN HTML (Will sit on top for mobile/medium, left or right depending on row-reverse) */}
              <div className="question-content">
                <h2 className="question-text">
                  {allPlacements[currentQuestionIndex].question.text}
                </h2>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {allPlacements[currentQuestionIndex].question.options.map(option => (
                    <button 
                      key={option.id}
                      className="option-btn"
                      onClick={() => handleAnswer(option, allPlacements[currentQuestionIndex])}
                      disabled={loading}
                      data-fb-event-ignore="true"
                    >
                      {option.text}
                    </button>
                  ))}
                </div>
              </div>

              {/* V1.03 questions Q29-Q36 have no video yet */}
              {!allPlacements[currentQuestionIndex].question.videoUrl && /^Q3[0-6]$|^Q29$/.test(allPlacements[currentQuestionIndex].question.internalCode ?? '') && (
                <p style={{ fontSize: '15px', color: '#666666', fontWeight: 500, marginTop: '16px' }}>
                  🎥 Video coming soon. Just answer from the question above.
                </p>
              )}

              {/* VIDEO SECTION SECOND IN HTML */}
              {allPlacements[currentQuestionIndex].question.videoUrl && allPlacements[currentQuestionIndex].question.videoUrl!.startsWith('http') && (
                <div className="video-section-wrapper">
                  <span style={{ fontSize: '15px', color: '#666666', fontWeight: 500, display: 'block', marginBottom: '4px' }}>
                    Watch the video to answer accurately
                  </span>
                  <div className="video-container">
                    {allPlacements[currentQuestionIndex].question.videoUrl!.includes('youtube.com') || allPlacements[currentQuestionIndex].question.videoUrl!.includes('youtu.be') || allPlacements[currentQuestionIndex].question.videoUrl!.includes('vimeo.com') ? (
                      <iframe 
                        src={getSafeEmbedUrl(allPlacements[currentQuestionIndex].question.videoUrl!)} 
                        width="100%" 
                        height="100%" 
                        frameBorder="0" 
                        allow="autoplay; fullscreen"
                        allowFullScreen
                      ></iframe>
                    ) : (
                      <video 
                        src={allPlacements[currentQuestionIndex].question.videoUrl!} 
                        controls 
                        autoPlay
                        muted
                        width="100%" 
                        height="100%"
                        style={{ objectFit: 'cover' }}
                      ></video>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 3: Contact Form at the End */}
        {step === 'contact' && (
          <div className="animate-fade-in">
            <h1 style={{ marginBottom: '12px', fontSize: '2rem' }}>Almost Done!</h1>
            <p className="contact-subheading" style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>
              Your child's communication profile is ready. Enter your details below to unlock your results.
            </p>

            {error && <div style={{ color: '#ef4444', marginBottom: '16px', fontWeight: 600 }}>{error}</div>}

            <form onSubmit={handleFinalSubmit} data-fb-event-ignore="true">
              <div className="input-group">
                <label className="input-label">Parent / Guardian Name</label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="Jane" 
                  value={parentName}
                  onChange={e => setParentName(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="input-group">
                <label className="input-label">Email Address</label>
                <input 
                  type="email" 
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="input-field" 
                  placeholder="hello@example.com" 
                  value={parentEmail}
                  onChange={e => { setParentEmail(e.target.value); setEmailError(''); setEmailSuggestion(null); }}
                  onBlur={checkEmailField}
                  aria-invalid={!!emailError}
                  aria-describedby="email-feedback"
                  disabled={loading}
                />
                <div id="email-feedback" role="status" aria-live="polite">
                  {emailError && <div style={{ color: '#ef4444', marginTop: '6px', fontWeight: 600, fontSize: '14px' }}>{emailError}</div>}
                  {emailSuggestion && !emailError && (
                    <div style={{ marginTop: '6px', fontSize: '14px' }}>
                      Did you mean <strong>{emailSuggestion}</strong>?{' '}
                      <button type="button" className="btn-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', textDecoration: 'underline', fontWeight: 'bold', cursor: 'pointer' }}
                        onClick={() => { setParentEmail(emailSuggestion); setEmailSuggestion(null); track('email_typo_accepted'); }}>
                        Yes, use this
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="input-group">
                <label className="input-label">Child's First Name</label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="optional" 
                  value={childFirstName}
                  onChange={e => setChildFirstName(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="consent-checkbox-group" style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', marginTop: '24px', marginBottom: '24px' }}>
                <input 
                  type="checkbox" 
                  id="consent-checkbox"
                  checked={agreeConsent}
                  onChange={e => setAgreeConsent(e.target.checked)}
                  disabled={loading}
                  style={{ marginTop: '4px', cursor: 'pointer', width: '18px', height: '18px', flexShrink: 0 }}
                  required
                />
                <label htmlFor="consent-checkbox" style={{ fontSize: '13px', lineHeight: '18px', color: '#666666', cursor: 'pointer', fontWeight: 500 }}>
                  Your personal data you have provided will be processed by The Online Speechie for the purpose of providing you results and educational information and to support your experience throughout the Online Speechie website, and for other purposes described in our privacy policy. By proceeding with your submission, you agree to our <a href="https://onlinespeechie.com/terms-conditons-policies/" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', textDecoration: 'underline', fontWeight: 'bold' }}>Terms and Conditions</a>.
                </label>
              </div>

              <button 
                type="submit" 
                className="btn btn-start" 
                style={{ width: '100%', marginTop: '16px' }} 
                disabled={loading || !agreeConsent}
                data-fb-event-ignore="true"
              >
                {loading ? 'Submitting...' : 'Receive Results'}
              </button>
            </form>
          </div>
        )}

        </div>
      ) : (
        submissionResult && (
          <>
          {fixAuth && submissionId && <EmailFixBanner email={submissionResult.parentEmail} submissionId={submissionId} exp={fixAuth.exp} sig={fixAuth.sig} />}
          <ResultsPage 
            submissionResult={submissionResult} 
            childAgeMonths={ageInMonths(childDoB)}
            onRestart={() => window.location.reload()} 
            isQuizCompleted={step === 'result' && !!submissionResult}
            step={step}
          />
          </>
        )
      )}
    </main>
    </>
  );
}
