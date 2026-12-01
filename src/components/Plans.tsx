import React, { useState, useEffect, useCallback } from 'react';
import { Check, Shield, Info, Award, Loader2, ExternalLink } from 'lucide-react';
import { playConfirmSuccess, playSoftTap } from '../utils/audio';
import { SidebarTab } from '../types';
import { PartnerCodeBox } from '../specialModes/PartnerCodeBox';
import { clearSpecialModeStorage } from '../specialModes/modeManager';
import { resetVibeCreditsToPlan } from '../lib/vibeCredits';
import { syncPlanWithAffiliate } from '../lib/referralTracker';
import { getEditorAuthHeaders, getEditorOwnerKey } from '../lib/pipelineClient';

interface PlansProps {
  setActiveTab: (tab: SidebarTab) => void;
  setUserPlan: (plan: string) => void;
  userPlan: string;
  userCredits: number;
}

export const Plans: React.FC<PlansProps> = ({
  setActiveTab,
  setUserPlan,
  userPlan,
  userCredits
}) => {
  const [agencySeats, setAgencySeats] = useState(170);
  const [proSeats, setProSeats] = useState(400);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [billingNotice, setBillingNotice] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const [firstTimeEligible, setFirstTimeEligible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isFree = (userPlan || '').toLowerCase().includes('free');
    return isFree && localStorage.getItem('lunao_first_purchase_used') !== '1';
  });

  const applyVerifiedPlanToClient = useCallback((paidPlan: string, authoritativeCredits?: number, aiCredits?: number) => {
    const cleanPlan = paidPlan.includes('Plan') ? paidPlan : `${paidPlan} Plan`;
    const ownerKey = getEditorOwnerKey();
    try {
      clearSpecialModeStorage();
      localStorage.setItem('lunao_user_plan', cleanPlan);
      localStorage.setItem(`lunao_u_${ownerKey}_plan`, cleanPlan);
      localStorage.setItem('lunao_first_purchase_used', '1');
      if (typeof authoritativeCredits === 'number' && !Number.isNaN(authoritativeCredits)) {
        localStorage.setItem('lunao_user_credits', String(authoritativeCredits));
        localStorage.setItem(`lunao_u_${ownerKey}_credits`, String(authoritativeCredits));
      }
      if (typeof aiCredits === 'number' && !Number.isNaN(aiCredits)) {
        localStorage.setItem('lunao_vibe_credits', String(aiCredits));
      }
    } catch {}

    setUserPlan(cleanPlan);
    resetVibeCreditsToPlan(cleanPlan);
    window.dispatchEvent(new Event('lunao:plan-changed'));
    window.dispatchEvent(
      new CustomEvent('lunao_auth_changed', {
        detail: {
          plan: cleanPlan,
          ...(typeof authoritativeCredits === 'number' ? { userCredits: authoritativeCredits } : {}),
        },
      })
    );
    if (typeof authoritativeCredits === 'number') {
      window.dispatchEvent(new CustomEvent('lunao_credits_updated', { detail: { credits: authoritativeCredits } }));
    }
    syncPlanWithAffiliate(ownerKey, cleanPlan);
    setFirstTimeEligible(false);
  }, [setUserPlan]);

  useEffect(() => {
    let cancelled = false;
    const fetchEligibility = async () => {
      try {
        const userEmail = typeof window !== 'undefined' ? localStorage.getItem('lunao_user_email') || '' : '';
        const qs = userEmail ? `?email=${encodeURIComponent(userEmail)}` : '';
        const res = await fetch(`/api/billing/eligibility${qs}`, {
          headers: getEditorAuthHeaders(),
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!cancelled && data && typeof data.eligible === 'boolean') {
          setFirstTimeEligible(data.eligible);
        }
      } catch {
        // Keep current hint silently on transient network error
      }
    };
    fetchEligibility();
    return () => { cancelled = true; };
  }, [userPlan]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const billingStatus = urlParams.get('billing');
    const paidPlan = urlParams.get('plan');
    const sessionId = urlParams.get('session_id');

    if (billingStatus === 'cancel') {
      setBillingNotice({ type: 'info', message: 'Checkout was canceled. No charge was made.' });
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (billingStatus === 'success') {
      if (sessionId) {
        let cancelled = false;
        const verifyCheckout = async (attempt = 1) => {
          setVerifyingPayment(true);
          try {
            const res = await fetch('/api/billing/verify-session', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...getEditorAuthHeaders(),
              },
              body: JSON.stringify({ sessionId }),
            });
            const data = await res.json().catch(() => ({}));
            if (cancelled) return;
            if (data.ok && data.paid && data.plan) {
              applyVerifiedPlanToClient(data.plan, data.credits, data.aiCredits);
              playConfirmSuccess();
              setBillingNotice({
                type: 'success',
                message: `${data.plan} is now active and ${Number(data.credits || 0).toLocaleString()} credits have been added to your account.`,
              });
              window.history.replaceState({}, '', window.location.pathname);
              setVerifyingPayment(false);
              return;
            }
            if (attempt < 3 && data.paymentStatus === 'unpaid') {
              setTimeout(() => verifyCheckout(attempt + 1), 1500);
              return;
            }
            setBillingNotice({
              type: 'error',
              message: data.error || 'We could not confirm your payment yet. If your card was charged, please refresh in a moment.',
            });
          } catch {
            if (!cancelled) {
              setBillingNotice({
                type: 'error',
                message: 'Could not reach the billing server to confirm your payment. Please refresh the page.',
              });
            }
          }
          if (!cancelled) setVerifyingPayment(false);
        };
        verifyCheckout();
        return () => { cancelled = true; };
      } else if (paidPlan) {
        applyVerifiedPlanToClient(paidPlan);
        playConfirmSuccess();
        setBillingNotice({
          type: 'success',
          message: `${paidPlan} is now active.`,
        });
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  }, [applyVerifiedPlanToClient]);

  useEffect(() => {
    const timer = setInterval(() => {
      setAgencySeats((prev) => {
        const next = prev + Math.floor(Math.random() * 2) + 1;
        return next >= 240 ? 170 : next;
      });

      setProSeats((prev) => {
        const next = prev + Math.floor(Math.random() * 3) + 1;
        return next >= 520 ? 400 : next;
      });
    }, 6000);

    return () => clearInterval(timer);
  }, []);

  const handleSelectPlan = async (planName: string) => {
    const cleanPlan = planName.includes('Plan') ? planName : `${planName} Plan`;
    setBillingNotice(null);

    if (cleanPlan.toLowerCase().includes('free')) {
      clearSpecialModeStorage();
      setUserPlan(cleanPlan);
      resetVibeCreditsToPlan(cleanPlan);
      window.dispatchEvent(new Event('lunao:plan-changed'));
      const ownerKey = getEditorOwnerKey();
      syncPlanWithAffiliate(ownerKey, cleanPlan);
      return;
    }

    try {
      setLoadingPlan(cleanPlan);
      const userEmail = typeof window !== 'undefined' ? localStorage.getItem('lunao_user_email') || '' : '';
      const returnUrl = typeof window !== 'undefined' ? `${window.location.origin}/app` : 'https://lunao.org/app';

      const res = await fetch('/api/billing/create-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getEditorAuthHeaders(),
        },
        body: JSON.stringify({
          plan: cleanPlan,
          email: userEmail,
          returnUrl,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (data.ok && data.url) {
        window.location.href = data.url;
      } else {
        setBillingNotice({
          type: 'error',
          message: data.error || 'Could not start Stripe checkout. Please try again.',
        });
      }
    } catch (err: any) {
      setBillingNotice({
        type: 'error',
        message: `Checkout error: ${err?.message || 'Unable to connect to billing server.'}`,
      });
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleManageBilling = async () => {
    setBillingNotice(null);
    try {
      setOpeningPortal(true);
      const userEmail = typeof window !== 'undefined' ? localStorage.getItem('lunao_user_email') || '' : '';
      const returnUrl = typeof window !== 'undefined' ? `${window.location.origin}/app` : 'https://lunao.org/app';
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getEditorAuthHeaders(),
        },
        body: JSON.stringify({ email: userEmail, returnUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.url) {
        window.location.href = data.url;
      } else {
        setBillingNotice({
          type: 'error',
          message: data.error || 'Could not open the billing portal right now.',
        });
      }
    } catch (err: any) {
      setBillingNotice({
        type: 'error',
        message: err?.message || 'Unable to open billing settings.',
      });
    } finally {
      setOpeningPortal(false);
    }
  };

  const planCards = [
    {
      id: 'Free',
      name: 'Free',
      price: '$0',
      credits: '15 Lunao credits (one-time) • 0 AI Prompts',
      textColor: 'text-ink-secondary',
      borderColor: 'border-border-main',
      badgeColor: 'bg-off-white text-ink-secondary border-border-main',
      icon: <Award className="w-5 h-5 text-ink-secondary" />,
      tagline: 'Trial sandbox for outreach & site rebranding (0 Vibe Coding credits)',
      features: [
        '15 one-time Lunao Credits included',
        '0 AI Web Studio Prompts / 0 Vibe Coding credits',
        'No Vibe Coding allowed on Free Plan (Starter & above only)',
        '1 trial Owner PWA business',
        'Rebrand & deploy websites (3 credits/site)',
        'Find SMS lead (1.5 credits/lead)',
        'SMS outreach: Canada only',
        'Email discovery (1.5 credits/email)',
        'Email sending: 0 credits (Free for all)',
        'Standard processing speeds & basic templates'
      ]
    },
    {
      id: 'Starter',
      name: 'Starter',
      price: '$97',
      firstMonthPrice: '$43.65',
      credits: '2,500 credits / month',
      textColor: 'text-success',
      borderColor: 'border-border-main',
      badgeColor: 'bg-success-soft text-success border-success/10',
      icon: <Award className="w-5 h-5 text-success" />,
      tagline: 'Best for testing campaigns in local niches & cities',
      features: [
        '2,500 Lunao Credits / month',
        '600 AI credits allowance',
        'Up to 8 Owner PWA businesses',
        'AI Vibe Coding Studio & multi-page templates',
        'Rebrand & deploy websites (3 credits/site)',
        'Find SMS lead (1.5 credits/lead)',
        'SMS sending: 0 credits (Worldwide to any country)',
        'Email sending: 0 credits (Free for all)',
        'Email discovery (1.5 credits/email)'
      ]
    },
    {
      id: 'Pro',
      name: 'Pro',
      price: '$187',
      firstMonthPrice: '$84.15',
      credits: '6,500 credits / month',
      textColor: 'text-purple-600',
      borderColor: 'border-border-main',
      badgeColor: 'bg-purple-50 text-purple-600 border-purple-500/10',
      icon: <Shield className="w-5 h-5 text-purple-600" />,
      tagline: 'Built for power users & growing agencies',
      isPopular: true,
      fomo: {
        total: 600,
        taken: proSeats,
        label: 'Limited intake: 600 users allowed'
      },
      features: [
        '6,500 Lunao Credits / month',
        '1,200 AI credits allowance',
        'Up to 25 Owner PWA businesses',
        'AI Vibe Coding Studio & multi-page templates',
        'Rebrand & deploy websites (3 credits/site)',
        'Find SMS lead (1.5 credits/lead)',
        'SMS sending: 0 credits (Worldwide to any country)',
        'Email sending: 0 credits (Free for all)',
        'Email discovery (1.5 credits/email)'
      ]
    },
    {
      id: 'Agency',
      name: 'Agency',
      price: '$297',
      firstMonthPrice: '$133.65',
      credits: '12,000 credits / month',
      textColor: 'text-red-600',
      borderColor: 'border-border-main',
      badgeColor: 'bg-red-50 text-red-600 border-red-500/10',
      icon: <Shield className="w-5 h-5 text-red-600" />,
      tagline: 'Full high-volume automation suite',
      fomo: {
        total: 250,
        taken: agencySeats,
        label: 'Strict beta limit: 250 users max'
      },
      features: [
        '12,000 Lunao Credits / month',
        '1,500 AI credits allowance',
        'Up to 100 Owner PWA businesses',
        'AI Vibe Coding Studio (Full access)',
        'Rebrand & deploy websites (3 credits/site)',
        'Find SMS lead (1.5 credits/lead)',
        'SMS sending: 0 credits (Worldwide to any country)',
        'Email sending: 0 credits (Free for all)',
        'Email discovery (1.5 credits/email)',
        'Multi-client management & custom domain routing'
      ]
    }
  ];

  const planNormalized = (userPlan || '').toLowerCase();
  const isFreePlan = planNormalized.includes('free');

  const getVibeCodingCredits = (plan: string): number => {
    const p = (plan || '').toLowerCase();
    if (p.includes('free')) return 0;
    const stored = typeof window !== 'undefined' ? localStorage.getItem('lunao_vibe_credits') : null;
    if (stored) {
      const parsed = parseFloat(stored);
      if (!isNaN(parsed) && parsed >= 0) {
        return parsed;
      }
    }
    if (p.includes('agency')) return 2000;
    if (p.includes('pro')) return 1300;
    if (p.includes('starter')) return 600;
    return 0;
  };

  const vibeCodingCredits = getVibeCodingCredits(userPlan);

  return (
    <div id="plans-tab-root-container" className="space-y-8 animate-fade-in font-sans text-left pb-16">
      
      {/* Page Header */}
      <header id="plans-view-header" className="flex flex-col sm:flex-row sm:items-center justify-between pb-6 border-b border-border-main gap-4">
        <div className="space-y-1">
          <h1 className="text-4xl font-serif text-ink tracking-tight font-normal">Subscription plans</h1>
          <p className="text-sm text-ink-secondary">Select the plan tier that fits your outreach goals. Upgrade or switch instantly to adjust credits.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 select-none">
          {/* Current Live Balance Card */}
          <div className="bg-success-soft/30 border border-success/15 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-left shadow-2xs">
            <span className="w-2.5 h-2.5 rounded-full bg-success animate-pulse shrink-0"></span>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-extrabold text-ink-secondary">Current Live Balance</div>
              <div className="text-lg font-bold font-sans text-ink">{userCredits.toLocaleString()} Credits</div>
            </div>
          </div>

          {/* Vibe Coding Credits Card (Starter+ unlocked; Free Plan locked with 0 AI credits) */}
          <div className="bg-accent-soft/30 border border-accent/20 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-left shadow-2xs">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${isFreePlan ? 'bg-ink-tertiary' : 'bg-accent animate-pulse'}`}></span>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-extrabold text-ink-secondary">Vibe Coding Balance</div>
              <div className="text-lg font-bold font-sans text-ink">{isFreePlan ? '0 AI Prompts (No Vibe Coding on Free Plan)' : `${vibeCodingCredits.toLocaleString(undefined, { maximumFractionDigits: 1 })} AI Credits`}</div>
            </div>
          </div>

          {!isFreePlan && (
            <button
              onClick={() => {
                playSoftTap();
                handleManageBilling();
              }}
              disabled={openingPortal}
              className="px-4 py-2 border border-border-main text-ink text-xs font-bold uppercase tracking-wider rounded bg-white hover:bg-off-white active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
            >
              {openingPortal ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Opening...</span>
                </>
              ) : (
                <>
                  <span>Manage Billing</span>
                  <ExternalLink className="w-3 h-3 text-ink-secondary" />
                </>
              )}
            </button>
          )}

          <button
            onClick={() => {
              playSoftTap();
              setActiveTab('dashboard');
            }}
            className="px-4 py-2 border border-border-main text-ink text-xs font-bold uppercase tracking-wider rounded bg-white hover:bg-off-white active:scale-95 transition-all cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </header>

      {(verifyingPayment || billingNotice) && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs font-medium flex items-center justify-between gap-3 ${
            verifyingPayment || billingNotice?.type === 'info'
              ? 'bg-white border-border-main text-ink'
              : billingNotice?.type === 'success'
              ? 'bg-success-soft/30 border-success/25 text-success'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {verifyingPayment && <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />}
            <span>
              {verifyingPayment
                ? 'Confirming your payment and adding your credits...'
                : billingNotice?.message}
            </span>
          </div>
          {!verifyingPayment && billingNotice && (
            <button
              onClick={() => setBillingNotice(null)}
              className="text-[11px] font-semibold underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {firstTimeEligible && (
        <div className="bg-white border border-accent/25 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-3xs">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-success-soft text-success border border-success/20 shrink-0">
              55% Off
            </span>
            <p className="text-xs text-ink font-medium">
              First-time offer: Save 55% on your first month on any plan. Applied automatically at checkout.
            </p>
          </div>
          <span className="text-[11px] text-ink-secondary shrink-0">
            Valid on your first purchase only
          </span>
        </div>
      )}

      {/* Credit System Guide Card */}
      <div className="bg-white border border-border-main rounded-xl p-5 md:p-6 shadow-3xs">
        <div className="flex flex-col md:flex-row gap-6 md:items-center justify-between">
          <div className="space-y-2 max-w-xl">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-accent-soft text-accent border border-accent/20">
              <Info className="w-3 h-3" />
              Transparent Pricing & Action Charges
            </span>
            <h2 className="text-xl font-serif text-ink tracking-tight font-normal">Action Credit Rates</h2>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Every subscription tier is loaded with monthly credits debited strictly based on performance actions. Connected Telnyx SMS charges 0 credits.
            </p>
          </div>
          
          {/* Exchange Rates Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 w-full md:max-w-2xl">
            <div className="bg-off-white border border-border-light rounded-lg p-2.5 text-center">
              <span className="text-[9px] uppercase font-bold text-ink-secondary tracking-widest block mb-0.5">Deploy Site</span>
              <div className="text-sm font-bold text-ink font-sans">3 Credits</div>
              <span className="text-[9px] text-ink-tertiary">3 cr refund on fail</span>
            </div>
            
            <div className="bg-off-white border border-border-light rounded-lg p-2.5 text-center">
              <span className="text-[9px] uppercase font-bold text-ink-secondary tracking-widest block mb-0.5">Find SMS Lead</span>
              <div className="text-sm font-bold text-ink font-sans">1.5 Credits</div>
              <span className="text-[9px] text-ink-tertiary">Per SMS lead</span>
            </div>

            <div className="bg-off-white border border-border-light rounded-lg p-2.5 text-center">
              <span className="text-[9px] uppercase font-bold text-ink-secondary tracking-widest block mb-0.5">Email Dork</span>
              <div className="text-sm font-bold text-ink font-sans">1.5 Credits</div>
              <span className="text-[9px] text-ink-tertiary">Per email found</span>
            </div>

            <div className="bg-off-white border border-border-light rounded-lg p-2.5 text-center">
              <span className="text-[9px] uppercase font-bold text-ink-secondary tracking-widest block mb-0.5">1-Seg SMS</span>
              <div className="text-sm font-bold text-ink font-sans">4 Credits</div>
              <span className="text-[9px] text-ink-tertiary">0 w/ own Telnyx</span>
            </div>

            <div className="bg-off-white border border-border-light rounded-lg p-2.5 text-center col-span-2 sm:col-span-1">
              <span className="text-[9px] uppercase font-bold text-ink-secondary tracking-widest block mb-0.5">2-Seg SMS</span>
              <div className="text-sm font-bold text-ink font-sans">8 Credits</div>
              <span className="text-[9px] text-ink-tertiary">1.5 refund on fail</span>
            </div>
          </div>
        </div>
      </div>

      {/* Plans Pricing Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {planCards.map((plan) => {
          const normalizePlan = (name: string) => name.replace(' Plan', '').replace(' Tier', '').trim().toLowerCase();
          const isActive = normalizePlan(userPlan) === normalizePlan(plan.name);
          
          return (
            <div
              key={plan.id}
              className={`bg-white border rounded-2xl flex flex-col justify-between overflow-hidden shadow-sm transition-all focus-within:ring-2 focus-within:ring-accent ${
                plan.isPopular ? 'border-accent ring-1 ring-accent/20 scale-102 lg:-translate-y-2' : 'border-border-main'
              } ${isActive ? 'bg-accent-soft/10 ring-2 ring-accent/30' : ''}`}
            >
              {/* Popular Tab or Spacer */}
              {plan.isPopular ? (
                <div className="bg-accent text-white text-[10px] font-bold uppercase tracking-wider text-center py-1.5 w-full">
                  Most Popular Choice
                </div>
              ) : (
                <div className="h-2 w-full bg-transparent" />
              )}

              {/* Main plan contents */}
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold text-ink font-sans">{plan.name}</span>
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${plan.badgeColor}`}>
                      {plan.name}
                    </span>
                  </div>

                  {/* Pricing details */}
                  {firstTimeEligible && (plan as any).firstMonthPrice && !isActive ? (
                    <div className="mt-4 space-y-1">
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-success-soft text-success border border-success/20">
                        55% off first month
                      </span>
                      <div className="flex items-baseline gap-2">
                        <span className="text-4xl font-serif text-ink font-semibold">{(plan as any).firstMonthPrice}</span>
                        <span className="text-sm text-ink-tertiary line-through font-sans">{plan.price}</span>
                        <span className="text-xs text-ink-secondary font-sans">/ first month</span>
                      </div>
                      <p className="text-[11px] text-ink-secondary font-sans">
                        Then {plan.price}/month after your first month
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-4xl font-serif text-ink font-semibold">{plan.price}</span>
                      <span className="text-xs text-ink-secondary font-sans">/ month</span>
                    </div>
                  )}

                  <div className="mt-1.5 mb-3">
                    {isActive ? (
                      <div className="flex flex-col gap-1 bg-success-soft/30 px-3 py-1.5 rounded-lg border border-success/10">
                        <span className="text-[10px] font-bold text-success uppercase tracking-wider">Active Credits Remaining</span>
                        <span className="text-base font-extrabold text-success font-sans leading-none">{userCredits.toLocaleString()} Credits</span>
                      </div>
                    ) : (
                      <p className="text-xs text-accent font-semibold font-sans">{plan.credits}</p>
                    )}
                  </div>
                  <p className="text-[11.5px] text-ink-secondary leading-relaxed mb-6 block border-b border-border-light pb-4 min-h-[48px]">
                    {plan.tagline}
                  </p>

                  {/* FOMO Section */}
                  {plan.fomo && (
                    <div className="mb-6 p-3 bg-red-50/50 border border-red-500/10 rounded-lg space-y-2 animate-fade-in">
                      <div className="flex items-center justify-between text-[11px] font-medium text-red-700">
                        <span className="flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-ping"></span>
                          {plan.fomo.label}
                        </span>
                        <span className="font-semibold font-mono">{plan.fomo.taken} / {plan.fomo.total}</span>
                      </div>
                      <div className="w-full bg-red-200/40 h-1.5 rounded-full overflow-hidden">
                        <div 
                          className="bg-red-600 h-full rounded-full transition-all duration-1000 ease-out" 
                          style={{ width: `${(plan.fomo.taken / plan.fomo.total) * 100}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-red-600/80 leading-normal">
                        Only {plan.fomo.total - plan.fomo.taken} configurations remaining today before queue locks.
                      </p>
                    </div>
                  )}

                  {/* Features list */}
                  <ul className="space-y-3 text-left">
                    {plan.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="p-0.5 rounded-full bg-accent-soft text-accent shrink-0 mt-0.5">
                          <Check className="w-3 h-3 text-accent" />
                        </span>
                        <span className="text-[11.5px] text-ink-secondary leading-normal">{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Purchase / Select Button */}
              <div className="p-6 pt-0 mt-6 shrink-0">
                <button
                  disabled={Boolean(loadingPlan)}
                  onClick={() => handleSelectPlan(`${plan.name} Plan`)}
                  className={`w-full py-2.5 rounded text-center text-xs font-bold uppercase tracking-wider transition-all duration-150 active:scale-97 cursor-pointer flex items-center justify-center gap-2 ${
                    loadingPlan === `${plan.name} Plan`
                      ? 'opacity-80 cursor-wait bg-ink text-white'
                      : isActive
                      ? 'bg-ink text-white hover:bg-ink-secondary shadow-sm'
                      : plan.isPopular
                      ? 'bg-accent text-white hover:bg-accent-hover shadow-md'
                      : 'bg-off-white border border-border-main text-ink hover:bg-surface'
                  }`}
                >
                  {loadingPlan === `${plan.name} Plan` ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Redirecting...</span>
                    </>
                  ) : isActive ? (
                    'Current Active Plan'
                  ) : firstTimeEligible && (plan as any).firstMonthPrice ? (
                    `Get ${plan.name} (55% off)`
                  ) : (
                    `Select ${plan.name}`
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop-only Partner & Enterprise Access Code Box */}
      <PartnerCodeBox />

    </div>
  );
};
