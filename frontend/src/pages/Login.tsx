import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring } from "framer-motion";
import { createTimeline, animate, stagger } from "animejs";
import { api } from "../api";
import { useAuth } from "../auth";

/**
 * Login, ported from the VOS design system then re-themed blue.
 *
 * The original used a shared Mux video background -- an external asset we
 * don't own, billed to someone else's account. Replaced with an owned local
 * video file (public/video/blue-light-tunnel.mp4), so this page has no
 * third-party dependency. Split into a branding panel (aurora + dot grid +
 * particles + cursor spotlight, wordmark lockup) and a form panel.
 */

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (resp: { credential: string }) => void;
          }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const PARTICLES = [
  { top: "18%", left: "14%", size: 8, blur: 3, duration: 9 },
  { top: "62%", left: "8%", size: 5, blur: 2, duration: 11 },
  { top: "30%", left: "78%", size: 10, blur: 4, duration: 13 },
  { top: "74%", left: "70%", size: 6, blur: 2, duration: 8 },
  { top: "48%", left: "42%", size: 4, blur: 2, duration: 10 },
  { top: "12%", left: "55%", size: 7, blur: 3, duration: 12 },
];

/** Slowly drifting blue aurora, CSS-only -- no video, no external asset. */
function GradientMesh() {
  return (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
      <div className="aurora aurora-a" />
      <div className="aurora aurora-b" />
      <div className="aurora aurora-c" />
    </div>
  );
}

/** Slow-panning dot grid, layered under the particles and spotlight. */
function DotGrid() {
  return <div className="dot-grid absolute inset-0 z-[1] pointer-events-none" />;
}

/** A handful of small floating accent dots, same blur technique as the aurora. */
function FloatingParticles() {
  return (
    <div className="absolute inset-0 z-[1] overflow-hidden pointer-events-none">
      {PARTICLES.map((p, i) => (
        <div
          key={i}
          className="particle"
          style={{
            top: p.top,
            left: p.left,
            width: p.size,
            height: p.size,
            filter: `blur(${p.blur}px)`,
            animationDuration: `${p.duration}s`,
            animationDelay: `${i * -1.3}s`,
          }}
        />
      ))}
    </div>
  );
}

/** Cursor-tracked glow. Position/intensity are set as CSS vars by the parent's
 *  mousemove handler (direct DOM write, no React state) so this never re-renders. */
function Spotlight() {
  return <div className="spotlight absolute inset-0 z-[2] pointer-events-none" />;
}

/** Subtle magnetic pull toward the cursor. Lives on its own DOM node so it
 *  never fights the anime.js entrance transform applied to a parent/sibling. */
function useMagnetic(strength: number) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 200, damping: 18, mass: 0.4 });
  const springY = useSpring(y, { stiffness: 200, damping: 18, mass: 0.4 });
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  return {
    x: springX,
    y: springY,
    onMouseMove: (e: React.MouseEvent<HTMLElement>) => {
      if (reduced.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      x.set(((e.clientX - rect.left) / rect.width - 0.5) * strength);
      y.set(((e.clientY - rect.top) / rect.height - 0.5) * strength);
    },
    onMouseLeave: () => {
      x.set(0);
      y.set(0);
    },
  };
}

