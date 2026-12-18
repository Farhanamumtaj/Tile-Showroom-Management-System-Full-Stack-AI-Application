'use client';
import { useRouter } from 'next/navigation';
import GoogleBtn from '../../components/GoogleBtn';
import { useApp } from '../providers';

export default function Login() {
  const router = useRouter();
  const { user } = useApp();
  return (
    <div className="wrap narrow sec">
      <h1 className="h1">Sign in or create your account</h1>
      <p className="lead">Use your Gmail ID. If you are new, your account is created automatically.</p>
      {user ? <p>You are signed in as {user.email}. <button className="btn sm" onClick={() => router.push(user.admin ? '/admin' : '/')}>Continue</button></p> : <GoogleBtn onDone={() => { const saved = JSON.parse(localStorage.getItem('suman_auth') || 'null'); router.push(saved?.user?.admin ? '/admin' : '/'); }} />}
    </div>
  );
}
