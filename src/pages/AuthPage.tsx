import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { extractErrorMessage, USERNAME_REGEX } from '../utils/format';
import { HERO_BANNER_URL } from '../utils/giftCatalog';

type Mode = 'login' | 'signup' | 'forgot';

export function AuthPage() {
  const {
    firebaseUser,
    needsEmailVerification,
    needsOnboarding,
    signInWithGoogle,
    signInEmail,
    signUpEmail,
    resetPassword,
    resendVerification,
    refreshUser,
    completeOnboarding,
    logout,
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleGoogle = async () => {
    setError('');
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInEmail(email, password);
      } else if (mode === 'signup') {
        if (password.length < 6) throw new Error('Password must be at least 6 characters.');
        await signUpEmail(email, password, displayName);
        showToast('Verification email sent. Check your inbox to activate your account.', 'success');
      } else {
        await resetPassword(email);
        showToast('Password reset link sent if an account exists for that email.', 'success');
        setMode('login');
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanHandle = username.trim().replace(/^@/, '');
    if (!USERNAME_REGEX.test(cleanHandle)) {
      setError('Username must be 3–24 characters (letters, numbers, or underscores only).');
      return;
    }
    setBusy(true);
    try {
      await completeOnboarding(cleanHandle, displayName || firebaseUser?.displayName || cleanHandle, bio);
      showToast('Welcome to EMBER CHAT! 5,000 DEMO STARS credited to your wallet.', 'success');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (needsEmailVerification) {
    return (
      <div className="min-h-screen bg-[#080808] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#111111] border border-white/10 rounded-2xl p-8 space-y-6 text-center">
          <div className="flex justify-center">
            <BrandMark size="md" />
          </div>
          <div className="w-14 h-14 rounded-2xl bg-[#FF6A00]/15 text-[#FF6A00] flex items-center justify-center mx-auto">
            <Mail className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-white">Verify your email</h1>
            <p className="text-sm text-zinc-400">
              We sent a verification link to <span className="text-zinc-200 font-medium">{firebaseUser?.email}</span>.
              Verify your address to unlock messaging, calls, and Stars &amp; Gifts.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={async () => {
                setBusy(true);
                await refreshUser();
                setBusy(false);
              }}
              disabled={busy}
              className="w-full py-3 rounded-xl ember-gradient text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              I verified my email
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await resendVerification();
                  showToast('Verification email resent.', 'success');
                } catch (err) {
                  showToast(extractErrorMessage(err), 'error');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-200 text-sm font-medium transition-colors"
            >
              Resend verification email
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-1.5 text-xs text-zinc-400 hover:text-white pt-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (needsOnboarding) {
    return (
      <div className="min-h-screen bg-[#080808] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-[#111111] border border-white/10 rounded-2xl p-8 space-y-6">
          <div className="flex items-center justify-between">
            <BrandMark size="md" />
            <button
              type="button"
              onClick={() => void logout()}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Sign out
            </button>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-white">Claim your handle</h1>
            <p className="text-sm text-zinc-400">
              Choose a unique username to create your profile. New accounts start with{' '}
              <span className="text-[#FF6A00] font-semibold">5,000 DEMO STARS</span>.
            </p>
          </div>

          <form onSubmit={handleOnboardingSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="onb-username" className="block text-xs font-medium text-zinc-300">
                Unique Username
              </label>
              <div className="relative">
                <AtSign className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="onb-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24))}
                  placeholder="ember_creator"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0b0b0b] border border-white/10 text-white placeholder-zinc-500 text-sm focus:border-[#FF6A00]"
                />
              </div>
              <p className="text-xs text-zinc-500">3–24 characters. Letters, numbers, and underscores.</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="onb-name" className="block text-xs font-medium text-zinc-300">
                Display Name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="onb-name"
                  type="text"
                  required
                  maxLength={60}
                  value={displayName || firebaseUser?.displayName || ''}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0b0b0b] border border-white/10 text-white placeholder-zinc-500 text-sm focus:border-[#FF6A00]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="onb-bio" className="block text-xs font-medium text-zinc-300">
                Bio (optional)
              </label>
              <textarea
                id="onb-bio"
                rows={3}
                maxLength={300}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell people what you're building or chatting about..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0b0b] border border-white/10 text-white placeholder-zinc-500 text-sm resize-none focus:border-[#FF6A00]"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-[#FF3030]/10 border border-[#FF3030]/30 px-4 py-3 text-sm text-[#FF6B6B]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl ember-gradient ember-glow text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50"
            >
              {busy ? 'Creating profile...' : 'Enter EMBER CHAT'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080808] grid lg:grid-cols-12">
      {/* Left Hero Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between p-12 overflow-hidden border-r border-white/8">
        <img
          src={HERO_BANNER_URL}
          alt="EMBER CHAT molten obsidian backdrop"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-[#080808]/60 to-[#080808]/35" />

        <div className="relative z-10">
          <BrandMark size="lg" />
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <h1 className="text-4xl xl:text-5xl font-bold tracking-tight text-white leading-[1.1]">
            Private messaging, live calls, and collectible gifts in one dark space.
          </h1>
          <p className="text-base text-zinc-300 leading-relaxed max-w-lg">
            Connect with friends, publish broadcast channels, host encrypted peer-to-peer WebRTC calls, and send collectible gifts with Demo Stars — built by TEAM EMBER.
          </p>
          <div className="grid grid-cols-3 gap-6 pt-4 border-t border-white/10">
            <div>
              <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6A00]" />
                Real-Time Sync
              </p>
              <p className="text-xs text-zinc-400 mt-1">Read receipts, edits, replies, and 7 deletion controls.</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#FF6A00]" />
                Separate Graph
              </p>
              <p className="text-xs text-zinc-400 mt-1">Distinct follow lists, friend requests, and block rules.</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6A00]" />
                WebRTC Calls
              </p>
              <p className="text-xs text-zinc-400 mt-1">Audio and video signaling powered by Firestore.</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-zinc-500">
          © {new Date().getFullYear()} TEAM EMBER · EMBER CHAT
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex justify-center pb-2">
            <BrandMark size="lg" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold text-white">
              {mode === 'login' ? 'Sign in to EMBER CHAT' : mode === 'signup' ? 'Create your account' : 'Reset password'}
            </h2>
            <p className="text-sm text-zinc-400">
              {mode === 'login'
                ? 'Continue with Google or your verified email address.'
                : mode === 'signup'
                ? 'Join TEAM EMBER and receive 5,000 DEMO STARS.'
                : 'Enter your email to receive a password reset link.'}
            </p>
          </div>

          {mode !== 'forgot' && (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={busy}
                className="w-full py-3 px-4 rounded-xl bg-white text-[#0b0b0b] font-semibold text-sm flex items-center justify-center gap-3 hover:bg-zinc-100 transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Continue with Google
              </button>

              <div className="flex items-center gap-3 text-xs text-zinc-500">
                <div className="flex-1 h-px bg-white/10" />
                <span>or with email</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>
            </>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-300">
                  Display Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Mercer"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111111] border border-white/10 text-white placeholder-zinc-500 text-sm focus:border-[#FF6A00]"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111111] border border-white/10 text-white placeholder-zinc-500 text-sm focus:border-[#FF6A00]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setMode('forgot');
                      }}
                      className="text-xs text-[#FF6A00] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111111] border border-white/10 text-white placeholder-zinc-500 text-sm focus:border-[#FF6A00]"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-[#FF3030]/10 border border-[#FF3030]/30 px-4 py-3 text-sm text-[#FF7A7A]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl ember-gradient ember-glow text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50"
            >
              {busy
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign in'
                : mode === 'signup'
                ? 'Create account'
                : 'Send reset link'}
            </button>
          </form>

          <div className="text-center text-sm text-zinc-400">
            {mode === 'login' ? (
              <>
                New to EMBER CHAT?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('signup');
                  }}
                  className="text-[#FF6A00] font-medium hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className="text-[#FF6A00] font-medium hover:underline"
              >
                Back to sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
