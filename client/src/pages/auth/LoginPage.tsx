import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { Input, PasswordInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { useAuth } from '@/hooks/useAuth';
import { loginSchema, type LoginForm } from '@/lib/schemas';
import { getErrorMessage } from '@/lib/errors';

interface LocationState {
  email?: string;
  message?: string;
}

function safeRedirect(value: string | null) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  return value;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const state = (location.state ?? {}) as LocationState;
  const [error, setError] = useState<string | null>(null);
  const redirect = safeRedirect(searchParams.get('redirect'));

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: state.email ?? '', password: '' },
  });

  // A sleeping server can take up to a minute to answer; say so instead of
  // leaving the button spinning with no explanation.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isSubmitting) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, [isSubmitting]);

  const onSubmit = async (values: LoginForm) => {
    setError(null);
    try {
      const result = await login(values);
      if (result.requiresTwoFactor && result.challengeToken) {
        navigate('/two-factor', {
          state: { challengeToken: result.challengeToken, redirect },
          replace: true,
        });
        return;
      }
      toast.success('Welcome back');
      const role = result.user?.role;
      navigate(redirect ?? (role === 'CUSTOMER' ? '/dashboard' : '/admin'), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  return (
    <div className="animate-fade-up">
      <Helmet>
        <title>Sign in — SubPlug</title>
        <meta name="description" content="Sign in to your SubPlug wallet to buy airtime, data, electricity and cable TV." />
      </Helmet>

      <div className="mb-8">
        <h1 className="text-[32px] font-semibold leading-[1] tracking-[-0.035em] sm:text-[38px]">Welcome back</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">Sign in to top up, pay and find your receipts.</p>
      </div>

      {state.message ? (
        <Alert variant="success" className="mb-5">
          {state.message}
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="danger" title="Could not sign you in" className="mb-5">
          {error}
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <div>
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
            error={errors.password?.message}
            {...register('password')}
          />
          <div className="mt-2 text-right">
            <Link to="/forgot-password" className="text-xs font-semibold text-ink underline decoration-volt-deep decoration-2 underline-offset-4 hover:decoration-ink">
              Forgot password?
            </Link>
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" isLoading={isSubmitting} rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}>
          Sign in
        </Button>
        {slow ? (
          <p role="status" className="text-center text-xs leading-5 text-muted">
            Still connecting. SubPlug can take up to a minute to answer after a quiet spell, so please keep this page open.
          </p>
        ) : null}
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        New to SubPlug?{' '}
        <Link to="/register" className="font-semibold text-ink underline decoration-volt-deep decoration-2 underline-offset-4 hover:decoration-ink">
          Create an account
        </Link>
      </p>

      <p className="mt-8 border-t border-dashed border-line pt-5 text-center text-xs leading-5 text-subtle">
        SubPlug staff will never ask for your password or one-time code. Not on the phone, not on WhatsApp.
      </p>
    </div>
  );
}
