'use client';
import { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { api } from '../lib/api';
import { useApp } from '../app/providers';

export default function GoogleBtn({ onDone }) {
  const { login } = useApp();
  const [err, setErr] = useState('');
  return (
    <div>
      <GoogleLogin
        onSuccess={async (r) => { try { const d = await api('/api/auth/google', { method: 'POST', body: { credential: r.credential } }); login(d.token, d.user); onDone?.(); } catch (e) { setErr(e.message); } }}
        onError={() => setErr('Google sign-in was cancelled or blocked. Allow pop-ups and try again.')}
        text="continue_with" shape="rectangular" theme="outline" />
      {err && <p className="err">{err}</p>}
    </div>
  );
}
