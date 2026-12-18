'use client';
import { useState } from 'react';
import { api } from '../../../lib/api';
import { useApp } from '../../providers';
export default function MarketingDesk(){
 const {token}=useApp(); const [campaign,setCampaign]=useState(''); const [context,setContext]=useState(''); const [draft,setDraft]=useState(''); const [subject,setSubject]=useState(''); const [emailBody,setEmailBody]=useState(''); const [busy,setBusy]=useState(false); const [sending,setSending]=useState(false); const [notice,setNotice]=useState('');

 async function makeDraft(){setBusy(true);setNotice('');try{const r=await api('/api/admin/marketing/draft',{method:'POST',token,body:{campaign,context}});const value=r.draft||'';setDraft(value);setSubject((value.match(/SUBJECT:\s*([^\n]+)/i)||[])[1]||'');setEmailBody((value.split(/BODY:\s*/i)[1]||'').trim());}catch(e){setNotice(e.message)}finally{setBusy(false)}}
 async function sendMail(){setSending(true);setNotice('');try{const r=await api('/api/admin/marketing/send',{method:'POST',token,body:{subject,body:emailBody}});setNotice(r.message||'Campaign send completed.')}catch(e){setNotice(e.message)}finally{setSending(false)}}
 return <main className="wrap sec"><h1>AI Marketing Agent</h1><p className="lead">Describe the exact campaign you want. The agent can improve the wording, but it must not create or change offer terms.</p><section className="card" style={{padding:20,maxWidth:820}}>
 <label>Campaign instruction<textarea className="search" rows="3" value={campaign} onChange={e=>setCampaign(e.target.value)} placeholder="Example: Year End Sale — 20% off all products. Valid until 31 December. Do not add any other offer."/></label>
 <label style={{display:'block',marginTop:14}}>Approved details (optional)<textarea className="search" rows="2" value={context} onChange={e=>setContext(e.target.value)} placeholder="Eligibility, campaign dates, terms, link or contact details"/></label>
 <button className="btn mt" disabled={busy||!campaign.trim()} onClick={makeDraft}>{busy?'Writing…':'Generate email draft'}</button>
 {draft&&<><h2 style={{marginTop:24}}>Email preview</h2><label>Subject<input className="search" value={subject} onChange={e=>setSubject(e.target.value)}/></label><label style={{display:'block',marginTop:12}}>Message<textarea className="search" rows="12" value={emailBody} onChange={e=>setEmailBody(e.target.value)}/></label><button className="btn mt" disabled={sending||!subject.trim()||!emailBody.trim()} onClick={sendMail}>{sending?'Sending…':'Send mail'}</button><p className="muted sm">Only customers with promotional email consent are recipients. Each customer receives an individual email.</p></>}
 {notice&&<p className="mt" role="status">{notice}</p>}</section></main>
}
