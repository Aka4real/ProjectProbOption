"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, CheckCircle2, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { BrandMark } from "../../components/brand/BrandMark";
import { FormAlert, NotConfiguredNotice, PrimaryButton, TextField } from "../../components/auth/AuthUI";
import { SavedNetworkWallets } from "../../components/shell/SavedNetworkWallets";
import { ONBOARDING_SKIP_KEY, useAccount } from "../../features/account/AccountContext";
import { useApp } from "../../features/capabilities/AppContext";
import { useRoomsAuth } from "../../features/rooms/RoomsAuthContext";
import {
  ATTESTATION_COPY,
  EXPERIENCE_LEVELS,
  INTEREST_OPTIONS,
  RISK_ACK_VERSION,
  allAttested,
  getSavedWalletForNetwork,
  isValidHandle,
  type RiskAttestations,
} from "../../lib/auth/account";
import { truncatePubkey } from "../../lib/format";

const STEPS = ["Profile", "Risk", "Wallet", "Ready"] as const;

export function OnboardingFlow() {
  const router = useRouter();
  const { configured, loading, user, profile, profileError, saveProfile, refreshProfile, startTour } = useAccount();
  const { activePubkey, activeWalletKind, network, setWalletModalOpen, saveNetworkWallet } = useApp();
  const { signInWithSolana, signingIn } = useRoomsAuth();

  const [step, setStep] = useState(0);
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [level, setLevel] = useState<string | null>(null);
  const [att, setAtt] = useState<RiskAttestations>({ over18: false, notRestricted: false, understandsRisk: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ tone: "success" | "info" | "error"; text: string } | null>(null);
  const hydrated = useRef(false);

  useEffect(() => {
    if (!loading && configured && !user) router.replace("/login?next=/onboarding");
  }, [loading, configured, user, router]);

  // Hydrate once from the saved profile so refreshes resume where the user left off.
  useEffect(() => {
    if (!profile || hydrated.current) return;
    hydrated.current = true;
    if (profile.onboardingCompleted) {
      router.replace("/home");
      return;
    }
    setStep(Math.min(Math.max(profile.onboardingStep, 0), 3));
    setHandle(profile.handle ?? "");
    setDisplayName(profile.displayName ?? "");
    setInterests(profile.interests);
    setLevel(profile.experienceLevel);
    if (profile.riskAcknowledged) setAtt({ over18: true, notRestricted: true, understandsRisk: true });
  }, [profile, router]);

  const handleError =
    handle.length > 0 && !isValidHandle(handle) ? "3–24 characters: letters, numbers, underscores." : null;

  const go = async (patch: Parameters<typeof saveProfile>[0], nextStep: number) => {
    setBusy(true);
    setError(null);
    try {
      await saveProfile({ ...patch, onboardingStep: nextStep });
      setStep(nextStep);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const finish = async (withTour: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await saveProfile({ onboardingCompleted: true, onboardingStep: 4 });
      if (withTour) startTour();
      router.push(withTour ? "/home" : "/markets");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish setup.");
      setBusy(false);
    }
  };

  const exitForNow = () => {
    try {
      sessionStorage.setItem(ONBOARDING_SKIP_KEY, "1");
    } catch {
      /* ignore */
    }
    router.push("/home");
  };

  const linkWallet = async () => {
    setLinkMsg(null);
    try {
      await signInWithSolana();
      const res = await fetch("/api/account/link-wallet", { method: "POST" });
      const data = (await res.json()) as { linkedWallet?: string; error?: string };
      if (res.ok && data.linkedWallet) {
        await refreshProfile();
        setLinkMsg({ tone: "success", text: "Wallet verified and linked to your account." });
      } else {
        setLinkMsg({ tone: res.status === 501 ? "info" : "error", text: data.error ?? "Couldn't link wallet." });
      }
    } catch (e) {
      setLinkMsg({ tone: "error", text: e instanceof Error ? e.message : "Couldn't verify wallet." });
    }
  };

  if (!configured) {
    return (
      <Frame step={0} onExit={() => router.push("/markets")}>
        <NotConfiguredNotice />
      </Frame>
    );
  }
  if (loading || (user && !profile && !profileError)) {
    return (
      <Frame step={0}>
        <div className="flex items-center gap-2 text-[14px] text-ink-secondary"><Loader2 className="h-4 w-4 animate-spin" /> Loading your account…</div>
      </Frame>
    );
  }
  if (profileError) {
    return (
      <Frame step={0} onExit={exitForNow}>
        <FormAlert>{profileError}</FormAlert>
      </Frame>
    );
  }

  const isRealWallet = Boolean(activePubkey) && activeWalletKind === "adapter";
  const hasAnySavedWallet = Boolean(
    activePubkey || profile?.mainnetWallet || profile?.testnetWallet,
  );

  const continueFromWalletStep = async () => {
    if (activePubkey && activeWalletKind !== "saved") {
      const saved = getSavedWalletForNetwork(profile, network);
      if (saved.address !== activePubkey.toBase58()) {
        await saveNetworkWallet(network, activePubkey.toBase58()).catch(() => {});
      }
    }
    await go({}, 3);
  };

  return (
    <Frame step={step} onExit={step === 1 ? undefined : exitForNow}>
      {error ? <div className="mb-5"><FormAlert>{error}</FormAlert></div> : null}

      {step === 0 && (
        <section aria-labelledby="ob-title">
          <h1 id="ob-title" className="font-serif text-[36px] leading-[1.05] tracking-[-0.02em]">Let&apos;s set up your profile</h1>
          <p className="mt-3 text-[14.5px] leading-6 text-ink-secondary">This is how you&apos;ll appear in Market Rooms and on leaderboards. You can change it anytime.</p>
          <div className="mt-7 space-y-5">
            <TextField label="Handle" value={handle} onChange={(e) => setHandle(e.target.value.replace(/\s/g, ""))} placeholder="e.g. odds_whisperer" error={handleError} hint="Optional. Letters, numbers, underscores." maxLength={24} autoComplete="username" />
            <TextField label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" maxLength={60} autoComplete="name" />
            <div>
              <p className="mb-2 text-[12.5px] font-semibold">What do you want to trade? <span className="font-normal text-ink-muted">(pick any)</span></p>
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((o) => {
                  const on = interests.includes(o.id);
                  return (
                    <button key={o.id} type="button" aria-pressed={on} onClick={() => setInterests((cur) => (on ? cur.filter((x) => x !== o.id) : [...cur, o.id]))}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${on ? "border-accent bg-accent-soft text-accent-text" : "border-border bg-surface text-ink-secondary hover:border-border-strong"}`}>
                      {on ? <Check className="h-3.5 w-3.5" /> : null}{o.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <Actions>
            <PrimaryButton type="button" loading={busy} disabled={Boolean(handleError)}
              onClick={() => go({ handle: handle || null, displayName: displayName.trim() || null, interests }, 1)}>Continue</PrimaryButton>
            <button type="button" onClick={() => void go({}, 1)} disabled={busy} className="h-11 text-[13.5px] font-semibold text-ink-secondary hover:text-ink">Skip for now</button>
          </Actions>
        </section>
      )}

      {step === 1 && (
        <section aria-labelledby="ob-title">
          <h1 id="ob-title" className="font-serif text-[36px] leading-[1.05] tracking-[-0.02em]">Your experience &amp; the risks</h1>
          <p className="mt-3 text-[14.5px] leading-6 text-ink-secondary">We tailor defaults to your level. The acknowledgements below are required before you can trade.</p>
          <fieldset className="mt-6">
            <legend className="mb-2 text-[12.5px] font-semibold">How would you describe yourself?</legend>
            <div className="space-y-2">
              {EXPERIENCE_LEVELS.map((l) => (
                <label key={l.id} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors ${level === l.id ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong"}`}>
                  <input type="radio" name="level" value={l.id} checked={level === l.id} onChange={() => setLevel(l.id)} className="mt-1 accent-[var(--color-accent)]" />
                  <span><span className="block text-[14px] font-semibold">{l.label}</span><span className="block text-[12.5px] text-ink-secondary">{l.hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-6 rounded-2xl border border-border bg-surface p-4">
            <p className="flex items-center gap-2 text-[13px] font-semibold"><ShieldCheck className="h-4 w-4 text-accent-text" /> Required acknowledgements</p>
            <div className="mt-3 space-y-3">
              {ATTESTATION_COPY.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-start gap-3 text-[13px] leading-5 text-ink-secondary">
                  <input type="checkbox" checked={att[c.key]} onChange={(e) => setAtt((a) => ({ ...a, [c.key]: e.target.checked }))} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                  <span>{c.text}</span>
                </label>
              ))}
            </div>
          </div>
          <Actions>
            <PrimaryButton type="button" loading={busy} disabled={!level || !allAttested(att)}
              onClick={() => go({ experienceLevel: level, attestations: { ...att }, riskAcknowledgedVersion: RISK_ACK_VERSION }, 2)}>I agree &amp; continue</PrimaryButton>
            <BackButton onClick={() => setStep(0)} />
          </Actions>
        </section>
      )}

      {step === 2 && (
        <section aria-labelledby="ob-title">
          <h1 id="ob-title" className="font-serif text-[36px] leading-[1.05] tracking-[-0.02em]">Connect a wallet <span className="text-ink-muted">(optional)</span></h1>
          <p className="mt-3 text-[14.5px] leading-6 text-ink-secondary">You can explore markets and join rooms without one. Save your Mainnet and/or Testnet wallet address below so it follows your account across devices — your funds always stay in your wallet.</p>
          <div className="editorial-card mt-6 rounded-2xl p-4">
            {activePubkey ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-call-soft text-call"><CheckCircle2 className="h-5 w-5" /></span>
                  <div>
                    <p className="text-[14px] font-semibold">
                      {activeWalletKind === "burner"
                        ? "Practice Wallet active"
                        : activeWalletKind === "saved"
                          ? "Wallet address saved"
                          : "Wallet connected"}
                    </p>
                    <p className="font-mono text-[12px] tabular-nums text-ink-secondary">{truncatePubkey(activePubkey.toBase58(), 5)}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setWalletModalOpen(true)} className="text-[13px] font-semibold text-accent-text hover:underline">Change</button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-text"><Wallet className="h-5 w-5" /></span>
                  <div><p className="text-[14px] font-semibold">No wallet connected</p><p className="text-[12px] text-ink-secondary">Phantom, Solflare, Backpack and more</p></div>
                </div>
                <button type="button" onClick={() => setWalletModalOpen(true)} className="btn-electric inline-flex h-10 items-center rounded-xl px-4 text-[13.5px] font-semibold">Connect</button>
              </div>
            )}
          </div>
          <div className="mt-4">
            <SavedNetworkWallets />
          </div>
          {isRealWallet && profile?.linkedWallet !== activePubkey?.toBase58() ? (
            <button type="button" onClick={() => void linkWallet()} disabled={signingIn} className="mt-3 inline-flex items-center gap-2 text-[13px] font-semibold text-accent-text hover:underline disabled:opacity-60">
              {signingIn ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Verify &amp; link this wallet to my account
            </button>
          ) : null}
          {profile?.linkedWallet ? <p className="mt-3 text-[12.5px] text-call">Verified link: <span className="font-mono">{truncatePubkey(profile.linkedWallet, 5)}</span></p> : null}
          {linkMsg ? <div className="mt-3"><FormAlert tone={linkMsg.tone}>{linkMsg.text}</FormAlert></div> : null}
          {network === "mainnet" && activeWalletKind === "burner" ? <div className="mt-3"><FormAlert tone="info">The Practice Wallet only works on Testnet. Mainnet trading needs a real wallet.</FormAlert></div> : null}
          <Actions>
            <PrimaryButton type="button" loading={busy} onClick={() => void continueFromWalletStep()}>{hasAnySavedWallet ? "Continue" : "Continue without a wallet"}</PrimaryButton>
            <BackButton onClick={() => setStep(1)} />
          </Actions>
        </section>
      )}

      {step === 3 && (
        <section aria-labelledby="ob-title">
          <h1 id="ob-title" className="font-serif text-[36px] leading-[1.05] tracking-[-0.02em]">You&apos;re all set{displayName ? `, ${displayName.split(" ")[0]}` : ""}</h1>
          <p className="mt-3 text-[14.5px] leading-6 text-ink-secondary">Take a 60-second tour of where everything lives, or jump straight in.</p>
          <ul className="mt-6 space-y-2.5 text-[13.5px]">
            <Row ok text="Account created" />
            <Row ok text="Risk acknowledgement recorded" />
            <Row ok={hasAnySavedWallet} text={hasAnySavedWallet ? "Wallet saved to your account" : "No wallet yet — connect or add one from the header anytime"} />
          </ul>
          <Actions>
            <PrimaryButton type="button" loading={busy} onClick={() => void finish(true)}>Take the quick tour</PrimaryButton>
            <button type="button" onClick={() => void finish(false)} disabled={busy} className="h-11 text-[13.5px] font-semibold text-ink-secondary hover:text-ink">Skip — explore markets</button>
          </Actions>
        </section>
      )}
    </Frame>
  );
}

function Row({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className="flex items-center gap-2.5">
      <span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? "bg-call-soft text-call" : "bg-surface-muted text-ink-muted"}`}>{ok ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}</span>
      <span className={ok ? "text-ink" : "text-ink-secondary"}>{text}</span>
    </li>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="mt-8 flex flex-col gap-1">{children}</div>;
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-11 items-center justify-center gap-1.5 text-[13.5px] font-semibold text-ink-secondary hover:text-ink">
      <ArrowLeft className="h-3.5 w-3.5" /> Back
    </button>
  );
}

function Frame({ step, onExit, children }: { step: number; onExit?: () => void; children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh]">
      <header className="mx-auto flex max-w-2xl items-center justify-between px-5 py-5">
        <BrandMark href="/home" />
        {onExit ? <button type="button" onClick={onExit} className="text-[13px] font-semibold text-ink-secondary hover:text-ink">Save &amp; exit</button> : <span />}
      </header>
      <div className="mx-auto max-w-[520px] px-5 pb-16">
        <nav aria-label="Setup progress" className="mb-8">
          <ol className="flex items-center gap-2">
            {STEPS.map((label, i) => (
              <li key={label} className="flex flex-1 flex-col gap-1.5" aria-current={i === step ? "step" : undefined}>
                <span className={`h-1 rounded-full transition-colors ${i <= step ? "bg-accent" : "bg-surface-muted"}`} />
                <span className={`text-[11px] font-semibold uppercase tracking-[0.06em] ${i === step ? "text-ink" : "text-ink-muted"}`}>{label}</span>
              </li>
            ))}
          </ol>
        </nav>
        {children}
      </div>
    </div>
  );
}
