'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
const links = [['/admin','Overview'],['/admin/orders','Orders received'],['/admin/procurement','Stock procurement'],['/admin/support','Customer support'],['/admin/marketing','Marketing agent']];
export default function AdminNav(){const path=usePathname();return <nav aria-label="Owner navigation" style={{display:'flex',gap:10,flexWrap:'wrap',margin:'18px auto 26px',position:'sticky',top:0,zIndex:20,background:'var(--bg,#fff)',padding:'10px 0'}}>{links.map(([href,label])=><Link key={href} href={href} aria-current={path===href?'page':undefined} style={{padding:'10px 14px',border:'1px solid var(--line,#ddd)',borderRadius:10,textDecoration:'none',fontWeight:700,background:path===href?'var(--ink,#222)':'transparent',color:path===href?'white':'inherit'}}>{label}</Link>)}</nav>}
