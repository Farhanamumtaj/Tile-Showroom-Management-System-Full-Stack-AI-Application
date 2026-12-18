'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { GoogleOAuthProvider } from '@react-oauth/google';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export default function Providers({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [cart, setCart] = useState([]);
  const [ready, setReady] = useState(false);
  const [cartLoadedKey, setCartLoadedKey] = useState(null);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem('suman_auth') || 'null');
      if (s) { setUser(s.user); setToken(s.token); }
    } catch {}
    setReady(true);
  }, []);
  const cartKey = user?.email ? `suman_cart:${String(user.email).toLowerCase()}` : null;
  useEffect(() => {
    if (!ready) return;
    if (!cartKey) { setCart([]); return; }
    try { setCart(JSON.parse(localStorage.getItem(cartKey) || '[]')); } catch { setCart([]); }
    setCartLoadedKey(cartKey);
  }, [ready, cartKey]);
  useEffect(() => { if (ready && cartKey && cartLoadedKey === cartKey) localStorage.setItem(cartKey, JSON.stringify(cart)); }, [cart, ready, cartKey, cartLoadedKey]);

  const login = (t, u) => {
    const key = u?.email ? `suman_cart:${String(u.email).toLowerCase()}` : null;
    setUser(u); setToken(t); setCart(key ? JSON.parse(localStorage.getItem(key) || '[]') : []); setCartLoadedKey(key);
    localStorage.setItem('suman_auth', JSON.stringify({ token: t, user: u }));
  };
  const logout = () => {
    if (cartKey) localStorage.removeItem(cartKey);
    setCart([]); setCartLoadedKey(null); setUser(null); setToken(null); localStorage.removeItem('suman_auth');
  };
  // Track where an item was added so chatbot recommendations never react to
  // products that the customer added manually on the storefront.
  const addToCart = (productId, boxes = 1, customization = null, addedVia = 'manual') => setCart((c) => {
    const customTileUploadId = customization?.customTileUploadId || null;
    const existing = c.find((x) => x.productId === productId && (x.customization?.customTileUploadId || null) === customTileUploadId && (x.addedVia || 'manual') === addedVia);
    if (existing) return c.map((x) => x === existing
      ? {
          ...x,
          boxes: x.boxes + boxes,
        }
      : x);
    return [...c, {
      productId,
      boxes,
      addedVia,
      ...(customization ? { customization } : {}),
    }];
  });
  const setBoxes = (productId, boxes, customTileUploadId = null, addedVia = 'manual') => setCart((c) => {
    const matches = (x) => x.productId === productId && (x.customization?.customTileUploadId || null) === customTileUploadId && (x.addedVia || 'manual') === addedVia;
    return boxes <= 0 ? c.filter((x) => !matches(x)) : c.map((x) => matches(x) ? { ...x, boxes } : x);
  });
  const clearCart = () => setCart([]);
  const updateUser = (patch) => setUser((current) => { const next = { ...(current || {}), ...patch }; localStorage.setItem('suman_auth', JSON.stringify({ token, user: next })); return next; });

  return (
    <GoogleOAuthProvider clientId={process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || 'missing-client-id'}>
      <Ctx.Provider value={{ user, token, cart, ready, login, logout, addToCart, setBoxes, clearCart, updateUser }}>{children}</Ctx.Provider>
    </GoogleOAuthProvider>
  );
}
