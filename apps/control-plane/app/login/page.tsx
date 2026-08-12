'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Hexagon, LogIn, UserPlus } from 'lucide-react';
import { Button, Card, CardBody, Field, inputClass } from '@aevora/ui';
import { getToken, setToken } from '@/lib/api';
import { cacheCredentials, useCachedCredentials } from '@/lib/credentials';
import { useLogin, useRegister } from '@/lib/queries';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');

  const login = useLogin();
  const register = useRegister();
  const pending = login.isPending || register.isPending;

  useEffect(() => {
    if (getToken()) router.replace('/');
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const auth =
      mode === 'login'
        ? await login.mutateAsync({ email, password })
        : await register.mutateAsync({ email, password, name });
    // Pass credentials to the org-onboarding flow in memory only — never
    // persisted to sessionStorage/localStorage (credential-leakage hardening).
    cacheCredentials({ email, password });
    setToken(auth.accessToken);
    router.replace('/');
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardBody className="space-y-6 py-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex size-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Hexagon className="size-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-zinc-50">Aevora</h1>
              <p className="text-sm text-zinc-500">Agent Network Control Plane</p>
            </div>
          </div>

          <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-white/5 p-1 text-sm">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-md px-3 py-1.5 font-medium capitalize transition-colors ${
                  mode === m ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' && (
              <Field label="Name">
                <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required placeholder="Ada Lovelace" />
              </Field>
            )}
            <Field label="Email">
              <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 8 characters' : undefined}>
              <input className={inputClass} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : 1} placeholder="••••••••" />
            </Field>
            <Button type="submit" loading={pending} className="w-full">
              {mode === 'login' ? <LogIn className="size-4" /> : <UserPlus className="size-4" />}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
            {(login.isError || register.isError) && (
              <p className="text-center text-sm text-rose-400">
                {(login.error ?? register.error) as Error | undefined && ((login.error ?? register.error) as Error).message}
              </p>
            )}
          </form>

          <p className="text-center text-xs text-zinc-600">
            Seed account: demo@aevora.dev / demo1234
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