function MagneticWrap({
  strength,
  className,
  children,
}: {
  strength: number;
  className?: string;
  children: React.ReactNode;
}) {
  const { x, y, onMouseMove, onMouseLeave } = useMagnetic(strength);
  return (
    <motion.div
      className={className}
      style={{ x, y }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </motion.div>
  );
}

const TITLE_CHARS = Array.from("VOS");
const SUBTITLE_CHARS = Array.from("Connect");

export default function Login() {
  const { loginWithGoogle } = useAuth();

  const [clientId, setClientId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [buttonReady, setButtonReady] = useState(false);
  const [reducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const cardRef = useRef<HTMLDivElement>(null);
  const accentBarRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const subtitleRef = useRef<HTMLSpanElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const authSectionRef = useRef<HTMLDivElement>(null);
  const glowRingRef = useRef<HTMLDivElement>(null);
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const brandPanelRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    api
      .publicConfig()
      .then((c) => setClientId(c.google_client_id || ""))
      .catch(() => setError("Could not reach the server"));
  }, []);

  // Belt and braces: some browsers ignore attribute-only autoplay even when
  // muted. A direct play() call is the recommended fallback; if it's blocked
  // too, the video just sits on its first frame -- no error, no retry loop.
  useEffect(() => {
    if (reducedMotion) return;
    videoRef.current?.play().catch(() => {});
  }, [reducedMotion]);

  /* ── Entrance timeline ──
     Everything below starts at opacity:0, so the animation is the only thing
     that reveals the card. If it never runs -- reduced motion, a throttled
     background tab, an anime.js failure -- the page would sit blank. The
     reveal() failsafe makes the motion an enhancement rather than a
     prerequisite. */
  useEffect(() => {
    if (!cardRef.current) return;

    const titleChars = titleRef.current ? Array.from(titleRef.current.querySelectorAll("span")) : [];
    const subtitleChars = subtitleRef.current
      ? Array.from(subtitleRef.current.querySelectorAll("span"))
      : [];

    const staged = [
      cardRef.current,
      accentBarRef.current,
      ...titleChars,
      ...subtitleChars,
      dividerRef.current,
      authSectionRef.current,
    ].filter(Boolean) as HTMLElement[];

    const reveal = () => {
      for (const el of staged) {
        el.style.opacity = "1";
        el.style.transform = "none";
      }
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      reveal();
      return;
    }

    const ease = "cubicBezier(0.16, 1, 0.3, 1)";
    const tl = createTimeline({ defaults: { ease } });

    tl.add(cardRef.current, { translateY: [48, 0], opacity: [0, 1], duration: 900 })
      .add(
        accentBarRef.current!,
        { scaleY: [0, 1], opacity: [0, 1], duration: 700, ease: "cubicBezier(0.34, 1.56, 0.64, 1)" },
        "-=700"
      )
      .add(
        titleChars,
        { translateY: [16, 0], opacity: [0, 1], duration: 500, delay: stagger(28) },
        "-=200"
      )
      .add(
        subtitleChars,
        { translateY: [12, 0], opacity: [0, 1], duration: 420, delay: stagger(22) },
        "-=380"
      )
      .add(dividerRef.current!, { scaleX: [0, 1], opacity: [0, 1], duration: 450 }, "-=200")
      .add(authSectionRef.current!, { translateY: [12, 0], opacity: [0, 1], duration: 500 }, "-=200");

    if (glowRingRef.current) {
      animate(glowRingRef.current, {
        scale: [0.88, 1.08],
        opacity: [0.18, 0.42],
        duration: 2800,
        alternate: true,
        loop: true,
        ease: "cubicBezier(0.45, 0, 0.55, 1)",
      });
    }

    // Belt and braces: if the timeline has not finished by the time it should
    // have (2.11s of animation + margin), stop it and show the content anyway.
    // Pausing first matters -- a running timeline rewrites opacity every frame
    // and would immediately undo the reveal.
    const failsafe = setTimeout(() => {
      try {
        tl.pause();
      } catch {
        /* already finished */
      }
      reveal();
    }, 3000);

    return () => clearTimeout(failsafe);
  }, []);

  /* ── Google Identity Services ── */
  useEffect(() => {
    if (!clientId || !googleButtonRef.current) return;

    function render() {
      if (!window.google || !googleButtonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId!,
        callback: async (resp) => {
          setError(null);
          setPending(true);
          try {
            await loginWithGoogle(resp.credential);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Sign-in failed");
            setPending(false);
          }
        },
      });
      // "outline" is Google's white button -- the rendered button lives in a
      // locked iframe, so this theme param is the only real lever for a
      // white/light look without breaking their branding guidelines.
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
        logo_alignment: "left",
        width: 320,
      });
      setButtonReady(true);
    }

    if (window.google) {
      render();
      return;
    }
    const existing = document.getElementById("google-identity-script");
    if (existing) {
      existing.addEventListener("load", render, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = "google-identity-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = render;
    document.head.appendChild(script);
  }, [clientId, loginWithGoogle]);

  const handleSpotlightMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * 100;
    const my = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty("--mx", `${mx}%`);
    e.currentTarget.style.setProperty("--my", `${my}%`);
    e.currentTarget.style.setProperty("--so", "0.4");
  };

  const handleSpotlightLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty("--so", "0");
  };

  return (
    <div className="relative flex flex-col min-h-screen items-center justify-center bg-[#050b18] selection:bg-accent/30 selection:text-white overflow-hidden p-6">
      {/* Video backdrop -- owned local asset (public/video), no autoplay under
          reduced-motion so it sits on its first frame instead of looping. */}
      <video
        ref={videoRef}
        className="fixed inset-0 z-0 w-full h-full object-cover pointer-events-none"
        autoPlay={!reducedMotion}
        loop
        muted
        playsInline
        preload="auto"
        src="/video/blue-light-tunnel.mp4"
      />

      {/* Readability wash */}
      <div className="fixed inset-0 z-[1] pointer-events-none bg-[#050b18]/35" />

      {/* Radial vignette */}
      <div
        className="fixed inset-0 z-[2] pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 70% 70% at 50% 50%, transparent 20%, rgba(5,11,24,0.78) 100%)",
        }}
      />

      {/* Ambient glow ring */}
      <div
        ref={glowRingRef}
        className="fixed z-[3] pointer-events-none"
        style={{
          width: 520,
          height: 520,
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(96,165,250,0.14) 0%, rgba(96,165,250,0) 70%)",
          top: "50%",
          left: "50%",
          transform: "translate(-50%,-50%)",
          opacity: 0,
        }}
      />

      <div className="flex-1 flex items-center justify-center w-full relative z-10">
        <div
          ref={cardRef}
          style={{ opacity: 0, width: "100%", maxWidth: 860 }}
        >
          <MagneticWrap strength={8}>
            <div
              className="relative flex flex-col md:flex-row rounded-xl overflow-hidden"
              style={{
                boxShadow:
                  "0px 0px 0px 1px rgba(96,165,250,0.16), 0 32px 96px rgba(0,0,0,0.7)",
                willChange: "transform, opacity",
              }}
            >
              {/* Branding panel */}
              <div
                ref={brandPanelRef}
                onMouseMove={handleSpotlightMove}
                onMouseLeave={handleSpotlightLeave}
                className="relative md:w-[58%] px-8 py-10 md:px-12 md:py-14 flex flex-col justify-end bg-[#050b18]"
                style={
                  {
                    "--mx": "50%",
                    "--my": "50%",
                    "--so": "0",
                  } as React.CSSProperties
                }
              >
                <GradientMesh />
                <DotGrid />
                <FloatingParticles />
                <Spotlight />

                <h1 className="relative z-10 flex items-baseline flex-wrap justify-center md:justify-start">
                  <span
                    ref={titleRef}
                    className="inline-flex text-[42px] md:text-[46px] font-semibold tracking-[-2.4px] leading-[1.05] text-white"
                    style={{ fontFeatureSettings: "'liga' 1, 'ss01' 1" }}
                  >
                    {TITLE_CHARS.map((ch, i) => (
                      <span key={i} className="inline-block" style={{ opacity: 0 }}>
                        {ch}
                      </span>
                    ))}
                  </span>
                  {" "}
                  <span
                    ref={subtitleRef}
                    className="inline-flex ml-1 text-[20px] md:text-[22px] font-normal tracking-[-0.2px] text-white/45"
                  >
                    {SUBTITLE_CHARS.map((ch, i) => (
                      <span key={i} className="inline-block" style={{ opacity: 0 }}>
                        {ch}
                      </span>
                    ))}
                  </span>
                </h1>
              </div>

              {/* Vertical accent seam, desktop only */}
              <div
                ref={accentBarRef}
                className="hidden md:block w-[2px] shrink-0"
                style={{
                  background: "linear-gradient(180deg, transparent, #60a5fa, transparent)",
                  transformOrigin: "top center",
                  transform: "scaleY(0)",
                  opacity: 0,
                }}
              />

              {/* Form panel */}
              <div
                className="relative md:w-[42%] px-8 py-10 md:px-10 md:py-14 flex flex-col justify-center bg-[rgba(9,17,32,0.82)]"
                style={{
                  backdropFilter: "blur(24px) saturate(160%)",
                  WebkitBackdropFilter: "blur(24px) saturate(160%)",
                }}
              >
                <div ref={authSectionRef} className="space-y-8" style={{ opacity: 0 }}>
                  <div
                    ref={dividerRef}
                    className="relative py-2"
                    style={{ opacity: 0, transformOrigin: "center" }}
                  >
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-white/10" />
                    </div>
                    <div className="relative flex justify-center">
                      <span className="bg-transparent px-3 text-[10px] font-medium text-[#888] uppercase tracking-[0.2em]">
                        Authentication
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-center min-h-[44px]">
                    <AnimatePresence mode="wait">
                      {pending ? (
                        <motion.div
                          key="loading"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="flex items-center gap-3 py-3"
                        >
                          <div className="w-4 h-4 rounded-full border-[1.5px] border-white/10 border-t-white animate-spin" />
                          <span className="font-mono text-[11px] font-medium text-[#888] uppercase tracking-widest">
                            Authorizing
                          </span>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="auth"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="w-full flex justify-center"
                        >
                          <MagneticWrap strength={6} className="relative flex justify-center">
                            <div
                              className="absolute inset-0 rounded-full pointer-events-none"
                              style={{
                                background:
                                  "radial-gradient(circle, rgba(96,165,250,0.4), transparent 72%)",
                                filter: "blur(16px)",
                              }}
                            />
                            <div ref={googleButtonRef} className="relative" />
                            {clientId === null && !error && (
                              <span className="text-[11px] text-[#888] uppercase tracking-widest">
                                Loading
                              </span>
                            )}
                            {clientId === "" && (
                              <span className="text-[11px] text-[#888] text-center leading-relaxed">
                                Google sign-in is not configured. Set GOOGLE_CLIENT_ID on the server.
                              </span>
                            )}
                            {clientId && !buttonReady && (
                              <span className="text-[11px] text-[#888] uppercase tracking-widest">
                                Loading sign-in
                              </span>
                            )}
                          </MagneticWrap>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {error && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-3 rounded-md border border-red-500/20 text-red-500 text-[12px] text-center font-medium"
                    >
                      {error}
                    </motion.div>
                  )}
                </div>
              </div>
            </div>
          </MagneticWrap>
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
        .aurora {
          position: absolute;
          border-radius: 9999px;
          filter: blur(90px);
        }
        .aurora-a {
          width: 620px; height: 620px;
          top: -220px; left: -160px;
          background: radial-gradient(circle, rgba(37,99,235,0.55), transparent 70%);
          animation: aurora-drift-a 26s ease-in-out infinite alternate;
        }
        .aurora-b {
          width: 560px; height: 560px;
          bottom: -240px; right: -140px;
          background: radial-gradient(circle, rgba(96,165,250,0.40), transparent 70%);
          animation: aurora-drift-b 30s ease-in-out infinite alternate;
        }
        .aurora-c {
          width: 420px; height: 420px;
          top: 35%; right: 8%;
          background: radial-gradient(circle, rgba(147,197,253,0.28), transparent 70%);
          animation: aurora-drift-c 34s ease-in-out infinite alternate;
        }
        @keyframes aurora-drift-a {
          from { transform: translate(0,0) scale(1); }
          to   { transform: translate(70px,50px) scale(1.08); }
        }
        @keyframes aurora-drift-b {
          from { transform: translate(0,0) scale(1); }
          to   { transform: translate(-60px,-40px) scale(1.06); }
        }
        @keyframes aurora-drift-c {
          from { transform: translate(0,0); }
          to   { transform: translate(-50px,60px); }
        }

        .dot-grid {
          background-image: radial-gradient(circle, rgba(255,255,255,0.10) 1px, transparent 1px);
          background-size: 22px 22px;
          animation: dot-grid-pan 40s linear infinite;
        }
        @keyframes dot-grid-pan {
          from { background-position: 0 0; }
          to   { background-position: -220px -220px; }
        }

        .particle {
          position: absolute;
          border-radius: 9999px;
          background: rgba(147,197,253,0.55);
          animation: particle-float ease-in-out infinite;
        }
        @keyframes particle-float {
          0%, 100% { transform: translate(0,0); opacity: 0.5; }
          50% { transform: translate(14px,-18px); opacity: 0.9; }
        }

        .spotlight {
          opacity: var(--so, 0);
          background: radial-gradient(circle at var(--mx,50%) var(--my,50%), rgba(96,165,250,0.35), transparent 45%);
          transition: opacity 0.25s ease;
        }

        @keyframes cursor-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        .cursor-blink { animation: cursor-blink 1.1s step-end infinite; }
        *:focus-visible { outline: 1px solid white !important; outline-offset: 4px !important; }
        @media (prefers-reduced-motion: reduce) {
          .aurora-a, .aurora-b, .aurora-c, .dot-grid, .particle { animation: none; }
          .cursor-blink { animation: none; }
        }
      `,
        }}
      />
    </div>
  );
}
