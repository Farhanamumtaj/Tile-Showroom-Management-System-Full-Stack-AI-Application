'use client';
import { useEffect, useMemo, useState } from 'react';
import TileCard from '../components/TileCard';
import TileSwatch from '../components/TileSwatch';
import { api } from '../lib/api';
import { useApp } from './providers';
import { useRouter } from 'next/navigation';

export default function Home() {
  const { user } = useApp(); const router = useRouter();
  useEffect(() => { if (user?.admin && new URLSearchParams(window.location.search).get('view') !== 'collection') router.replace('/admin'); }, [user, router]);
  const [products, setProducts] = useState([]);
  const [err, setErr] = useState('');
  const [cat, setCat] = useState('All');
  const [cool, setCool] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { api('/api/products').then(setProducts).catch((e) => setErr(e.message)); }, []);
  const tiles = useMemo(() => products.filter((p) => !p.productType || p.productType === 'TILE'), [products]);
  const cats = useMemo(() => ['All', ...new Set(tiles.map((p) => p.category))], [tiles]);
  const list = tiles.filter((p) => (cat === 'All' || p.category === cat) && (!cool || p.cool >= 4) && (p.name + p.use.join(' ') + p.styles.join(' ')).toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <section className="hero">
        <div className="wrap hero-in">
          <div>
            <h1>Tiles chosen for how your home feels in Madurai heat.</h1>
            <p className="lead">Browse {tiles.length || 'our'} tiles with real sizes and prices. Not sure which one suits you? Tell our advisor the room and the look, and it will work out exactly how many boxes to buy.</p>
            <div className="cta"><a className="btn" href="#collection">Browse the collection</a><button className="btn line" onClick={() => window.dispatchEvent(new Event('open-chat'))}>Ask the tile advisor</button></div>
          </div>
          <div className="grout" aria-hidden>{(tiles.length ? tiles.slice(0, 9) : Array.from({ length: 9 })).map((p, i) => (<TileSwatch key={i} color={p?.color || '#d8dbd5'} pattern={p?.pattern || 'plain'} />))}</div>
        </div>
      </section>

      <section id="collection" className="wrap sec">
        <div className="bar">
          <h2>The collection</h2>
          <input className="search" placeholder="Search by room or style, e.g. kitchen, traditional" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="filters">
          {cats.map((c) => <button key={c} className={`pill ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
          <button className={`pill ${cool ? 'on' : ''}`} onClick={() => setCool(!cool)}>Stays cool</button>
        </div>
        {err && <p className="err">Could not load tiles. Check that the API is running. ({err})</p>}
        <div className="grid">{list.map((p) => <TileCard key={p.id} p={p} />)}</div>
        {!err && tiles.length > 0 && list.length === 0 && <p className="muted">No tiles match. Clear the search or pick another category.</p>}
      </section>
    </>
  );
}
