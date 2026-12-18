
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import GoogleBtn from '../../components/GoogleBtn';
import TileSwatch from '../../components/TileSwatch';
import { api, inr } from '../../lib/api';
import { useApp } from '../providers';

function loadRazorpay() {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function Checkout() {
  const { cart, setBoxes, clearCart, user, token, addToCart } = useApp();

  const [products, setProducts] = useState([]);
  const [f, setF] = useState({
    name: '',
    phone: '',
    line: '',
    city: 'Madurai',
    pincode: '',
  });

  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [documentMessage, setDocumentMessage] = useState('');
  const [done, setDone] = useState(null);
  const [pendingOrder, setPendingOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [addressLoaded, setAddressLoaded] = useState(false);
  const [customPhotoFile, setCustomPhotoFile] = useState(null);
  const [customPhotoBusy, setCustomPhotoBusy] = useState(false);
  const [customPhotoError, setCustomPhotoError] = useState('');

  useEffect(() => {
    api('/api/products').then(setProducts).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;

    async function loadSavedAddress() {
      if (!token || !user) {
        setAddressLoaded(false);
        return;
      }

      try {
        const saved = await api('/api/orders/saved-address', {
          token,
        });

        if (active && saved) {
          setF((prev) => ({
            name: saved.name || prev.name || user?.name || '',
            phone: saved.phone || prev.phone,
            line: saved.line || prev.line,
            city: saved.city || prev.city,
            pincode: saved.pincode || prev.pincode,
          }));
        }
      } catch (error) {
        console.error('Unable to load saved delivery details:', error);
      } finally {
        if (active) setAddressLoaded(true);
      }
    }

    loadSavedAddress();

    return () => {
      active = false;
    };
  }, [token, user?.email, user?.name]);

  const lines = cart
    .map((c) => ({ ...c, p: products.find((p) => p.id === c.productId) }))
    .filter((l) => l.p);

  const cartCategories = [...new Set(lines.filter((l) => (l.p.productType || 'TILE') === 'TILE').map((l) => l.p.category))];
  const cartProductIds = new Set(lines.map((l) => l.productId));
  const recommendations = products.filter((p) =>
    p.productType && p.productType !== 'TILE' &&
    !cartProductIds.has(p.id) &&
    (p.compatibleCategories || []).some((category) => cartCategories.includes(category))
  );

  async function addCustomPhotoTile(product) {
    setCustomPhotoError('');
    if (!token) {
      setCustomPhotoError('Please sign in before adding a custom photo tile.');
      return;
    }
    if (!customPhotoFile) {
      setCustomPhotoError('Choose a photo for your custom tile first.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(customPhotoFile.type) || customPhotoFile.size > 5 * 1024 * 1024) {
      setCustomPhotoError('Choose a JPEG, PNG, or WebP image smaller than 5 MB.');
      return;
    }
    setCustomPhotoBusy(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(new Error('Could not read the selected photo.'));
        reader.readAsDataURL(customPhotoFile);
      });
      const result = await api('/api/orders/custom-tile-upload', {
        method: 'POST', token,
        body: { fileName: customPhotoFile.name, mimeType: customPhotoFile.type, base64 },
      });
      addToCart(product.id, 1, { customTileUploadId: result.upload.id, fileName: result.upload.fileName });
      setCustomPhotoFile(null);
    } catch (error) {
      setCustomPhotoError(error.message || 'Unable to upload the custom tile photo.');
    } finally {
      setCustomPhotoBusy(false);
    }
  }


  // This is only an estimate. The backend calculates the final order price.
  const estimatedTotal = lines.reduce(
    (s, l) => s + l.boxes * l.p.pricePerBox,
    0
  );

  const set = (k) => (e) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }));

  async function downloadPaymentProof(orderId) {
    const proof = await api(
      `/api/orders/${orderId}/payment-proof`,
      { token }
    );

    if (!proof.verified) {
      throw new Error('Payment proof is not yet verified.');
    }

    const { default: jsPDF } = await import('jspdf');
    const doc = new jsPDF();

    doc.setFontSize(20);
    doc.text('SUMAN TRADING', 14, 20);

    doc.setFontSize(14);
    doc.text('PAYMENT PROOF', 14, 30);

    doc.setFontSize(10);

    const rows = [
      ['Order ID', proof.orderId || orderId],
      ['Quotation Number', proof.quotationNo || '-'],
      [
        'Order Date',
        proof.orderDate
          ? new Date(proof.orderDate).toLocaleString('en-IN')
          : '-',
      ],
      ['Customer Name', proof.customer?.name || f.name || '-'],
      ['Customer Email', proof.customer?.email || user?.email || '-'],
      [
        'Payment Amount',
        `Rs. ${Number(proof.amount || 0).toFixed(2)}`,
      ],
      ['Currency', proof.currency || 'INR'],
      ['Razorpay Order ID', proof.razorpayOrderId || '-'],
      ['Razorpay Payment ID', proof.razorpayPaymentId || '-'],
      ['Payment Verified', 'YES'],
    ];

    let y = 48;

    for (const [label, value] of rows) {
      doc.setFont(undefined, 'bold');
      doc.text(`${label}:`, 14, y);

      doc.setFont(undefined, 'normal');

      const lines = doc.splitTextToSize(String(value), 115);
      doc.text(lines, 65, y);

      y += Math.max(8, lines.length * 5);

      if (y > 265) {
        doc.addPage();
        y = 20;
      }
    }

    doc.setFontSize(9);
    doc.text(
      'This document confirms payment verification recorded by Suman Trading.',
      14,
      Math.min(y + 10, 285)
    );

    const filename = `Payment-Proof-${orderId}`;
    doc.save(`${filename}.pdf`);
  }

  async function startPayment(order) {
    setErr('');
    setBusy(true);

    try {
      const loaded = await loadRazorpay();

      if (!loaded) {
        throw new Error(
          'Unable to load Razorpay Checkout. Check your internet connection.'
        );
      }

      const payment = await api(`/api/orders/${order.id}/payment`, {
        method: 'POST',
        token,
      });

      const options = {
        key: payment.keyId,
        amount: payment.amount,
        currency: payment.currency,
        name: 'Suman Trading',
        description: 'Tile purchase',
        order_id: payment.razorpayOrderId,

        prefill: {
          name: f.name || user?.name || '',
          email: user?.email || '',
          contact: f.phone,
        },

        notes: {
          localOrderId: order.id,
        },

        theme: {
          color: '#8b6545',
        },

        handler: async function (response) {
          try {
            setErr('Verifying your payment...');

            const result = await api('/api/orders/verify-payment', {
              method: 'POST',
              token,
              body: {
                localOrderId: order.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
            });

            if (!result.success) {
              throw new Error('Payment verification was unsuccessful.');
            }

            // Payment is verified. Do not let a PDF failure undo this success.
            clearCart();
            setPendingOrder(null);

            setDone({
              ...order,
              status: 'PAID',
            });

            setErr('');
            setDocumentMessage('');

            try {
              await downloadPaymentProof(order.id);
            } catch (pdfError) {
              console.error(
                'Payment succeeded, but automatic proof download failed:',
                pdfError
              );

              setDocumentMessage(
                'Your payment was verified successfully, but the automatic PDF download could not be completed. You can download your Payment Proof later from My Orders.'
              );
            }
          } catch (error) {
            setErr(
              error.message ||
              'Payment may have succeeded, but verification failed. Please contact the showroom before retrying.'
            );
          } finally {
            setBusy(false);
          }
        },

        modal: {
          ondismiss: function () {
            setErr(
              'Checkout closed. Your order is saved as pending payment. You can try again.'
            );
            setBusy(false);
          },
        },
      };

      const razorpayInstance = new window.Razorpay(options);

      razorpayInstance.on('payment.failed', function (response) {
        setErr(
          response.error?.description ||
          'Payment failed. Please try again.'
        );
        setBusy(false);
      });

      razorpayInstance.open();
    } catch (error) {
      setErr(error.message || 'Unable to start payment.');
      setBusy(false);
    }
  }

  async function place(e) {
    e.preventDefault();
    setErr('');

    if (busy) return;

    if (pendingOrder) {
      if (pendingOrder.status === 'PENDING_STOCK') {
        setErr('Your order is waiting for stock replenishment. Payment will be available after the full quantity is received and reserved.');
        return;
      }
      await startPayment(pendingOrder);
      return;
    }

    setBusy(true);

    try {
      const order = await api('/api/orders', {
        method: 'POST',
        token,
        body: {
          items: cart.map((item) => ({
            productId: item.productId,
            boxes: item.boxes,
            customization: item.customization || null,
          })),
          address: f,
          notes,
        },
      });

      setPendingOrder(order);

      if (order.status === 'PENDING_STOCK') {
        setErr(order.message || 'Your order is waiting for stock replenishment. Payment will be available after the full quantity is received and reserved.');
        setBusy(false);
        return;
      }

      await startPayment(order);
    } catch (error) {
      setErr(error.message || 'Unable to place order.');
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="wrap narrow sec">
        <h1 className="h1">Payment successful!</h1>

        <p className="lead">
          Your order {done.id} has been placed successfully.
        </p>

        <p className="muted">
          Payment status: {done.status}
        </p>

        {documentMessage && (
          <p className="muted">{documentMessage}</p>
        )}

        <Link className="btn" href="/orders">
          View my orders
        </Link>
      </div>
    );
  }

  if (!lines.length && !pendingOrder) {
    return (
      <div className="wrap narrow sec">
        <h1 className="h1">Your cart is empty</h1>

        <p className="lead">
          Add tiles from the collection, or ask the advisor
          how many boxes you need.
        </p>

        <Link className="btn" href="/#collection">
          Browse tiles
        </Link>
      </div>
    );
  }

  return (
    <div className="wrap sec two">
      <div>
        <h1 className="h1">Your cart</h1>

        {lines.map((l) => (
          <div key={`${l.productId}-${l.customization?.customTileUploadId || 'standard'}-${l.addedVia || 'manual'}`} className="line">
            <div className="mini">
              <TileSwatch
                color={l.p.color}
                pattern={l.p.pattern}
              />
            </div>

            <div className="grow">
              <b>{l.p.name}</b>

              <div className="muted sm">
                {(l.p.productType || 'TILE') === 'TILE' ? `${l.p.sizeLabel}, ${l.p.sqftPerBox} sq ft per box` : `${l.p.category} · ${l.p.unitLabel || 'unit'}`}
                {' · '}{inr(l.p.pricePerBox)} per {l.p.unitLabel || 'box'}
                {l.customization?.fileName ? ` · Photo: ${l.customization.fileName}` : ''}
              </div>
            </div>

            <div className="qty">
              <button
                type="button"
                disabled={!!pendingOrder || busy}
                onClick={() =>
                  setBoxes(l.productId, l.boxes - 1, l.customization?.customTileUploadId || null, l.addedVia || 'manual')
                }
                aria-label="Fewer boxes"
              >
                −
              </button>

              <span>{l.boxes}</span>

              <button
                type="button"
                disabled={!!pendingOrder || busy}
                onClick={() =>
                  setBoxes(l.productId, l.boxes + 1, l.customization?.customTileUploadId || null, l.addedVia || 'manual')
                }
                aria-label="More boxes"
              >
                +
              </button>
            </div>

            <div className="amt">
              {inr(l.boxes * (l.p.pricePerBox || 0))}
            </div>
          </div>
        ))}

        {!!recommendations.length && !pendingOrder && (
          <section className="panel mt">
            <h2>Get these together</h2>
            <p className="muted sm">Useful additions selected to complement the tiles in your cart. Add only what you need.</p>
            <div className="recommendation-list">
              {recommendations.map((product) => (
                <div className="line recommendation-item" key={product.id}>
                  <div className="mini"><TileSwatch color={product.color || '#d8dbd5'} pattern={product.pattern || 'plain'} /></div>
                  <div className="grow">
                    <b>{product.name}</b>
                    <div className="muted sm">{product.description || product.desc}</div>
                    <div className="muted sm">{inr(product.pricePerBox)} per {product.unitLabel || 'unit'}</div>
                    {product.productType === 'CUSTOM_TILE' && (
                      <div className="custom-photo-control">
                        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { setCustomPhotoFile(event.target.files?.[0] || null); setCustomPhotoError(''); }} />
                        <p className="muted sm">JPEG, PNG or WebP · maximum 5 MB</p>
                        {customPhotoError && <p className="err">{customPhotoError}</p>}
                      </div>
                    )}
                  </div>
                  {product.productType === 'CUSTOM_TILE' ? (
                    <button className="btn sm" type="button" disabled={customPhotoBusy || !customPhotoFile} onClick={() => addCustomPhotoTile(product)}>{customPhotoBusy ? 'Uploading…' : 'Add photo tile'}</button>
                  ) : (
                    <button className="btn sm" type="button" onClick={() => addToCart(product.id, 1)}>Add</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {pendingOrder ? (
          <div className="panel mt">
            <h3>Order price summary</h3>

            <div className="row">
              <span>Subtotal</span>
              <span>
                {inr(pendingOrder.subtotalAmount ?? pendingOrder.total)}
              </span>
            </div>

            {Number(pendingOrder.discountAmount || 0) > 0 && (
              <>
                <div className="row">
                  <span>
                    Discount ({pendingOrder.discountType || 'Discount'})
                  </span>
                  <span>
                    -{inr(pendingOrder.discountAmount)}
                  </span>
                </div>

                <p className="muted sm">
                  Discount rate: {(
                    Number(pendingOrder.discountRate || 0) * 100
                  ).toFixed(0)}%
                </p>
              </>
            )}

            <div className="row total">
              <b>Final amount</b>
              <b>{inr(pendingOrder.total)}</b>
            </div>

            <p className="muted sm">
              {pendingOrder.status === 'PENDING_STOCK'
                ? `Order ${pendingOrder.id} is waiting for stock replenishment. Payment is disabled until the full order quantity is available and reserved.`
                : `Order ${pendingOrder.id} is awaiting payment. Continue checkout to complete it.`}
            </p>
          </div>
        ) : (
          <div className="line total">
            <span>Estimated total</span>
            <b>{inr(estimatedTotal)}</b>
          </div>
        )}
      </div>

      <form className="panel" onSubmit={place}>
        <h2>Delivery details</h2>

        {!user ? (
          <>
            <p className="muted">
              Sign in with Google to place your order.
            </p>
            <GoogleBtn />
          </>
        ) : (
          <>
            <p className="muted">
              Ordering as {user.email}
            </p>

            {addressLoaded && f.line && (
              <p className="muted sm">
                <span>✓ Your saved delivery details have been loaded.</span>
                {' '}You can edit them before placing your order.
              </p>
            )}

            <label>
              Full name
              <input
                required
                value={f.name}
                onChange={set('name')}
                disabled={!!pendingOrder}
              />
            </label>

            <label>
              Phone
              <input
                required
                inputMode="tel"
                value={f.phone}
                onChange={set('phone')}
                disabled={!!pendingOrder}
              />
            </label>

            <label>
              Address
              <input
                required
                value={f.line}
                onChange={set('line')}
                disabled={!!pendingOrder}
              />
            </label>

            <div className="half">
              <label>
                City
                <input
                  required
                  value={f.city}
                  onChange={set('city')}
                  disabled={!!pendingOrder}
                />
              </label>

              <label>
                Pincode
                <input
                  required
                  inputMode="numeric"
                  value={f.pincode}
                  onChange={set('pincode')}
                  disabled={!!pendingOrder}
                />
              </label>
            </div>

            <label>
              Notes for the showroom (optional)
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={!!pendingOrder}
                placeholder="Delivery floor, preferred time, laying questions"
              />
            </label>

            {err && <p className="err">{err}</p>}

            <button className="btn" disabled={busy || pendingOrder?.status === 'PENDING_STOCK'}>
              {busy
                ? 'Please wait...'
                : pendingOrder
                  ? (pendingOrder.status === 'PENDING_STOCK' ? 'Awaiting stock' : 'Continue to payment')
                  : 'Place order and pay'}
            </button>

            <p className="muted sm">
              Secure payment powered by Razorpay.
            </p>
          </>
        )}
      </form>
    </div>
  );
}
