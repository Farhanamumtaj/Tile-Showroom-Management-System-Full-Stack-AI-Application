'use client';
import {useEffect,useState} from 'react';
import {api,inr} from '../../lib/api';
import {useApp} from '../providers';
export default function AdminDashboard(){
 const {token,user,ready}=useApp(); const [data,setData]=useState(null); const [error,setError]=useState('');
 useEffect(()=>{if(ready&&token)api('/api/admin/dashboard/summary',{token}).then(setData).catch(e=>setError(e.message));},[ready,token]);
 if(!ready)return <main className="wrap sec">Loading dashboard…</main>;
 if(!user?.admin)return <main className="wrap sec"><h1>Owner access required</h1><p>Sign in with an authorised admin account.</p></main>;
 const cards=[['Total revenue',inr(data?.revenue||0)],['Orders received',data?.totalOrders??'—'],['Catalogue products',data?.productCount??'—'],['Low-stock products',data?.lowStock??'—']];
 return <main className="wrap sec"><p className="muted">SUMAN TRADING · OWNER CONSOLE</p><h1>Business dashboard</h1><p className="lead">Live overview of sales, orders and inventory performance.</p>{error&&<p className="err">{error}</p>}<div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))'}}>{cards.map(([k,v])=><section className="card" key={k} style={{padding:20}}><p className="muted">{k}</p><h2>{v}</h2></section>)}</div><div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))',marginTop:22}}><section className="card" style={{padding:20}}><h2>Order status analysis</h2>{(data?.statuses||[]).map(s=><p key={s.status} style={{display:'flex',justifyContent:'space-between',borderBottom:'1px solid #ddd',padding:'8px 0'}}><span>{s.status}</span><b>{s.count}</b></p>)}</section><section className="card" style={{padding:20}}><h2>Top-selling tiles</h2>{(data?.topProducts||[]).map(p=><p key={p.name} style={{display:'flex',justifyContent:'space-between',padding:'8px 0'}}><span>{p.name}</span><b>{p.boxes} boxes</b></p>)}</section><section className="card" style={{padding:20}}><h2>Recent orders</h2>{(data?.recentOrders||[]).map(o=><p key={o.id} style={{borderBottom:'1px solid #ddd',padding:'8px 0'}}><b>#{o.id.slice(-7)}</b> · {o.customer}<br/><small>{o.status} · {inr(o.amount)}</small></p>)}</section></div><p className="muted" style={{marginTop:18}}>Metrics are calculated from current database records. Revenue includes paid and fulfilment-stage orders only.</p></main>
}
