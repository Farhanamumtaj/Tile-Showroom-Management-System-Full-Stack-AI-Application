'use client';
import { useEffect, useState } from 'react';
import { useApp } from '../app/providers';
import { api } from '../lib/api';
export default function MarketingConsent(){
 const {user,token,updateUser}=useApp(); const [show,setShow]=useState(false); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 useEffect(()=>{setShow(Boolean(user&&!user.admin&&user.marketingOptIn===null));},[user]);
 async function choose(optedIn){setBusy(true);setError('');try{await api('/api/auth/marketing-consent',{method:'POST',token,body:{optedIn}});updateUser({marketingOptIn:optedIn});setShow(false);}catch(e){setError(e.message)}finally{setBusy(false)}}
 if(!show)return null;
 return <div role="dialog" aria-modal="true" aria-labelledby="promo-title" style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,.48)',display:'grid',placeItems:'center',padding:20}}><section className="card" style={{maxWidth:460,padding:24,background:'var(--paper,#fff)'}}><h2 id="promo-title">Would you like promotional emails?</h2><p>Receive offers, new collection announcements and special campaigns from Suman Trading Company.</p><p className="muted sm">This is optional. Order confirmations, payment receipts and delivery updates are transactional and remain enabled regardless of your choice. You can change your promotional preference later by contacting us.</p>{error&&<p className="err">{error}</p>}<div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:18}}><button className="btn line" disabled={busy} onClick={()=>choose(false)}>No, thanks</button><button className="btn" disabled={busy} onClick={()=>choose(true)}>{busy?'Saving…':'Yes, sign me up'}</button></div></section></div>
}
