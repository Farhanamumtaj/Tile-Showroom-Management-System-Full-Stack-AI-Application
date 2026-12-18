'use client';
import Link from 'next/link';
import { useApp } from '../app/providers';

export default function Header() {
  const { user, logout, cart } = useApp();
  const count = cart.reduce((s, c) => s + c.boxes, 0);
  if (user?.admin) return (
    <header className="hdr"><div className="wrap hdr-in">
      <Link href="/admin" className="brand"><span>Suman Trading Company<small>Owner workspace</small></span></Link>
      <nav className="owner-top-nav">
        <Link href="/?view=collection#collection">Collection</Link>
        {user.picture ? <img src={user.picture} alt="Account" title={user.name || user.email} referrerPolicy="no-referrer" style={{width:34,height:34,borderRadius:'50%',objectFit:'cover'}}/> : <span title={user.email}>Account</span>}
        <button className="ghost" onClick={logout}>Sign out</button>
      </nav>
    </div></header>
  );
  return (
    <header className="hdr"><div className="wrap hdr-in">
      <Link href="/" className="brand"><span>Suman Trading Company<small>Tiles and surfaces, Madurai</small></span></Link>
      <nav>
        <Link href="/#collection">Collection</Link>
        <Link href="/visualize">Tile preview</Link>
        <Link href="/visualizer">3D visualizer</Link>
        {user && <Link href="/orders">My orders</Link>}
        <Link href="/checkout" className="cartlink">Cart{count > 0 && <b>{count}</b>}</Link>
        {user ? <button className="ghost" onClick={logout}>{user.picture && <img src={user.picture} alt="" referrerPolicy="no-referrer" />}Sign out</button> : <Link href="/login" className="btn sm">Sign in</Link>}
      </nav>
    </div></header>
  );
}
