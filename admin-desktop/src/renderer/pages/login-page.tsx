import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  ChartPie,
  ExternalLink,
  Eye,
  EyeOff,
  House,
  LoaderCircle,
  LockKeyhole,
  Settings,
  ShieldCheck,
  Sun,
  UserRound,
  UsersRound,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import loginHero from '../assets/images/admin-login-villa.png';
import { CasahostMark, CasahostWordmark } from '../components/casahost-wordmark';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Checkbox } from '../components/ui/selection-controls';
import { useApplicationPlatform } from '../hooks/use-application-platform';
import { AuthServiceError } from '../services/auth-service';
import './login-page.css';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or username.'),
  password: z.string().min(1, 'Enter your password.'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

type LoginCommand =
  | { readonly kind: 'credentials'; readonly values: LoginFormValues }
  | { readonly kind: 'demo' };

const railIcons = [House, Building2, UsersRound, ChartPie, Bell, Settings] as const;

const overviewItems = [
  { icon: House, value: '128', label: 'Total Villas' },
  { icon: UsersRound, value: '86', label: 'VIP Owners' },
  { icon: Wifi, value: '102', label: 'Live Connected Homes' },
  { icon: ShieldCheck, value: '7', label: 'Active Alerts' },
] as const;

function readableAuthError(error: unknown): string {
  if (error instanceof AuthServiceError) return error.message;
  return 'Secure sign in is temporarily unavailable. Please try again.';
}

export function LoginPage() {
  const { services, environment } = useApplicationPlatform();
  const navigate = useNavigate();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState('');
  const [pendingAction, setPendingAction] = useState<'credentials' | 'demo' | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '', rememberMe: false },
  });

  const loginMutation = useMutation({
    mutationFn: (command: LoginCommand) =>
      command.kind === 'demo'
        ? services.auth.loginDemo()
        : services.auth.login(command.values),
    onSuccess: () => navigate('/admin/dashboard'),
    onError: (error: unknown) => {
      setPendingAction(null);
      setError('root.auth', { type: 'server', message: readableAuthError(error) });
    },
  });

  const submitCredentials = handleSubmit((values) => {
    clearErrors('root.auth');
    setRecoveryStatus('');
    setPendingAction('credentials');
    loginMutation.mutate({ kind: 'credentials', values });
  });

  const startDemo = () => {
    if (loginMutation.isPending) return;
    clearErrors('root.auth');
    setRecoveryStatus('');
    setPendingAction('demo');
    loginMutation.mutate({ kind: 'demo' });
  };

  return (
    <div className="admin-login-page">
      <aside className="login-rail" aria-hidden="true">
        <CasahostMark className="login-rail-mark" />
        <div className="login-rail-icons">
          {railIcons.map((Icon, index) => (
            <span className={index === 0 ? 'is-current' : ''} key={Icon.displayName ?? index}>
              <Icon />
            </span>
          ))}
        </div>
        <Sun className="login-rail-theme" />
      </aside>

      <main className="login-panel">
        <div className="login-content">
          <CasahostWordmark size="md" />

          <header className="login-heading">
            <h1>Admin Login</h1>
            <p>Secure access to your Casahost command center</p>
          </header>

          <form
            aria-busy={loginMutation.isPending}
            className="login-form"
            noValidate
            onSubmit={(event) => { void submitCredentials(event); }}
          >
            <Input
              autoComplete="username"
              className="login-input"
              {...(errors.identifier?.message ? { error: errors.identifier.message } : {})}
              label="Email or Username"
              leadingIcon={<UserRound aria-hidden="true" className="size-[17px]" />}
              placeholder="Enter your email or username"
              {...register('identifier')}
            />

            <Input
              autoComplete="current-password"
              className="login-input"
              {...(errors.password?.message ? { error: errors.password.message } : {})}
              label="Password"
              leadingIcon={<LockKeyhole aria-hidden="true" className="size-[17px]" />}
              placeholder="Enter your password"
              trailingAdornment={(
                <button
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  className="login-password-toggle"
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  type="button"
                >
                  {passwordVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              )}
              type={passwordVisible ? 'text' : 'password'}
              {...register('password')}
            />

            <div className="login-options">
              <Checkbox label="Remember me" {...register('rememberMe')} />
              <button
                className="login-forgot"
                onClick={() => {
                  clearErrors('root.auth');
                  setRecoveryStatus('Password recovery will be sent through your configured administrator contact.');
                }}
                type="button"
              >
                Forgot password?
              </button>
            </div>

            <div className="login-form-feedback" aria-live="polite">
              {errors.root?.auth?.message && <p role="alert">{errors.root.auth.message}</p>}
              {!errors.root?.auth?.message && recoveryStatus && <p role="status">{recoveryStatus}</p>}
            </div>

            <Button
              className="login-submit"
              disabled={loginMutation.isPending}
              leadingIcon={pendingAction === 'credentials' && loginMutation.isPending
                ? <LoaderCircle aria-hidden="true" className="login-spinner" />
                : <LockKeyhole aria-hidden="true" />}
              type="submit"
              variant="primary"
            >
              {pendingAction === 'credentials' && loginMutation.isPending ? 'Signing In…' : 'Sign In'}
            </Button>

            {environment.useMockApi && (
              <>
                <div className="login-divider"><span>or</span></div>

                <Button
                  className="login-demo"
                  disabled={loginMutation.isPending}
                  leadingIcon={pendingAction === 'demo' && loginMutation.isPending
                    ? <LoaderCircle aria-hidden="true" className="login-spinner" />
                    : <Building2 aria-hidden="true" />}
                  onClick={startDemo}
                  variant="secondary"
                >
                  {pendingAction === 'demo' && loginMutation.isPending ? 'Opening Demo…' : 'Continue in Demo Mode'}
                </Button>
              </>
            )}
          </form>
        </div>

        <div className="login-protection-note">
          <ShieldCheck aria-hidden="true" />
          <p>Your data is protected with enterprise-grade<br />security and encryption.</p>
        </div>
      </main>

      <section className="login-visual" aria-label="CASAHOST system overview">
        <div className="login-hero">
          <img alt="Luxury coastal villa with an infinity pool at sunset" src={loginHero} />
          <div className="login-overview-card">
            <header className="login-overview-header">
              <span aria-hidden="true" />
              <div>
                <h2>System Overview</h2>
                <p>All systems operational</p>
              </div>
            </header>

            <div className="login-overview-grid">
              {overviewItems.map(({ icon: Icon, value, label }) => (
                <div className="login-overview-item" key={label}>
                  <Icon aria-hidden="true" />
                  <strong>{value}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>

            <footer className="login-overview-footer">
              <span><ShieldCheck aria-hidden="true" />Last security scan: 2 minutes ago</span>
              <span className="login-status-link">View system status <ExternalLink aria-hidden="true" /></span>
            </footer>
          </div>
        </div>

        <footer className="login-footer">
          <span>© 2025 Casahost. All rights reserved.</span>
          <span>Casahost Admin v2.4.0</span>
        </footer>
      </section>
    </div>
  );
}
